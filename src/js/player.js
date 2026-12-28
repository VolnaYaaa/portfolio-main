const playlist = [
  new URL('../assets/player/IDRA_-_Bodies-64.mp3', import.meta.url).href
];

let currentTrack = 0;

const audio = new Audio(playlist[currentTrack]);
const btn = document.getElementById('play-btn');
const playOff = document.getElementById('play-off');
const playOn = document.getElementById('play-on');



audio.addEventListener('ended', () => {
  currentTrack = (currentTrack + 1) % playlist.length; 
  audio.src = playlist[currentTrack];
  audio.play();
});

btn.addEventListener('click', () => {
  if (audio.paused) {
    startRhythm();
    audio.play();
    playOn.hidden = true;
    playOff.hidden = false; 
  } else {
    audio.pause();
    playOn.hidden = false;
    playOff.hidden = true;
  } 
});

// ---------- цвет полосок: музыка играет = тёмные, пауза = серые (цвета в player.css) ----------
const progress = document.getElementById('progress');
const bars = progress.querySelectorAll('span');

audio.addEventListener('play', () => progress.classList.add('playing'));
audio.addEventListener('pause', () => progress.classList.remove('playing'));

// ---------- ритм: высота полосок следует за музыкой ----------
const RHYTHM = {
  minHeight: 4,      // px, полоска в тишине
  maxHeight: 26,     // px, полоска на ударе
  lowHz: 40,         // первая полоска: бас
  highHz: 5000,      // последняя полоска: высокие
  contrast: 2,       // больше = заметнее удары, 1 = без усиления
  attack: 0.03,      // секунды, как быстро полоска подпрыгивает
  release: 0.14,     // секунды, как быстро опускается
};

const calmMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const restHeights = [...bars].map((bar) => parseFloat(bar.style.height));   // высоты из макета, на паузе
const heights = [...restHeights];
const floors = restHeights.map(() => null);   // недавний минимум и максимум громкости каждой полоски
const peaks = restHeights.map(() => null);

let audioCtx, analyser, spectrum;
let rafId = 0, lastTime = 0;

// браузер разрешает AudioContext только после клика, поэтому создаём его здесь
function startRhythm() {
  if (calmMotion) return;
  if (!audioCtx) {
    audioCtx = new AudioContext();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.3;
    analyser.minDecibels = -110;
    analyser.maxDecibels = -5;
    spectrum = new Uint8Array(analyser.frequencyBinCount);
    audioCtx.createMediaElementSource(audio).connect(analyser);
    analyser.connect(audioCtx.destination);
  }
  audioCtx.resume();
  if (!rafId) {
    lastTime = performance.now();
    rafId = requestAnimationFrame(drawRhythm);
  }
}

// средняя громкость частот, за которые отвечает полоска i (0..255)
function bandLevel(i) {
  const hz = (n) => RHYTHM.lowHz * (RHYTHM.highHz / RHYTHM.lowHz) ** (n / bars.length);
  const binHz = audioCtx.sampleRate / analyser.fftSize;
  const from = Math.round(hz(i) / binHz);
  const to = Math.max(from + 1, Math.round(hz(i + 1) / binHz));
  let sum = 0;
  for (let b = from; b < to; b++) sum += spectrum[b];
  return sum / (to - from);
}

function drawRhythm(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;
  const playing = !audio.paused;
  if (playing) analyser.getByteFrequencyData(spectrum);

  let moving = false;
  bars.forEach((bar, i) => {
    let target = restHeights[i];
    if (playing) {
      const level = bandLevel(i);
      // границы медленно подтягиваются к звуку, чтобы и тихие, и громкие места двигались
      const drift = 1 - Math.exp(-dt / 1.5);
      floors[i] = floors[i] === null ? level : Math.min(level, floors[i] + (level - floors[i]) * drift);
      peaks[i] = peaks[i] === null ? level : Math.max(level, peaks[i] + (level - peaks[i]) * drift);
      const range = Math.max(peaks[i] - floors[i], 12);
      const power = ((level - floors[i]) / range) ** RHYTHM.contrast;
      target = RHYTHM.minHeight + (RHYTHM.maxHeight - RHYTHM.minHeight) * power;
    }
    const speed = target > heights[i] ? RHYTHM.attack : RHYTHM.release;
    heights[i] += (target - heights[i]) * (1 - Math.exp(-dt / speed));
    if (Math.abs(target - heights[i]) > 0.1) moving = true;
    bar.style.height = `${heights[i].toFixed(1)}px`;
  });

  // на паузе полоски возвращаются к высотам из макета, и анимация останавливается
  rafId = playing || moving ? requestAnimationFrame(drawRhythm) : 0;
}
