// Bird Isle Launcher
// Aplicativo independente que instala, atualiza e repara o Bird Isle a partir do GitHub Releases.
//
// Como funciona:
//  1. Baixa update.json da release mais nova de bird-isle-releases (sem token, sem API).
//  2. Compara cada arquivo instalado com o SHA-256 do manifesto.
//  3. Baixa só o que é novo ou mudou (blobs .gz com nome = hash), confere o hash e troca o arquivo.
//  4. Apaga arquivos que saíram do jogo (somente os que o launcher instalou).
//  5. "Reparar" recalcula o hash de tudo e baixa de novo o que estiver corrompido.
//  6. Atualiza a si mesmo a partir da release mais nova de bird-isle-launcher.
//
// Os dados do jogador ficam em %APPDATA%\Bird Isle (Electron) e na conta do servidor;
// o launcher nunca mexe nessa pasta. Nenhum token do GitHub existe aqui: tudo é download público.
//
// Compilar (C# 5, .NET Framework 4.x, já vem no Windows):
//   csc /target:winexe /out:"Bird Isle Launcher.exe" /win32icon:icon.ico
//       /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll Launcher.cs
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Bird Isle Launcher")]
[assembly: System.Reflection.AssemblyProduct("Bird Isle")]
[assembly: System.Reflection.AssemblyVersion(Versao.Atual + ".0")]

static class Versao
{
    // O GitHub Actions troca esta linha pela versão da tag (launcher-v1.2.3).
    public const string Atual = "1.0.0";
}

static class Config
{
    public const string Dono = "falcon-gg";
    public const string RepoReleases = "bird-isle-releases";
    public const string RepoLauncher = "bird-isle-launcher";

    // Links "latest/download" redirecionam para o arquivo da release mais nova, sem limite da API.
    public static string UrlManifesto
    {
        get
        {
            return Environment.GetEnvironmentVariable("BIRDISLE_UPDATE_URL")
                ?? ("https://github.com/" + Dono + "/" + RepoReleases + "/releases/latest/download/update.json");
        }
    }

    public static string UrlLauncher
    {
        get
        {
            return Environment.GetEnvironmentVariable("BIRDISLE_LAUNCHER_URL")
                ?? ("https://github.com/" + Dono + "/" + RepoLauncher + "/releases/latest/download/launcher.json");
        }
    }
}

// ---------------------------------------------------------------- Manifesto e estado local

class ArquivoManifesto
{
    public string caminho;
    public string sha256;
    public long tamanho;
    public string url;
    public bool gz;
}

class Manifesto
{
    public string versao;
    public string executavel;
    public string notas;
    public List<ArquivoManifesto> arquivos = new List<ArquivoManifesto>();
}

class EstadoArquivo
{
    public string sha256;
    public long tamanho;
    public long mtime;
}

class EstadoLocal
{
    public string versao;
    public Dictionary<string, EstadoArquivo> arquivos = new Dictionary<string, EstadoArquivo>(StringComparer.OrdinalIgnoreCase);
}

static class Json
{
    static readonly JavaScriptSerializer S = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

    public static Dictionary<string, object> Ler(string texto)
    {
        return (Dictionary<string, object>)S.DeserializeObject(texto);
    }

    public static string Escrever(object o) { return S.Serialize(o); }

    public static string Str(Dictionary<string, object> d, string k)
    {
        object v; return d.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : null;
    }

    public static long Num(Dictionary<string, object> d, string k)
    {
        object v; return d.TryGetValue(k, out v) && v != null ? Convert.ToInt64(v) : 0;
    }

    public static bool Bool(Dictionary<string, object> d, string k)
    {
        object v; return d.TryGetValue(k, out v) && v is bool && (bool)v;
    }

    public static Manifesto LerManifesto(string texto)
    {
        var d = Ler(texto);
        var m = new Manifesto
        {
            versao = Str(d, "versao"),
            executavel = Str(d, "executavel") ?? "Bird Isle.exe",
            notas = Str(d, "notas")
        };
        foreach (var item in (object[])d["arquivos"])
        {
            var a = (Dictionary<string, object>)item;
            m.arquivos.Add(new ArquivoManifesto
            {
                caminho = Str(a, "caminho"),
                sha256 = Str(a, "sha256").ToLowerInvariant(),
                tamanho = Num(a, "tamanho"),
                url = Str(a, "url"),
                gz = Bool(a, "gz")
            });
        }
        if (string.IsNullOrEmpty(m.versao) || m.arquivos.Count == 0) throw new Exception("Manifesto inválido.");
        return m;
    }

