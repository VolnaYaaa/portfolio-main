// Прототип «камни-проекты».
// Каждый проект = камень из осколков логотипа (rock.glb). Тап по камню: камера летит к нему,
// по мере приближения на гранях проступает картинка (ч/б), а у самой цели осколки
// выпрямляются и складываются в плоское цветное изображение. Между полётами камера стоит.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ---------- проекты: меняйте здесь ----------
const SWATCH = new URL('../assets/img-card/pr-card-swatch.png', import.meta.url).href;
const PROJECTS = [
  { title: 'Swatch<br>&amp; Omega', tag: 'UI_MOTION_PROTOTYPE', image: SWATCH, pos: [-2.2, 0.6, -2] },
  { title: 'Projet<br>deux',        tag: 'UX_RESEARCH',         image: SWATCH, pos: [3.2, 1.4, -9] },
  { title: 'Projet<br>trois',       tag: 'DESIGN_SYSTEM',       image: SWATCH, pos: [0.5, -2.2, -16] },
];
// на главной странице проекты берутся из карточек .card-progect в index.html (сами карточки прячутся)
const embedded = !!document.getElementById('hero');      // рядом есть аватар = мы на главной
const domCards = [...document.querySelectorAll('.card-progect')];
const CFG_DEPTH_STEP = 2.5;   // расстояние по глубине между соседними камнями
const autoPos = (i) => {
  // места на экране (от -1 до 1) по краям, чтобы камни не закрывали лицо аватара;
  // чем дальше камень, тем шире его разносим, иначе перспектива стянет его к центру
  const spots = [[-0.6, 0.4], [0.6, -0.4], [-0.58, -0.42], [0.6, 0.38], [-0.74, 0], [0.74, -0.02]];   // свои места, не перекрывают друг друга
  const [nx, ny] = spots[i % spots.length];
  const z = -2 - i * CFG_DEPTH_STEP;                    // камни ближе друг к другу по глубине
  const dist = 8 - z;                                   // расстояние от стартовой камеры
  const t = Math.tan(THREE.MathUtils.degToRad(35 / 2));
  const aspect = Math.min(innerWidth / innerHeight, 1.8);   // реальные пропорции окна: камни не уходят за край
  return [nx * dist * t * aspect + (Math.random() - .5) * 0.2, ny * dist * t + (Math.random() - .5) * 0.15, z];
};
if (domCards.length) {
  PROJECTS.length = 0;
  domCards.forEach((el, i) => {
    PROJECTS.push({
      title: el.querySelector('.title-preview')?.innerHTML ?? '',
      tag: el.querySelector('.info-card-pr p')?.textContent ?? '',
      image: el.querySelector('img').src,
      pos: autoPos(i),
    });
    el.hidden = true;
  });
}
const ROCK_URL = new URL('../assets/rock-backerboard1.glb', import.meta.url).href;   // осколки shard_* + подложка

const CFG = {
  logoHeight: 1.6,     // высота камня в единицах сцены
  focusDist: 4.2,      // на каком расстоянии камера встаёт перед камнем
  focusShiftX: 0.9,    // камень чуть левее центра, справа место для текста
  spread: 0.04,        // насколько осколки разнесены друг от друга, пока камень далеко (меньше = собраннее)
  twist: 0.2,          // насколько осколки развёрнуты, радианы (меньше = собраннее)
  relief: 0,        // насколько осколки остаются выпуклыми на подложке (0 = совсем плоские)
  bottomRise: 0,       // > 0: нижний осколок ждёт ниже и подъезжает последним
  startDist: 12,       // с какого расстояния камень начинает «просыпаться»
  flight: 2.0,         // сек, длительность полёта
  cardWidth: 1.8,      // ширина карточки проекта в конце полёта
  // доли полёта: камень исчезает → пауза, когда не видно ничего (~1 с) → появляется карточка
  rockOut: [0.05, 0.25],
  cardIn: [0.75, 0.95],
  home: new THREE.Vector3(0, 0, 8),
};

