// Adapted from the supplied AB_R19/portal-a.js and b.js.
// Numerical kernels stay independent of the roster and editor lifecycle.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / Math.max(1e-5, b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const TAU = Math.PI * 2,
  exp = Math.exp;
const RGB = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const toHex = (rgb) =>
  "#" + rgb.map((x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, "0")).join("");
const col = (c) => `rgb(${c.map(Math.round).join(",")})`;
const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
function isLightTheme() {
  return document.documentElement.dataset.theme === "light";
}
function buildPetFieldColors(accentHex, palette) {
  const acc = RGB(accentHex);
  const hi = RGB(palette[2] || "#c3abff");
  const sig = RGB(palette[3] || "#5eead4");
  if (isLightTheme()) {
    return [
      toHex(blend([235, 233, 226], acc, 0.06)),
      accentHex,
      toHex(blend(acc, [255, 255, 255], 0.36)),
      toHex(blend(sig, [40, 34, 68], 0.35)),
      "#ffffff",
    ];
  }
  return [
    toHex(blend([7, 6, 13], acc, 0.14)),
    toHex(blend(acc, [185, 165, 255], 0.24)),
    toHex(blend(hi, [255, 255, 255], 0.3)),
    toHex(blend(sig, acc, 0.45)),
    "#f6f3ff",
  ];
}

