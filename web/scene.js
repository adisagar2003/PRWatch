// A halftone coast, a character-cell lighthouse and a separate moving layer for the light and sea.
(() => {
  const canvas = document.getElementById('coast');
  const field = canvas.getContext('2d');
  if (!field) return;

  const still = document.createElement('canvas');
  const sky = still.getContext('2d');
  const hero = document.querySelector('.hero');
  const toggle = document.getElementById('motion');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let w, h, cx, cy, horizon, pitch, scale, density, mobile;
  let
    waves,
    seed,
    tick = 0,
    last = 0,
    frame,
    visible = true;
  let playing = !reduce.matches;
  let pointer,
    pulse,
    angle = 0.06;
  const { sin, cos, PI, floor } = Math;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const limit = (n) => Math.max(0, Math.min(1, n));
  const lerp = (a, b, t) => a + (b - a) * t;
  const noise = new Float32Array(256 * 256);
  const sample = (x, y) => noise[(x & 255) + ((y & 255) << 8)];

  function cloud(x, y) {
    const i = floor(x),
      j = floor(y);
    const u = x - i,
      v = y - j;
    return lerp(
      lerp(sample(i, j), sample(i + 1, j), u),
      lerp(sample(i, j + 1), sample(i + 1, j + 1), u),
      v,
    );
  }

  function dot(ctx, x, y, radius, color) {
    if (radius < 0.22) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * PI);
    ctx.fill();
  }

  function glow(ctx, x, y, r, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + '00');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function landscape() {
    sky.fillStyle = '#fff';
    sky.fillRect(0, 0, w, h);
    // Layer the headlands in a regular type grid, with white gaps for surf.
    const step = pitch * 1.46;
    sky.font = pitch * 1.75 + 'px "Geist Mono", monospace';
    for (let x = pitch / 2; x < w; x += pitch) {
      const u = x / w;
      const coast = limit(1 - u / .36);
      const ridge = horizon - h * coast * (.29 + .16 * cloud(u * 17, 3) + .07 * cloud(u * 59, 7));
      const bluff = horizon - h * limit(1 - u / .245) * (.19 + .19 * cloud(u * 25, 4));
      const island = horizon - h * limit(1 - Math.abs(u - .86) / .25) * (.07 + .11 * cloud(u * 23, 6));
      for (let y = step; y < h; y += step) {
        const texture = cloud(x / 50, y / 16) * .62 + cloud(x / 16, y / 8) * .38;
        let ink = 0;
        if (y > horizon) {
          const depth = (y - horizon) / (h - horizon);
          const reflection = Math.max(coast, limit(1 - Math.abs(x - cx) / (w * .24)));
          ink = (cloud(x / 47, y * .8) + .35 * reflection - .46) * (1 - depth) * 1.6;
        } else if (y >= Math.min(bluff, island)) {
          ink = .1 + texture * .94 + .22 * sin(x / 17 + y / 21);
        } else if (y >= ridge) {
          ink = .08 + texture * .52;
        }
        if (ink < .09) continue;
        sky.globalAlpha = limit(ink * 1.35);
        sky.fillStyle = '#111';
        const marks = y > horizon ? '..:~-==++' : '..:+*%#@@';
        sky.fillText(marks[floor(limit(ink) * 8)], x, y);
      }
    }
    sky.globalAlpha = 1;
    sky.textAlign = 'center';
    sky.fillStyle = '#111';
    for (const [x, y, size] of [[.13,.35,1.6],[.18,.29,2.1],[.22,.34,1.3],[.91,.25,1.4]]) {
      sky.font = pitch * size + 'px "Geist Mono", monospace';
      sky.fillText('\\_/', x * w, y * h);
    }
    waves = Array.from({ length: Math.floor(w * 0.34) }, () => ({
      x: random() * w,
      y: horizon + random() * (h - horizon) * 0.94,
      phase: random() * 6,
      width: 1 + floor(random() * 4),
    }));
  }

  function lighthouse() {
    sky.save();
    sky.translate(cx, cy);
    sky.scale(scale, scale);
    sky.textAlign = 'center';
    sky.textBaseline = 'middle';
    sky.font = '13px "Geist Mono", monospace';
    const cell = (col, row, ch, ink) => {
      sky.fillStyle = ink;
      sky.fillText(ch, col * 7.7, row * 12);
    };
    const line = (row, txt, ink, offset = 0) => {
      for (let i = 0; i < txt.length; i++) cell(i - (txt.length - 1) / 2 + offset, row, txt[i], ink);
    };
    const rock = ['#111', '#111', '#555', '#777', '#aaa'];
    const white = ['#444', '#888', '#aaa', '#bbb', '#999'];
    const stripeInk = ['#111', '#111', '#111', '#333', '#444'];
    // Tapered masonry, alternating paint bands and slit windows.
    for (let row = 5; row <= 23; row++) {
      const radius = 4.1 + (row - 5) * 0.146;
      sky.fillStyle = '#fff';
      sky.fillRect(-radius * 7.7 - 4, row * 12 - 6, radius * 15.4 + 8, 12.4);
      const stripe = (row >= 8 && row <= 10) || (row >= 16 && row <= 18);
      for (let col = -floor(radius); col <= floor(radius); col++) {
        const i = col / radius;
        const shade = Math.min(4, floor((i + 1) * 2.34 + random() * 0.58));
        const ch = (stripe ? ['@', '#', '#', '%', '*'] : ['#', '%', ':', '.', '+'])[shade];
        const slit = (row === 6 || row === 13 || row === 14 || row === 21) && col === -1;
        cell(col, row, slit ? '▮' : ch, slit ? '#111' : (stripe ? stripeInk : white)[shade]);
      }
    }
    sky.fillStyle = '#fff';
    sky.fillRect(-37, -20, 74, 65);
    line(-6, '+', '#111');
    line(-5, '/|\\', '#111');
    line(-4, '/+##+\\', '#111');
    line(-3, '._/##%%##\\_.', '#111');
    line(-2, '=+==========+=', '#111');
    line(-1, '|:.*+*.:|', '#111');
    line(0, '|+*#@#*+|', '#111');
    line(1, '|:.*+*.:|', '#111');
    line(2, '+--|=====|--+', '#111');
    line(3, '|::|:::::|::|', '#111');
    line(4, '+==#########==+', '#111');
    // The irregular reef uses the same type grid as the tower.
    for (let col = -32; col <= 32; col++) {
      const top = floor(21 + Math.abs(col) * 0.17 + cloud(col * 0.24, 16) * 2 + random() * 0.9);
      const end = floor(27.5 - Math.abs(col) * 0.044 + random() * 1.7);
      for (let row = top; row <= end; row++) {
        const shade = Math.min(4, floor((row - top) * 0.95 + random() * 2 + (col > 3 ? 0.7 : 0)));
        sky.fillStyle = '#fff';
        sky.fillRect(col * 7.7 - 4, row * 12 - 6, 8.2, 12.4);
        const marks = ['#', '%', '*', '+', '=', '~', ':', '.'];
        cell(col, row, marks[shade + floor(random() * 4)], rock[shade]);
      }
    }
    sky.restore();
  }

  function paint() {
    field.globalAlpha = 1;
    field.drawImage(still, 0, 0, w, h);
    const time = tick / 1000;
    const aim = pointer ? Math.atan2(pointer.y - cy, pointer.x - cx) : PI - 0.13 + 0.18 * sin(time * 0.44);
    angle += Math.atan2(sin(aim - angle), cos(aim - angle)) * (playing ? 0.17 : 1);
    const age = pulse ? (tick - pulse.start) / 1300 : 1;
    // Dither the beam instead of putting a solid triangle over the artwork.
    const a = cos(angle),
      b = sin(angle);
    const range = Math.min(w * (mobile ? .64 : .19), h * .72);
    const farX = cx + a * range,
      farY = cy + b * range;
    const margin = range * 0.147;
    const left = Math.max(0, floor((Math.min(cx, farX) - margin) / pitch));
    const top = Math.max(0, floor((Math.min(cy, farY) - margin) / pitch));
    for (let i = left; i * pitch < Math.min(w, Math.max(cx, farX) + margin); i++) {
      for (let j = top; j * pitch < Math.min(h, Math.max(cy, farY) + margin); j++) {
        const x = (i + 0.5) * pitch,
          y = (j + 0.5) * pitch;
        const d = (x - cx) * a + (y - cy) * b;
        const side = Math.abs((x - cx) * b - (y - cy) * a);
        const width = 8 * scale + d * 0.1;
        if (d < 0 || d >= range || side >= width) continue;
        const light = (1 - d / range) ** 0.63 * (1 - (0.7 * side) / width);
        field.globalAlpha = limit(light * .67);
        dot(field, x, y, pitch * (0.17 + light * 0.28), '#111');
      }
    }
    field.globalAlpha = 1;
    glow(field, cx, cy, scale * (67 + 4 * sin(time * 2) + 35 * limit(1 - age)), '#ffb43135');
    glow(field, cx, cy, scale * 24, '#ffb431aa');
    field.font = pitch * 1.95 + 'px "Geist Mono", monospace';
    for (const wave of waves) {
      const drift = wave.phase + time * 1.25;
      const x = wave.x + sin(drift) * pitch;
      const y = wave.y + cos(drift) * 2;
      const depth = (y - horizon) / (h - horizon);
      const light = Math.abs(x - cx) < (12 + depth * 120) * scale;
      if (depth < 0.28 && Math.abs(x - cx) < 220 * scale) continue;
      field.globalAlpha = limit((0.52 + 0.46 * sin(drift)) * (1 - depth) * (light ? 1.9 : 1));
      field.fillStyle = '#333';
      field.fillText('~'.repeat(wave.width), x, y);
    }
    if (age < 1) {
      field.globalAlpha = 1 - age;
      for (let i = 0; i < 42; i++) {
        const r = age ** 0.68 * pitch * 20;
        dot(
          field,
          pulse.x + cos((i * PI) / 21) * r,
          pulse.y + sin((i * PI) / 21) * r * (pulse.y > horizon ? 0.3 : 1),
          pitch * 0.36,
          '#111',
        );
      }
    }
    field.globalAlpha = 1;
  }

  function resize() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    mobile = w < 761;
    density = Math.min(2, devicePixelRatio || 1);
    for (const surface of [canvas, still]) {
      surface.width = Math.round(w * density);
      surface.height = Math.round(h * density);
      surface.getContext('2d').setTransform(density, 0, 0, density, 0, 0);
    }
    seed = 4991;
    for (let i = 0; i < noise.length; i++) noise[i] = random();
    pitch = Math.max(3.3, Math.min(7, h / 97));
    scale = Math.min(h / 655, w / (mobile ? 720 : 1090));
    cx = w * (mobile ? .70 : .815);
    horizon = h * .76;
    cy = horizon - scale * 310;
    landscape();
    lighthouse();
    angle = PI - 0.13;
    paint();
  }

  function loop(now) {
    if (w && h && now - last >= 1000 / 24) {
      tick += Math.min(now - last, 65);
      last = now;
      paint();
    }
    frame = requestAnimationFrame(loop);
  }
  function sync() {
    cancelAnimationFrame(frame);
    toggle.setAttribute('aria-label', playing ? 'Pause scene' : 'Animate scene');
    toggle.title = toggle.getAttribute('aria-label');
    toggle.classList.toggle('paused', !playing);
    if (visible && playing && !document.hidden) frame = requestAnimationFrame(loop);
    else if (w) paint();
  }
  function point(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  hero.addEventListener('pointermove', (e) => {
    if (!playing || e.pointerType === 'touch') return;
    pointer = point(e);
  });
  hero.addEventListener('pointerleave', () => {
    pointer = null;
  });
  canvas.addEventListener('click', (e) => {
    pointer = point(e);
    if (playing) pulse = { ...pointer, start: tick };
    else paint();
  });
  toggle.addEventListener('click', () => {
    playing = !playing;
    sync();
  });
  reduce.addEventListener('change', () => {
    playing = !reduce.matches;
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(canvas);
  new ResizeObserver(resize).observe(canvas);
  document.fonts.ready.then(resize);
  sync();
})();
