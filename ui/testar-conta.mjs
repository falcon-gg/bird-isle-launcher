// Entrada com conta no launcher: Chromium com o C# e o servidor de contas de mentira (nada vai para o Supabase).
//   npm run build && node testar-conta.mjs [pasta dos prints]      (precisa do playwright; CHROMIUM=caminho opcional)
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { join, extname } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const prints = process.argv[2];
if (prints) mkdirSync(prints, { recursive: true });
let falhas = 0;
const conferir = (cond, nome, visto) => { console.log(cond ? "  ok  " : "  FALHOU", nome, cond ? "" : JSON.stringify(visto)); if (!cond) falhas++; };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".ttf": "font/ttf" };

const usuarios = new Map(), validos = new Map();
let n = 0, fora = false, comCodigo = false, reenvios = 0;
function sessao(email, dura = 3600) {
  const exp = Math.floor(Date.now() / 1000) + dura, r = "r" + ++n;
  validos.set(r, email);
  const user = { id: "u-" + email, aud: "authenticated", role: "authenticated", email, identities: [{}], app_metadata: {}, user_metadata: {}, created_at: "2026-12-24T00:00:00Z" };
  return { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, email, exp })}.${b64("x")}`, refresh_token: r, token_type: "bearer", expires_in: dura, expires_at: exp, user };
}
const navegador = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const ctx = await navegador.newContext({ viewport: { width: 1100, height: 620 } });
await ctx.route("https://launcher.birdisle/**", (rota) => {
  const f = new URL(rota.request().url()).pathname;
  try { rota.fulfill({ body: readFileSync(join("public", f)), contentType: TIPOS[extname(f)] || "application/octet-stream" }); } catch { rota.fulfill({ status: 404 }); }
});
await ctx.route("https://api.github.com/**", (rota) => rota.fulfill({ json: [], headers: { "access-control-allow-origin": "*" } }));
await ctx.route("https://*.supabase.co/**", (rota) => {
  if (fora) return rota.abort("internetdisconnected");
  const pedido = rota.request(), u = new URL(pedido.url());
  const resp = (status, json) => rota.fulfill({ status, json, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
  if (pedido.method() === "OPTIONS") return resp(200, {});
  const corpo = pedido.postDataJSON() ?? {}, erro = (code, message) => resp(400, { code, message, msg: message });
  let dono = null;
  try { dono = JSON.parse(Buffer.from(pedido.headers().authorization.split(".")[1], "base64url")).email; } catch {}
  if (u.pathname.endsWith("/signup")) {
    if (usuarios.has(corpo.email)) return erro("user_already_exists", "User already registered");
    usuarios.set(corpo.email, { senha: corpo.password, nick: null, falta: comCodigo });
    return resp(200, comCodigo ? sessao(corpo.email).user : sessao(corpo.email));
  }
  if (u.pathname.endsWith("/resend")) return reenvios++, resp(200, {});
  if (u.pathname.endsWith("/verify")) {
    const conta = usuarios.get(corpo.email);
    if (!conta?.falta || corpo.token !== "123456" || corpo.type !== "email") return resp(403, { code: "otp_expired", message: "Token has expired or is invalid" });
    conta.falta = false;
    return resp(200, sessao(corpo.email));
  }
  if (u.pathname.endsWith("/token")) {
    if (u.searchParams.get("grant_type") === "password" && usuarios.get(corpo.email)?.falta) return erro("email_not_confirmed", "Email not confirmed");
    if (u.searchParams.get("grant_type") === "password") return usuarios.get(corpo.email)?.senha === corpo.password ? resp(200, sessao(corpo.email)) : erro("invalid_credentials", "Invalid login credentials");
    const email = validos.get(corpo.refresh_token);
    return validos.delete(corpo.refresh_token) ? resp(200, sessao(email)) : erro("refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
  }
  if (u.pathname.endsWith("/user")) return resp(200, sessao(dono).user);
  if (u.pathname.endsWith("/criar_perfil")) return corpo.p_nick === "Ocupado" ? erro("P0001", "NICK_EM_USO") : ((usuarios.get(dono).nick = corpo.p_nick), resp(200, {}));
  if (u.pathname.endsWith("/meu_perfil")) return resp(200, usuarios.get(dono)?.nick ? { perfil: { nickname: usuarios.get(dono).nick, bird_id: "BIRD-7" }, skins: [], estado: {} } : null);
  return resp(200, {});
});
// o C#: guarda o que a página manda e responde ao "pronto"
await ctx.addInitScript(() => {
  let ouvir = null;
  window.enviadas = [];
  window.doCs = (m) => ouvir({ data: m });
  window.chrome = window.chrome || {};
  Object.defineProperty(window.chrome, "webview", { value: {
    addEventListener: (_t, fn) => (ouvir = fn),
    postMessage(m) {
      window.enviadas.push(m);
      if (m.t !== "pronto") return;
      setTimeout(() => {
        window.doCs({ t: "config", pasta: "X", animar: false, versaoLauncher: "teste" });
        window.doCs({ t: "sessao", jogoAberto: false, quem: null, sessao: null, ...JSON.parse(localStorage.getItem("teste-arquivo") || "{}") });
        window.doCs({ t: "estado", fase: "ok", texto: "Jogo atualizado", versaoInstalada: "1.31.0", podeJogar: true });
      }, 30);
    },
  } });
});
const p = await ctx.newPage(), erros = [];
p.on("pageerror", (e) => erros.push(e.message));
const vista = () => p.evaluate(() => ({ vista: document.querySelector(".vista.ativa").id, fase: window.__launcher.conta.fase, botao: document.querySelector("#jogar-texto").textContent, parado: document.querySelector("#jogar").disabled, aviso: document.querySelector("#login-aviso").textContent, titulo: document.querySelector("#login-titulo").textContent }));
const fase = (f) => p.waitForFunction((x) => window.__launcher?.conta.fase === x, f, { timeout: 15000 });
const aviso = (re) => p.waitForFunction((x) => new RegExp(x).test(document.querySelector("#login-aviso").textContent), re, { timeout: 15000 });
const foto = (nome) => prints && p.screenshot({ path: `${prints}/${nome}.png` });
const jogou = async () => { await p.click("#jogar"); await p.waitForFunction(() => window.enviadas.some((m) => m.t === "jogar"), null, { timeout: 15000 }); return p.evaluate(() => window.enviadas.splice(0).find((m) => m.t === "jogar")); };
const fechou = (m) => p.evaluate((x) => { window.doCs({ t: "sessao", jogoAberto: false, ...x }); window.doCs({ t: "estado", fase: "ok", podeJogar: true }); }, m);
const abrir = () => p.goto("https://launcher.birdisle/index.html");

try {
  await abrir();
  await fase("sem-conta");
  let v = await vista();
  conferir(v.vista === "vista-login" && v.titulo === "Criar conta" && v.botao === "Entrar", "primeira vez: a tela de criar conta abre sozinha", v);
  await p.waitForTimeout(1500);
  await foto("launcher-criar-conta");
  await p.click("#login-voltar");
  await p.click("#jogar");
  v = await vista();
  conferir(v.vista === "vista-login" && !(await p.evaluate(() => window.enviadas.some((m) => m.t === "jogar"))), "sem conta, o botão leva para a entrada e o jogo não abre", v);
  await p.fill("#login-email", "novo@exemplo.com");
  await p.fill("#login-senha", "abcdef");
  await p.fill("#login-senha2", "abcdeX");
  await p.click("#form-login button[type=submit]");
  await aviso("não são iguais");
  await p.fill("#login-senha2", "abcdef");
  await p.click("#form-login button[type=submit]");
  await fase("falta-nick");
  await p.fill("#login-nick", "Ocupado");
  await p.click("#form-nick button[type=submit]");
  await aviso("já é de outro");
  await foto("launcher-nickname");
  await p.fill("#login-nick", "Amigo");
  await p.click("#form-nick button[type=submit]");
  await fase("pronta");
  v = await vista();
  conferir(v.vista === "vista-inicio" && v.botao === "Jogar" && !v.parado, "conta criada: pronto para jogar", v);
  await p.waitForTimeout(800);
  await foto("launcher-pronto");
  const guardada = () => p.evaluate(() => JSON.parse(localStorage.getItem("birdisle-launcher-sessao"))?.refresh_token);
  let m = await jogou();
  conferir(m.sessao?.refresh_token === (await guardada()), "jogar: o jogo recebe a sessão", m);

  // com o jogo aberto o launcher não pode renovar, nem com a sessão vencida
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem("birdisle-launcher-sessao")); s.expires_at = 1; localStorage.setItem("birdisle-launcher-sessao", JSON.stringify(s)); window.dispatchEvent(new Event("focus")); });
  await p.waitForTimeout(500);
  conferir(validos.has(m.sessao.refresh_token), "com o jogo aberto, o launcher não mexe na sessão");
  validos.delete(m.sessao.refresh_token); // o jogo renovou
  const nova = sessao("novo@exemplo.com");
  await fechou({ quem: "jogo", sessao: { access_token: nova.access_token, refresh_token: nova.refresh_token } });
  await p.waitForFunction(() => window.enviadas.some((x) => x.t === "sessaoLida"), null, { timeout: 15000 });
  conferir((await vista()).fase === "pronta" && (await guardada()) === nova.refresh_token, "jogo fechou: o launcher ficou com a sessão nova e segue conectado");

  // sem internet
  fora = true;
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem("birdisle-launcher-sessao")); s.expires_at = 1; localStorage.setItem("birdisle-launcher-sessao", JSON.stringify(s)); });
  await abrir();
  await p.waitForFunction(() => window.__launcher?.conta.fase !== "conferindo", null, { timeout: 45000 });
  v = await vista();
  conferir(v.fase === "pronta" && v.botao === "Jogar", "sem internet: quem já tinha entrado não vê a tela de criar conta", v);
  fora = false;
  await abrir();
  await fase("pronta");
  await jogou();
  await fechou({ quem: "jogo", sessao: null });
  await fase("sem-conta");
  v = await vista();
  conferir(v.vista === "vista-login" && v.titulo === "Entrar", "saiu da conta no jogo: o launcher pede para entrar", v);
  await p.fill("#login-email", "novo@exemplo.com");
  await p.fill("#login-senha", "errada1");
  await p.click("#form-login button[type=submit]");
  await aviso("errados");
  await p.fill("#login-senha", "abcdef");
  await p.click("#form-login button[type=submit]");
  await fase("pronta");
  conferir(true, "entrou com a conta que já existia");

  // com o código por e-mail ligado no Supabase
  comCodigo = true;
  await p.click("#botao-conta");
  await p.click("#botao-sair");
  await fase("sem-conta");
  await p.click("#login-alternar");
  await p.fill("#login-email", "codigo@exemplo.com");
  await p.fill("#login-senha", "abcdef");
  await p.fill("#login-senha2", "abcdef");
  await p.click("#form-login button[type=submit]");
  await p.waitForSelector("#login-codigo", { state: "visible" });
  conferir(/codigo@exemplo\.com/.test(await p.textContent("#codigo-dica")) && !reenvios, "código ligado: pede o código que foi para o e-mail");
  await p.waitForTimeout(500);
  await foto("launcher-codigo");
  await p.fill("#login-codigo", "999999");
  await p.click("#form-codigo button[type=submit]");
  await aviso("não vale");
  await p.click("#codigo-outro");
  conferir(await p.isVisible("#login-email"), "usar outro e-mail: volta para criar conta");
  await p.click("#login-alternar");
  await p.fill("#login-email", "codigo@exemplo.com");
  await p.fill("#login-senha", "abcdef");
  await p.click("#form-login button[type=submit]");
  await aviso("código novo");
  conferir(reenvios === 1, "entrar sem ter confirmado: manda outro código e pede ele");
  await p.fill("#login-codigo", "123 456");
  await p.click("#form-codigo button[type=submit]");
  await fase("falta-nick");
  await p.fill("#login-nick", "Amigo");
  await p.click("#form-nick button[type=submit]");
  await fase("pronta");
  conferir(true, "código certo: entra direto, escolhe o nickname e pode jogar");

  // launcher aberto com o jogo rodando
  await p.evaluate(() => localStorage.setItem("teste-arquivo", '{"jogoAberto":true}'));
  await abrir();
  await fase("pronta");
  conferir((await p.textContent("#nome-conta")) === "Amigo", "launcher aberto com o jogo rodando: mostra a conta e espera");
  conferir(!erros.length, "sem erros na página", erros);
} catch (e) {
  conferir(false, "parou: " + e.stack.slice(0, 500), await vista().catch(() => null));
} finally {
  await navegador.close();
}
console.log(falhas ? `${falhas} falha(s)` : "Tudo certo");
process.exit(falhas ? 1 : 0);
