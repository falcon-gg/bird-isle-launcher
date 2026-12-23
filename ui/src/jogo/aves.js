import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as clonarComEsqueleto } from "three/examples/jsm/utils/SkeletonUtils.js";
import { urlAve } from "./catalogo.js";

const carregador = new GLTFLoader();
const cache = new Map();

/** Carrega um GLB uma única vez; chamadas seguintes reutilizam o mesmo arquivo. */
export function carregarGLB(url) {
  if (!cache.has(url)) cache.set(url, carregador.loadAsync(url));
  return cache.get(url);
}

/**
 * Ajustes de material para o visual voxel, conforme o LEIA-ME dos assets:
 * textura com filtro Point (sem suavizar os pixels), sem mipmaps, Metallic 0 e Smoothness 0,2.
 */
export function prepararVoxel(raiz, { sombras = true } = {}) {
  raiz.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = sombras;
    o.receiveShadow = sombras;
    if (o.isSkinnedMesh) o.frustumCulled = false; // a caixa do modelo não acompanha a animação
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.map) {
        m.map.magFilter = THREE.NearestFilter;
        m.map.minFilter = THREE.NearestFilter;
        m.map.generateMipmaps = false;
        m.map.anisotropy = 1;
        m.map.needsUpdate = true;
      }
      if ("metalness" in m) m.metalness = 0;
      if ("roughness" in m) m.roughness = 0.8;
    }
  });
}

/** Escala da ave no mundo (LEIA-ME: aves em 0,34 com barco e ilha em escala 1). */
export const ESCALA_AVE = 0.34;

/** Escala da ave controlada pelo jogador: maior, para ter presença na ilha. */
export const ESCALA_JOGADOR = 1.0;

/**
 * Cria uma ave com as quatro animações originais (Idle, Walk, Fly, Land).
 * Devolve a raiz 3D, o mixer e tocar(nome) com transição suave entre clipes.
 */
export async function criarAve(id, opcoes = {}) {
  const gltf = await carregarGLB(urlAve(id));
  const raiz = clonarComEsqueleto(gltf.scene);
  raiz.name = id;
  prepararVoxel(raiz, opcoes);

  const mixer = new THREE.AnimationMixer(raiz);
  const acoes = {};
  for (const clipe of gltf.animations) acoes[clipe.name] = mixer.clipAction(clipe);
  if (acoes.Land) {
    acoes.Land.setLoop(THREE.LoopOnce, 1);
    acoes.Land.clampWhenFinished = true;
  }
  // Parado: só o primeiro quadro do Idle, uma pose calma sem ficar se mexendo
  const idle = gltf.animations.find((c) => c.name === "Idle");
  if (idle) acoes.Parado = mixer.clipAction(THREE.AnimationUtils.subclip(idle, "Parado", 0, 1, 30));

  let atual = null;
  function tocar(nome, transicao = 0.25) {
    const acao = acoes[nome];
    if (!acao || acao === atual) return;
    acao.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(transicao).play();
    if (atual) atual.fadeOut(transicao);
    atual = acao;
  }
  tocar("Idle", 0);

  return { id, raiz, mixer, acoes, tocar, cabeca: raiz.getObjectByName("Head"), get animacao() { return atual?.getClip().name; } };
}

/**
 * Primeira pessoa: deixa ver só as asas do próprio pássaro (cabeça e corpo somem),
 * para a câmera nos olhos não ficar tapada pelo peito ou pelas costas.
 * Usa os pesos do esqueleto: cada pedaço do modelo sabe a que osso pertence.
 * Devolve uma função ligar(true/false).
 */
const OSSOS_ASA = ["Wing_L", "Elbow_L", "Tip_L", "Wing_R", "Elbow_R", "Tip_R"];
export function prepararSoAsas(ave) {
  const uSoAsas = { value: 0 };
  ave.raiz.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const ossos = o.skeleton.bones.map((b) => b.name);
    const indices = OSSOS_ASA.map((n) => ossos.indexOf(n)).filter((i) => i >= 0);
    while (indices.length < 6) indices.push(-1);
    // material próprio do jogador, para não mexer nas prévias da customização
    o.material = o.material.clone();
    o.material.onBeforeCompile = (shader) => {
      shader.uniforms.uSoAsas = uSoAsas;
      shader.uniforms.uOssosAsa = { value: indices.map(Number) };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uOssosAsa[6];\nvarying float vAsa;")
        .replace(
          "#include <skinning_vertex>",
          `#include <skinning_vertex>
          vAsa = 0.0;
          for (int i = 0; i < 6; i++) {
            float b = uOssosAsa[i];
            vAsa += (abs(skinIndex.x - b) < 0.5 ? skinWeight.x : 0.0) + (abs(skinIndex.y - b) < 0.5 ? skinWeight.y : 0.0)
                  + (abs(skinIndex.z - b) < 0.5 ? skinWeight.z : 0.0) + (abs(skinIndex.w - b) < 0.5 ? skinWeight.w : 0.0);
          }`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uSoAsas;\nvarying float vAsa;")
        .replace("void main() {", "void main() {\n  if (uSoAsas > 0.5 && vAsa < 0.5) discard;");
    };
    o.material.customProgramCacheKey = () => "so-asas";
  });
  return (ligar) => (uSoAsas.value = ligar ? 1 : 0);
}