    public static EstadoLocal LerEstado(string arquivo)
    {
        var e = new EstadoLocal();
        if (!File.Exists(arquivo)) return e;
        try
        {
            var d = Ler(File.ReadAllText(arquivo, Encoding.UTF8));
            e.versao = Str(d, "versao");
            var arqs = d["arquivos"] as Dictionary<string, object>;
            if (arqs != null)
                foreach (var kv in arqs)
                {
                    var a = (Dictionary<string, object>)kv.Value;
                    e.arquivos[kv.Key] = new EstadoArquivo { sha256 = Str(a, "sha256"), tamanho = Num(a, "tamanho"), mtime = Num(a, "mtime") };
                }
        }
        catch { /* estado corrompido: começa do zero e o hash decide */ }
        return e;
    }

    public static void SalvarEstado(string arquivo, EstadoLocal e)
    {
        var arqs = new Dictionary<string, object>();
        foreach (var kv in e.arquivos)
            arqs[kv.Key] = new Dictionary<string, object> { { "sha256", kv.Value.sha256 }, { "tamanho", kv.Value.tamanho }, { "mtime", kv.Value.mtime } };
        var raiz = new Dictionary<string, object> { { "versao", e.versao }, { "arquivos", arqs } };
        var tmp = arquivo + ".tmp";
        File.WriteAllText(tmp, Json.Escrever(raiz), new UTF8Encoding(false));
        if (File.Exists(arquivo)) File.Delete(arquivo);
        File.Move(tmp, arquivo);
    }
}

// ---------------------------------------------------------------- Rede

static class Rede
{
    static Rede()
    {
        ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
        ServicePointManager.DefaultConnectionLimit = 8;
    }

    static HttpWebRequest Pedido(string url)
    {
        var r = (HttpWebRequest)WebRequest.Create(url);
        r.UserAgent = "BirdIsleLauncher/" + Versao.Atual;
        r.AllowAutoRedirect = true;
        r.Timeout = 30000;
        r.ReadWriteTimeout = 60000;
        r.Headers[HttpRequestHeader.CacheControl] = "no-cache";
        return r;
    }

    public static string BaixarTexto(string url)
    {
        if (url.StartsWith("file:", StringComparison.OrdinalIgnoreCase))
            return File.ReadAllText(new Uri(url).LocalPath, Encoding.UTF8);
        using (var resp = Pedido(url).GetResponse())
        using (var s = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            return s.ReadToEnd();
    }

    // Baixa para "destino", descompactando se gz. Chama progresso(bytesLidos) enquanto lê.
    public static void BaixarArquivo(string url, string destino, bool gz, Action<long> progresso)
    {
        Stream origem;
        WebResponse resp = null;
        if (url.StartsWith("file:", StringComparison.OrdinalIgnoreCase))
            origem = File.OpenRead(new Uri(url).LocalPath);
        else
        {
            resp = Pedido(url).GetResponse();
            origem = resp.GetResponseStream();
        }
        try
        {
            var contador = new ContadorStream(origem, progresso);
            Stream leitura = gz ? (Stream)new GZipStream(contador, CompressionMode.Decompress) : contador;
            using (var saida = File.Create(destino))
                leitura.CopyTo(saida, 1 << 16);
            leitura.Dispose();
        }
        finally
        {
            origem.Dispose();
            if (resp != null) resp.Dispose();
        }
    }
}

class ContadorStream : Stream
{
    readonly Stream s; readonly Action<long> cb;
    public ContadorStream(Stream s, Action<long> cb) { this.s = s; this.cb = cb; }
    public override int Read(byte[] b, int o, int c) { int n = s.Read(b, o, c); if (n > 0 && cb != null) cb(n); return n; }
    public override bool CanRead { get { return true; } }
    public override bool CanSeek { get { return false; } }
    public override bool CanWrite { get { return false; } }
    public override long Length { get { throw new NotSupportedException(); } }
    public override long Position { get { throw new NotSupportedException(); } set { throw new NotSupportedException(); } }
    public override void Flush() { }
    public override long Seek(long a, SeekOrigin b) { throw new NotSupportedException(); }
    public override void SetLength(long a) { throw new NotSupportedException(); }
    public override void Write(byte[] b, int o, int c) { throw new NotSupportedException(); }
}

static class Hash
{
    public static string Sha256(string arquivo)
    {
        using (var sha = SHA256.Create())
        using (var f = new FileStream(arquivo, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16))
            return BitConverter.ToString(sha.ComputeHash(f)).Replace("-", "").ToLowerInvariant();
    }
}

// ---------------------------------------------------------------- Atualizador

class Atualizador
{
    public readonly string PastaJogo;
    readonly string arquivoEstado;
    public Action<string> Status = delegate { };
    public Action<long, long> Progresso = delegate { };