export function extract(im) {
  const cv = document.createElement("canvas");
  cv.width = 48;
  cv.height = 48;
  const c2 = cv.getContext("2d");
  c2.drawImage(im, 0, 0, 48, 48);
  const data = c2.getImageData(0, 0, 48, 48).data;
  const darks = [],
    mids = [],
    lights = [],
    vivid = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 180) continue;
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    const max = Math.max(r, g, b),
      min = Math.min(r, g, b);
    const lum = r * 0.299 + g * 0.587 + b * 0.114;
    const sat = max > 0 ? (max - min) / max : 0;
    if (lum < 95) darks.push([r, g, b]);
    else if (sat > 0.28 && lum >= 80 && lum <= 210) vivid.push([r, g, b]);
    else if (lum > 185) lights.push([r, g, b]);
    else mids.push([r, g, b]);
  }
  const avg = (arr, fb) =>
    arr.length
      ? toHex(
          arr.reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]).map((x) => x / arr.length),
        )
      : fb;
  const cDark = avg(darks, "#352459");
  const cMain = avg(vivid.length ? vivid : mids, "#7959c5");
  const cSoft = avg(lights.length ? lights : mids, "#c4b5f5");
  // Derive complementary luminous signal tint from extracted main hue
  const mainRgb = RGB(cMain);
  const cAccent = mainRgb[0] > mainRgb[2] + 30 ? "#f0a672" : "#5eead4";
  return [cDark, cMain, cSoft, cAccent];
}
export function atmosphere(canvasNode, moving, getPalette, state) {
  let offset = NaN;
  const positions = new Map(),
    deck = document.getElementById("carousel");
  const wrapper = document.querySelector("#lobby");
  let time = 0,
    stable = false,
    portalProgress = 0,
    wheelUntil = 0,
    drag = null,
    last = 0,
    raf = 0;
  const audioBands = [0, 0, 0];
  const getActivePalette = () => {
    const p = getPalette();
    return buildPetFieldColors(p.colors[p.active ?? 1], p.colors).map(RGB);
  };
  let canvas,
    ctx,
    w = innerWidth,
    h = innerHeight,
    dpr = 1;
  const mouse = { x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0, active: 0, onBg: false };
  const trails = [],
    ripples = [];
  let lastFlow = null;

  const N = 7200;
  const points = new Float32Array(N * 11);
  const seed = (i) => {
    const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  for (let i = 0; i < N; i++) {
    const j = Math.floor(i / 4),
      l = i % 4,
      z = 1 - (2 * (j + 0.5)) / (N / 4);
    const a = j * 2.399963229728653 + l * 0.82,
      ss = Math.sqrt(Math.max(0, 1 - z * z));
    const x = ss * Math.cos(a),
      y = ss * Math.sin(a),
      k = i * 11;
    points[k] = x;
    points[k + 1] = y;
    points[k + 2] = z;
    points[k + 3] = 0.8 + l * 0.058 + seed(i + 8) * 0.026;
    points[k + 4] = Math.sin(3.1 * x + 4.3 * y - 2.7 * z);
    points[k + 5] = Math.cos(3.1 * x + 4.3 * y - 2.7 * z);
    points[k + 6] = Math.sin(-5.5 * x + 2.5 * y + 4.8 * z);
    points[k + 7] = Math.cos(-5.5 * x + 2.5 * y + 4.8 * z);
    points[k + 8] = Math.sin(9 * x - 8 * y + 6 * z + l * 0.45);
    points[k + 9] = Math.cos(9 * x - 8 * y + 6 * z + l * 0.45);
    points[k + 10] = seed(i + 33);
  }
  const bins = Array.from({ length: 12 }, () => new Float32Array(N * 2));
  const binLen = new Int32Array(12);

  const meshU = [0.85, 0.99],
    rows = 16,
    cols = 48;
  const mesh = new Float32Array(meshU.length * rows * cols * 10);
  for (let l = 0; l < meshU.length; l++) {
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const p = ((j + 0.6) / (rows + 0.2)) * Math.PI,
          a = (i / cols) * TAU + l * 0.16;
        const z = Math.cos(p),
          x = Math.sin(p) * Math.cos(a),
          y = Math.sin(p) * Math.sin(a);
        const k = ((l * rows + j) * cols + i) * 10;
        mesh[k] = x;
        mesh[k + 1] = y;
        mesh[k + 2] = z;
        mesh[k + 3] = meshU[l];
        mesh[k + 4] = Math.sin(3.1 * x + 4.3 * y - 2.7 * z);
        mesh[k + 5] = Math.cos(3.1 * x + 4.3 * y - 2.7 * z);
        mesh[k + 6] = Math.sin(-5.5 * x + 2.5 * y + 4.8 * z);
        mesh[k + 7] = Math.cos(-5.5 * x + 2.5 * y + 4.8 * z);
        mesh[k + 8] = Math.sin(9 * x - 8 * y + 6 * z + l * 0.67);
        mesh[k + 9] = Math.cos(9 * x - 8 * y + 6 * z + l * 0.67);
      }
    }
  }
  const meshOut = new Float32Array(meshU.length * rows * cols * 4);
  const GX = 40,
    GY = 24,
    flowGrid = new Float32Array(GX * GY * 2),
    flowTarget = new Float32Array(GX * GY * 2);
  let flowEnergy = 0;

  let colors = [],
    themeKey = "",
    contraction = 0,
    modeTime = 0;
  let phase = "idle",
    phaseStart = 0,
    phaseFrom = 0,
    phaseColors = null,
    phaseTo = null,
    opacityWave = 1;
  let quality = 1,
    framesSlow = 0,
    framesFast = 0,
    lastPaint = 0;
  function updateTheme(dt, subject) {
    const pal = getActivePalette(subject);
    const key = (isLightTheme() ? "L:" : "D:") + pal.flat().join(",");
    const held = !!drag?.moved || performance.now() < wheelUntil;
    modeTime += dt;
    if (stable) {
      colors = pal;
      themeKey = key;
      contraction = 0;
      opacityWave = 1;
      phase = "idle";
      return;
    }
    const easeS = (x) => {
      x = clamp(x, 0, 1);
      return x * x * (3 - 2 * x);
    };
    if (!themeKey) {
      themeKey = key;
      colors = pal;
    }
    if (held && phase !== "closing" && phase !== "hold") {
      phase = "closing";
      phaseStart = modeTime;
      phaseFrom = contraction;
      phaseColors = colors.map((c) => c.slice());
    }
    if (!held && phase === "idle" && key !== themeKey) {
      phase = "closing";
      phaseStart = modeTime;
      phaseFrom = contraction;
      phaseColors = colors.map((c) => c.slice());
    }
    if (phase === "closing") {
      contraction = mix(phaseFrom, 1, easeS((modeTime - phaseStart) / 210));
      if (contraction >= 0.999) {
        contraction = 1;
        phase = "hold";
        phaseStart = modeTime;
        phaseColors = colors.map((c) => c.slice());
      }
    }
    if (phase === "hold" && !held) {
      phase = "color";
      phaseStart = modeTime;
      phaseColors = colors.map((c) => c.slice());
      phaseTo = pal;
      themeKey = key;
    }
    if (phase === "color") {
      if (key !== themeKey) {
        phaseColors = colors.map((c) => c.slice());
        phaseStart = modeTime;
        phaseTo = pal;
        themeKey = key;
      }
      const t = easeS((modeTime - phaseStart) / 180);
      colors = phaseColors.map((c, i) => blend(c, phaseTo[i], t));
      if (t >= 1) {
        phase = "open";
        phaseStart = modeTime;
      }
    }
    if (phase === "open") {
      if (key !== themeKey) {
        phase = "closing";
        phaseStart = modeTime;
        phaseFrom = contraction;
      } else {
        contraction = 1 - easeS((modeTime - phaseStart) / 480);
        if (contraction <= 0.001) {
          contraction = 0;
          phase = "idle";
        }
      }
    }
    opacityWave = Math.pow(1 - contraction, 1.2);
  }

  let hasFlow = false;
  function flowField(dtSec) {
    // Spring-smoothed pointer advection so background fluid interaction stays silky 60/120fps!
    const kPtr = 1 - exp(-dtSec * 20);
    const nx = mix(mouse.x, mouse.tx, kPtr),
      ny = mix(mouse.y, mouse.ty, kPtr);
    const instVx = (nx - mouse.x) / Math.max(0.004, dtSec);
    const instVy = (ny - mouse.y) / Math.max(0.004, dtSec);
    mouse.vx = mix(mouse.vx, clamp(instVx * 0.24, -220, 220), 1 - exp(-dtSec * 16));
    mouse.vy = mix(mouse.vy, clamp(instVy * 0.24, -220, 220), 1 - exp(-dtSec * 16));
    mouse.x = nx;
    mouse.y = ny;

    if (!stable && mouse.onBg && mouse.active && Math.hypot(mouse.vx, mouse.vy) > 9) {
      if (!lastFlow || Math.hypot(mouse.x - lastFlow.x, mouse.y - lastFlow.y) > 9) {
        trails.push({ x: mouse.x, y: mouse.y, vx: mouse.vx, vy: mouse.vy, t: time });
        if (trails.length > 16) trails.shift();
        lastFlow = { x: mouse.x, y: mouse.y, t: time };
      }
    }

    while (trails.length && time - trails[0].t > 1.75) trails.shift();
    while (ripples.length && time - ripples[0].t > 2.6) ripples.shift();
    const activeSources = trails.length > 0 || ripples.length > 0;
    if (!activeSources && flowEnergy < 0.15) {
      hasFlow = false;
      return;
    }

    hasFlow = true;
    const smoothK = 1 - exp(-dtSec * 15);
    let maxMag = 0;
    for (let j = 0; j < GY; j++) {
      const y = (j * h) / (GY - 1);
      for (let i = 0; i < GX; i++) {
        const x = (i * w) / (GX - 1);
        let fx = 0,
          fy = 0;
        for (let ti = 0; ti < trails.length; ti++) {
          const a = trails[ti];
          const age = time - a.t;
          const fadeIn = Math.min(1, age * 14);
          const xx = x - a.x - a.vx * age * 0.45,
            yy = y - a.y - a.vy * age * 0.45;
          const spread = 195 + age * 155;
          const k = fadeIn * exp(-(xx * xx + yy * yy) / (spread * spread)) * exp(-age * 1.48);
          if (k < 0.004) continue;
          const norm = Math.max(1, Math.hypot(a.vx, a.vy)),
            pnx = -a.vy / norm,
            pny = a.vx / norm;
          const cross = xx * pnx + yy * pny,
            fan = Math.tanh(cross / 74) * Math.min(76, norm * 0.38);
          fx += (a.vx * 0.36 + pnx * fan - yy * 0.06) * k;
          fy += (a.vy * 0.36 + pny * fan + xx * 0.06) * k;
        }
        for (let ri = 0; ri < ripples.length; ri++) {
          const a = ripples[ri];
          const age = time - a.t,
            dx = x - a.x,
            dy = y - a.y,
            d = Math.hypot(dx, dy);
          const q = d - age * 460,
            g = exp(-(q * q) / (2 * 74 * 74)) * exp(-age * 1.15) * Math.cos(q / 32) * 28;
          if (d > 1) {
            fx += (dx / d) * g;
            fy += (dy / d) * g;
          }
        }
        const idx = (j * GX + i) * 2;
        const tx = 165 * Math.tanh(fx / 165),
          ty = 165 * Math.tanh(fy / 165);
        flowTarget[idx] = tx;
        flowTarget[idx + 1] = ty;
        const gx = flowGrid[idx] + (tx - flowGrid[idx]) * smoothK;
        const gy = flowGrid[idx + 1] + (ty - flowGrid[idx + 1]) * smoothK;
        flowGrid[idx] = gx;
        flowGrid[idx + 1] = gy;
        const m = Math.abs(gx) + Math.abs(gy);
        if (m > maxMag) maxMag = m;
      }
    }
    flowEnergy = maxMag;
  }
  function flowAt(x, y, k) {
    const u = clamp((x / Math.max(1, w)) * (GX - 1), 0, GX - 1.001);
    const v = clamp((y / Math.max(1, h)) * (GY - 1), 0, GY - 1.001);
    const a = Math.floor(u),
      b = Math.floor(v),
      f = u - a,
      g = v - b,
      idx = (b * GX + a) * 2 + k;
    return mix(
      mix(flowGrid[idx], flowGrid[idx + 2], f),
      mix(flowGrid[idx + GX * 2], flowGrid[idx + GX * 2 + 2], f),
      g,
    );
  }

  function paint(dt, subject) {
    updateTheme(dt, subject);
    const light = isLightTheme();
    const pFade = 1 - smoothstep(0.18, 0.9, portalProgress);
    const pImplode = smoothstep(0.0, 0.72, portalProgress);

    ctx.clearRect(0, 0, w, h);
    if (pFade < 0.01) return;

    const only = false;
    const cx = w * 0.5,
      cy = h * 0.49;
    const baseR = Math.min(w * 0.43, h * (only ? 0.43 : 0.51));
    // Smoothly implode wavefield into the exact center Optical Core Orb radius (~135px) during A->B transition!
    const orbR = clamp(h * 0.138, 118, 140);
    const R = mix(baseR, orbR, pImplode);

    // Unified ambient backdrop (fades out cleanly during A->B so Space B reveals right behind it!)
    const bgAlpha = 1 - smoothstep(0.08, 0.7, portalProgress);
    if (bgAlpha > 0.008) {
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.74);
      if (light) {
        grad.addColorStop(0, col(blend(colors[0], [255, 255, 255], 0.55)));
        grad.addColorStop(0.56, col(colors[0]));
        grad.addColorStop(1, col(blend(colors[0], colors[3], 0.1)));
      } else {
        grad.addColorStop(0, col(blend(colors[0], colors[1], 0.16)));
        grad.addColorStop(0.54, col(colors[0]));
        grad.addColorStop(1, "#06050c");
      }
      ctx.globalAlpha = bgAlpha;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    const waveOp = opacityWave * pFade;
    if (waveOp < 0.01) return;

    flowField(dt / 1000);
    const t = time;
    const sx = Math.sin(t * 0.88),
      cx1 = Math.cos(t * 0.88),
      sy = Math.sin(t * 0.63),
      cy1 = Math.cos(t * 0.63);
    const sh = Math.sin(t * 1.7),
      ch = Math.cos(t * 1.7);
    const angle = t * 0.13 + pImplode * 0.85,
      sa = Math.sin(angle),
      ca = Math.cos(angle);
    const tilt = 0.15 * Math.sin(t * 0.3),
      st = Math.sin(tilt),
      ct = Math.cos(tilt);
    const rad = R * (1 - 0.9 * contraction);
    const lim = quality === 1 ? N : Math.floor(N * quality);
    binLen.fill(0);

    for (let i = 0; i < lim; i++) {
      const k = i * 11,
        x = points[k],
        y = points[k + 1],
        z = points[k + 2],
        u = points[k + 3];
      let wave =
        0.064 * (1 + audioBands[0] * 1.5) * (points[k + 4] * cx1 + points[k + 5] * sx) +
        0.044 * (1 + audioBands[1]) * (points[k + 6] * cy1 + points[k + 7] * sy) +
        0.015 * (1 + audioBands[2]) * (points[k + 8] * ch + points[k + 9] * sh) +
        0.02 * Math.sin(13 * u - 1.4 * t + 3 * x - 2 * z);
      wave *= 1 - pImplode * 0.65;
      const rx = x * ca - z * sa;
      let rz = x * sa + z * ca;
      const ry = y * ct - rz * st;
      rz = y * st + rz * ct;
      const rr = mix(u, 1.0, pImplode * 0.72) + wave * (0.64 + 0.36 * u),
        dep = rz * rr,
        sc = 1 / (1 - dep * 0.2);
      let xx = cx + rx * rr * rad * sc,
        yy = cy + ry * rr * rad * sc;
      if (!stable && hasFlow) {
        const fx = flowAt(xx, yy, 0),
          fy = flowAt(xx, yy, 1);
        const strength = Math.min(1, Math.hypot(fx, fy) / 140),
          scatter = points[k + 10] - 0.5;
        xx += fx + fy * scatter * strength * 0.72;
        yy += fy - fx * scatter * strength * 0.72;
      }
      if (xx < 0 || xx > w || yy < 0 || yy > h) continue;
      const rim = 1 - Math.abs(rz),
        lgt = clamp(rim * 0.64 + Math.abs(wave) * 1.5 + points[k + 10] * 0.23, 0, 1);
      const level = lgt > 0.76 ? 2 : lgt > 0.46 ? 1 : 0,
        zone = rx + ry * 0.5 + wave * 2 > 0 ? 1 : 0;
      const bi = (dep > 0 ? 6 : 0) + zone * 3 + level;
      const pos = binLen[bi];
      bins[bi][pos] = xx;
      bins[bi][pos + 1] = yy;
      binLen[bi] = pos + 2;
    }

    ctx.globalAlpha = waveOp;
    ctx.globalCompositeOperation = light ? "source-over" : "screen";

    for (let v = 0; v < meshOut.length / 4; v++) {
      const k = v * 10,
        x = mesh[k],
        y = mesh[k + 1],
        z = mesh[k + 2],
        u = mesh[k + 3];
      const wave =
        (0.064 * (1 + audioBands[0] * 1.5) * (mesh[k + 4] * cx1 + mesh[k + 5] * sx) +
          0.044 * (1 + audioBands[1]) * (mesh[k + 6] * cy1 + mesh[k + 7] * sy) +
          0.015 * (1 + audioBands[2]) * (mesh[k + 8] * ch + mesh[k + 9] * sh) +
          0.02 * Math.sin(13 * u - 1.4 * t + 3 * x - 2 * z)) *
        (1 - pImplode * 0.65);
      const rx = x * ca - z * sa;
      let rz = x * sa + z * ca;
      const ry = y * ct - rz * st;
      rz = y * st + rz * ct;
      const rr = mix(u, 1.0, pImplode * 0.72) + wave * (0.64 + 0.36 * u),
        dep = rz * rr,
        sc = 1 / (1 - dep * 0.2);
      const xx = cx + rx * rr * rad * sc,
        yy = cy + ry * rr * rad * sc;
      meshOut[v * 4] = xx + (!stable && hasFlow ? flowAt(xx, yy, 0) : 0);
      meshOut[v * 4 + 1] = yy + (!stable && hasFlow ? flowAt(xx, yy, 1) : 0);
      meshOut[v * 4 + 2] = rz;
      meshOut[v * 4 + 3] = Math.abs(wave);
    }

    for (let band = 0; band < 4; band++) {
      ctx.beginPath();
      for (let l = 0; l < meshU.length; l++) {
        for (let j = 0; j < rows; j++) {
          for (let i = 0; i < cols; i++) {
            const v = (l * rows + j) * cols + i,
              k = v * 4,
              z = meshOut[k + 2],
              f = meshOut[k + 3];
            const b =
              (Math.abs(z) < 0.3 ? 2 : Math.abs(z) < 0.63 ? 1 : 0) + (f > 0.13 && Math.abs(z) < 0.45 ? 1 : 0);
            if (b !== band) continue;
            const q = ((l * rows + j) * cols + ((i + 1) % cols)) * 4;
            ctx.moveTo(meshOut[k], meshOut[k + 1]);
            ctx.lineTo(meshOut[q], meshOut[q + 1]);
          }
        }
      }
      const c = band === 3 ? colors[4] : band === 2 ? colors[2] : band === 1 ? colors[1] : colors[3];
      const al = light ? [0.05, 0.11, 0.2, 0.34][band] : [0.045, 0.11, 0.23, 0.42][band];
      ctx.strokeStyle = `rgba(${c.map(Math.round).join(",")},${al})`;
      ctx.lineWidth = band === 3 ? 0.95 : 0.55;
      ctx.stroke();
    }

    for (let b = 0; b < 12; b++) {
      const len = binLen[b];
      if (!len) continue;
      const lev = b % 3,
        front = b >= 6,
        zone = Math.floor(b / 3) % 2;
      const c = lev === 2 ? (light ? colors[1] : colors[4]) : lev === 1 ? colors[2] : colors[zone ? 1 : 3];
      const alpha = (
        front
          ? light
            ? [0.22, 0.38, 0.58]
            : [0.34, 0.58, 0.88]
          : light
            ? [0.1, 0.2, 0.34]
            : [0.16, 0.3, 0.5]
      )[lev];
      ctx.fillStyle = `rgba(${c.map(Math.round).join(",")},${alpha})`;
      const size =
        (lev === 2 ? 1.56 : lev === 1 ? 1.12 : 0.78) *
        (1 + audioBands[2] * 0.35) *
        clamp(R / 410, 0.88, 1.32);
      const arr = bins[b];
      ctx.beginPath();
      for (let j = 0; j < len; j += 2) ctx.rect(arr[j], arr[j + 1], size, size);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }

  function resize() {
    if (!canvas) return;
    w = innerWidth;
    h = innerHeight;
    dpr = Math.min(devicePixelRatio || 1, 1.25);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!mouse.x) {
      mouse.x = mouse.tx = w * 0.5;
      mouse.y = mouse.ty = h * 0.5;
    }
  }

  function frame(ts) {
    raf = 0;
    if (wrapper.hidden || document.hidden || document.body.dataset.suspended) return;
    const raw = ts - last || 16,
      dt = clamp(raw, 1, 55);
    last = ts;
    stable = !moving();
    if (!stable) time += dt / 1000;
    if (raw > 36) {
      framesSlow++;
      framesFast = 0;
    } else {
      framesFast++;
      framesSlow = Math.max(0, framesSlow - 1);
    }
    if (framesSlow > 45) {
      quality = Math.max(0.65, quality - 0.1);
      framesSlow = 0;
    }
    if (framesFast > 180) {
      quality = Math.min(1, quality + 0.1);
      framesFast = 0;
    }
    paint(dt);
    const { cards, index, focus, slide } = state();
    const items = cards.map((card, id) => ({ id, real: id === index })),
      pinned = focus ? index : -1;
    const target = clamp(index + slide, 0, cards.length - 1),
      focusDt = clamp(raw, 1, 160);
    if (!Number.isFinite(offset) || stable) offset = target;
    offset = mix(offset, target, 1 - exp(-focusDt / 95));
    if (Math.abs(offset - target) < 0.0005) offset = target;
    const r = deck.getBoundingClientRect();
    let ch = Math.min(r.height * 0.8, w * 0.34),
      cw = ch,
      fy = r.height * 0.51;
    // Redesigned Landscape 1.66:1 Exhibition Spread when Focused!
    let fw = Math.min(w * 0.74, r.height * 1.48);
    let fh = Math.min(r.height * 0.84, fw / 1.66);
    if (w < 900) {
      ch = Math.min(r.height * 0.74, w * 0.66);
      cw = ch;
      fw = w * 0.95;
      fh = r.height * 0.9;
    }

    const goals = [],
      xs = [0];
    for (const p of items) {
      const q = positions.get(p.id) || { f: 0 };
      q.f = mix(q.f || 0, p.id === pinned ? 1 : 0, stable ? 1 : 1 - exp(-focusDt / 72));
      if (Math.abs(q.f - (p.id === pinned ? 1 : 0)) < 0.002) q.f = p.id === pinned ? 1 : 0;
      positions.set(p.id, q);
    }
    const globalFocus = Math.max(0, ...Array.from(positions.values(), (v) => v.f || 0));

    for (let i = 0; i < items.length; i++) {
      const p = items[i],
        e = cards[p.id],
        q = positions.get(p.id);
      const d = i - offset,
        ad = Math.abs(d);
      const lens = 0.18 + 0.82 / Math.pow(1 + 1.65 * ad * ad, 0.92);
      let s = lens * (1 - 0.36 * globalFocus * (1 - q.f));
      if (p.add) s *= 0.72;
      const ww = mix(cw * s, fw, q.f),
        hh = mix(ch * s, fh, q.f);
      const rot = clamp(d * 4.2, -9, 9) * (1 - q.f),
        a = (rot * Math.PI) / 180;
      const half = (Math.abs(Math.cos(a)) * ww + Math.abs(Math.sin(a)) * hh) / 2 + 24;
      goals.push({ p, e, q, ww, hh, rot, half, y: fy + Math.min(ad, 4) * ch * 0.018 * (1 - q.f) });
      if (i)
        xs[i] =
          xs[i - 1] +
          goals[i - 1].half +
          half +
          Math.max(16, w * 0.014) +
          46 * Math.max(q.f, goals[i - 1].q.f);
    }
    const lo = Math.floor(clamp(offset, 0, Math.max(0, items.length - 1)));
    const hi = Math.min(items.length - 1, lo + 1);
    const center = items.length ? mix(xs[lo] || 0, xs[hi] || 0, offset - lo) : 0;

    // Continuous Portal A -> B Aperture Dive Transformation!
    const pDive = smoothstep(0.0, 0.78, portalProgress);
    const orbDia = clamp(h * 0.275, 238, 278);
    const orbRelY = h * 0.49 - r.top;

    for (let i = 0; i < goals.length; i++) {
      const { p, e, q, ww, hh, rot, half, y } = goals[i];
      let x = w * 0.5 + xs[i] - center;
      let yy = y,
        wNow = ww,
        hNow = hh,
        cardOp = 1,
        radius = "14px";

      if (portalProgress > 0.001) {
        const isHeroCard = p.real;
        if (isHeroCard) {
          // Shared Companion Card morphs seamlessly into Space B's center Optical Meniscus Orb!
          x = mix(x, w * 0.5, pDive);
          yy = mix(yy, orbRelY, pDive);
          wNow = mix(ww, orbDia, pDive);
          hNow = mix(hh, orbDia, pDive);
          radius = Math.round(mix(14, orbDia * 0.5, pDive)) + "px";
          cardOp = 1 - smoothstep(0.28, 0.74, portalProgress);
        } else {
          const dir = x >= w * 0.5 ? 1 : -1;
          x += dir * pDive * 140;
          cardOp = 1 - smoothstep(0.0, 0.42, portalProgress);
        }
      }

      e.style.width = wNow.toFixed(1) + "px";
      e.style.height = hNow.toFixed(1) + "px";
      e.style.opacity = cardOp.toFixed(3);
      e.style.setProperty("--card-radius", radius);
      e.style.transform = `translate3d(${(x - wNow / 2).toFixed(1)}px,${(yy - hNow / 2).toFixed(1)}px,0) rotate(${(rot * (1 - pDive)).toFixed(2)}deg)`;

      const ph = e.phys,
        dist = Math.abs(i - offset),
        peripheral = clamp(dist * 1.8, 0, 1) * (1 - q.f) * (1 - pDive);
      if (ph) {
        const hoverable = !stable && !drag?.moved && (!pinned || p.id !== pinned) && portalProgress < 0.01;
        const tx = hoverable ? ph.tx : 0,
          ty = hoverable ? ph.ty : 0,
          tz = hoverable ? ph.tz : 0;
        const stepT = Math.min(dt / 1000, 0.032);
        for (const key of ["x", "y", "z"]) {
          const v = "v" + key,
            g = key === "x" ? tx : key === "y" ? ty : tz;
          ph[v] += (g - ph[key]) * 210 * stepT;
          ph[v] *= exp(-9 * stepT);
          ph[key] += ph[v] * stepT;
        }
        let bob = 0,
          rotWave = 0;
        if (!stable && peripheral > 0) {
          bob = peripheral * (13 * Math.sin(time * 1.05 + i * 1.4) + 3.5 * Math.sin(time * 0.61 + i * 0.8));
          rotWave = peripheral * (3.2 * Math.sin(time * 0.85 + i * 1.7));
          for (const rp of ripples) {
            const age = time - rp.t,
              dx = x - rp.x,
              dy = r.top + yy - rp.y,
              dd = Math.hypot(dx, dy);
            const vv = dd - age * 480,
              k = exp(-(vv * vv) / (2 * 72 * 72)) * exp(-age * 1.25) * Math.cos(vv / 30);
            bob += peripheral * k * 12;
            rotWave += peripheral * k * 3.5 * (dx >= 0 ? 1 : -1);
          }
        }
        e.style.setProperty("--rx", stable ? "0deg" : ph.x.toFixed(2) + "deg");
        e.style.setProperty("--ry", stable ? "0deg" : ph.y.toFixed(2) + "deg");
        e.style.setProperty("--pressure", stable ? "1" : (1 - 0.055 * clamp(ph.z, -0.6, 1.2)).toFixed(3));
        e.style.setProperty("--bob", bob.toFixed(2) + "px");
        e.style.setProperty("--rz", rotWave.toFixed(2) + "deg");
      }
      const effFocus = q.f * (1 - pDive);
      e.style.setProperty("--focus", effFocus.toFixed(3));
      e.style.setProperty("--profileOpacity", clamp((effFocus - 0.25) / 0.55, 0, 1).toFixed(3));
      e.style.zIndex =
        p.id === pinned ? "100" : String(Math.max(1, 70 - Math.round(Math.abs(i - offset) * 7)));
      const visible = cardOp > 0.01 && x + half > 0 && x - half < w;
      e.style.setProperty("--turn", (rot * (1 - pDive)).toFixed(1) + "deg");
      e.style.visibility = visible ? "visible" : "hidden";
      e.tabIndex = visible && portalProgress < 0.05 ? 0 : -1;
    }

    if (!stable) raf = requestAnimationFrame(frame);
  }
  canvas = canvasNode;
  ctx = canvas.getContext("2d");
  const refresh = () => {
    cancelAnimationFrame(raf);
    if (w !== innerWidth || h !== innerHeight || canvas.width === 300) resize();
    raf = requestAnimationFrame(frame);
  };
  wrapper.addEventListener("pointermove", (ev) => {
    mouse.tx = ev.clientX;
    mouse.ty = ev.clientY;
    mouse.active = 1;
    mouse.onBg = ev.target === canvas;
  });
  wrapper.addEventListener("pointerleave", () => (mouse.active = 0));
  canvas.addEventListener("pointerdown", (ev) => {
    if (!stable) ripples.push({ x: ev.clientX, y: ev.clientY, t: time });
    if (ripples.length > 6) ripples.shift();
  });
  wrapper.addEventListener("wheel", () => (wheelUntil = performance.now() + 150));
  window.addEventListener("resize", refresh);
  document.addEventListener("visibilitychange", refresh);
  return Object.assign(refresh, {
    hold: (moved) => {
      drag = { moved };
    },
    portal: (progress) => {
      portalProgress = progress;
    },
  });
}
const point = (x = 0, y = 0, z = 0, s = 1) => ({ x, y, z, s });
const baseFocal = 1200;
let steady = false,
  time = 0,
  smx = 0.5,
  smy = 0.5,
  ptrWaveX = 0,
  ptrWaveY = 0,
  scrollPos = 0,
  scrollVel = 0,
  crowdWave = 0,
  forceMode = "ripple",
  rhythmMode = "breathe";
