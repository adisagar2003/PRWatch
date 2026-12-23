// The site's character-cell lighthouse, scaled for the sidebar. One canvas survives every redraw,
// so refreshing the dashboard never restarts the beam.
const canvas = document.createElement('canvas');
canvas.setAttribute('aria-hidden', 'true');
const view = canvas.getContext('2d');
const still = document.createElement('canvas');
const art = still.getContext('2d');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const { sin, cos, PI, floor, abs, min, max } = Math;

const LANTERN = [
  '+',
  '/|\\',
  '/+##+\\',
  '._/##%%##\\_.',
  '=+==========+=',
  '|:      :|',
  '|:      :|',
  '|:      :|',
  '+--|=====|--+',
  '|::|:::::|::|',
  '+==#########==+',
];
const ROWS = 40; // sky, tower, reef and sea
const LAMP = 9; // row of the lamp's centre
const SEA = 33;
let w = 0,
  h = 0,
  cw,
  ch,
  cx,
  ink,
  paper,
  dark,
  seed,
  tick = 0,
  last = 0,
  frame;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const y = (row) => (row + 0.5) * ch;

function put(ctx, text, col, row, alpha, color = ink) {
  ctx.globalAlpha = max(0, min(1, alpha));
  ctx.fillStyle = color;
  for (let i = 0; i < text.length; i++)
    if (text[i] !== ' ') ctx.fillText(text[i], cx + (col + i - (text.length - 1) / 2) * cw, y(row));
}
function clear(col, row, width) {
  art.globalAlpha = 1;
  art.fillStyle = paper;
  art.fillRect(cx + (col - width / 2) * cw, row * ch - 0.5, width * cw, ch + 1);
}

function tower() {
  // Rounded masonry: dense marks on the shaded side, two painted bands and slit windows.
  for (let row = LAMP + 5; row <= SEA; row++) {
    const step = row - LAMP - 5;
    const radius = 3.6 + step * 0.13;
    clear(0, row, radius * 2 + 1);
    const band = (step >= 3 && step <= 6) || (step >= 11 && step <= 14);
    for (let col = -floor(radius); col <= floor(radius); col++) {
      const shade = min(4, floor((col / radius + 1) * 2.34 + random() * 0.5));
      if (col === -1 && [1, 8, 9, 16].includes(step)) put(art, '▮', col, row, 1);
      else if (band) put(art, '@##%*'[shade], col, row, [1, 1, 0.95, 0.85, 0.7][shade]);
      else put(art, '#%:.+'[shade], col, row, [0.7, 0.5, 0.4, 0.35, 0.5][shade]);
    }
  }
  LANTERN.forEach((text, i) => {
    clear(0, LAMP - 6 + i, text.length);
    put(art, text, 0, LAMP - 6 + i, i < 5 || i === 10 ? 1 : 0.85);
  });
}
function reef() {
  const edge = floor(w / cw / 2) + 1;
  for (let col = -edge; col <= edge; col++) {
    const top = floor(SEA - 3.4 + abs(col) * 0.22 + random() * 1.7);
    const end = floor(SEA + 2.6 - abs(col) * 0.06 + random() * 1.4);
    for (let row = top; row <= end; row++) {
      const shade = min(4, floor((row - top) * 0.95 + random() * 2 + (col > 3 ? 0.7 : 0)));
      clear(col, row, 1);
      put(art, '#%*+=~:.'[shade + floor(random() * 4)], col, row, [1, 0.9, 0.7, 0.5, 0.35][shade]);
    }
  }
}