const narrow = innerWidth < 700;
if (narrow) { CFG.focusShiftX = 0; CFG.focusDist = 5.2; }
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (reduceMotion) CFG.flight = 0.5;

// ---------- сцена ----------
const host = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: embedded });   // на главной прозрачный: под ним аватар и сетка
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
if (!embedded) scene.background = new THREE.Color(0xeeeeee);
scene.fog = new THREE.Fog(0xeeeeee, 14, 34);        // дальние камни светлее, но всё ещё видны
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;   // мягкие серые отражения

const key = new THREE.DirectionalLight(0xffffff, 1.4);
key.position.set(3, 4, 5);
scene.add(key);

const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.05, 60);
camera.position.copy(CFG.home);

// ---------- материал: серебристый камень + «экран» внутри граней ----------
function makeMaterial(texture) {
  const uniforms = {
    uUnfold: { value: 0 },   // 0 = камень, 1 = плоская картинка
    uReveal: { value: 0 },   // 0 = экран выключен, 1 = включён
    uMap: { value: texture },
  };
  const mat = new THREE.MeshStandardMaterial({
    color: 0xe2e2e6, metalness: 0.35, roughness: 0.4, side: THREE.DoubleSide, transparent: true,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        uniform float uUnfold;
        attribute vec3 aRock;      // позиция точки в форме камня
        attribute vec3 aRockN;     // нормаль грани в форме камня
        attribute float aFlatN;    // +1 лицевая сторона, -1 задняя (в плоском виде)
        attribute float aDelay;    // задержка осколка, 0..0.45
        attribute vec2 aImgUv;     // где на картинке лежит эта точка
        varying vec2 vImgUv;
        varying float vU;`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        float u = clamp((uUnfold - aDelay) / 0.55, 0.0, 1.0);
        u = u * u * (3.0 - 2.0 * u);
        vU = u;
        vec3 objectNormal = normalize(mix(aRockN, vec3(0.0, 0.0, aFlatN), u));`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 transformed = mix(aRock, position, u);
        vImgUv = aImgUv;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        uniform float uReveal;
        uniform sampler2D uMap;
        varying vec2 vImgUv;
        varying float vU;`)
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        // экран горит только на гранях, которые смотрят на зрителя; боковые остаются камнем
        float facing = smoothstep(0.35, 0.85, normal.z);
        float screenOn = facing * uReveal;
        vec3 img = texture2D(uMap, vImgUv).rgb;
        float lum = dot(img, vec3(0.2126, 0.7152, 0.0722));
        img = mix(vec3(lum), img, vU);                          // на камне ч/б, в плоскости цвет
        diffuseColor.rgb *= 1.0 - screenOn * 0.96;              // под экраном камень темнеет, как стекло
        roughnessFactor = mix(roughnessFactor, 1.0, screenOn * vU);
        metalnessFactor = mix(metalnessFactor, 0.0, screenOn);
        totalEmissiveRadiance += img * screenOn * 0.8;          // яркость экрана`);
  };
  return { mat, uniforms };
}

// ---------- геометрия: из осколков GLB собираем два состояния ----------
// плоское (как SVG, для картинки) и каменное (наклоны из Blender + случайный разворот)
const R90 = new THREE.Matrix4().makeRotationX(Math.PI / 2);   // в Blender логотип лежит лицом вверх, ставим лицом к камере

function readShards(gltf) {
  const shards = [];
  let board = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const p = g.getAttribute('position');
    const pts = [];
    for (let i = 0; i < p.count; i++) {
      // позиция ровно как в Blender (с наклонами), затем лицом к камере
      pts.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).applyMatrix4(R90));
    }
    if (/^shard/i.test(o.name)) shards.push({ pts });
    else board = { pts };                                   // всё, что не shard_*, считаем подложкой
  });
  // центр и масштаб по подложке
  const box = new THREE.Box3();
  (board ? board.pts : shards.flatMap((s) => s.pts)).forEach((v) => box.expandByPoint(v));
  const c = box.getCenter(new THREE.Vector3());
  const k = CFG.logoHeight / (box.max.y - box.min.y);
  const all = [...shards.flatMap((s) => s.pts), ...(board ? board.pts : [])];
  all.forEach((v) => v.sub(c).multiplyScalar(k));
  const size = box.getSize(new THREE.Vector3()).multiplyScalar(k);
  const boardZ = board ? board.pts.reduce((a, v) => a + v.z, 0) / board.pts.length
                       : Math.min(...shards.flatMap((s) => s.pts.map((v) => v.z)));
  return { shards, board, boardZ, w: size.x, h: size.y };
}

