// Interface do Bird Isle Launcher. A parte de instalar, atualizar e abrir o jogo fica no C#
// (ponte.js); aqui ficam a cena, a conta, as novidades e as configurações.
import { criarCena } from "./cena.js";
import { criarConta } from "./conta.js";
import { enviar, aoReceber } from "./ponte.js";

const $ = (s) => document.querySelector(s);
const REPO_RELEASES = "falcon-gg/bird-isle-releases";

const cena = criarCena($("#cena"));
cena.trocarAve("T1_Calopsita"); // antes do login: a calopsita padrão
cena.iconeFogueira($("#icone-fogueira")).catch(() => {});
cena.usarAvatar($("#avatar"));

// ---------------------------------------------------------------- vistas (abas e painéis)
let vista = "inicio";
function mostrar(nome) {
  vista = nome;
  for (const v of document.querySelectorAll(".vista")) v.classList.toggle("ativa", v.id === "vista-" + nome);
  for (const a of document.querySelectorAll(".aba")) a.classList.toggle("ativa", a.dataset.aba === (nome === "config" ? "config" : "inicio"));
  if (nome === "notas") carregarNotas();
  if (nome === "login") $({ pronta: "#botao-sair", "falta-nick": "#login-nick" }[conta.fase] || (confirmando ? "#login-codigo" : "#login-email")).focus();
}
for (const a of document.querySelectorAll(".aba")) a.addEventListener("click", () => mostrar(a.dataset.aba));
for (const b of document.querySelectorAll("[data-aba-ir]")) b.addEventListener("click", () => mostrar(b.dataset.abaIr));
for (const b of document.querySelectorAll("[data-abrir]")) b.addEventListener("click", () => mostrar(b.dataset.abrir));
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && vista !== "inicio") mostrar("inicio");
  if (e.key === "Enter" && vista === "inicio" && !$("#jogar").disabled && document.activeElement === document.body) $("#jogar").click();
});

// ---------------------------------------------------------------- janela (sem borda: o topo arrasta)
$("#topo .arrastar").addEventListener("mousedown", (e) => e.button === 0 && enviar("arrastar"));
$(".marca").addEventListener("mousedown", (e) => e.button === 0 && enviar("arrastar"));
$("#topo .arrastar").addEventListener("dblclick", () => enviar("maximizar"));
for (const b of document.querySelectorAll("[data-janela]")) b.addEventListener("click", () => enviar(b.dataset.janela));
document.addEventListener("contextmenu", (e) => { if (!e.target.closest("input")) e.preventDefault(); });

// ---------------------------------------------------------------- conta
let modoCadastro = false;
let confirmando = null; // { email, senha } de quem ainda precisa digitar o código do e-mail
const aviso = $("#login-aviso");
function avisar(texto, erro = false) {
  aviso.textContent = texto;
  aviso.classList.toggle("erro", erro);
  aviso.hidden = !texto;
}
function definirModo(cadastro) {
  modoCadastro = cadastro;
  confirmando = null;
  $("#form-codigo").hidden = true;
  $("#form-login").hidden = conta?.fase === "pronta" || conta?.fase === "falta-nick";
  $("#login-senha2").hidden = !cadastro;
  $("#login-senha").autocomplete = cadastro ? "new-password" : "current-password";
  $("#login-titulo").textContent = cadastro ? "Criar conta" : "Entrar";
  $("#login-dica").textContent = cadastro ? "Crie sua conta para jogar. Seu progresso fica guardado nela." : "Entre na sua conta para jogar.";
  $("#form-login button[type=submit]").textContent = cadastro ? "Criar conta" : "Entrar";
  $("#login-alternar").textContent = cadastro ? "Já tem conta? Entrar" : "Não tem conta? Criar conta";
  avisar("");
}
const conta = criarConta({
  aoAdotar: () => enviar("sessaoLida"),
  aoMudar({ fase, perfil }) {
    $("#botao-conta").classList.toggle("logado", !!perfil);
    $("#avatar").hidden = !perfil;
    $("#nome-conta").textContent = perfil ? perfil.nick : "Entrar";
    $("#form-login").hidden = fase !== "sem-conta";
    $("#form-codigo").hidden = true;
    $("#form-nick").hidden = fase !== "falta-nick";
    $("#conta-logada").hidden = !perfil;
    avisar("");
    if (perfil) {
      $("#login-titulo").textContent = "Sua conta";
      $("#conta-nick").textContent = perfil.nick;
      $("#conta-bid").textContent = perfil.birdId ? "Bird ID " + perfil.birdId : "";
      cena.trocarAve(perfil.variacao, perfil.efeitos);
      cena.usarAvatar($("#avatar"));
      if (vista === "login") mostrar("inicio");
    } else cena.trocarAve("T1_Calopsita");
    // sem conta não se joga: a tela de entrar abre sozinha
    if (fase === "sem-conta") definirModo(!conta.jaEntrou);
    if (fase === "falta-nick") $("#login-titulo").textContent = "Seu nickname";
    if (fase === "sem-conta" || fase === "falta-nick") mostrar("login");
    atualizarJogar();
  },
});
$("#botao-conta").addEventListener("click", () => mostrar(vista === "login" ? "inicio" : "login"));
$("#login-alternar").addEventListener("click", () => (definirModo(!modoCadastro), $("#login-email").focus()));