    public Atualizador(string pastaJogo)
    {
        PastaJogo = pastaJogo;
        arquivoEstado = Path.Combine(pastaJogo, "birdisle-instalacao.json");
    }

    public string VersaoInstalada { get { return Json.LerEstado(arquivoEstado).versao; } }

    public string Executavel(Manifesto m)
    {
        return Path.Combine(PastaJogo, (m != null ? m.executavel : "Bird Isle.exe"));
    }

    string Local(string caminho)
    {
        var p = Path.GetFullPath(Path.Combine(PastaJogo, caminho.Replace('/', '\\')));
        var raiz = Path.GetFullPath(PastaJogo).TrimEnd('\\') + "\\";
        if (!p.StartsWith(raiz, StringComparison.OrdinalIgnoreCase))
            throw new Exception("Caminho fora da pasta do jogo no manifesto: " + caminho);
        return p;
    }

    static long Mtime(string p) { return File.GetLastWriteTimeUtc(p).Ticks; }

    public Manifesto BaixarManifesto()
    {
        Status("Procurando atualizações...");
        return Json.LerManifesto(Rede.BaixarTexto(Config.UrlManifesto));
    }

    // Retorna quantos arquivos foram baixados.
    public int Sincronizar(Manifesto m, bool reparar, CancellationToken cancelar)
    {
        Directory.CreateDirectory(PastaJogo);
        var estado = Json.LerEstado(arquivoEstado);

        // 1) Descobre o que falta ou mudou.
        Status(reparar ? "Conferindo todos os arquivos (SHA-256)..." : "Conferindo arquivos...");
        var baixar = new List<ArquivoManifesto>();
        long conferidos = 0, totalConf = m.arquivos.Sum(a => a.tamanho);
        foreach (var a in m.arquivos)
        {
            cancelar.ThrowIfCancellationRequested();
            var p = Local(a.caminho);
            EstadoArquivo e;
            bool ok;
            if (!File.Exists(p)) ok = false;
            else
            {
                var fi = new FileInfo(p);
                bool estadoBate = estado.arquivos.TryGetValue(a.caminho, out e) && e.tamanho == fi.Length && e.mtime == Mtime(p);
                if (!reparar && estadoBate) ok = e.sha256 == a.sha256;
                else if (fi.Length != a.tamanho) ok = false;
                else
                {
                    var h = Hash.Sha256(p);
                    ok = h == a.sha256;
                    estado.arquivos[a.caminho] = new EstadoArquivo { sha256 = h, tamanho = fi.Length, mtime = Mtime(p) };
                }
            }
            if (!ok) baixar.Add(a);
            conferidos += a.tamanho;
            Progresso(conferidos, totalConf);
        }

        // 2) Remove o que saiu do jogo (só arquivos que o próprio launcher instalou antes).
        var novos = new HashSet<string>(m.arquivos.Select(a => a.caminho), StringComparer.OrdinalIgnoreCase);
        foreach (var velho in estado.arquivos.Keys.ToList())
        {
            if (novos.Contains(velho)) continue;
            try { var p = Local(velho); if (File.Exists(p)) File.Delete(p); } catch { }
            estado.arquivos.Remove(velho);
        }

        // 3) Baixa o necessário, confere o hash e só então troca o arquivo.
        long total = baixar.Sum(a => a.tamanho), feito = 0;
        int n = 0;
        foreach (var a in baixar)
        {
            cancelar.ThrowIfCancellationRequested();
            n++;
            Status(string.Format("Baixando {0} de {1}: {2}", n, baixar.Count, Path.GetFileName(a.caminho)));
            var p = Local(a.caminho);
            Directory.CreateDirectory(Path.GetDirectoryName(p));
            var tmp = p + ".baixando";
            Exception ultimo = null;
            for (int tentativa = 1; tentativa <= 3; tentativa++)
            {
                long antes = feito;
                try
                {
                    double fator = a.gz ? 2.0 : 1.0; // estimativa só para a barra
                    long lidos = 0;
                    Rede.BaixarArquivo(a.url, tmp, a.gz, k =>
                    {
                        lidos += k;
                        Progresso(Math.Min(antes + (long)(lidos * fator), antes + a.tamanho), total);
                    });
                    var h = Hash.Sha256(tmp);
                    if (h != a.sha256) throw new Exception("SHA-256 não confere em " + a.caminho);
                    if (File.Exists(p)) { File.SetAttributes(p, FileAttributes.Normal); File.Delete(p); }
                    File.Move(tmp, p);
                    estado.arquivos[a.caminho] = new EstadoArquivo { sha256 = h, tamanho = new FileInfo(p).Length, mtime = Mtime(p) };
                    ultimo = null;
                    break;
                }
                catch (Exception ex)
                {
                    ultimo = ex;
                    try { if (File.Exists(tmp)) File.Delete(tmp); } catch { }
                    if (tentativa < 3) Thread.Sleep(1000 * tentativa);
                }
            }
            if (ultimo != null)
            {
                estado.versao = null; // instalação incompleta: na próxima abertura confere de novo
                Json.SalvarEstado(arquivoEstado, estado);
                throw new Exception("Falha ao baixar " + a.caminho + ": " + ultimo.Message, ultimo);
            }
            feito += a.tamanho;
            Progresso(feito, total);
            if (n % 10 == 0) Json.SalvarEstado(arquivoEstado, estado);
        }

        estado.versao = m.versao;
        Json.SalvarEstado(arquivoEstado, estado);
        return baixar.Count;
    }
}

// ---------------------------------------------------------------- Auto-atualização do launcher

static class AutoAtualizar
{
    public static string ExeAtual { get { return Process.GetCurrentProcess().MainModule.FileName; } }

