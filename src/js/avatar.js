import * as THREE from 'three';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
// import GUI from 'lil-gui';   // tuning panel, see below

// ---------- settings (tweak here or in the panel) ----------
const S = {
  pointSize: 3.45,      // base dot size
  sparkle: 0.0,         // some dots pulse larger (0 = off)
  saturation: 1.0,      // colour mode: 0 = grey, 1 = full texture colour
  contrast: 1.04,       // darkens shadows, lifts light parts
  dustAmount: 1.35,     // stray particles around the silhouette
  exposure: 1.02,       // avatar brightness: lower = darker ink
  mouseYaw: 38,         // degrees, head follows the mouse
  mousePitch: 10,
  popupTurn: 45,        // degrees, turn when popup opens
  popupShift: 0.85,     // how far right the avatar moves (scene units)
};

const isMobile = matchMedia('(max-width: 768px), (pointer: coarse)').matches;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const plyUrl = isMobile
  ? new URL('../assets/avatar_points_mobile.ply', import.meta.url).href
  : new URL('../assets/avatar_points_desktop.ply', import.meta.url).href;

// ---------- renderer / scene ----------
const hero = document.getElementById('hero');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
const pr = Math.min(devicePixelRatio, isMobile ? 1.3 : 1.5);
renderer.setPixelRatio(pr);
renderer.setSize(innerWidth, innerHeight);
hero.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xEEEEEE);
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 50);
camera.position.set(0, 0.05, 4.6);

const pivot = new THREE.Group();   // moves right + turns for popup
const head = new THREE.Group();    // follows the mouse
pivot.add(head); scene.add(pivot);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new OutputPass());

// ---------- background dot grid ----------
// Drawn last. Hidden where the area around a dot is covered by the avatar.
const GRID = { step: 28, radius: 1.25, opacity: 0.35 };   // step / radius in px
const gridPass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(innerWidth, innerHeight) },
    uStep: { value: GRID.step }, uRadius: { value: GRID.radius }, uOpacity: { value: GRID.opacity },
  },
  vertexShader: /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
uniform sampler2D tDiffuse;
uniform vec2 uRes;
uniform float uStep, uRadius, uOpacity;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  vec3 bg = texture2D(tDiffuse, vec2(0.002, 0.998)).rgb;          // corner = plain background
  vec2 p = mod((vUv - 0.5) * uRes, uStep) - uStep * 0.5;          // px from the nearest dot
  float dot_ = 1.0 - smoothstep(uRadius - 0.5, uRadius + 0.5, length(p));
  float cover = 0.0;                                              // how much avatar is around this pixel
  if (dot_ > 0.0) for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.4;
    vec2 o = vec2(cos(a), sin(a)) * sqrt(float(i) + 0.5) * 3.0;   // spiral, up to 12 px
    cover += step(0.03, distance(texture2D(tDiffuse, vUv + o / uRes).rgb, bg));
  }
  float avatar = smoothstep(0.1, 0.35, cover / 16.0);
  vec3 ink = vec3(1.0 - step(0.5, bg.g));                         // dark dots on light, light on dark
  gl_FragColor = vec4(mix(c, ink, dot_ * uOpacity * (1.0 - avatar)), 1.0);
}`,
});
composer.addPass(gridPass);

// ---------- shaders ----------
const vert = /* glsl */`
uniform float uTime, uSize, uPixelRatio, uMode, uSat, uContrast, uSparkle, uDust, uMotion, uExposure;
uniform float uScatter, uFlyDir;   // set by rock.js: 0 = assembled, 1 = fully scattered
uniform float uFade;               // 1 = visible, 0 = gone (rock.js hides the avatar while a project is open)
attribute vec3 color;
attribute vec3 aFly;               // where each point drifts during a dive
attribute float aDis;              // 0 = centre of the figure, 1 = edge: the centre dissolves first
attribute float aRand, aDust;
attribute vec3 aDir;
varying vec3 vColor;
varying float vAlpha;

vec3 toLinear(vec3 c){ return pow(c, vec3(2.2)); }