function displaySlot(x, y, z, side) {
  const depth = (baseFocal - z) / baseFocal;
  return point(x * depth, y * depth, z, (side * depth) / 152);
}

let staticOrbitNodes = [],
  staticOrbitCount = -1;
function buildStaticOrbitNodes(total) {
  staticOrbitCount = total;
  const nodes = [];
  const innerCount = Math.min(6, Math.max(4, Math.floor(total * 0.26)));
  const midCount = Math.min(9, Math.max(6, Math.floor(total * 0.39)));
  const outerCount = Math.max(1, total - innerCount - midCount);

  for (let i = 0; i < total; i++) {
    let tier, idx, count, rx, ry, z, side, baseAngle;
    if (i < innerCount) {
      tier = 0;
      idx = i;
      count = innerCount;
      const spanA = [-2.55, -1.92, -1.25, -0.58, 0.14, 2.72];
      baseAngle = i < spanA.length ? spanA[i] : (idx / count) * TAU - 1.1;
      rx = 205 + (i % 2) * 16;
      ry = 166 + ((i + 1) % 2) * 14;
      z = -175 + (i % 3) * 26;
      side = 84 + (i % 2) * 10;
    } else if (i < innerCount + midCount) {
      tier = 1;
      idx = i - innerCount;
      count = midCount;
      baseAngle = (idx / count) * TAU - 0.32 + Math.sin(idx * 1.9) * 0.1;
      const arm = 1 + 0.11 * Math.cos(3 * baseAngle - 0.5);
      rx = 368 * arm;
      ry = 236 * arm;
      z = -18 + Math.sin(idx * 1.45) * 62;
      side = 116 + (idx % 3) * 9;
    } else {
      tier = 2;
      idx = i - innerCount - midCount;
      count = outerCount;
      baseAngle = (idx / count) * TAU + 0.36;
      const quad = 1 + 0.08 * Math.cos(2 * baseAngle + 0.3);
      rx = 562 * quad;
      ry = 294 * quad;
      z = 162 + (idx % 3) * 28;
      side = 158 + (idx % 2) * 16;
    }
    nodes.push({
      x: Math.cos(baseAngle) * rx,
      y: Math.sin(baseAngle) * ry - 8,
      z,
      side,
      tier,
      idx,
      dir: tier === 0 ? 0.16 : tier === 1 ? -0.22 : 0.3,
      mouseTwist: tier === 0 ? -0.32 : tier === 1 ? 0.22 : 0.42,
    });
  }

  for (let pass = 0; pass < 18; pass++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i],
          b = nodes[j];
        const dx = b.x - a.x,
          dy = b.y - a.y,
          dist = Math.hypot(dx, dy) || 1;
        const minD = (a.side + b.side) * (a.tier === b.tier ? 0.72 : 0.62);
        if (dist < minD) {
          const push = (minD - dist) * 0.45,
            nx = dx / dist,
            ny = dy / dist;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
        }
      }
    }
    for (const a of nodes) {
      const minCore = a.tier === 0 ? 146 + a.side * 0.4 : 188 + a.side * 0.46;
      const dCore = Math.hypot(a.x, a.y + 8) || 1;
      if (dCore < minCore) {
        const push = minCore - dCore;
        a.x += (a.x / dCore) * push;
        a.y += ((a.y + 8) / dCore) * push;
      }
      const hx = a.x / (172 + a.side * 0.44),
        hy = (a.y - 196) / (86 + a.side * 0.44),
        hd = Math.hypot(hx, hy);
      if (hd < 1.0) {
        const push = (1.0 - hd) * 1.1;
        a.x += (a.x >= 0 ? 1 : -1) * push * 135;
        a.y += (hy >= 0 ? 0.8 : -0.45) * push * 58;
      }
      a.x = clamp(a.x, -636, 636);
      a.y = clamp(a.y, -296, 304);
    }
  }
  for (const a of nodes) {
    a.r0 = Math.hypot(a.x, a.y + 8);
    a.a0 = Math.atan2(a.y + 8, a.x);
  }
  staticOrbitNodes = nodes;
}

