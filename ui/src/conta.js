// Conta no launcher: o mesmo login do jogo (Supabase, e-mail e senha) e só leitura do perfil.
// O launcher não grava nada na conta: ele lê o nickname, o Bird ID, a ave escolhida e a skin equipada.
import { createClient } from "@supabase/supabase-js";
import { BASE_DA_SKIN } from "./jogo/skins.js";

// Chave publicável (pública por definição; as regras de acesso ficam no banco). Nunca a service_role.
const SUPABASE_URL = "https://jdksltwgedhyywzqpvmi.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_GPcgrJVQbK5eb-ffZnZjTA_xDQGkevk";

const ERROS = {
  invalid_credentials: "E-mail ou senha errados.",
  email_not_confirmed: "Confirme seu e-mail antes de entrar.",
  over_request_rate_limit: "Muitas tentativas. Espere um pouco.",
};

export function criarConta({ aoMudar }) {
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "birdisle-launcher-sessao", flowType: "pkce" },
  });
  let perfil = null;
  let chaveVista = "";

  async function carregarPerfil() {
    const { data: s } = await sb.auth.getSession();
    if (!s.session) {
      perfil = null;
      aoMudar(null);
      return;
    }
    const { data, error } = await sb.rpc("meu_perfil");
    if (error || !data) {
      perfil = { nick: s.session.user.email?.split("@")[0] || "Jogador", birdId: "", variacao: "T1_Calopsita", efeitos: null };
    } else {
      const p = data.perfil || {};
      const equipada = (data.skins || []).find((k) => String(k.instancia_id) === String(p.skin_equipada));
      const variacao = (equipada && BASE_DA_SKIN[equipada.ave_base]) || data.estado?.progresso?.escolha?.variacao || "T1_Calopsita";
      perfil = { nick: p.nickname || "Jogador", birdId: p.bird_id || "", variacao, efeitos: equipada?.efeitos || null };
    }
    const chave = JSON.stringify(perfil);
    if (chave !== chaveVista) {
      chaveVista = chave;
      aoMudar(perfil);
    }
  }

  sb.auth.onAuthStateChange((evento) => {
    if (evento === "SIGNED_IN" || evento === "SIGNED_OUT" || evento === "INITIAL_SESSION") setTimeout(carregarPerfil, 0);
  });

  // a personalização muda dentro do jogo: confere de novo a cada 30 s e quando a janela volta ao foco
  setInterval(() => perfil && carregarPerfil(), 30000);
  addEventListener("focus", () => perfil && carregarPerfil());

  return {
    get perfil() { return perfil; },
    async entrar(email, senha) {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: senha });
      if (error) throw new Error(ERROS[error.code] || "Não deu para entrar. Confira a internet e tente de novo.");
      await carregarPerfil();
    },
    async sair() {
      await sb.auth.signOut();
      perfil = null;
      chaveVista = "";
      aoMudar(null);
    },
    atualizar: carregarPerfil,
  };
}
