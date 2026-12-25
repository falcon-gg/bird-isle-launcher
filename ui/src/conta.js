// Conta no launcher: é aqui que se entra ou se cria a conta (Supabase, e-mail e senha) e se escolhe o nickname.
// O jogo abre já conectado, com a sessão que o launcher entrega.
//
// Uma sessão só pode ser renovada por um lado de cada vez (o servidor troca o código a cada renovação).
// Enquanto o jogo está aberto quem renova é ele: o launcher fica quieto (emJogo) e, quando o jogo fecha,
// adota a sessão que ele deixou. Por isso o autoRefreshToken é desligado e a conferência de 30 s faz o papel dele.
import { createClient } from "@supabase/supabase-js";
import { BASE_DA_SKIN } from "./jogo/skins.js";

// Chave publicável (pública por definição; as regras de acesso ficam no banco). Nunca a service_role.
const SUPABASE_URL = "https://jdksltwgedhyywzqpvmi.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_GPcgrJVQbK5eb-ffZnZjTA_xDQGkevk";
const CHAVE_SESSAO = "birdisle-launcher-sessao";
const CHAVE_PERFIL = "birdisle-launcher-perfil"; // último perfil visto: aparece sem internet e com o jogo aberto
const CHAVE_JA_ENTROU = "birdisle-launcher-ja-entrou";

const ERROS = [
  ["Invalid login credentials", "E-mail ou senha errados."],
  ["expired or is invalid", "Esse código não vale. Confira os números ou peça outro."],
  ["For security purposes", "Acabamos de mandar um código. Espere um minuto para pedir outro."],
  ["already registered", "Esse e-mail já tem conta. Use Entrar."],
  ["not authorized", "O servidor não conseguiu mandar o e-mail com o código. Avise quem te convidou."],
  ["sending confirmation email", "O servidor não conseguiu mandar o e-mail com o código. Avise quem te convidou."],
  ["rate limit", "Muitas tentativas. Espere um pouco e tente de novo."],
  ["Password should be", "A senha precisa ter pelo menos 6 caracteres."],
  ["validate email", "Esse e-mail não parece válido."],
  ["invalid format", "Esse e-mail não parece válido."],
  ["NICK_TAMANHO", "O nickname precisa ter de 3 a 16 caracteres."],
  ["NICK_CARACTERES", "Use só letras, números e _ no nickname."],
  ["NICK_RESERVADO", "Esse nickname não pode ser usado."],
  ["NICK_EM_USO", "Esse nickname já é de outro jogador."],
];
const semRede = (e) => e?.name === "AuthRetryableFetchError" || /Failed to fetch|NetworkError|fetch failed/i.test(String(e?.message || e || ""));
function emPortugues(e) {
  const msg = String(e?.message || e || "");
  for (const [codigo, texto] of ERROS) if (msg.includes(codigo)) return new Error(texto);
  return new Error(semRede(e) ? "Sem conexão com o servidor. Confira a internet." : "Algo deu errado no servidor. Tente de novo.");
}
function lerGuardado(chave) {
  try { return JSON.parse(localStorage.getItem(chave)); } catch { return null; }
}

/**
 * aoMudar({ fase, perfil }): fase é "conferindo", "sem-conta", "falta-nick" ou "pronta" (só nesta dá para jogar).
 * aoAdotar(): a sessão que o jogo deixou já foi aproveitada (o C# pode apagar o arquivo).
 */