    public static void LimparAntigo()
    {
        var velho = ExeAtual + ".old";
        for (int i = 0; i < 10 && File.Exists(velho); i++)
        {
            try { File.Delete(velho); } catch { Thread.Sleep(300); }
        }
    }

    // Se houver launcher mais novo: baixa, confere SHA-256, troca o exe e reinicia. Retorna true se reiniciou.
    public static bool Tentar(Action<string> status)
    {
        try
        {
            status("Procurando versão nova do launcher...");
            var d = Json.Ler(Rede.BaixarTexto(Config.UrlLauncher));
            var versao = Json.Str(d, "versao");
            var url = Json.Str(d, "url");
            var sha = (Json.Str(d, "sha256") ?? "").ToLowerInvariant();
            if (string.IsNullOrEmpty(versao) || string.IsNullOrEmpty(url) || sha.Length != 64) return false;
            if (new Version(versao) <= new Version(Versao.Atual)) return false;

            status("Atualizando o launcher para " + versao + "...");
            var exe = ExeAtual;
            var novo = exe + ".novo";
            Rede.BaixarArquivo(url, novo, false, null);
            if (Hash.Sha256(novo) != sha) { File.Delete(novo); return false; }
            var velho = exe + ".old";
            if (File.Exists(velho)) File.Delete(velho);
            File.Move(exe, velho);   // o Windows deixa renomear o exe em execução
            File.Move(novo, exe);
            var args = string.Join(" ", Environment.GetCommandLineArgs().Skip(1).Where(a => a != "--limpar-antigo").Select(a => "\"" + a + "\""));
            Process.Start(new ProcessStartInfo(exe, "--limpar-antigo " + args) { UseShellExecute = false });
            return true;
        }
        catch
        {
            return false; // sem internet ou release com problema: segue com o launcher atual
        }
    }
}

// ---------------------------------------------------------------- Tipografia
// Pixelify Sans (Google Fonts, OFL) embutida no exe, a mesma fonte do jogo.
// Pesos: 400 textos, 500 botões, 700 títulos. O GDI+ só enxerga o peso padrão da fonte variável;
// quando o negrito não existe, ele é simulado.
static class Fontes
{
    static PrivateFontCollection colecao;
    static FontFamily familia;

