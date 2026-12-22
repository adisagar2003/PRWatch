// A dotted sky, a character-cell lighthouse and a separate moving layer for the light and sea.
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
  let stars,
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
    const unit = h / 580;
    const mx = cx + Math.min((w - cx) * 0.56, 205 * unit),
      my = h * 0.16;
    const night = sky.createLinearGradient(0, 0, 0, h);
    ['#0a0a14', '#131127', '#221338', '#321930', '#0c0b18', '#090910'].forEach((c, i) =>
      night.addColorStop([0, 0.24, 0.55, 0.72, 0.83, 1][i], c),
    );
    sky.fillStyle = night;
    sky.fillRect(0, 0, w, h);
    glow(sky, mx, my, 93 * unit, '#ffd8bf1f');

    // The same grid runs through the stars, clouds, mountains, moon and their reflection.
    for (let x = pitch / 2; x < w; x += pitch) {
      const u = (x - cx) / h;
      const ridge =
        0.773 - 0.065 * Math.abs(sin(6 * u)) - 0.07 * cloud(u * 12, 0) - 0.025 * cloud(u * 36, 1);
      const near = 0.79 - 0.057 * cloud(u * 11, 4) - 0.028 * cloud(u * 30, 5);
      const dune = 0.8 - 0.11 * cloud(10 * u, 9);
      for (let y = pitch / 2; y < h; y += pitch) {
        const v = y / h;
        const nx = u * 6,
          ny = (v + 0.26 * u) * 13;
        const n =
          cloud(nx, ny) * 0.52 +
          cloud(nx * 2, ny * 2) * 0.26 +
          cloud(nx * 4, ny * 4) * 0.14 +
          cloud(nx * 9, ny * 9) * 0.08;
        const ramp = limit((v - 0.33) * 2.3);
        let r = 0.1 + 0.16 * ramp + random() * 0.065;
        let ink = v < 0.3 ? '#625190' : v < 0.47 ? '#965da4' : '#e584a7';
        // Ragged edges with a brighter underside, and long strips of low cloud.
        const band = 0.4 + 0.1 * sin(10 * u + 2) + 0.045 * cos(19 * u);
        const bank = Math.max(0.0, 1 - Math.abs(v - band) * 4.9);
        const plume = n + bank * 0.23 + ramp * 0.08 - 0.65 - 0.34 * limit((0.29 - v) * 8);
        if (plume > 0) {
          r = 0.18 + Math.min(0.28, plume * 1.95);
          ink = plume > 0.21 ? '#ffc3bb' : plume > 0.14 ? '#ff92ab' : plume > 0.07 ? '#d472aa' : '#9854a1';
        }
        if (v > 0.48 && v < 0.78) {
          const haze = limit((v - 0.48) * 4.3 + (cloud(u * 7, v * 82) - 0.55) * 0.52);
          r = Math.max(r, haze * 0.46);
          if (haze > 0.52) ink = haze > 0.85 ? '#ffb190' : '#fc879c';
        }
        if (v > ridge) {
          r = 0.15 + random() * 0.12;
          ink = '#77488f';
        }
        if (v > near) {
          r = 0.14 + random() * 0.1;
          ink = '#594079';
        }
        if (v > dune && v < 0.78 && Math.abs(u) > 0.23 && random() < 0.11) {
          ink = random() > 0.45 ? '#ffd191' : '#f88687';
          r = 0.32;
        }
        if (y >= horizon) {
          const depth = limit((y - horizon) / (h - horizon));
          r = (0.08 + 0.29 * cloud(6 * u + sin(y) * 0.2, y * 0.45)) * (1 - depth);
          ink = depth < 0.14 ? '#e2809b' : '#8764b7';
        }
        const moon = Math.hypot(x - mx, y - my);
        if (moon < 65 * unit) r *= 0.36 + 0.64 * limit((moon / unit - 32) / 33);
        if (moon < 30 * unit) {
          if (Math.hypot(x - mx - 12 * unit, y - my + 10 * unit) > 29 * unit) {
            ink = '#fff0c6';
            r = 0.48;
          } else {
            ink = '#554674';
            r = 0.08;
          }
        }
        dot(sky, x, y, r * pitch, ink);
      }
    }
    // Give the tower a clear, dark silhouette against the pink clouds.
    glow(sky, cx, cy + scale * 115, scale * 156, '#100d22c9');
    stars = Array.from({ length: Math.ceil((w * h) / 4000) }, () => ({
      x: random() * w,
      y: random() * h * 0.57,
      phase: random() * 6,
      big: random() > 0.91,
    }));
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
    const rock = ['#ed8399', '#9e5886', '#73518d', '#5a4375', '#383257'];
    const white = ['#ffebb9', '#ffcebf', '#e494ad', '#a370a0', '#5e5484'];
    const red = ['#ffa098', '#ff7888', '#d55681', '#923f73', '#622f60'];
    // Tapered masonry, alternating paint bands and slit windows.
    for (let row = 5; row <= 23; row++) {
      const radius = 4.1 + (row - 5) * 0.146;
      sky.fillStyle = '#100e20';
      sky.fillRect(-radius * 7.7 - 4, row * 12 - 6, radius * 15.4 + 8, 12.4);
      const stripe = (row >= 8 && row <= 10) || (row >= 16 && row <= 18);
      for (let col = -floor(radius); col <= floor(radius); col++) {
        const i = col / radius;
        const shade = Math.min(4, floor((i + 1) * 2.34 + random() * 0.58));
        const ch = ['#', '%', '*', '+', ':'][shade];
        const slit = (row === 6 || row === 13 || row === 14 || row === 21) && col === -1;
        cell(col, row, slit ? '▮' : ch, slit ? '#ffbd74' : (stripe ? red : white)[shade]);
      }
    }
    sky.fillStyle = '#100e20';
    sky.fillRect(-37, -20, 74, 65);
    line(-6, '+', '#fff0d4');
    line(-5, '/|\\', '#ffb6a5');
    line(-4, '/+##+\\', '#fa98a0');
    line(-3, '._/##%%##\\_.', '#fc839b');
    line(-2, '=+==========+=', '#ffb6b3');
    line(-1, '|:.*+*.:|', '#ffb987');
    line(0, '|+*#@#*+|', '#fff1ba');
    line(1, '|:.*+*.:|', '#ffcc99');
    line(2, '+--|=====|--+', '#ffbdad');
    line(3, '|::|:::::|::|', '#dd90aa');
    line(4, '+==#########==+', '#ffbea7');
    // The irregular reef uses the same type grid as the tower.
    for (let col = -32; col <= 32; col++) {
      const top = floor(21 + Math.abs(col) * 0.17 + cloud(col * 0.24, 16) * 2 + random() * 0.9);
      const end = floor(27.5 - Math.abs(col) * 0.044 + random() * 1.7);
      for (let row = top; row <= end; row++) {
        const shade = Math.min(4, floor((row - top) * 0.95 + random() * 2 + (col > 3 ? 0.7 : 0)));
        sky.fillStyle = '#0d0c1c';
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
    for (const star of stars) {
      field.globalAlpha = 0.72 + 0.28 * sin(star.phase + time * 1.3);
      if (star.big) {
        field.font = pitch * 2.6 + 'px monospace';
        field.fillStyle = '#ffe2ca';
        field.fillText('+', star.x, star.y);
      } else dot(field, star.x, star.y, 1.2, '#ffe2fa');
    }
    // Dither the beam instead of putting a solid triangle over the artwork.
    const a = cos(angle),
      b = sin(angle);
    const range = Math.min(w * 0.63, h * 1.02);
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
        field.globalAlpha = limit(light * 1.6);
        dot(field, x, y, pitch * (0.17 + light * 0.28), '#ffe4a7');
      }
    }
    field.globalAlpha = 1;
    glow(field, cx, cy, scale * (67 + 4 * sin(time * 2) + 35 * limit(1 - age)), '#ffad61a8');
    glow(field, cx, cy, scale * 24, '#ffdc80bc');
    field.font = pitch * 1.95 + 'px "Geist Mono", monospace';
    for (const wave of waves) {
      const drift = wave.phase + time * 1.25;
      const x = wave.x + sin(drift) * pitch;
      const y = wave.y + cos(drift) * 2;
      const depth = (y - horizon) / (h - horizon);
      const light = Math.abs(x - cx) < (12 + depth * 120) * scale;
      if (depth < 0.28 && Math.abs(x - cx) < 220 * scale) continue;
      field.globalAlpha = limit((0.52 + 0.46 * sin(drift)) * (1 - depth) * (light ? 1.9 : 1));
      field.fillStyle = light ? '#ffbe76' : wave.phase < 3 ? '#ef90b3' : '#9a85dc';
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
          '#ffdeaf',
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
    scale = h / 594;
    cx = mobile ? w * 0.55 : w / 2 + Math.min(w * 0.244, 338);
    cy = h * 0.275;
    horizon = h * 0.78;
    landscape();
    lighthouse();
    angle = PI - 0.13;
    paint();
  }

  function loop(now) {
    if (now - last >= 1000 / 24) {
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