export function criarConta({ aoMudar, aoAdotar }) {
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storageKey: CHAVE_SESSAO, flowType: "pkce" },
  });
  let fase = "conferindo";
  let perfil = null;
  let vista = "";
  let emJogo = false;
  let deixada = null; // sessão que o jogo deixou e ainda não deu para adotar (sem internet)
  let conferindo = null;

  function mudar(novaFase, novoPerfil) {
    fase = novaFase;
    perfil = novoPerfil;
    if (perfil) localStorage.setItem(CHAVE_PERFIL, JSON.stringify(perfil));
    const chave = JSON.stringify([fase, perfil]);
    if (chave === vista) return;
    vista = chave;
    aoMudar({ fase, perfil });
  }
  const semConta = () => (localStorage.removeItem(CHAVE_PERFIL), mudar("sem-conta", null));
  /** Sem resposta do servidor: quem já tinha entrado continua podendo abrir o jogo. */
  const comOGuardado = () => mudar("pronta", lerGuardado(CHAVE_PERFIL) || { nick: "Jogador", birdId: "", variacao: "T1_Calopsita", efeitos: null });

  async function adotar() {
    const s = deixada;
    const { data, error } = await sb.auth.setSession(s);
    if (error && semRede(error)) return false;
    if (deixada === s) deixada = null;
    if (!data.session) await sb.auth.signOut({ scope: "local" });
    aoAdotar();
    return true;
  }

  async function carregar() {
    if (emJogo) return;
    if (deixada && !(await adotar())) return comOGuardado();
    const { data: s, error: erroSessao } = await sb.auth.getSession();
    if (emJogo) return;
    if (!s.session) return erroSessao && semRede(erroSessao) ? comOGuardado() : semConta();
    const { data, error } = await sb.rpc("meu_perfil");
    if (emJogo) return;
    if (error) return comOGuardado();
    if (!data) return mudar("falta-nick", null);
    const p = data.perfil || {};
    const equipada = (data.skins || []).find((k) => String(k.instancia_id) === String(p.skin_equipada));
    const variacao = (equipada && BASE_DA_SKIN[equipada.ave_base]) || data.estado?.progresso?.escolha?.variacao || "T1_Calopsita";
    localStorage.setItem(CHAVE_JA_ENTROU, "1");
    mudar("pronta", { nick: p.nickname || "Jogador", birdId: p.bird_id || "", variacao, efeitos: equipada?.efeitos || null });
  }
  /** Uma conferência de cada vez; quem chama no meio espera a que vem depois. */
  function conferir() {
    const vez = (conferindo || Promise.resolve()).then(carregar).catch((e) => (console.warn("conta", e), emJogo || fase !== "conferindo" || (lerGuardado(CHAVE_SESSAO) ? comOGuardado() : semConta())));
    conferindo = vez;
    return vez;
  }

  // a personalização muda dentro do jogo e a sessão precisa ser renovada: confere a cada 30 s e quando a janela volta
  setInterval(() => fase === "pronta" && conferir(), 30000);
  addEventListener("focus", () => fase === "pronta" && conferir());

  return {
    get perfil() { return perfil; },
    get fase() { return fase; },
    /** Neste computador alguém já entrou? Se não, a tela começa em "Criar conta". */
    get jaEntrou() { return !!localStorage.getItem(CHAVE_JA_ENTROU) || !!localStorage.getItem(CHAVE_SESSAO); },
    /**
     * O que o C# sabe da sessão, ao abrir o launcher e quando o jogo fecha.
     * m: { jogoAberto, quem, sessao }. quem "jogo": foi o jogo que escreveu; sessao null: a pessoa saiu da conta nele.
     */
    async receber(m) {
      if (m.jogoAberto) {
        emJogo = true;
        return comOGuardado();
      }
      emJogo = false;
      if (m.quem === "jogo" && m.sessao) deixada = m.sessao;
      else if (m.quem === "jogo") {
        await sb.auth.signOut({ scope: "local" });
        aoAdotar();
      } else if (m.quem) aoAdotar(); // o jogo não renovou nada (versão antiga): vale a sessão daqui
      await conferir();
    },
    /**
     * Sessão para o jogo. Daqui até ele fechar, quem renova é ele.
     * null com o jogo podendo abrir: a sessão mais nova ainda é a do arquivo que ele mesmo deixou.
     */
    async entregarAoJogo() {
      await conferir();
      if (fase !== "pronta") return false;
      emJogo = true;
      if (deixada) return { sessao: null };
      const s = lerGuardado(CHAVE_SESSAO);
      return { sessao: s?.refresh_token ? { access_token: s.access_token, refresh_token: s.refresh_token } : null };
    },
    /** Devolve true se entrou, ou false se a conta existe mas falta digitar o código do e-mail. */
    async entrar(email, senha) {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: senha });
      if (error?.code === "email_not_confirmed" || /Email not confirmed/.test(error?.message)) return false;
      if (error) throw emPortugues(error);
      await conferir();
      return true;
    },
    /**
     * Confirma o e-mail com o código e já entra. A senha é a do cadastro que acabou de ser feito: num segundo cadastro
     * com o mesmo e-mail, o Supabase guarda a do primeiro, e sem isto a senha nova não serviria depois.
     */
    async confirmarCodigo(email, codigo, senha) {
      const { error } = await sb.auth.verifyOtp({ email, token: codigo, type: "email" });
      if (error) throw emPortugues(error);
      if (senha) {
        const { error: e } = await sb.auth.updateUser({ password: senha });
        if (e && e.code !== "same_password") console.warn("senha do cadastro", e);
      }
      await conferir();
    },
    async reenviarCodigo(email) {
      const { error } = await sb.auth.resend({ type: "signup", email });
      if (error) throw emPortugues(error);
    },
    /** Devolve true se entrou direto, ou false se falta digitar o código do e-mail. */
    async criar(email, senha) {
      const { data, error } = await sb.auth.signUp({ email: email.trim(), password: senha });
      if (error) throw emPortugues(error);
      // e-mail já cadastrado: o Supabase devolve um usuário sem identidades
      if (data.user?.identities?.length === 0) throw emPortugues("already registered");
      if (!data.session) return false;
      await conferir();
      return true;
    },
    async escolherNick(nick) {
      const { error } = await sb.rpc("criar_perfil", { p_nick: nick });
      if (error) throw emPortugues(error);
      await conferir();
    },
    async sair() {
      deixada = null;
      await sb.auth.signOut();
      semConta();
    },
  };
}