    static Fontes()
    {
        try
        {
            using (var s = typeof(Fontes).Assembly.GetManifestResourceStream("PixelifySans.ttf"))
            {
                var dados = new byte[s.Length];
                s.Read(dados, 0, dados.Length);
                var p = Marshal.AllocCoTaskMem(dados.Length); // fica alocado enquanto o launcher roda (exigência do GDI+)
                Marshal.Copy(dados, 0, p, dados.Length);
                colecao = new PrivateFontCollection();
                colecao.AddMemoryFont(p, dados.Length);
                familia = colecao.Families[0];
            }
        }
        catch { familia = null; }
    }

    public static Font Texto(float tam) { return Criar(tam, FontStyle.Regular); }
    public static Font Botao(float tam) { return Criar(tam, FontStyle.Regular); }
    public static Font Titulo(float tam) { return Criar(tam, FontStyle.Bold); }

    static Font Criar(float tam, FontStyle estilo)
    {
        if (familia == null) return new Font("Segoe UI", tam, estilo);
        try { return new Font(familia, tam, estilo); }
        catch (ArgumentException) { return new Font(familia, tam, FontStyle.Regular); }
    }
}

// ---------------------------------------------------------------- Interface

class Janela : Form
{
    static readonly Color Ceu1 = Color.FromArgb(0x2b, 0x8c, 0xe0);
    static readonly Color Ceu2 = Color.FromArgb(0x0f, 0x3d, 0x78);
    static readonly Color Amarelo = Color.FromArgb(0xff, 0xc8, 0x2e);
    static readonly Color AmareloEscuro = Color.FromArgb(0xc9, 0x8a, 0x00);

    readonly Atualizador atualizador;
    readonly Label titulo, sub, status, detalhe;
    readonly ProgressBar barra;
    readonly Button jogar, reparar, pasta;
    Manifesto manifesto;
    CancellationTokenSource cancelar = new CancellationTokenSource();
    bool ocupado;
    readonly Stopwatch relogio = new Stopwatch();

