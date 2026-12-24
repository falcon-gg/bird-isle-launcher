// Janela principal do launcher: uma página (ui/) dentro do WebView2, que já vem no Windows 10 e 11.
// A página desenha a cena, a conta, as novidades e as configurações; este arquivo cuida de instalar,
// atualizar, reparar e abrir o jogo (Atualizador) e conversa com a página por mensagens JSON.
// Tudo o que a página precisa (HTML, fonte, modelos) vai embutido no exe e é extraído em .launcher\.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

/// Extrai os recursos embutidos (interface e DLLs do WebView2) e resolve as DLLs na hora de carregar.
static class Recursos
{
    public static string Base { get { return Path.Combine(Path.GetDirectoryName(AutoAtualizar.ExeAtual), ".launcher"); } }

    static byte[] Ler(string nome)
    {
        using (var s = typeof(Recursos).Assembly.GetManifestResourceStream(nome))
        {
            if (s == null) return null;
            var b = new byte[s.Length];
            int lidos = 0;
            while (lidos < b.Length) lidos += s.Read(b, lidos, b.Length - lidos);
            return b;
        }
    }

    static string Curto(byte[] dados)
    {
        using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(dados)).Replace("-", "").Substring(0, 12).ToLowerInvariant();
    }

    /// Pasta com as DLLs do WebView2 (gerenciadas e o WebView2Loader nativo).
    public static string PastaBin()
    {
        var pasta = Path.Combine(Base, "bin");
        Directory.CreateDirectory(pasta);
        foreach (var nome in new[] { "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll" })
        {
            var dados = Ler(nome);
            if (dados == null) continue;
            var destino = Path.Combine(pasta, nome);
            if (!File.Exists(destino) || new FileInfo(destino).Length != dados.Length || Curto(File.ReadAllBytes(destino)) != Curto(dados))
            {
                try { File.WriteAllBytes(destino, dados); } catch { /* em uso por outro launcher aberto: usa a que já está lá */ }
            }
        }
        try { new DirectoryInfo(Base).Attributes |= FileAttributes.Hidden; } catch { }
        return pasta;
    }

    /// Pasta com a interface (index.html e assets). Uma pasta por conteúdo: versões diferentes não se misturam.
    public static string PastaUi()
    {
        var zip = Ler("ui.zip");
        if (zip == null) throw new Exception("Interface não embutida no launcher.");
        var pasta = Path.Combine(Base, "ui-" + Curto(zip));
        if (!File.Exists(Path.Combine(pasta, "index.html")))
        {
            var tmp = pasta + ".tmp";
            if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
            using (var ms = new MemoryStream(zip))
            using (var arq = new ZipArchive(ms, ZipArchiveMode.Read))
            {
                foreach (var e in arq.Entries)
                {
                    if (string.IsNullOrEmpty(e.Name)) continue;
                    var destino = Path.GetFullPath(Path.Combine(tmp, e.FullName.Replace('/', '\\')));
                    if (!destino.StartsWith(Path.GetFullPath(tmp), StringComparison.OrdinalIgnoreCase)) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(destino));
                    using (var de = e.Open()) using (var para = File.Create(destino)) de.CopyTo(para);
                }
            }
            if (Directory.Exists(pasta)) Directory.Delete(pasta, true);
            Directory.Move(tmp, pasta);
            // apaga interfaces antigas
            foreach (var velha in Directory.GetDirectories(Base, "ui-*").Where(d => !string.Equals(d, pasta, StringComparison.OrdinalIgnoreCase)))
                try { Directory.Delete(velha, true); } catch { }
        }
        return pasta;
    }

    static bool registrado;
    public static void ResolverDlls()
    {
        if (registrado) return;
        registrado = true;
        var bin = PastaBin();
        AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
        {
            var nome = new AssemblyName(e.Name).Name + ".dll";
            var caminho = Path.Combine(bin, nome);
            return File.Exists(caminho) ? Assembly.LoadFrom(caminho) : null;
        };
    }
}

/// Preferências do launcher (ao lado do exe).
class ConfigLauncher
{
    public bool fecharAoJogar;
    public bool animar = true;
    static string Arquivo { get { return Path.Combine(Path.GetDirectoryName(AutoAtualizar.ExeAtual), "launcher-config.json"); } }