// картинка ложится «обложкой»: заполняет силуэт подложки без искажения пропорций
function coverSize(w, h, imgAspect) {
  return imgAspect > w / h ? [h * imgAspect, h] : [w, w / imgAspect];
}
const coverUv = (v, cover) => [v.x / cover[0] + 0.5, v.y / cover[1] + 0.5];

// осколки: «на подложке» (как в Blender, прижаты к ней) и «камень» (разнесены и развёрнуты)
function buildRockGeometry({ shards, boardZ, w, h }, imgAspect) {
  const P = [], A = [], AN = [], FN = [], D = [], UV = [];
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const cover = coverSize(w, h, imgAspect);

  const midY = shards.map((s) => s.pts.reduce((a, v) => a + v.y, 0) / s.pts.length);
  const bottom = midY.indexOf(Math.min(...midY));

  shards.forEach((s, si) => {
    // на подложке: та же форма, только прижатая к ней, выпуклость остаётся, края видны
    const flat = s.pts.map((v) => new THREE.Vector3(v.x, v.y, boardZ + 0.004 + (v.z - boardZ) * CFG.relief));
    const center = s.pts.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(s.pts.length);
    // камень: осколок развёрнут вокруг своего центра и отодвинут от соседей
    const q = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize(),
      CFG.twist * (0.4 + Math.random() * 0.6));
    const push = new THREE.Vector3(center.x, center.y, 0).normalize()
      .multiplyScalar(CFG.spread * (0.5 + Math.random()));
    push.z = (Math.random() - .5) * 0.5;
    if (si === bottom) push.y -= CFG.bottomRise;
    const rockPts = s.pts.map((v) => v.clone().sub(center).applyQuaternion(q).add(center).add(push));
    const delay = si === bottom && CFG.bottomRise > 0 ? 0.45
      : Math.min(0.45, Math.hypot(center.x / w, center.y / h) * 0.45 + Math.random() * 0.12);

    for (let i = 0; i < rockPts.length; i += 3) {
      const n = e1.subVectors(rockPts[i + 1], rockPts[i]).cross(e2.subVectors(rockPts[i + 2], rockPts[i])).normalize().clone();
      const fz = e1.subVectors(flat[i + 1], flat[i]).cross(e2.subVectors(flat[i + 2], flat[i])).z >= 0 ? 1 : -1;
      for (let j = 0; j < 3; j++) {
        const f = flat[i + j], r = rockPts[i + j];
        P.push(f.x, f.y, f.z);
        A.push(r.x, r.y, r.z);
        AN.push(n.x, n.y, n.z);
        FN.push(fz);
        D.push(delay);
        UV.push(...coverUv(f, cover));
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(AN, 3));   // не используется шейдером, нужен three
  g.setAttribute('aRock', new THREE.Float32BufferAttribute(A, 3));
  g.setAttribute('aRockN', new THREE.Float32BufferAttribute(AN, 3));
  g.setAttribute('aFlatN', new THREE.Float32BufferAttribute(FN, 1));
  g.setAttribute('aDelay', new THREE.Float32BufferAttribute(D, 1));
  g.setAttribute('aImgUv', new THREE.Float32BufferAttribute(UV, 2));
  return g;
}

// подложка: плоский силуэт камня с той же картинкой; проявляется, когда осколки сходятся
function buildBoardGeometry({ board, w, h }, imgAspect) {
  const cover = coverSize(w, h, imgAspect);
  const P = [], UV = [];
  board.pts.forEach((v) => { P.push(v.x, v.y, v.z); UV.push(...coverUv(v, cover)); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  return g;
}

// ---------- загрузка ----------
const rocks = [];
const hitTargets = [];
const texLoader = new THREE.TextureLoader();

// без await на верхнем уровне: Parcel собирает скрипт как обычный, не модульный
async function load() {
  const [gltf, ...textures] = await Promise.all([
    new GLTFLoader().loadAsync(ROCK_URL),
    ...PROJECTS.map((p) => texLoader.loadAsync(p.image)),
  ]);
  const base = readShards(gltf);

  PROJECTS.forEach((proj, i) => {
    const tex = textures[i];
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const { mat, uniforms } = makeMaterial(tex);
    const mesh = new THREE.Mesh(buildRockGeometry(base, tex.image.width / tex.image.height), mat);
    mesh.frustumCulled = false;

    const group = new THREE.Group();
    group.position.set(...proj.pos);
    group.add(mesh);

    // готовая карточка проекта: появляется в конце полёта на месте камня
    const aspect = tex.image.width / tex.image.height;
    const card = new THREE.Mesh(new THREE.PlaneGeometry(CFG.cardWidth, CFG.cardWidth / aspect),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, toneMapped: false }));
    card.visible = false;
    group.add(card);
    scene.add(group);

    // невидимая сфера для попадания тапом (шейдер двигает вершины, обычный raycast их не видит)
    const hit = new THREE.Mesh(new THREE.SphereGeometry(CFG.logoHeight * 0.6, 12, 8),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    hit.userData.index = i;
    group.add(hit);
    hitTargets.push(hit);

    rocks.push({ group, mesh, mat, uniforms, card, cardness: 0, cardFrom: 0, cardTo: 0, proj, phase: Math.random() * 10, base: group.position.clone() });
  });
}
load();

// ---------- навигация ----------
let focus = -1, from = new THREE.Vector3(), to = CFG.home.clone(), t0 = 0, flying = false;
const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);   // камера движется весь полёт
const info = document.getElementById('info');
const hint = document.getElementById('hint');

function targetFor(i) {
  if (i < 0) return CFG.home.clone();
  return rocks[i].base.clone().add(new THREE.Vector3(CFG.focusShiftX, 0, CFG.focusDist));
}

function flyTo(i) {
  if (!rocks.length || Number.isNaN(i)) return;   // камни ещё грузятся
  if (i === focus && !flying) return;
  focus = i;
  from.copy(camera.position);
  to = targetFor(i);
  t0 = performance.now();
  flying = true;
  rocks.forEach((r, ri) => { r.cardFrom = r.cardness; r.cardTo = ri === i ? 1 : 0; });
  info.classList.remove('is-open');
  hint.classList.toggle('is-hidden', i >= 0);
}

// печатающийся текст справа от камня
let typing = 0;
function openInfo(i) {
  const p = rocks[i].proj;
  document.getElementById('infoNum').textContent = String(i + 1).padStart(2, '0') + ' / ' + String(rocks.length).padStart(2, '0');
  document.getElementById('infoTag').textContent = p.tag;
  const title = document.getElementById('infoTitle');
  const plain = p.title.replace(/<br>/g, '\n').replace(/&amp;/g, '&');
  let n = 0;
  clearInterval(typing);
  typing = setInterval(() => {
    n++;
    title.innerHTML = plain.slice(0, n).replace(/&/g, '&amp;').replace(/\n/g, '<br>');
    if (n >= plain.length) clearInterval(typing);
  }, 28);
  info.classList.add('is-open');
}

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function pick(e) {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(hitTargets, false)[0];
  return hit ? hit.object.userData.index : -1;
}

renderer.domElement.addEventListener('click', (e) => {
  const i = pick(e);
  flyTo(i >= 0 ? i : -1);            // по камню: к нему; по пустому месту: назад
});
renderer.domElement.addEventListener('pointermove', (e) => {
  host.classList.toggle('is-hover', pick(e) >= 0);
});
document.getElementById('back').addEventListener('click', () => flyTo(-1));
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') flyTo(-1);
  if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key)) { e.preventDefault(); step(1); }
  if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); step(-1); }
});