function orbitSlot(slotIdx, total, entity) {
  if (staticOrbitCount !== total) buildStaticOrbitNodes(total);
  const n = staticOrbitNodes[slotIdx];
  if (!n) return point(0, 0, -200, 0.5);

  const breathe = !steady && rhythmMode === "breathe" ? 1 + 0.032 * Math.sin(time * 1.08 + n.tier * 0.4) : 1;
  const apertureY = steady ? 1 : 1 + (smy - 0.5) * 0.24;
  const swellScale = !steady && forceMode === "swell" ? 1 + (smx - 0.5) * 0.34 : 1 + (smx - 0.5) * 0.14;
  const ripple =
    !steady && forceMode === "ripple"
      ? Math.sin(time * 2.4 - n.tier * 1.15 - n.idx * 0.48 + smx * 4.6) * 0.068
      : 0;
  const waveOut = crowdWave * 42;

  const angle = n.a0 + scrollPos * n.dir + (steady ? 0 : (smx - 0.5) * n.mouseTwist);
  const r = n.r0 * breathe * apertureY + waveOut * (0.6 + n.tier * 0.32);
  let x = Math.cos(angle) * r,
    y = Math.sin(angle) * r - 8;

  const hx = x / 168,
    hy = (y - 196) / 88,
    gHud = Math.exp(-(hx * hx + hy * hy) * 1.5);
  if (gHud > 0.002) {
    x += Math.tanh(x / 36 + (n.idx % 2 === 0 ? 0.18 : -0.18)) * gHud * 148;
    y += Math.tanh((y - 185) / 48) * gHud * 54;
  }
  if (!steady) {
    const wakeScale = 0.65 + n.tier * 0.55;
    x += ptrWaveX * 26 * wakeScale;
    y += ptrWaveY * 20 * wakeScale;
  }
  x = clamp(x, -650, 650);
  y = clamp(y, -330, 322);
  const z = n.z * (steady ? 1 : 1 + (smy - 0.5) * 0.28) + Math.sin(angle * 2) * 18;
  const side = n.side * swellScale * (1 + ripple);
  entity.sheetTiltY = steady ? 0 : ptrWaveX * (5.5 + n.tier * 2.5);
  entity.sheetTiltX = steady ? 0 : -ptrWaveY * (4.5 + n.tier * 2.0);
  return displaySlot(x, y, z, side);
}