    public static ConfigLauncher Ler()
    {
        var c = new ConfigLauncher();
        try
        {
            var d = Json.Ler(File.ReadAllText(Arquivo, Encoding.UTF8));
            object v;
            if (d.TryGetValue("fecharAoJogar", out v) && v is bool) c.fecharAoJogar = (bool)v;
            if (d.TryGetValue("animar", out v) && v is bool) c.animar = (bool)v;
        }
        catch { }
        return c;
    }

    public void Salvar()
    {
        try { File.WriteAllText(Arquivo, Json.Escrever(new Dictionary<string, object> { { "fecharAoJogar", fecharAoJogar }, { "animar", animar } }), new UTF8Encoding(false)); } catch { }
    }
}

/// Sessão da conta entregue ao jogo. Quem entra é a página do launcher; o jogo recebe o caminho deste arquivo em
/// BIRDISLE_SESSAO, renova a sessão enquanto está aberto e deixa a nova aqui. Depois a página a pega de volta.
/// Fica na pasta do usuário do Windows (não ao lado do exe, que pode estar numa pasta que outros usuários leem).
static class SessaoDoJogo
{
    public static string Arquivo
    {
        get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Bird Isle Launcher", "sessao.json"); }
    }

    public static void Gravar(object sessao)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(Arquivo));
        File.WriteAllText(Arquivo, Json.Escrever(new Dictionary<string, object> { { "quem", "launcher" }, { "sessao", sessao } }), new UTF8Encoding(false));
    }

    /// Preenche "quem" e "sessao" na mensagem para a página. Sem arquivo, ficam nulos.
    public static void Ler(Dictionary<string, object> msg)
    {
        msg["quem"] = null;
        msg["sessao"] = null;
        try
        {
            var d = Json.Ler(File.ReadAllText(Arquivo, Encoding.UTF8));
            object s;
            d.TryGetValue("sessao", out s);
            msg["quem"] = Json.Str(d, "quem");
            msg["sessao"] = s;
        }
        catch { }
    }

    public static void Apagar()
    {
        try { File.Delete(Arquivo); } catch { }
    }
}

static class WebView2Disponivel
{
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    public static bool Testar()
    {
        try { return !string.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString()); }
        catch { return false; }
    }
}

