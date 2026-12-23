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
  if (nome === "login") (conta.perfil ? $("#botao-sair") : $("#login-email")).focus();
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
const conta = criarConta({
  aoMudar(perfil) {
    const botao = $("#botao-conta");
    botao.classList.toggle("logado", !!perfil);
    $("#avatar").hidden = !perfil;
    $("#nome-conta").textContent = perfil ? perfil.nick : "Entrar";
    $("#form-login").hidden = !!perfil;
    $("#conta-logada").hidden = !perfil;
    $("#login-titulo").textContent = perfil ? "Sua conta" : "Entrar";
    if (perfil) {
      $("#conta-nick").textContent = perfil.nick;
      $("#conta-bid").textContent = perfil.birdId ? "Bird ID " + perfil.birdId : "";
      cena.trocarAve(perfil.variacao, perfil.efeitos);
      cena.usarAvatar($("#avatar"));
      if (vista === "login") mostrar("inicio");
    } else cena.trocarAve("T1_Calopsita");
  },
});
$("#botao-conta").addEventListener("click", () => mostrar(vista === "login" ? "inicio" : "login"));
$("#form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const botao = e.target.querySelector("button[type=submit]");
  const erro = $("#login-erro");
  erro.hidden = true;
  botao.disabled = true;
  botao.textContent = "Entrando…";
  try {
    await conta.entrar($("#login-email").value, $("#login-senha").value);
    $("#login-senha").value = "";
  } catch (err) {
    erro.textContent = err.message;
    erro.hidden = false;
  }
  botao.disabled = false;
  botao.textContent = "Entrar";
});
$("#botao-sair").addEventListener("click", () => conta.sair());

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
aoReceber((m) => {
  if (m.t === "estado") {
    $("#versao").textContent = m.versaoInstalada ? "Versão " + m.versaoInstalada : "Não instalado";
    $("#ponto").dataset.estado = m.fase || "verificando";
    $("#estado-texto").textContent = m.texto || "";
    const baixando = m.fase === "baixando" && m.progresso?.total > 0;
    $("#barra").hidden = !baixando;
    if (baixando) $("#barra-cheia").style.width = Math.min(100, (m.progresso.feito / m.progresso.total) * 100).toFixed(1) + "%";
    $("#detalhe").textContent = m.detalhe || "";
    jogar.disabled = !m.podeJogar;
    for (const b of document.querySelectorAll('[data-acao="reparar"], [data-acao="verificar"]')) b.disabled = m.fase === "baixando" || m.fase === "verificando";
  } else if (m.t === "config") {
    $("#cfg-pasta").textContent = m.pasta || "—";
    $("#cfg-fechar").checked = !!m.fecharAoJogar;
    $("#cfg-animar").checked = m.animar !== false;
    cena.animar = m.animar !== false;
    $("#cfg-versoes").textContent = "Launcher " + (m.versaoLauncher || "—");
  } else if (m.t === "aviso") {
    $("#estado-texto").textContent = m.texto;
  }
});
jogar.addEventListener("click", () => {
  if (jogar.disabled) return;
  jogar.disabled = true;
  enviar("jogar");
});
for (const b of document.querySelectorAll("[data-acao]")) b.addEventListener("click", () => enviar(b.dataset.acao));
const salvarConfig = () => enviar("config", { fecharAoJogar: $("#cfg-fechar").checked, animar: $("#cfg-animar").checked });
$("#cfg-fechar").addEventListener("change", salvarConfig);
$("#cfg-animar").addEventListener("change", () => { cena.animar = $("#cfg-animar").checked; salvarConfig(); });

enviar("pronto");
window.__launcher = { cena, conta, mostrar };
