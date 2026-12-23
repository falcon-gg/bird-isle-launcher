// Catálogo de espécies e variações do Bird Isle.
// Cada variação é um modelo em web/assets/models/birds/<id>.glb (os modelos originais da coleção).
// Para adicionar uma espécie: inclua um objeto aqui e salve os GLB com o mesmo id.
// Os nomes das variações seguem Previews/Bird_Isle_17_Aves.png.

export const ESPECIES = [
  {
    id: "calopsita",
    nome: "Calopsita",
    variacoes: [
      { id: "T1_Calopsita", nome: "Clássica" },
      { id: "T6_Perola", nome: "Pérola" },
      { id: "T4_CaraBranca", nome: "Cara-branca" },
      { id: "T3_Lutino", nome: "Lutino" },
    ],
  },
  {
    id: "canario",
    nome: "Canário",
    variacoes: [
      { id: "Canary", nome: "Amarelo intenso" },
      { id: "C2_Branco", nome: "Branco" },
      { id: "C3_FatorVermelho", nome: "Fator vermelho" },
    ],
  },
  {
    id: "aguia",
    nome: "Águia",
    variacoes: [{ id: "Eagle", nome: "Águia" }],
  },
  {
    id: "coruja",
    nome: "Coruja",
    variacoes: [
      { id: "Owl", nome: "Original" },
      { id: "OwlNeve", nome: "Neve" },
      { id: "OwlMeiaNoite", nome: "Meia-noite" },
    ],
  },
  {
    id: "beija-flor",
    nome: "Beija-flor",
    variacoes: [
      { id: "BR1_Violeta", nome: "Violeta e azul" },
      { id: "BR2_Rubi", nome: "Rubi e ouro" },
      { id: "BR3_Magenta", nome: "Verde e magenta" },
    ],
  },
  {
    id: "arara",
    nome: "Arara",
    variacoes: [
      { id: "ParrotOriginal", nome: "Original" },
      { id: "ParrotCeleste", nome: "Celeste" },
      { id: "R1_Vermelha", nome: "Vermelha" },
    ],
  },
  {
    id: "papagaio",
    nome: "Papagaio",
    variacoes: [
      { id: "Papagaio", nome: "Papagaio-verdadeiro" },
      // chapéu Tricorne já vem no GLB, preso ao osso Head (ver ACESSORIOS_NATIVOS em skins.js)
      { id: "PapagaioPirata", nome: "Pirata" },
    ],
  },
];

export const urlAve = (id) => `assets/birds/${id}.glb`; // launcher: cópia dos modelos em public/assets/birds

export function especieDe(variacaoId) {
  return ESPECIES.find((e) => e.variacoes.some((v) => v.id === variacaoId));
}

const CHAVE = "birdisle.personagem.v1";
const PADRAO = { especie: "calopsita", variacao: "T1_Calopsita", porEspecie: {} };

/** Escolha salva: espécie, variação e a última variação usada em cada espécie. */
export function carregarEscolha() {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE));
    if (salvo && especieDe(salvo.variacao)) {
      return { ...PADRAO, ...salvo, especie: especieDe(salvo.variacao).id, porEspecie: salvo.porEspecie || {} };
    }
  } catch {
    /* sem escolha salva */
  }
  return structuredClone(PADRAO);
}

export function salvarEscolha(escolha) {
  localStorage.setItem(CHAVE, JSON.stringify(escolha));
}