const STREAM_SAMPLES = 1024;
const streamArcPhi = new Float32Array(STREAM_SAMPLES + 1);
function evalRawInfinity(phi, wingScale = 1, hScale = 1, tiltRad = (-7 * Math.PI) / 180) {
  const s = Math.sin(phi),
    c = Math.cos(phi);
  const u0 = (604 * wingScale * c) / (1 + 0.22 * s * s);
  const v0 = (260 * hScale * Math.sin(2 * phi)) / (1 + 0.14 * c * c);
  const ct = Math.cos(tiltRad),
    st = Math.sin(tiltRad);
  return { x: u0 * ct - v0 * st, y: u0 * st + v0 * ct - 34, z: 115 * Math.sin(2 * phi) - 140 * s - 55 };
}
(function buildStreamArcLUT() {
  const cum = new Float32Array(STREAM_SAMPLES + 1);
  let prev = evalRawInfinity(0);
  cum[0] = 0;
  for (let i = 1; i <= STREAM_SAMPLES; i++) {
    const cur = evalRawInfinity((i / STREAM_SAMPLES) * TAU);
    cum[i] = cum[i - 1] + Math.hypot(cur.x - prev.x, cur.y - prev.y, (cur.z - prev.z) * 0.22);
    prev = cur;
  }
  const totalLen = cum[STREAM_SAMPLES];
  let j = 0;
  for (let k = 0; k <= STREAM_SAMPLES; k++) {
    const target = (k / STREAM_SAMPLES) * totalLen;
    while (j < STREAM_SAMPLES - 1 && cum[j + 1] < target) j++;
    const seg = Math.max(1e-5, cum[j + 1] - cum[j]);
    streamArcPhi[k] = ((j + (target - cum[j]) / seg) / STREAM_SAMPLES) * TAU;
  }
})();
function phiFromArcNorm(uNorm) {
  const u = ((uNorm % 1) + 1) % 1,
    f = u * STREAM_SAMPLES,
    i = Math.floor(f);
  return mix(streamArcPhi[i], streamArcPhi[Math.min(STREAM_SAMPLES, i + 1)], f - i);
}
function currentStreamParams() {
  return {
    wingScale: steady ? 1 : 1 + (smx - 0.5) * 0.2,
    hScale: steady ? 1 : 1 + (smy - 0.5) * 0.22,
    tiltRad: (-7 + (steady ? 0 : (smy - 0.5) * 16)) * (Math.PI / 180),
  };
}
function streamSlot(slotIdx, total, entity) {
  const { wingScale, hScale, tiltRad } = currentStreamParams();
  const uNorm = slotIdx / Math.max(1, total) - scrollPos * 0.068 + (steady ? 0 : (smx - 0.5) * 0.085);
  const p = evalRawInfinity(phiFromArcNorm(uNorm), wingScale, hScale, tiltRad);
  const pNext = evalRawInfinity(phiFromArcNorm(uNorm + 0.012), wingScale, hScale, tiltRad);

  const breathe = !steady && rhythmMode === "breathe" ? 1 + 0.028 * Math.sin(time * 1.12) : 1;
  const swell = !steady && forceMode === "swell" ? 1 + (smx - 0.5) * 0.28 : 1 + (smx - 0.5) * 0.12;
  const ripple =
    !steady && forceMode === "ripple" ? Math.sin(time * 2.5 - slotIdx * 0.52 + smx * 4.4) * 0.062 : 0;
  const waveOut = crowdWave * 32;
  const silkY = steady ? 0 : Math.sin(uNorm * TAU * 2 - time * 2.0) * ptrWaveY * 20 + ptrWaveY * 16;
  const silkX = steady ? 0 : ptrWaveX * 18;

  const rLen = Math.max(1, Math.hypot(p.x, p.y));
  let x = p.x * breathe + (p.x / rLen) * waveOut + silkX;
  let y = p.y * breathe + (p.y / rLen) * waveOut * 0.65 + silkY;
  const z = p.z + (steady ? 0 : Math.cos(uNorm * TAU * 2) * ptrWaveX * 28);

  const hxS = x / 172,
    hyS = (y - 196) / 76,
    gHudS = Math.exp(-(hxS * hxS + hyS * hyS) * 1.65);
  if (gHudS > 0.002) {
    x += Math.tanh(x / 40) * gHudS * 86;
    y += gHudS * 22;
  }

  const depthNorm = clamp((z + 280) / 450, 0, 1);
  const side = mix(82, 134, depthNorm) * swell * (1 + ripple);
  const distCenter = Math.hypot(x, y + 8);
  entity.streamFade = (distCenter < 188 ? smoothstep(126, 188, distCenter) : 1) * mix(0.72, 1.0, depthNorm);
  entity.streamRotY = clamp((pNext.x - p.x) * -0.32 + scrollVel * 2.4 + ptrWaveX * 10, -20, 20);
  entity.sheetTiltX = steady ? 0 : -ptrWaveY * 7;
  entity.sheetTiltY = 0;
  return displaySlot(x, y, z, side);
}