// скролл и свайп: один жест = следующий / предыдущий камень (вверх от первого = назад к аватару)
function step(dir) {
  const n = focus + dir;
  flyTo(n < 0 ? -1 : Math.min(n, rocks.length - 1));
}
let accum = 0, lastWheel = 0, gestureUsed = false;
addEventListener('wheel', (e) => {
  if (e.target.closest && e.target.closest('#popup')) return;
  e.preventDefault();
  const now = performance.now();
  if (now - lastWheel > 180) { gestureUsed = false; accum = 0; }   // пауза = новый жест
  lastWheel = now;
  if (gestureUsed || flying) return;                             // инерция трекпада не листает дальше
  accum += e.deltaY;
  if (Math.abs(accum) > 40) { step(Math.sign(accum)); gestureUsed = true; accum = 0; }
}, { passive: false });
let touchY = null;
addEventListener('touchstart', (e) => { touchY = e.touches[0].clientY; }, { passive: true });
addEventListener('touchend', (e) => {
  if (touchY == null || flying) return;
  const dy = touchY - e.changedTouches[0].clientY;
  if (Math.abs(dy) > 50) step(Math.sign(dy));
  touchY = null;
});

// ---------- цикл ----------
const clock = new THREE.Clock();
const focusRange = Math.hypot(CFG.focusShiftX, CFG.focusDist);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wp = new THREE.Vector3();

renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();

  if (flying) {
    const k = (performance.now() - t0) / 1000 / CFG.flight;
    const kk = Math.min(1, k);
    camera.position.lerpVectors(from, to, easeInOut(kk));
    rocks.forEach((r) => { r.cardness = r.cardFrom + (r.cardTo - r.cardFrom) * kk; });
    if (k >= 1) { camera.position.copy(to); flying = false; if (focus >= 0) openInfo(focus); }
  }

  for (const r of rocks) {
    // чем ближе камера, тем сильнее на гранях проступает картинка
    const d = camera.position.distanceTo(r.base);
    const f = 1 - Math.min(1, Math.max(0, (d - focusRange) / (CFG.startDist - focusRange)));
    r.uniforms.uReveal.value = smooth(0.05, 0.6, f);
    r.uniforms.uUnfold.value = 0;

    // камень → пустота → карточка (и обратно при возврате)
    const rockA = 1 - smooth(CFG.rockOut[0], CFG.rockOut[1], r.cardness);
    const cardA = smooth(CFG.cardIn[0], CFG.cardIn[1], r.cardness);
    r.mat.opacity = rockA;
    r.mesh.visible = rockA > 0.001;
    r.card.material.opacity = cardA;
    r.card.visible = cardA > 0.001;
    const unfold = r.cardness;

    // пока камень далеко, он медленно поворачивается; в плоском виде стоит ровно лицом к нам
    const idle = reduceMotion ? 0 : 1 - unfold;
    r.group.rotation.y = Math.sin(t * 0.35 + r.phase) * 0.35 * idle;
    r.group.rotation.x = Math.sin(t * 0.27 + r.phase * 1.7) * 0.18 * idle;
    r.group.position.y = r.base.y + Math.sin(t * 0.5 + r.phase) * 0.05 * idle;

    // карточка тоже чуть парит на месте, но спокойнее камня, чтобы её было удобно смотреть
    if (r.card.visible && !reduceMotion) {
      r.card.position.y = Math.sin(t * 0.6 + r.phase) * 0.03;
      r.card.rotation.y = Math.sin(t * 0.4 + r.phase) * 0.07;
      r.card.rotation.x = Math.sin(t * 0.33 + r.phase * 1.3) * 0.04;
    }
  }

  // аватар: пока открыт проект, рассыпается и исчезает; при возврате собирается обратно
  const fx = window.__avatar && window.__avatar.uniforms;
  if (fx) {
    const away = rocks.reduce((m, r) => Math.max(m, r.cardness), 0);
    fx.uScatter.value = reduceMotion ? 0 : Math.min(1, away * 2.5);
    fx.uFade.value = 1 - smooth(0.15, 0.45, away);
  }

  renderer.render(scene, camera);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