void main(){
  vec3 p = position;
  float t = uTime * uMotion;

  // gentle breathing of every point
  p += 0.006 * vec3(sin(t*0.6 + aRand*40.0), cos(t*0.5 + aRand*33.0), sin(t*0.4 + aRand*21.0));

  // dive: the centre melts first, then the release spreads outward to the edges;
  // points drift along a soft flow (no burst from one point) and come back in reverse order
  float rel = smoothstep(aDis, aDis + 0.45, uScatter * 1.45);
  rel = rel * rel * (3.0 - 2.0 * rel);
  p += aFly * vec3(1.0, 1.0, uFlyDir) * rel * 1.5;

  // dust drifts outward and fades in a loop
  float phase = fract(t*0.045 + aRand);
  float dustFade = 1.0;
  if (aDust > 0.5) {
    p += aDir * (0.02 + phase * 0.32);
    p.y += phase * 0.08;
    dustFade = sin(phase * 3.14159) * uDust;
  }

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  // colour grading: dark ink on a light page
  vec3 c = pow(color, vec3(1.0 / 2.2));             // PLYLoader gives linear, grade in sRGB
  float L = dot(c, vec3(0.21, 0.72, 0.07));
  float tone = smoothstep(0.18, 0.85, L);           // 0 = shadow, 1 = highlight
  tone = mix(tone, smoothstep(0.15, 0.85, tone), uContrast);
  float depth = mv.z - modelViewMatrix[3].z;        // > 0 = nearer than the bust centre
  tone = mix(1.0, tone, smoothstep(-0.2, 0.1, depth)); // far side goes pale, so it doesn't speckle the face
  vec3 ink = mix(vec3(L), c, uSat * (1.0 - uMode)) / max(L, 0.05);   // tint only
  vColor = toLinear(clamp(ink * mix(0.05, 0.74, tone) * uExposure, 0.0, 0.9));

  // darker areas get bigger, denser dots (halftone)
  vAlpha = mix(1.0, 0.75, tone) * min(dustFade, 1.0);
  vAlpha *= 1.0 - rel * mix(1.0, 0.55, aDis);      // centre fades away, edges stay a bit longer
  vAlpha *= uFade;
  float s = uSize * mix(1.35, 0.8, tone) * (0.7 + 0.6*aRand);
  float spark = step(0.93, aRand) * (0.6 + 0.4 * sin(t*2.0 + aRand*80.0));
  s *= 1.0 + spark * 1.2 * uSparkle;
  if (aDust > 0.5) s *= 0.8;
  s *= 1.0 - rel * 0.45;                            // dissolving dots get smaller
  gl_PointSize = min(s * uPixelRatio * (4.6 / max(-mv.z, 0.05)), 64.0 * uPixelRatio);   // cap: points passing the camera
}`;

const frag = /* glsl */`
varying vec3 vColor;
varying float vAlpha;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.3, d) * vAlpha;
  if (a < 0.05) discard;
  gl_FragColor = vec4(vColor, a);
}`;

export const uniforms = {   // exported; rock.js drives uScatter / uFlyDir / uFade via window.__avatar
  uScatter: { value: 0 }, uFlyDir: { value: -1 }, uFade: { value: 1 },
  uTime: { value: 0 }, uSize: { value: S.pointSize }, uPixelRatio: { value: pr },
  uMode: { value: 1 }, uSat: { value: S.saturation }, uContrast: { value: S.contrast },
  uSparkle: { value: S.sparkle }, uExposure: { value: S.exposure }, uDust: { value: S.dustAmount }, uMotion: { value: reduceMotion ? 0.25 : 1 },
};
const material = new THREE.ShaderMaterial({
  uniforms, vertexShader: vert, fragmentShader: frag,
  transparent: true, depthWrite: true, depthTest: true,   // front dots hide the ones behind
});

// ---------- load PLY + build dust ----------
new PLYLoader().load(plyUrl, (geo) => {
  const pos = geo.getAttribute('position'), col = geo.getAttribute('color');
  const n = pos.count;
  const dustN = Math.round(n * 0.06);
  const total = n + dustN;

  const P = new Float32Array(total * 3), C = new Float32Array(total * 3);
  const R = new Float32Array(total), D = new Float32Array(total), Dir = new Float32Array(total * 3);
  P.set(pos.array); C.set(col.array);
  for (let i = 0; i < n; i++) R[i] = Math.random();

  // dust: copies of outer points, pushed outward from the bust axis
  let made = 0, guard = 0;
  while (made < dustN && guard++ < dustN * 40) {
    const j = (Math.random() * n) | 0;
    const x = pos.getX(j), y = pos.getY(j), z = pos.getZ(j);
    const r = Math.hypot(x, z * 1.4);
    if (r < 0.32 + Math.random() * 0.25 && y < 0.55) continue;   // keep mostly silhouette points
    const k = n + made;
    let dx = x + (Math.random() - .5) * .3, dy = (Math.random() - .3) * .6, dz = z + (Math.random() - .5) * .3;
    const l = Math.hypot(dx, dy, dz) || 1;
    P[k*3] = x; P[k*3+1] = y; P[k*3+2] = z;
    C[k*3] = col.getX(j); C[k*3+1] = col.getY(j); C[k*3+2] = col.getZ(j);
    Dir[k*3] = dx / l; Dir[k*3+1] = dy / l; Dir[k*3+2] = dz / l;
    R[k] = Math.random(); D[k] = 1; made++;
  }

  // dissolve data for every point
  // centre of the figure (bounding box), not one facial point, so nothing opens like a mouth
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let k = 0; k < n; k++) {
    const x = P[k*3], y = P[k*3+1];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const rx = (maxX - minX) / 2 || 1, ry = (maxY - minY) / 2 || 1;

  const Fly = new Float32Array(total * 3), Dis = new Float32Array(total);
  for (let k = 0; k < n + made; k++) {
    const x = P[k*3], y = P[k*3+1], z = P[k*3+2];
    const dx = (x - cx) / rx, dy = (y - cy) / ry;
    const d = Math.min(1, Math.hypot(dx, dy) / 1.2);
    Dis[k] = Math.min(1, d * 0.8 + Math.random() * 0.2);        // ragged edge, not a perfect circle
    // smooth flow field: neighbours drift together like smoke, plus a light outward unwind
    const l = Math.hypot(dx, dy) || 1;
    Fly[k*3]   = Math.sin(y * 4.1 + z * 2.3 + 1.7) * 0.6 + dx / l * 0.3;
    Fly[k*3+1] = Math.sin(z * 3.7 + x * 4.3 + 0.4) * 0.6 + dy / l * 0.3 + 0.15;
    Fly[k*3+2] = 1.1 + Math.cos(x * 3.1 + y * 2.9) * 0.35;      // mostly depth: the figure sinks into the scene
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.setAttribute('aRand', new THREE.BufferAttribute(R, 1));
  g.setAttribute('aDust', new THREE.BufferAttribute(D, 1));
  g.setAttribute('aDir', new THREE.BufferAttribute(Dir, 3));
  g.setAttribute('aFly', new THREE.BufferAttribute(Fly, 3));
  g.setAttribute('aDis', new THREE.BufferAttribute(Dis, 1));
  g.setDrawRange(0, n + made);
  const points = new THREE.Points(g, material);
  points.frustumCulled = false;
  head.add(points);
  document.getElementById('loading').style.opacity = 0;
});

// ---------- interaction ----------
const mouse = new THREE.Vector2(0, 0);
addEventListener('pointermove', (e) => {
  mouse.x = (e.clientX / innerWidth) * 2 - 1;
  mouse.y = (e.clientY / innerHeight) * 2 - 1;
});
// phones: tilt the device
addEventListener('deviceorientation', (e) => {
  if (e.gamma == null) return;
  mouse.x = THREE.MathUtils.clamp(e.gamma / 30, -1, 1);
  mouse.y = THREE.MathUtils.clamp((e.beta - 45) / 30, -1, 1);
});

let popupOpen = false;
const popup = document.getElementById('popup');
function setPopup(v) {
  popupOpen = v;
  popup.classList.toggle('open', v);
  popup.setAttribute('aria-hidden', String(!v));
  document.getElementById('bPopup').classList.toggle('on', v);
}
document.getElementById('bPopup').onclick = () => setPopup(!popupOpen);
document.getElementById('close').onclick = () => setPopup(false);
addEventListener('keydown', (e) => { if (e.key === 'Escape') setPopup(false); });

let modeTarget = 1;   // 0 = colour, 1 = black & white
const bC = document.getElementById('bColor'), bB = document.getElementById('bBW');
bC.onclick = () => { modeTarget = 0; bC.classList.add('on'); bB.classList.remove('on'); };
bB.onclick = () => { modeTarget = 1; bB.classList.add('on'); bC.classList.remove('on'); };

// ---------- tuning panel (off: uncomment this block and the lil-gui import to bring it back) ----------
// const gui = new GUI({ title: 'Настройки' }); gui.close();
// gui.add(S, 'pointSize', 0.5, 4, 0.05).name('размер точки').onChange(v => uniforms.uSize.value = v);
// gui.add(S, 'sparkle', 0, 2, 0.05).name('искры').onChange(v => uniforms.uSparkle.value = v);
// gui.add(S, 'saturation', 0, 1, 0.01).name('насыщенность').onChange(v => uniforms.uSat.value = v);
// gui.add(S, 'contrast', 0, 1.5, 0.01).name('контраст').onChange(v => uniforms.uContrast.value = v);
// gui.add(S, 'dustAmount', 0, 2, 0.05).name('пыль').onChange(v => uniforms.uDust.value = v);
// gui.add(S, 'exposure', 0.5, 2.5, 0.01).name('яркость').onChange(v => uniforms.uExposure.value = v);
// gui.add(S, 'mouseYaw', 0, 60, 1).name('поворот за мышью °');
// gui.add(S, 'popupTurn', 0, 90, 1).name('поворот с попапом °');
// gui.add(S, 'popupShift', 0, 2, 0.01).name('сдвиг с попапом');

// ---------- loop ----------
const clock = new THREE.Clock();
let visible = true;
new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(hero);
const rad = THREE.MathUtils.degToRad;
let shift = 0, turn = 0;

function frame() {
  requestAnimationFrame(frame);
  if (!visible) return;
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  uniforms.uTime.value = t;
  uniforms.uMode.value += (modeTarget - uniforms.uMode.value) * Math.min(1, dt * 4);

  // popup: move right and turn toward the panel (on the left)
  const wide = innerWidth / innerHeight;
  const shiftTarget = popupOpen ? S.popupShift * Math.min(1, wide) : 0;
  const turnTarget = popupOpen ? -rad(S.popupTurn) : 0;
  const k = 1 - Math.pow(0.02, dt);        // smooth ease
  shift += (shiftTarget - shift) * k;
  turn += (turnTarget - turn) * k;
  pivot.position.x = shift;
  pivot.rotation.y = turn;

  // head follows the mouse (weaker while popup is open) + slow drift
  const follow = popupOpen ? 0.35 : 1;
  const drift = reduceMotion ? 0 : Math.sin(t * 0.35) * 0.03;
  const yaw = mouse.x * rad(S.mouseYaw) * follow + drift;
  const pitch = mouse.y * rad(S.mousePitch) * follow;
  const kk = 1 - Math.pow(0.04, dt);
  head.rotation.y += (yaw - head.rotation.y) * kk;
  head.rotation.x += (pitch - head.rotation.x) * kk;

  composer.render();
}
frame();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  gridPass.uniforms.uRes.value.set(innerWidth, innerHeight);
  camera.position.z = innerWidth < innerHeight ? 6.2 : 4.6;
});
if (innerWidth < innerHeight) camera.position.z = 6.2;

// rock.js lives in its own module and also runs on rock.html without the avatar, so it finds us here
window.__avatar = { uniforms };