    public Janela(Atualizador a)
    {
        atualizador = a;
        Text = "Bird Isle";
        ClientSize = new Size(760, 440);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        DoubleBuffered = true;
        Font = Fontes.Texto(10f);
        try { Icon = Icon.ExtractAssociatedIcon(AutoAtualizar.ExeAtual); } catch { }

        titulo = new Label { Text = "BIRD ISLE", ForeColor = Color.White, BackColor = Color.Transparent, Font = Fontes.Titulo(40f), AutoSize = true, Location = new Point(36, 40) };
        sub = new Label { Text = "Launcher " + Versao.Atual, ForeColor = Color.FromArgb(220, 235, 255), BackColor = Color.Transparent, AutoSize = true, Location = new Point(42, 112) };
        status = new Label { Text = "", ForeColor = Color.White, BackColor = Color.Transparent, Font = Fontes.Texto(11f), AutoSize = false, Size = new Size(688, 24), Location = new Point(36, 300) };
        barra = new ProgressBar { Location = new Point(36, 330), Size = new Size(688, 14), Maximum = 1000, Style = ProgressBarStyle.Continuous };
        detalhe = new Label { Text = "", ForeColor = Color.FromArgb(200, 220, 245), BackColor = Color.Transparent, AutoSize = false, Size = new Size(688, 20), Location = new Point(36, 348) };

        jogar = new Button { Text = "JOGAR", Location = new Point(544, 376), Size = new Size(180, 48), FlatStyle = FlatStyle.Flat, BackColor = Amarelo, ForeColor = Color.FromArgb(40, 30, 0), Font = Fontes.Titulo(14f), Enabled = false, Cursor = Cursors.Hand };
        jogar.FlatAppearance.BorderColor = AmareloEscuro;
        jogar.FlatAppearance.BorderSize = 2;
        reparar = new Button { Text = "Reparar arquivos", Location = new Point(36, 384), Size = new Size(160, 34), FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(24, 70, 130), ForeColor = Color.White, Font = Fontes.Botao(10f), Enabled = false, Cursor = Cursors.Hand };
        reparar.FlatAppearance.BorderColor = Color.FromArgb(120, 170, 230);
        pasta = new Button { Text = "Abrir pasta", Location = new Point(206, 384), Size = new Size(120, 34), FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(24, 70, 130), ForeColor = Color.White, Font = Fontes.Botao(10f), Cursor = Cursors.Hand };
        pasta.FlatAppearance.BorderColor = Color.FromArgb(120, 170, 230);

        Controls.AddRange(new Control[] { titulo, sub, status, barra, detalhe, jogar, reparar, pasta });

        jogar.Click += delegate { Jogar(); };
        reparar.Click += delegate { Rodar(true); };
        pasta.Click += delegate { Directory.CreateDirectory(atualizador.PastaJogo); Process.Start("explorer.exe", "\"" + atualizador.PastaJogo + "\""); };
        FormClosing += (s, e) =>
        {
            if (ocupado && MessageBox.Show(this, "A atualização ainda está rodando. Quer parar e fechar?", "Bird Isle", MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.No) { e.Cancel = true; return; }
            cancelar.Cancel();
        };
        Shown += delegate { Rodar(false); };

        atualizador.Status = t => NaTela(() => status.Text = t);
        atualizador.Progresso = (feito, total) => NaTela(() =>
        {
            barra.Value = total <= 0 ? 0 : (int)Math.Min(1000, feito * 1000 / total);
            var seg = Math.Max(0.5, relogio.Elapsed.TotalSeconds);
            detalhe.Text = string.Format("{0:N1} de {1:N1} MB   ({2:N1} MB/s)", feito / 1048576.0, total / 1048576.0, feito / 1048576.0 / seg);
        });
    }

    protected override void OnPaintBackground(PaintEventArgs e)
    {
        using (var b = new LinearGradientBrush(ClientRectangle, Ceu1, Ceu2, LinearGradientMode.Vertical))
            e.Graphics.FillRectangle(b, ClientRectangle);
        // ondas simples do mar no rodapé
        using (var mar = new SolidBrush(Color.FromArgb(60, 255, 255, 255)))
            for (int x = -40; x < Width; x += 80)
                e.Graphics.FillEllipse(mar, x, 268, 120, 22);
    }

    void NaTela(Action a)
    {
        if (IsDisposed) return;
        try { if (InvokeRequired) BeginInvoke(a); else a(); } catch { }
    }

    void Rodar(bool forcarReparo)
    {
        if (ocupado) return;
        ocupado = true;
        jogar.Enabled = reparar.Enabled = false;
        detalhe.Text = "";
        barra.Value = 0;
        relogio.Restart();
        var token = cancelar.Token;
        new Thread(() =>
        {
            string fim; bool podeJogar;
            try
            {
                manifesto = atualizador.BaixarManifesto();
                if (JogoAberto()) throw new Exception("Feche o Bird Isle antes de atualizar.");
                relogio.Restart();
                int baixados = atualizador.Sincronizar(manifesto, forcarReparo, token);
                fim = baixados == 0
                    ? (forcarReparo ? "Tudo certo: nenhum arquivo corrompido." : "Bird Isle " + manifesto.versao + " pronto para jogar.")
                    : (forcarReparo ? baixados + " arquivo(s) reparado(s). Versão " + manifesto.versao + "." : "Atualizado para a versão " + manifesto.versao + " (" + baixados + " arquivo(s)).");
                podeJogar = true;
            }
            catch (OperationCanceledException) { return; }
            catch (Exception ex)
            {
                var instalado = atualizador.VersaoInstalada;
                podeJogar = instalado != null && File.Exists(atualizador.Executavel(manifesto));
                fim = podeJogar
                    ? "Sem atualização agora (" + Curto(ex) + "). Você pode jogar a versão " + instalado + "."
                    : "Não deu para instalar: " + Curto(ex);
            }
            NaTela(() =>
            {
                ocupado = false;
                status.Text = fim;
                detalhe.Text = "Versão instalada: " + (atualizador.VersaoInstalada ?? "nenhuma") + "   •   Pasta: " + atualizador.PastaJogo;
                barra.Value = podeJogar ? 1000 : 0;
                jogar.Enabled = podeJogar;
                reparar.Enabled = true;
                if (podeJogar) jogar.Focus();
                if (podeJogar && Programa.JogarDireto) Jogar();
            });
        }) { IsBackground = true }.Start();
    }

    static string Curto(Exception ex)
    {
        var m = ex.Message;
        return m.Length > 140 ? m.Substring(0, 140) + "..." : m;
    }

    bool JogoAberto()
    {
        var exe = Path.GetFullPath(atualizador.Executavel(manifesto));
        foreach (var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(exe)))
        {
            try { if (string.Equals(p.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) return true; } catch { }
        }
        return false;
    }

    void Jogar()
    {
        var exe = atualizador.Executavel(manifesto);
        if (!File.Exists(exe)) { status.Text = "O jogo não está instalado. Clique em Reparar."; return; }
        Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = Path.GetDirectoryName(exe), UseShellExecute = true });
        Close();
    }
}

