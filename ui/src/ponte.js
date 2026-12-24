// Ponte com o launcher em C# (WebView2): mensagens JSON nos dois sentidos.
// Fora do WebView2 (abrindo o index.html num navegador para desenvolver) vira um simulador.
const wv = window.chrome?.webview;
const ouvintes = new Set();

export const dentroDoLauncher = !!wv;

export function enviar(t, dados = {}) {
  const msg = { t, ...dados };
  if (wv) wv.postMessage(msg);
  else simular(msg);
}

export function aoReceber(fn) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

function entregar(msg) {
  for (const fn of ouvintes) fn(msg);
}

if (wv) wv.addEventListener("message", (e) => entregar(e.data));

// ---------------------------------------------------------------- simulador (só fora do launcher)
function simular(msg) {
  if (msg.t === "pronto") {
    setTimeout(() => entregar({ t: "config", pasta: "D:\\BirdIsle\\Jogo", fecharAoJogar: false, animar: true, versaoLauncher: "dev" }), 50);
    setTimeout(() => entregar({ t: "sessao", jogoAberto: false, quem: null, sessao: null }), 60);
    setTimeout(() => entregar({ t: "estado", fase: "verificando", texto: "Procurando atualizações…", versaoInstalada: "1.1.0", podeJogar: false }), 80);
    let feito = 0;
    const total = 50 * 1048576;
    const tick = setInterval(() => {
      feito = Math.min(total, feito + total / 25);
      entregar({ t: "estado", fase: "baixando", texto: "Baixando a versão 1.2.0", versaoInstalada: "1.1.0", progresso: { feito, total }, detalhe: `${(feito / 1048576).toFixed(1)} de 50,0 MB`, podeJogar: false });
      if (feito >= total) {
        clearInterval(tick);
        entregar({ t: "estado", fase: "ok", texto: "Jogo atualizado", versaoInstalada: "1.2.0", podeJogar: true });
      }
    }, 120);
  }
}