class JanelaWeb : Form
{
    static readonly Color Verde = Color.FromArgb(0x1e, 0x35, 0x28);
    readonly Atualizador atualizador;
    readonly ConfigLauncher cfg = ConfigLauncher.Ler();
    readonly WebView2 web;
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    Manifesto manifesto;
    bool ocupado, paginaPronta;
    Dictionary<string, object> ultimoEstado;
    readonly Stopwatch relogio = new Stopwatch();
    long ultimoEnvioMs;
    Process jogo;

    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int valor, int tam);

    public JanelaWeb(Atualizador a)
    {
        atualizador = a;
        Text = "Bird Isle";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1100, 620);
        BackColor = Verde;
        try { Icon = Icon.ExtractAssociatedIcon(AutoAtualizar.ExeAtual); } catch { }
        web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Verde };
        Controls.Add(web);
        Load += async delegate { await Iniciar(); };
        FormClosing += (s, e) =>
        {
            if (ocupado && MessageBox.Show(this, "A atualização ainda está rodando. Quer parar e fechar?", "Bird Isle", MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.No) e.Cancel = true;
        };
        atualizador.Status = t => Estado("verificando", t, null);
        atualizador.Progresso = (feito, total) =>
        {
            var ms = relogio.ElapsedMilliseconds;
            if (ms - ultimoEnvioMs < 120 && feito < total) return; // no máximo ~8 por segundo
            ultimoEnvioMs = ms;
            var seg = Math.Max(0.5, relogio.Elapsed.TotalSeconds);
            Estado("baixando", null, new Dictionary<string, object> {
                { "progresso", new Dictionary<string, object> { { "feito", feito }, { "total", total } } },
                { "detalhe", string.Format("{0:N1} de {1:N1} MB  ·  {2:N1} MB/s", feito / 1048576.0, total / 1048576.0, feito / 1048576.0 / seg) } });
        };
    }

    protected override CreateParams CreateParams
    {
        get { var cp = base.CreateParams; cp.ClassStyle |= 0x20000; /* CS_DROPSHADOW */ return cp; }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        try { int redondo = 2; DwmSetWindowAttribute(Handle, 33, ref redondo, 4); } catch { } // cantos arredondados no Windows 11
    }

    async System.Threading.Tasks.Task Iniciar()
    {
        try
        {
            var dados = Path.Combine(Recursos.Base, "webview");
            var env = await CoreWebView2Environment.CreateAsync(null, dados, null);
            await web.EnsureCoreWebView2Async(env);
            var core = web.CoreWebView2;
            var devtools = Environment.GetEnvironmentVariable("BIRDISLE_DEVTOOLS") == "1";
            core.Settings.AreDevToolsEnabled = devtools;
            core.Settings.AreDefaultContextMenusEnabled = devtools;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = devtools;
            core.SetVirtualHostNameToFolderMapping("launcher.birdisle", Recursos.PastaUi(), CoreWebView2HostResourceAccessKind.Allow);
            core.NewWindowRequested += (s, e) => { e.Handled = true; };
            core.WebMessageReceived += (s, e) => Receber(e.WebMessageAsJson);
            web.Source = new Uri("https://launcher.birdisle/index.html");
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "Não deu para abrir a interface do launcher:\n" + ex.Message, "Bird Isle", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Close();
        }
    }

    // ---------------------------------------------------------------- mensagens
    void Enviar(Dictionary<string, object> msg)
    {
        if (!paginaPronta || IsDisposed) return;
        var texto = json.Serialize(msg);
        Action a = () => { try { web.CoreWebView2.PostWebMessageAsJson(texto); } catch { } };
        if (InvokeRequired) BeginInvoke(a); else a();
    }

    void Estado(string fase, string texto, Dictionary<string, object> extra)
    {
        var m = new Dictionary<string, object> { { "t", "estado" }, { "fase", fase }, { "versaoInstalada", atualizador.VersaoInstalada }, { "podeJogar", false } };
        if (texto == null && ultimoEstado != null && ultimoEstado.ContainsKey("texto")) texto = (string)ultimoEstado["texto"];
        m["texto"] = texto ?? "";
        if (extra != null) foreach (var kv in extra) m[kv.Key] = kv.Value;
        ultimoEstado = m;
        Enviar(m);
    }

    void EnviarConfig()
    {
        Enviar(new Dictionary<string, object> { { "t", "config" }, { "pasta", atualizador.PastaJogo }, { "fecharAoJogar", cfg.fecharAoJogar }, { "animar", cfg.animar }, { "versaoLauncher", Versao.Atual } });
    }

    void Receber(string texto)
    {
        Dictionary<string, object> m;
        try { m = (Dictionary<string, object>)json.DeserializeObject(texto); } catch { return; }
        var t = Json.Str(m, "t");
        switch (t)
        {
            case "pronto":
                paginaPronta = true;
                EnviarConfig();
                jogo = AcharJogo(); // o launcher pode ter sido aberto com o jogo rodando
                EnviarSessao(jogo != null);
                if (jogo != null) Acompanhar();
                if (ultimoEstado != null) Enviar(ultimoEstado);
                if (!ocupado && manifesto == null && jogo == null) Rodar(false);
                break;
            case "jogar":
                object sessao;
                m.TryGetValue("sessao", out sessao);
                Jogar(sessao);
                break;
            case "sessaoLida": SessaoDoJogo.Apagar(); break;
            case "reparar": Rodar(true); break;
            case "verificar": Rodar(false); break;
            case "abrirPasta":
                Directory.CreateDirectory(atualizador.PastaJogo);
                Process.Start("explorer.exe", "\"" + atualizador.PastaJogo + "\"");
                break;
            case "minimizar": WindowState = FormWindowState.Minimized; break;
            case "fechar": Close(); break;
            case "arrastar":
                ReleaseCapture();
                SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero); // WM_NCLBUTTONDOWN na barra de título
                break;
            case "config":
                object v;
                if (m.TryGetValue("fecharAoJogar", out v) && v is bool) cfg.fecharAoJogar = (bool)v;
                if (m.TryGetValue("animar", out v) && v is bool) cfg.animar = (bool)v;
                cfg.Salvar();
                break;
        }
    }

    void EnviarSessao(bool jogoAberto)
    {
        var m = new Dictionary<string, object> { { "t", "sessao" }, { "jogoAberto", jogoAberto } };
        SessaoDoJogo.Ler(m);
        Enviar(m);
    }

    // ---------------------------------------------------------------- atualização
    void Rodar(bool reparar)
    {
        if (ocupado) return;
        ocupado = true;
        relogio.Restart();
        Estado("verificando", reparar ? "Conferindo todos os arquivos…" : "Procurando atualizações…", null);
        new Thread(() =>
        {
            string fim; bool podeJogar; string fase;
            try
            {
                manifesto = atualizador.BaixarManifesto();
                if (JogoAberto()) throw new Exception("Feche o Bird Isle para atualizar");
                relogio.Restart();
                var instalada = atualizador.VersaoInstalada;
                if (instalada != manifesto.versao) Estado("baixando", instalada == null ? "Instalando o Bird Isle " + manifesto.versao : "Baixando a versão " + manifesto.versao, null);
                int baixados = atualizador.Sincronizar(manifesto, reparar, CancellationToken.None);
                fim = reparar ? (baixados == 0 ? "Nenhum arquivo corrompido" : baixados + " arquivo(s) reparado(s)") : "Jogo atualizado";
                podeJogar = true; fase = "ok";
            }
            catch (Exception ex)
            {
                var instalada = atualizador.VersaoInstalada;
                podeJogar = instalada != null && File.Exists(atualizador.Executavel(manifesto));
                fim = podeJogar ? "Sem conexão com as atualizações agora" : "Não deu para instalar: " + ex.Message;
                fase = podeJogar ? "ok" : "erro";
            }
            ocupado = false;
            Estado(fase, fim, new Dictionary<string, object> { { "podeJogar", podeJogar }, { "detalhe", "" } });
            if (podeJogar && Programa.JogarDireto) { Programa.JogarDireto = false; Enviar(new Dictionary<string, object> { { "t", "jogarDireto" } }); } // a página abre, com a conta
        }) { IsBackground = true }.Start();
    }

    Process AcharJogo()
    {
        var exe = Path.GetFullPath(atualizador.Executavel(manifesto));
        foreach (var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(exe)))
        {
            try { if (string.Equals(p.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) return p; } catch { }
        }
        return null;
    }

    bool JogoAberto() { return AcharJogo() != null; }

    /// sessao: a da conta que entrou aqui, ou null para o jogo usar a que ele mesmo deixou no arquivo.
    void Jogar(object sessao)
    {
        var exe = atualizador.Executavel(manifesto);
        var aberto = AcharJogo();
        if (aberto != null)
        {
            jogo = aberto;
            EnviarSessao(true);
            Acompanhar();
            return;
        }
        if (!File.Exists(exe))
        {
            Estado("erro", "O jogo não está instalado. Use Reparar arquivos.", null);
            EnviarSessao(false);
            return;
        }
        try
        {
            if (sessao != null) SessaoDoJogo.Gravar(sessao);
            // sem UseShellExecute para poder passar a variável de ambiente
            var info = new ProcessStartInfo(exe) { WorkingDirectory = Path.GetDirectoryName(exe), UseShellExecute = false };
            info.EnvironmentVariables["BIRDISLE_SESSAO"] = SessaoDoJogo.Arquivo;
            jogo = Process.Start(info);
        }
        catch (Exception ex)
        {
            Estado("erro", "Não deu para abrir o jogo: " + ex.Message, new Dictionary<string, object> { { "podeJogar", true } });
            EnviarSessao(false);
            return;
        }
        if (cfg.fecharAoJogar) { Close(); return; }
        // fica minimizado enquanto o jogo roda; volta quando ele fecha e confere atualizações de novo
        WindowState = FormWindowState.Minimized;
        Acompanhar();
    }

    /// Espera o jogo fechar: pega a sessão de volta, mostra a janela e procura atualizações.
    void Acompanhar()
    {
        Estado("ok", "Bird Isle aberto", new Dictionary<string, object> { { "podeJogar", false } });
        var este = jogo;
        new Thread(() =>
        {
            try { este.WaitForExit(); } catch { }
            // o Electron tem vários processos com o mesmo exe: só acabou quando não sobra nenhum
            while (JogoAberto()) Thread.Sleep(500);
            if (IsDisposed) return;
            try
            {
                BeginInvoke((Action)(() =>
                {
                    EnviarSessao(false);
                    WindowState = FormWindowState.Normal;
                    Activate();
                    Rodar(false);
                }));
            }
            catch { }
        }) { IsBackground = true }.Start();
    }
}