/** Envia um formulário mostrando o andamento no botão e o erro embaixo. */
function aoEnviar(form, andamento, fazer) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const botao = form.querySelector("button[type=submit]");
    if (botao.disabled) return;
    const texto = botao.textContent;
    avisar("");
    botao.disabled = true;
    botao.textContent = andamento();
    let depois = null;
    try {
      depois = await fazer();
    } catch (err) {
      avisar(err.message, true);
    }
    botao.disabled = false;
    botao.textContent = texto;
    depois?.();
  });
}
aoEnviar($("#form-login"), () => (modoCadastro ? "Criando…" : "Entrando…"), async () => {
  const email = $("#login-email").value.trim(), senha = $("#login-senha").value;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Digite um e-mail válido.");
  if (senha.length < 6) throw new Error("A senha precisa ter pelo menos 6 caracteres.");
  if (modoCadastro && senha !== $("#login-senha2").value) throw new Error("As duas senhas não são iguais.");
  const cadastro = modoCadastro;
  const entrou = await (cadastro ? conta.criar(email, senha) : conta.entrar(email, senha));
  $("#login-senha").value = $("#login-senha2").value = "";
  if (!entrou) return () => (pedirCodigo(email, cadastro ? senha : ""), cadastro || reenviar()); // só quem acabou de criar já tem um código a caminho
});
/** Só acontece com o "Confirm email" ligado no Supabase; desligado, a conta entra direto. */
function pedirCodigo(email, senha) {
  confirmando = { email, senha };
  $("#form-login").hidden = true;
  $("#form-codigo").hidden = false;
  $("#login-titulo").textContent = "Confirme o e-mail";
  $("#codigo-dica").textContent = `Digite o código que mandamos para ${email}. Se não achar, olhe no spam.`;
  $("#login-codigo").value = "";
  avisar("");
  $("#login-codigo").focus();
}
async function reenviar() {
  const botao = $("#codigo-reenviar");
  botao.disabled = true;
  setTimeout(() => (botao.disabled = false), 60000); // o servidor só manda um por minuto
  try {
    await conta.reenviarCodigo(confirmando.email);
    avisar("Mandamos um código novo. Vale só o último.");
  } catch (err) {
    avisar(err.message, true);
  }
}
$("#codigo-reenviar").addEventListener("click", reenviar);
$("#codigo-outro").addEventListener("click", () => (definirModo(true), $("#login-email").focus()));
aoEnviar($("#form-codigo"), () => "Conferindo…", async () => {
  const codigo = $("#login-codigo").value.replace(/\D/g, "");
  if (codigo.length < 6) throw new Error("Digite o código inteiro, só os números.");
  await conta.confirmarCodigo(confirmando.email, codigo, confirmando.senha);
  confirmando = null;
});
aoEnviar($("#form-nick"), () => "Criando seu perfil…", async () => {
  const nick = $("#login-nick").value.trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(nick)) throw new Error("Use de 3 a 16 letras, números ou _.");
  await conta.escolherNick(nick);
});
for (const b of ["#botao-sair", "#nick-sair"]) $(b).addEventListener("click", () => conta.sair());