const MATRIX_9X3 = [
  [-4, -1],
  [-3, -1],
  [-2, -1],
  [-1, -1],
  [0, -1],
  [1, -1],
  [2, -1],
  [3, -1],
  [4, -1],
  [-4, 0],
  [-3, 0],
  [-2, 0],
  [2, 0],
  [3, 0],
  [4, 0],
  [-4, 1],
  [-3, 1],
  [-2, 1],
  [-1, 1],
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 1],
];
function matrixSlot(slotIdx, entity) {
  let col, rowY;
  if (slotIdx < MATRIX_9X3.length) {
    [col, rowY] = MATRIX_9X3[slotIdx];
  } else {
    const extra = slotIdx - MATRIX_9X3.length;
    col = (extra % 2 === 0 ? 1 : -1) * 5;
    rowY = [-1, 0, 1][Math.floor(extra / 2) % 3];
  }
  const breathe = !steady && rhythmMode === "breathe" ? 1 + 0.036 * Math.sin(time * 1.15) : 1;
  const gapX = (138 + (steady ? 0 : (smx - 0.5) * 60)) * breathe;
  const gapY = (198 + (steady ? 0 : (smy - 0.5) * 52)) * breathe;
  const collectiveScale = steady ? 1.0 : forceMode === "swell" ? 0.84 + smx * 0.3 : 0.92 + smx * 0.16;
  const distFromCore = Math.hypot(col * 0.58, rowY);
  const ripplePhase =
    !steady && forceMode === "ripple"
      ? 1 + 0.07 * Math.sin(time * 2.6 - distFromCore * 0.9 + smx * 4.8 + smy * 2.4)
      : 1;
  const sheetWaveX = steady ? 0 : ptrWaveX * (18 + 20 * Math.cos(rowY * 1.15 - smy * 2.6));
  const sheetWaveY = steady ? 0 : ptrWaveY * (14 + 16 * Math.cos(col * 0.48 - smx * 3.0));
  const waveExpand = 1 + crowdWave * 0.07;
  const side =
    110 *
    collectiveScale *
    ripplePhase *
    (rhythmMode === "breathe" && !steady ? 1 + 0.025 * Math.sin(time * 1.15) : 1);
  entity.sheetTiltY = steady ? 0 : ptrWaveX * 9.0;
  entity.sheetTiltX = steady ? 0 : -ptrWaveY * 6.8;
  return displaySlot(
    col * gapX * waveExpand + sheetWaveX,
    rowY * gapY * waveExpand - 6 + sheetWaveY,
    0,
    side,
  );
}

