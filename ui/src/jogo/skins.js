// Skins exclusivas: acessórios voxel montados por cima da ave base (no mesmo estilo de cubos).
// A skin "calopsita_rei_do_pop" é uma homenagem: chapéu fedora preto com faixa branca,
// luva branca brilhante numa asa e meia branca nas patas, e o emote Moonwalk.
import * as THREE from "three";

const _caixa = new THREE.Box3();
const _tam = new THREE.Vector3();
const _pos = new THREE.Vector3();

function cubo(l, a, p, cor, extra = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(l, a, p), new THREE.MeshStandardMaterial({ color: cor, roughness: 0.7, metalness: 0, flatShading: true, ...extra }));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Fedora preto em cubos, com faixa branca. Tamanho relativo à cabeça. */
function chapeuFedora(t) {
  const g = new THREE.Group();
  const preto = 0x17171a;
  const aba = cubo(t * 1.5, t * 0.09, t * 1.35, preto);
  g.add(aba);
  const copa = cubo(t * 0.92, t * 0.5, t * 0.84, preto);
  copa.position.y = t * 0.29;
  g.add(copa);
  const vinco = cubo(t * 0.5, t * 0.06, t * 0.86, 0x0c0c0e);
  vinco.position.y = t * 0.55;
  g.add(vinco);
  const faixa = cubo(t * 0.95, t * 0.11, t * 0.87, 0xf3f1ea);
  faixa.position.y = t * 0.1;
  g.add(faixa);
  g.name = "Acessorio_Fedora";
  return g;
}

/** Luva branca com brilho (lantejoulas): cubinhos que cintilam. */
function luvaBrilhante(t) {
  const g = new THREE.Group();
  const luva = cubo(t * 0.42, t * 0.42, t * 0.42, 0xf7f7f2, { roughness: 0.25, metalness: 0.35, emissive: 0x222222 });
  g.add(luva);
  const brilhos = [];
  for (let i = 0; i < 6; i++) {
    const b = cubo(t * 0.09, t * 0.09, t * 0.09, 0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.2 });
    b.position.set((Math.random() - 0.5) * t * 0.44, (Math.random() - 0.5) * t * 0.44, t * 0.22);
    b.userData.fase = Math.random() * Math.PI * 2;
    brilhos.push(b);
    g.add(b);
  }
  g.userData.brilhos = brilhos;
  g.name = "Acessorio_Luva";
  return g;
}

/**
 * Coloca os acessórios da skin na ave. `efeitos` vem do catálogo do servidor (skins.efeitos).
 * Devolve { atualizar(t), remover() }.
 */
export function aplicarSkin(ave, efeitos = {}) {
  const pecas = [];
  const brilhos = [];
  ave.raiz.updateMatrixWorld(true);
  _caixa.setFromObject(ave.raiz);
  _caixa.getSize(_tam);
  const alturaAve = _tam.y || 1;
  const cabeca = ave.raiz.getObjectByName("Head");
  if (efeitos.chapeu === "fedora_preto" && cabeca) {
    const t = alturaAve * 0.36;
    const chapeu = chapeuFedora(t);
    // topo da cabeça: um pouco acima do osso, levemente inclinado (estilo do personagem)
    ave.raiz.worldToLocal(cabeca.getWorldPosition(_pos));
    chapeu.position.set(_pos.x, _pos.y + alturaAve * 0.2 / (ave.raiz.scale.y || 1), _pos.z);
    chapeu.rotation.set(-0.12, 0, 0.1);
    chapeu.scale.setScalar(1 / (ave.raiz.scale.y || 1));
    ave.raiz.add(chapeu);
    cabeca.attach(chapeu); // segue a cabeça nas animações
    pecas.push(chapeu);
  }
  const ponta = ave.raiz.getObjectByName("Tip_R") || ave.raiz.getObjectByName("Elbow_R");
  if (efeitos.luva === "branca_brilho" && ponta) {
    const t = alturaAve * 0.32;
    const luva = luvaBrilhante(t);
    ave.raiz.worldToLocal(ponta.getWorldPosition(_pos));
    luva.position.copy(_pos);
    luva.scale.setScalar(1 / (ave.raiz.scale.y || 1));
    ave.raiz.add(luva);
    ponta.attach(luva);
    pecas.push(luva);
    brilhos.push(...luva.userData.brilhos);
  }
  return {
    atualizar(tempo) {
      for (const b of brilhos) b.material.emissiveIntensity = 0.2 + Math.max(0, Math.sin(tempo * 6 + b.userData.fase)) * 1.6;
    },
    remover() {
      for (const p of pecas) p.removeFromParent();
    },
    get pecas() {
      return pecas;
    },
  };
}


/** Variação de ave usada como base por cada ave_base do catálogo de skins. */
export const BASE_DA_SKIN = { calopsita: "T1_Calopsita" };

/**
 * Variações com acessório já modelado no GLB (não são skins do servidor: são escolhidas no catálogo).
 * O nó segue o osso indicado nas animações do próprio arquivo (Idle, Walk, Fly, Land).
 * PapagaioPirata: variação do Papagaio com o chapéu Tricorne ligado a Head.
 */
export const ACESSORIOS_NATIVOS = {
  PapagaioPirata: [{ no: "Tricorne", osso: "Head" }],
};

/**
 * Em primeira pessoa a cabeça some só para a câmera local; o acessório preso nela some junto
 * (senão o chapéu tapa a visão). Embrulha o ligar(true/false) de prepararSoAsas.
 */
export function comAcessoriosNativos(ave, soAsas) {
  const nos = [];
  ave.raiz.traverse((o) => {
    for (const lista of Object.values(ACESSORIOS_NATIVOS)) for (const a of lista) if (o.name === a.no) nos.push(o);
  });
  if (!nos.length) return soAsas;
  return (ligar) => {
    soAsas?.(ligar);
    for (const n of nos) n.visible = !ligar;
  };
}
