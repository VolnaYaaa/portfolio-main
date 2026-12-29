// Погружение по оси Z.
// Проекты висят слоями на разной глубине. Один жест скролла = один рывок вглубь:
// слой, который пройден, пролетает мимо и исчезает, следующий вырастает из центра.
// Пока страница движется, аватар рассыпается на частицы, при остановке собирается.
import { uniforms as avatar } from './avatar.js';

const CFG = {
  perLayer: 3,        // максимум карточек в одном слое
  duration: 0.75,     // сек, длительность рывка
  wheelStep: 40,      // сколько нужно прокрутить колесо/трекпад, чтобы сработал рывок
  quiet: 180,         // мс без событий wheel = жест закончился (гасит инерцию трекпада)
  swipe: 50,          // px, свайп на телефоне
  perspective: 2.2,   // насколько быстро уменьшаются дальние слои
  flyPast: 3,         // насколько быстро пролетают пройденные слои
  scatter: 1,         // сила разлёта аватара (0 = без частиц)
};

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (reduceMotion) { CFG.duration = 0.35; CFG.scatter = 0; }

const cards = [...document.querySelectorAll('.card-progect')];
const counter = document.getElementById('depth');
if (cards.length) document.body.classList.add('dive-ready');

// ---------- слои: 3 → [3], 4 → [2,2], 5 → [3,2], 6 → [3,3], 7 → [3,2,2] ----------
function layerSizes(n) {
  const count = Math.ceil(n / CFG.perLayer);
  const base = Math.floor(n / count), extra = n % count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}
const sizes = layerSizes(cards.length);
const LAYERS = sizes.length;

const rand = (a, b) => a + Math.random() * (b - a);
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- случайные места без наложений ----------
// экран = 2 колонки (слева и справа от аватара) × 3 ряда; в слое каждая карточка
// получает свою ячейку, колонки чередуются, внутри ячейки небольшой случайный сдвиг
const items = [];
let ci = 0;
sizes.forEach((k, layer) => {
  const startCol = Math.random() < 0.5 ? 0 : 1;
  const rows = [shuffle([0, 1, 2]), shuffle([0, 1, 2])];
  for (let i = 0; i < k; i++) {
    const col = (startCol + i) % 2;
    items.push({ el: cards[ci++], layer: layer + 1, col, row: rows[col].pop(), jx: rand(-1, 1), jy: rand(-1, 1) });
  }
});

let base = 1, dirty = true;
function measure() {
  const W = innerWidth, H = innerHeight, narrow = W < 700;
  const cw = cards[0]?.offsetWidth || 336, ch = cards[0]?.offsetHeight || 189;
  base = narrow ? Math.min(1, W * 0.46 / cw) : Math.min(1, W * 0.30 / cw, H * 0.24 / ch);
  const colX = narrow ? 0.5 : 0.62;
  for (const it of items) {
    it.x = ((it.col ? 1 : -1) * colX + it.jx * 0.06) * W / 2;
    it.y = ([-0.55, 0, 0.55][it.row] + it.jy * 0.03) * H / 2;
    // сама карточка стоит в центре и не трансформируется (иначе screen у картинки сломается),
    // двигаем её детей
    it.el.style.left = (W - cw) / 2 + 'px';
    it.el.style.top = (H - ch) / 2 + 'px';
  }
  dirty = true;
}

// ---------- проекция: глубина → размер, позиция, прозрачность ----------
let depth = 0;
function render() {
  for (const it of items) {
    const rel = it.layer - depth;              // > 0 впереди, 0 в фокусе, < 0 пройден
    let s, o;
    if (rel >= 0) { s = 1 / (1 + rel * CFG.perspective); o = Math.max(0, 1 - rel * 1.25); }
    else          { s = 1 - rel * CFG.flyPast;           o = Math.max(0, 1 + rel * 3); }
    const tf = `translate(${it.x * s}px, ${it.y * s}px) scale(${s * base})`;
    for (const child of it.el.children) { child.style.transform = tf; child.style.opacity = o; }
    it.el.style.visibility = o < 0.01 ? 'hidden' : '';
    it.el.classList.toggle('is-live', o > 0.6);   // кликабельны только карточки в фокусе
  }
  dirty = false;
}

// ---------- шаги ----------
let level = 0, from = 0, to = 0, t0 = 0, moving = false, kick = 0;
const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));   // резкий старт = «реактивно»
const pad = (n) => String(n).padStart(2, '0');

function updateCounter() {
  if (counter) counter.textContent = level === 0 ? 'Scroll ↓' : `${pad(level)} / ${pad(LAYERS)}`;
}

function go(dir) {
  const next = Math.min(LAYERS, Math.max(0, level + dir));
  if (next === level) { kick = 0.35; return; }   // край: аватар только вздрагивает
  level = next; from = depth; to = level; t0 = performance.now(); moving = true;
  avatar.uFlyDir.value = -dir;                    // вперёд: частицы уходят в глубину, как и карточки; назад: возвращаются к зрителю
  document.body.classList.add('is-diving');
  updateCounter();
}

// колесо и трекпад: один жест = один шаг, инерция трекпада не листает дальше
let accum = 0, lastWheel = 0, gestureUsed = false;
addEventListener('wheel', (e) => {
  if (e.target.closest && e.target.closest('#popup')) return;
  e.preventDefault();
  const now = performance.now();
  if (now - lastWheel > CFG.quiet) { gestureUsed = false; accum = 0; }
  lastWheel = now;
  if (gestureUsed || moving) return;
  accum += e.deltaY;
  if (Math.abs(accum) > CFG.wheelStep) { go(Math.sign(accum)); gestureUsed = true; accum = 0; }
}, { passive: false });

// свайп
let touchY = null;
addEventListener('touchstart', (e) => { touchY = e.touches[0].clientY; }, { passive: true });
addEventListener('touchend', (e) => {
  if (touchY == null || moving) return;
  const dy = touchY - e.changedTouches[0].clientY;
  if (Math.abs(dy) > CFG.swipe) go(Math.sign(dy));
  touchY = null;
});

// клавиатура
addEventListener('keydown', (e) => {
  if (moving || e.target.closest('input, textarea')) return;
  if (['ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); go(1); }
  if (['ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); go(-1); }
});

// ---------- цикл ----------
let last = performance.now(), prevDepth = 0, scatter = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05) || 0.016;
  last = now;

  if (moving) {
    const t = (now - t0) / 1000 / CFG.duration;
    depth = from + (to - from) * easeOutExpo(t);
    if (t > 0.4) document.body.classList.remove('is-diving');   // цветовой глитч только в начале рывка
    if (t >= 1) { depth = to; moving = false; }
    dirty = true;
  }

  // разлёт аватара следует за скоростью: быстро рассыпается, медленнее собирается
  const vel = Math.abs(depth - prevDepth) / dt;
  prevDepth = depth;
  const target = Math.min(1, vel / 4 + kick);
  kick *= Math.pow(0.02, dt);
  scatter += (target - scatter) * (1 - Math.pow(target > scatter ? 1e-6 : 0.08, dt));
  avatar.uScatter.value = scatter * CFG.scatter;

  if (dirty) render();
}

addEventListener('resize', measure);
measure();
updateCounter();
requestAnimationFrame(frame);