export function fieldStep(t, dt, x, y, kick, animated, force, rhythm) {
  steady = !animated;
  if (!steady) time += dt;
  forceMode = force;
  rhythmMode = rhythm;
  const k = 1 - exp(-dt * 6);
  smx = mix(smx, x, k);
  smy = mix(smy, y, k);
  ptrWaveX = mix(ptrWaveX, (x - smx) * 1.8, k);
  ptrWaveY = mix(ptrWaveY, (y - smy) * 1.8, k);
  scrollVel = (scrollVel + kick) * exp(-dt * 5);
  scrollPos += dt * scrollVel;
  crowdWave = mix(crowdWave, Math.min(1, Math.abs(scrollVel) * 0.24), k);
}
export function fieldSlot(mode, i, total) {
  const e = { sheetTiltX: 0, sheetTiltY: 0, streamRotY: 0, streamFade: 1 };
  const p = mode === 0 ? orbitSlot(i, total, e) : mode === 1 ? streamSlot(i, total, e) : matrixSlot(i, e);
  const depth = baseFocal / (baseFocal - p.z);
  return {
    x: p.x * depth,
    y: p.y * depth,
    z: p.z,
    size: p.s * depth * 152,
    rx: e.sheetTiltX,
    ry: e.sheetTiltY + e.streamRotY,
    alpha: e.streamFade,
  };
}