function paint() {
  if (!w) return;
  const time = tick / 1000;
  const glow = dark ? '#ffc864' : '#e39a1c';
  view.globalAlpha = 1;
  view.clearRect(0, 0, w, h);
  view.drawImage(still, 0, 0, w, h);
  const lamp = y(LAMP);

  // Stars by night, gulls by day.
  if (dark)
    for (const [col, row, phase] of [[-16, 2, 0], [-9, 5, 2], [12, 1, 4], [17, 5, 1], [-18, 14, 3], [15, 15, 5]])
      put(view, phase % 2 ? '.' : '+', col, row, 0.45 + 0.3 * sin(time * 1.3 + phase));
  else
    for (const [col, row, phase] of [[-14, 3, 0], [13, 5, 2]])
      put(view, '\\_/', col + sin(time * 0.35 + phase) * 1.2, row + cos(time * 0.5 + phase) * 0.4, 0.55);

  // The lamp turns: the beam shortens towards the viewer, flares, then sweeps out the other side.
  const turn = time * 0.55 + PI - 0.35;
  const facing = cos(turn);
  const reach = abs(facing) * (w / 2 + cw);
  const side = facing < 0 ? -1 : 1;
  for (let x = 1.1 * cw; x < reach; x += cw * 0.72) {
    const fade = 1 - x / (w / 2 + cw);
    const spread = ch * (0.55 + (x / w) * 5);
    for (let dy = -floor(spread / (ch * 0.52)); dy * ch * 0.52 <= spread; dy++) {
      const off = abs(dy * ch * 0.52) / spread;
      const light = abs(facing) ** 0.6 * (0.3 + 0.7 * fade) * (1 - 0.72 * off);
      view.globalAlpha = max(0, min(1, light * (dark ? 0.95 : 0.9)));
      view.fillStyle = glow;
      view.beginPath();
      view.arc(cx + side * x, lamp + dy * ch * 0.52, cw * (0.1 + 0.2 * light), 0, 2 * PI);
      view.fill();
    }
  }
  const flare = max(0, sin(turn)) ** 6;
  const halo = view.createRadialGradient(cx, lamp, 0, cx, lamp, cw * (6 + 4 * flare));
  halo.addColorStop(0, glow + (dark ? 'aa' : '88'));
  halo.addColorStop(1, glow + '00');
  view.globalAlpha = 1;
  view.fillStyle = halo;
  view.fillRect(cx - 11 * cw, lamp - 11 * cw, 22 * cw, 22 * cw);
  const flame = dark ? '#ffe2a6' : '#8a5200';
  put(view, '.*+*.', 0, LAMP - 1, 0.9, flame);
  put(view, '*#@#*', 0, LAMP, 1, flame);
  put(view, '.*+*.', 0, LAMP + 1, 0.9, flame);

  // Slow water, warmer where the lamp reflects.
  const edge = floor(w / cw / 2) + 1;
  for (let row = SEA + 3; row < ROWS; row++) {
    const depth = (row - SEA - 3) / (ROWS - SEA - 3);
    for (let col = -edge; col <= edge; col++) {
      const swell = sin(col * 0.5 + row * 2.1 + time * 0.8) + sin(col * 0.19 - row * 1.3 - time * 0.45);
      if (swell < 0.25) continue;
      const lit = abs(col) < 1.5 + depth * 4;
      put(view, swell > 1.2 ? '≈' : '~', col, row, (0.75 - depth * 0.5) * min(1, swell), lit ? glow : ink);
    }
  }
  view.globalAlpha = 1;
}

function build() {
  w = canvas.clientWidth;
  h = canvas.clientHeight;
  if (!w || !h) return void (w = 0);
  const style = getComputedStyle(canvas);
  ink = style.color;
  paper = style.backgroundColor;
  dark = window.prwatchTheme.isDark();
  const density = min(3, devicePixelRatio || 1);
  ch = h / ROWS;
  cw = ch * 0.64;
  cx = w / 2;
  for (const [surface, ctx] of [[canvas, view], [still, art]]) {
    surface.width = Math.round(w * density);
    surface.height = Math.round(h * density);
    ctx.setTransform(density, 0, 0, density, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 ' + ch * 1.06 + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  }
  seed = 4991;
  tower();
  reef();
  paint();
}
function loop(now) {
  if (now - last >= 1000 / 20) {
    tick += min(now - last, 80);
    last = now;
    paint();
  }
  frame = requestAnimationFrame(loop);
}
function sync() {
  cancelAnimationFrame(frame);
  if (!reduce.matches && !document.hidden && w) frame = requestAnimationFrame(loop);
}
new ResizeObserver(() => {
  build();
  sync();
}).observe(canvas);
document.addEventListener('themechange', build);
document.addEventListener('visibilitychange', sync);
reduce.addEventListener('change', sync);

/** Move the running scene into a freshly rendered sidebar. */
export function mountLighthouse(slot) {
  slot?.append(canvas);
}