static class Programa
{
    public static bool JogarDireto;

    // Fica num método próprio para o .NET só carregar as DLLs do WebView2 depois do AssemblyResolve.
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static bool AbrirJanelaWeb(Atualizador atualizador)
    {
        try
        {
            Recursos.ResolverDlls();
            if (!WebView2Disponivel.Testar()) return false;
            Application.Run(CriarJanelaWeb(atualizador));
            return true;
        }
        catch (Exception ex)
        {
            Console.WriteLine("WebView2: " + ex.Message);
            return false;
        }
    }

    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static Form CriarJanelaWeb(Atualizador a) { return new JanelaWeb(a); }

    [STAThread]
    static int Main(string[] args)
    {
        // Modo sem janela para testes e scripts: --sincronizar [--reparar] [--pasta=X]
        string pasta = null;
        bool semJanela = false, reparar = false;
        foreach (var a in args)
        {
            if (a.StartsWith("--pasta=")) pasta = a.Substring(8).Trim('"');
            else if (a == "--sincronizar") semJanela = true;
            else if (a == "--reparar") reparar = true;
            else if (a == "--jogar") JogarDireto = true;
            else if (a == "--versao") { Console.WriteLine(Versao.Atual); return 0; }
        }
        if (args.Contains("--limpar-antigo")) AutoAtualizar.LimparAntigo();
        if (pasta == null) pasta = Path.Combine(Path.GetDirectoryName(AutoAtualizar.ExeAtual), "Jogo");

        var atualizador = new Atualizador(pasta);

        if (semJanela)
        {
            atualizador.Status = t => Console.WriteLine(t);
            try
            {
                if (!args.Contains("--sem-auto-atualizar") && AutoAtualizar.Tentar(t => Console.WriteLine(t))) return 3;
                var m = atualizador.BaixarManifesto();
                int n = atualizador.Sincronizar(m, reparar, CancellationToken.None);
                Console.WriteLine("OK versao=" + m.versao + " baixados=" + n);
                return 0;
            }
            catch (Exception ex) { Console.WriteLine("ERRO " + ex.Message); return 1; }
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(true); // GDI+: necessário para a fonte embutida
        if (!args.Contains("--sem-auto-atualizar") && AutoAtualizar.Tentar(t => { })) return 0;
        // Interface nova (página no WebView2, que vem com o Windows 10 e 11); sem ele, a janela simples.
        if (!args.Contains("--janela-simples") && AbrirJanelaWeb(atualizador)) return 0;
        Application.Run(new Janela(atualizador));
        return 0;
    }
}
