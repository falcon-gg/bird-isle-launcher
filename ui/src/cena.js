// Cena 3D do launcher: a ilha do farol ao fundo, o barco na frente e o pássaro do jogador em cima dele,
// com luz quente de fim de tarde. Usa só os modelos do jogo copiados em public/assets
// (ilha, barco, aves e fogueira). Nada do jogo precisa estar instalado.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { criarAve, prepararVoxel } from "./jogo/aves.js";
import { aplicarSkin } from "./jogo/skins.js";

const COR_HORIZONTE = new THREE.Color("#ffd3a2");
const FPS = 30;

export function criarCena(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const cena = new THREE.Scene();
  cena.fog = new THREE.Fog(COR_HORIZONTE, 90, 260);
  const camera = new THREE.PerspectiveCamera(34, 2, 0.1, 600);
  camera.position.set(0, 2.6, 7.5);
  const alvoCamera = new THREE.Vector3(1.2, 2.2, -14);
  camera.lookAt(alvoCamera);

  // céu de fim de tarde: azul-lavanda em cima, pêssego no horizonte
  const ceu = new THREE.Mesh(
    new THREE.SphereGeometry(500, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { topo: { value: new THREE.Color("#7f9bd2") }, meio: { value: new THREE.Color("#eab4a6") }, horiz: { value: COR_HORIZONTE } },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
      fragmentShader: `uniform vec3 topo, meio, horiz; varying vec3 vP;
        void main(){ float h = clamp(vP.y, 0., 1.);
          vec3 c = mix(horiz, meio, smoothstep(0.0, 0.18, h)); c = mix(c, topo, smoothstep(0.16, 0.6, h));
          gl_FragColor = vec4(c, 1.); }`,
    }),
  );
  cena.add(ceu);

  // nuvens de blocos, paradas no alto (como as do jogo)
  const matNuvem = new THREE.MeshBasicMaterial({ color: "#ffe2d2", fog: false, transparent: true, opacity: 0.92 });
  const geoBloco = new THREE.BoxGeometry(1, 1, 1);
  const nuvens = new THREE.Group();
  [[-60, 46, -190, 1.2], [-10, 58, -230, 1], [55, 40, -200, 0.9], [-95, 34, -160, 0.8]].forEach(([x, y, z, s], k) => {
    const n = new THREE.Group();
    const aleat = (i) => Math.abs(Math.sin(k * 91.7 + i * 12.9)) % 1;
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(geoBloco, matNuvem);
      b.scale.set(5 + aleat(i) * 7, 2 + aleat(i + 3) * 2.5, 5);
      b.position.set((i - 2.5) * 4.2 + aleat(i + 7) * 2, aleat(i + 1) * 2.2 - Math.abs(i - 2.5) * 0.6, 0);
      n.add(b);
    }
    n.position.set(x, y, z);
    n.scale.setScalar(s);
    nuvens.add(n);
  });
  cena.add(nuvens);

  // mar: degradê turquesa com ondinhas e brilho do sol
  const mar = new THREE.Mesh(
    new THREE.PlaneGeometry(800, 800, 1, 1),
    new THREE.ShaderMaterial({
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { t: { value: 0 }, perto: { value: new THREE.Color("#1fa7a3") }, longe: { value: new THREE.Color("#5aa7c2") } }]),
      vertexShader: `varying vec3 vW;
#include <fog_pars_vertex>
void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
      fragmentShader: `uniform float t; uniform vec3 perto, longe; varying vec3 vW;
#include <fog_pars_fragment>
        void main(){
          float d = clamp(-vW.z / 160., 0., 1.);
          vec3 c = mix(perto, longe, d);
          float o = sin(vW.x * 0.9 + t * 1.3) * sin(vW.z * 1.4 - t * 1.1) + sin((vW.x + vW.z) * 0.45 + t * 0.7);
          c += vec3(0.07, 0.08, 0.06) * smoothstep(0.9, 1.6, o) * (1. - d * 0.6);
          float brilho = smoothstep(1.55, 1.95, o) * smoothstep(40., 0., abs(vW.x - 25.)) * d;
          c += vec3(1., 0.82, 0.55) * brilho * 0.55;
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    }),
  );
  mar.rotation.x = -Math.PI / 2;
  mar.receiveShadow = false;
  cena.add(mar);

  // luz quente de fim de tarde
  const hemi = new THREE.HemisphereLight("#ffe3c4", "#4f6b5a", 1.25);
  cena.add(hemi);
  const sol = new THREE.DirectionalLight("#ffd29c", 2.4);
  sol.position.set(14, 12, -6);
  sol.target.position.set(3, 0, -10);
  sol.castShadow = true;
  sol.shadow.mapSize.set(1024, 1024);
  Object.assign(sol.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 50 });
  sol.shadow.bias = -0.0005;
  sol.shadow.normalBias = 0.03;
  cena.add(sol, sol.target);
  hemi.layers.enable(2); // as luzes também valem para o avatar (camada 2)
  sol.layers.enable(2);

  const carregador = new GLTFLoader();
  const pronto = {};

  // ilha do farol ao fundo
  pronto.ilha = carregador.loadAsync("assets/cena/Ilha_Brasil.glb").then((g) => {
    const ilha = g.scene;
    prepararVoxel(ilha, { sombras: false });
    const caixa = new THREE.Box3().setFromObject(ilha);
    const tam = caixa.getSize(new THREE.Vector3());
    const escala = 70 / Math.max(tam.x, tam.z);
    ilha.scale.setScalar(escala);
    ilha.rotation.y = 0.6;
    ilha.position.set(20, -0.15, -70);
    cena.add(ilha);
  });

  // barco na frente, à direita, balançando de leve; o pássaro fica em cima dele
  const barco = new THREE.Group();
  barco.position.set(2.6, 0, -4.6);
  barco.rotation.y = -0.55;
  cena.add(barco);
  let deque = 0.9;
  pronto.barco = carregador.loadAsync("assets/cena/Boat.glb").then((g) => {
    const m = g.scene;
    prepararVoxel(m);
    m.scale.setScalar(2.941); // a mesma escala do jogo (aves em escala 1)
    m.updateMatrixWorld(true);
    const caixa = new THREE.Box3().setFromObject(m);
    m.position.y = -caixa.min.y - 0.45; // parte do casco dentro da água
    barco.add(m);
    deque = caixa.max.y - caixa.min.y - 0.45;
    // lugar do pássaro: o ponto de convés aberto (piso virado para cima, perto da água) mais próximo da câmera
    m.updateMatrixWorld(true);
    barco.updateMatrixWorld(true);
    const rc = new THREE.Raycaster();
    const local = new THREE.Vector3(), mundo = new THREE.Vector3();
    let melhor = null;
    const cb = new THREE.Box3().setFromObject(m);
    for (let i = 0; i <= 14; i++) for (let k = 0; k <= 6; k++) {
      mundo.set(THREE.MathUtils.lerp(cb.min.x, cb.max.x, i / 14), cb.max.y + 5, THREE.MathUtils.lerp(cb.min.z, cb.max.z, k / 6));
      rc.set(mundo, new THREE.Vector3(0, -1, 0));
      const h = rc.intersectObject(m, true)[0];
      if (!h || !h.face || h.face.normal.y < 0.6 || h.point.y > cb.min.y + (cb.max.y - cb.min.y) * 0.55) continue; // nada de topo do mastro
      // o teto da cabine: o piso plano mais alto, onde o pássaro aparece inteiro acima da amurada
      if (!melhor || h.point.y > melhor.p.y + 0.05 || (Math.abs(h.point.y - melhor.p.y) <= 0.05 && h.point.distanceTo(camera.position) < melhor.d)) melhor = { d: h.point.distanceTo(camera.position), p: h.point.clone() };
    }
    if (melhor) {
      local.copy(melhor.p);
      barco.worldToLocal(local);
      local.y = melhor.p.y - barco.position.y + 0.02;
      pontoAve.position.copy(local);
    } else pontoAve.position.set(0, deque, 0);

  });
  const pontoAve = new THREE.Group();
  barco.add(pontoAve);

  // pássaro do jogador
  let ave = null, chaveAve = "";
  const ossos = {};
  async function trocarAve(variacao = "T1_Calopsita", efeitos = null) {
    const chave = variacao + "|" + JSON.stringify(efeitos || {});
    if (chave === chaveAve) return;
    chaveAve = chave;
    let nova;
    await pronto.barco.catch(() => {}); // o lugar do pássaro sai do barco
    try {
      nova = await criarAve(variacao);
    } catch {
      nova = await criarAve("T1_Calopsita");
    }
    if (chave !== chaveAve) return; // trocou de novo enquanto carregava
    if (efeitos) try { nova.skin = aplicarSkin(nova, efeitos); } catch { /* skin desconhecida: só a ave */ }
    // de três quartos para a câmera: vira para ela e desvia um pouco para a esquerda
    pontoAve.updateMatrixWorld(true);
    const pw = pontoAve.getWorldPosition(new THREE.Vector3());
    nova.raiz.rotation.y = Math.atan2(camera.position.x - pw.x, camera.position.z - pw.z) - barco.rotation.y - 0.45;
    nova.raiz.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.layers.enable(2); } });
    nova.raiz.scale.setScalar(1.45); // no launcher o pássaro aparece maior, como personagem da capa
    if (ave) pontoAve.remove(ave.raiz);
    extra.s = 1; extra.y = 0; extra.x = 0;
    ave = nova;
    pontoAve.add(ave.raiz);
    for (const n of ["Head", "Body", "Blink", "Root"]) ossos[n] = ave.raiz.getObjectByName(n);
    ossos.blinkBase = ossos.Blink?.scale.clone();
    precisaAvatar = true;
  }

  // ---------------------------------------------------------------- miniaturas (avatar e ícone)
  const rtMini = new THREE.WebGLRenderTarget(112, 112, { colorSpace: THREE.SRGBColorSpace });
  const pixels = new Uint8Array(112 * 112 * 4);
  function renderizarMini(alvoCena, cam, destino) {
    const fogAntes = alvoCena.fog;
    alvoCena.fog = null;
    renderer.setRenderTarget(rtMini);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(alvoCena, cam);
    renderer.readRenderTargetPixels(rtMini, 0, 0, 112, 112, pixels);
    renderer.setRenderTarget(null);
    alvoCena.fog = fogAntes;
    const ctx = destino.getContext("2d");
    const img = ctx.createImageData(112, 112);
    for (let y = 0; y < 112; y++) img.data.set(pixels.subarray((111 - y) * 448, (112 - y) * 448), y * 448); // vira de cabeça para cima
    const tmp = document.createElement("canvas");
    tmp.width = tmp.height = 112;
    tmp.getContext("2d").putImageData(img, 0, 0);
    ctx.clearRect(0, 0, destino.width, destino.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, destino.width, destino.height);
  }

  let precisaAvatar = false, canvasAvatar = null;
  const camAvatar = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
  camAvatar.layers.set(2);
  function atualizarAvatar() {
    if (!ave || !canvasAvatar || !ossos.Head) return;
    precisaAvatar = false;
    const cabeca = ossos.Head.getWorldPosition(new THREE.Vector3());
    const frente = new THREE.Vector3(0, 0, 1).applyQuaternion(ave.raiz.getWorldQuaternion(new THREE.Quaternion()));
    camAvatar.position.copy(cabeca).addScaledVector(frente, 1.5).add(new THREE.Vector3(0, 0.12, 0));
    camAvatar.lookAt(cabeca.x, cabeca.y - 0.05, cabeca.z);
    renderizarMini(cena, camAvatar, canvasAvatar);
  }

  async function iconeFogueira(img) {
    const g = await carregador.loadAsync("assets/cena/Fogueira.glb");
    const c = new THREE.Scene();
    c.add(new THREE.HemisphereLight("#fff2dc", "#5a4632", 2.2));
    const d = new THREE.DirectionalLight("#ffd29c", 2);
    d.position.set(2, 4, 3);
    c.add(d);
    const m = g.scene;
    prepararVoxel(m, { sombras: false });
    const mixer = new THREE.AnimationMixer(m);
    for (const clipe of g.animations) mixer.clipAction(clipe).play();
    mixer.update(0.4);
    c.add(m);
    const caixa = new THREE.Box3().setFromObject(m);
    const centro = caixa.getCenter(new THREE.Vector3());
    const raio = caixa.getSize(new THREE.Vector3()).length() / 2;
    const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
    cam.position.copy(centro).add(new THREE.Vector3(1, 0.75, 1).normalize().multiplyScalar(raio / Math.tan(THREE.MathUtils.degToRad(15)) * 0.95));
    cam.lookAt(centro);
    const tela = document.createElement("canvas");
    tela.width = tela.height = 68;
    renderizarMini(c, cam, tela);
    img.src = tela.toDataURL("image/png");
  }

  // ---------------------------------------------------------------- animação
  let animar = true, visivel = !document.hidden, ultimo = 0, acumulado = 0;
  let proximoPiscar = 2.5, piscando = -1;
  const extra = { s: 1, y: 0, x: 0 };
  const relogio = new THREE.Clock();
  document.addEventListener("visibilitychange", () => (visivel = !document.hidden));

  function redimensionar() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", redimensionar);
  redimensionar();

  function quadro(agora) {
    requestAnimationFrame(quadro);
    if (!visivel) return;
    const dtReal = Math.min(0.1, (agora - ultimo) / 1000 || 0);
    ultimo = agora;
    acumulado += dtReal;
    if (acumulado < 1 / FPS) return;
    const dt = animar ? acumulado : 0;
    acumulado = 0;
    const t = relogio.getElapsedTime();

    mar.material.uniforms.t.value = t;
    if (animar) {
      barco.position.y = Math.sin(t * 1.1) * 0.06;
      barco.rotation.z = Math.sin(t * 0.9) * 0.025;
      barco.rotation.x = Math.sin(t * 0.7 + 1) * 0.015;
      nuvens.position.x = Math.sin(t * 0.02) * 6;
    }
    if (ave) {
      // desfaz os ajustes do quadro anterior antes do mixer (ossos sem trilha no clipe não acumulam)
      if (ossos.Body) ossos.Body.scale.divideScalar(extra.s);
      if (ossos.Head) { ossos.Head.rotation.y -= extra.y; ossos.Head.rotation.x -= extra.x; }
      extra.s = 1; extra.y = 0; extra.x = 0;
      ave.mixer.update(dt);
      if (animar) {
        // respiração: o corpo enche e esvazia devagar
        extra.s = 1 + Math.sin(t * 2.1) * 0.018;
        // cabeça: olha em volta sem pressa (duas ondas lentas somadas)
        extra.y = Math.sin(t * 0.37) * 0.32 + Math.sin(t * 0.91 + 2) * 0.08;
        extra.x = Math.sin(t * 0.53 + 1) * 0.06;
        if (ossos.Body) ossos.Body.scale.multiplyScalar(extra.s);
        if (ossos.Head) { ossos.Head.rotation.y += extra.y; ossos.Head.rotation.x += extra.x; }
        // piscar: a cada 2,5 a 5,5 s, às vezes duas vezes seguidas
        if (ossos.Blink && ossos.blinkBase) {
          if (piscando < 0 && t > proximoPiscar) piscando = 0;
          if (piscando >= 0) {
            piscando += dt;
            const k = piscando < 0.07 ? 1 - piscando / 0.07 : piscando < 0.14 ? (piscando - 0.07) / 0.07 : 1;
            ossos.Blink.scale.set(ossos.blinkBase.x, ossos.blinkBase.y * Math.max(0.08, k), ossos.blinkBase.z);
            if (piscando >= 0.14) {
              piscando = -1;
              proximoPiscar = t + (Math.random() < 0.2 ? 0.25 : 2.5 + Math.random() * 3);
            }
          }
        }
      }
      ave.skin?.atualizar?.(t);
    }
    renderer.render(cena, camera);
    if (precisaAvatar) atualizarAvatar();
  }
  requestAnimationFrame(quadro);

  return {
    pronto: Promise.all(Object.values(pronto)),
    trocarAve,
    iconeFogueira,
    usarAvatar(canvasEl) { canvasAvatar = canvasEl; precisaAvatar = true; },
    set animar(v) { animar = !!v; },
    get ave() { return ave?.id; },
  };
}