// ---------------------------------------------------------------- novidades (GitHub Releases, público)
let notas = null;
async function buscarNotas() {
  if (notas) return notas;
  const r = await fetch(`https://api.github.com/repos/${REPO_RELEASES}/releases?per_page=8`, { headers: { Accept: "application/vnd.github+json" } });
  if (!r.ok) throw new Error("GitHub " + r.status);
  notas = (await r.json()).filter((x) => !x.draft).map((x) => ({ titulo: x.name || x.tag_name, data: x.published_at, corpo: (x.body || "").trim() }));
  return notas;
}
const dataBR = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" }) : "");
async function carregarNotas() {
  const lista = $("#lista-notas");
  try {
    const n = await buscarNotas();
    lista.replaceChildren(...n.map((x) => {
      const a = document.createElement("article");
      const h = document.createElement("h3");
      h.textContent = x.titulo;
      const d = document.createElement("p");
      d.className = "data";
      d.textContent = dataBR(x.data);
      const c = document.createElement("p");
      c.className = "corpo";
      c.textContent = x.corpo || "Sem notas para esta versão.";
      a.append(h, d, c);
      return a;
    }));
    if (!n.length) lista.innerHTML = '<p class="suave">Nenhuma versão publicada ainda.</p>';
  } catch {
    lista.innerHTML = '<p class="suave">Não deu para carregar as notas agora. Confira a internet.</p>';
  }
}
buscarNotas().then((n) => {
  if (!n.length) return;
  $("#novidade-titulo").textContent = n[0].titulo;
  $("#novidade-texto").textContent = n[0].corpo || dataBR(n[0].data);
  $("#novidade").hidden = false;
}).catch(() => {});

// ---------------------------------------------------------------- jogo: estado vindo do C#
const jogar = $("#jogar");
let jogoPronto = false; // o C# diz: instalado, atualizado e fechado
/** Jogo pronto e conta pronta: joga. Jogo pronto sem conta: o mesmo botão leva para a entrada. */
function atualizarJogar() {
  const comConta = conta.fase === "pronta";
  jogar.disabled = !jogoPronto || conta.fase === "conferindo";
  $("#jogar-texto").textContent = comConta || conta.fase === "conferindo" ? "Jogar" : "Entrar";
}
async function abrirJogo() {
  if (jogar.disabled) return;
  if (conta.fase !== "pronta") return mostrar("login");
  jogar.disabled = true;
  const entrega = await conta.entregarAoJogo();
  if (entrega) enviar("jogar", entrega);
  else atualizarJogar(); // a sessão acabou: a tela de entrar já abriu
}
aoReceber((m) => {
  if (m.t === "estado") {
    $("#versao").textContent = m.versaoInstalada ? "Versão " + m.versaoInstalada : "Não instalado";
    $("#ponto").dataset.estado = m.fase || "verificando";
    $("#estado-texto").textContent = m.texto || "";
    const baixando = m.fase === "baixando" && m.progresso?.total > 0;
    $("#barra").hidden = !baixando;
    if (baixando) $("#barra-cheia").style.width = Math.min(100, (m.progresso.feito / m.progresso.total) * 100).toFixed(1) + "%";
    $("#detalhe").textContent = m.detalhe || "";
    jogoPronto = !!m.podeJogar;
    atualizarJogar();
    for (const b of document.querySelectorAll('[data-acao="reparar"], [data-acao="verificar"]')) b.disabled = m.fase === "baixando" || m.fase === "verificando";
  } else if (m.t === "config") {
    $("#cfg-pasta").textContent = m.pasta || "—";
    $("#cfg-fechar").checked = !!m.fecharAoJogar;
    $("#cfg-animar").checked = m.animar !== false;
    cena.animar = m.animar !== false;
    $("#cfg-versoes").textContent = "Launcher " + (m.versaoLauncher || "—");
  } else if (m.t === "sessao") {
    conta.receber(m);
  } else if (m.t === "jogarDireto") {
    const vez = setInterval(() => conta.fase !== "conferindo" && (clearInterval(vez), abrirJogo()), 100);
  } else if (m.t === "aviso") {
    $("#estado-texto").textContent = m.texto;
  }
});
jogar.addEventListener("click", abrirJogo);
for (const b of document.querySelectorAll("[data-acao]")) b.addEventListener("click", () => enviar(b.dataset.acao));
const salvarConfig = () => enviar("config", { fecharAoJogar: $("#cfg-fechar").checked, animar: $("#cfg-animar").checked });
$("#cfg-fechar").addEventListener("change", salvarConfig);
$("#cfg-animar").addEventListener("change", () => { cena.animar = $("#cfg-animar").checked; salvarConfig(); });

enviar("pronto");
window.__launcher = { cena, conta, mostrar };
