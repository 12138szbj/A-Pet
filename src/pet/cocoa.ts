import * as T from "three";
import { choose, type Area } from "../shared/displays";
import { clamp } from "../shared/actions";
type Point = { x: number; y: number };
export type Runner = {
  ready: () => boolean;
  screens: () => Area[];
  start: (dest: Point, screen: Area) => void;
  spot: () => Point & { size: number; arrived: boolean; speed: number };
  end: (won?: boolean) => void;
};
export const HZ = 120;
const radius = 19;
// One deterministic integrator for both aim dots and the real throw.
// x,y are CSS pixels, +y is down. Dissipate energy on impact, then roll.
export function trajectory(a: Point, delta: Point, b: Area, gravity = 1700) {
  const g = clamp(gravity, 500, 4400);
  const s = Math.min(4.6, 1750 / Math.max(1, Math.hypot(delta.x, delta.y)));
  let vx = delta.x * s,
    vy = delta.y * s;
  const bottom = b.floor - radius,
    left = b.left + radius,
    right = b.right - radius,
    top = b.top + radius;
  let x = clamp(a.x, left, right),
    y = clamp(a.y, top, bottom);
  const path = [{ x, y }];
  const dt = 1 / HZ;
  for (let i = 0; i < 12 * HZ; i++) {
    x += vx * dt;
    y += vy * dt + (g * dt * dt) / 2;
    vy += g * dt;
    if (x < left || x > right) {
      x = clamp(x, left, right);
      vx *= -0.58;
    }
    if (y < top) {
      y = top;
      vy = Math.abs(vy) * 0.52;
    }
    if (y >= bottom) {
      y = bottom;
      if (vy > 90) {
        vy = -vy * 0.39;
        vx *= 0.64;
      } else {
        vy = 0;
        vx = Math.sign(vx) * Math.max(0, Math.abs(vx) - dt * 760);
      }
    }
    path.push({ x, y });
    if (y === bottom && vy === 0 && vx === 0) break;
  }
  return path;
}

// Procedural lobed berry with a bent woody stalk, three veined leaves, warm speckles.
// Render a small transparent surface only during play, never a fullscreen WebGL layer.
export function fruit() {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(144, 144, false);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1.55, 1.55, 1.55, -1.55, 0.1, 12);
  camera.position.set(0, 0.5, 6);
  camera.lookAt(0, 0, 0);
  const model = new T.Group();
  scene.add(model);
  const key = new T.DirectionalLight(0xfff5db, 2.55);
  key.position.set(-3, 5, 4);
  const rim = new T.DirectionalLight(0xffd484, 1.6);
  rim.position.set(3, 1, -3);
  scene.add(new T.HemisphereLight(0xffefdb, 0xf89594, 1.45), key, rim);
  function add(g: T.BufferGeometry, color: number, roughness = 0.55) {
    const obj = new T.Mesh(
      g,
      new T.MeshStandardMaterial({
        color,
        roughness,
        side: T.DoubleSide,
        vertexColors: !!g.attributes.color,
      }),
    );
    model.add(obj);
    return obj;
  }
  const berry = new T.SphereGeometry(1, 48, 32),
    p = berry.attributes.position,
    color = new T.Color(),
    buf = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i),
      r = (1 - 0.11 * y) * (0.94 + 0.047 * Math.cos(6 * Math.atan2(x, z)));
    p.setXYZ(i, x * r, y * 0.9 - 0.18 * Math.max(y, 0) ** 8 - 0.1, z * r);
    color.set(0xae1728).lerp(new T.Color(0xff6323), 0.5 + 0.5 * y);
    buf.push(...color.toArray());
  }
  berry.setAttribute("color", new T.Float32BufferAttribute(buf, 3));
  berry.computeVertexNormals();
  add(berry, 0xffffff, 0.32);
  const tube = (pts: T.Vector3[], rad: number, c: number) =>
    add(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 12, rad, 6, false), c);
  tube(
    [new T.Vector3(0, 0.48, 0), new T.Vector3(-0.05, 0.92, 0), new T.Vector3(0.15, 1.23, 0)],
    0.072,
    0x76401b,
  );
  for (let i = 0; i < 3; i++) {
    const g = new T.PlaneGeometry(1, 1, 1, 14),
      v = g.attributes.position,
      mid = [];
    for (let k = 0; k <= 14; k++) {
      const u = k / 14,
        h = 0.36 * Math.sin(u * Math.PI),
        x = 0.92 * u,
        y = 0.74 + 0.37 * Math.sin(u * 2.8) - 0.14 * u;
      v.setXYZ(k * 2, x, y, -h);
      v.setXYZ(k * 2 + 1, x, y, h);
      mid.push(new T.Vector3(x, y + 0.014, 0));
    }
    g.computeVertexNormals();
    const leaf = add(g, [0x8abe20, 0x238838, 0x3fa832][i]);
    const vein = tube(mid, 0.016, 0xd2eb54);
    leaf.rotation.y = vein.rotation.y = 0.5 + i * 2.1;
    leaf.rotation.x = vein.rotation.x = 0.32;
  }
  for (let i = 0; i < 19; i++) {
    const u = i * 2.4,
      h = Math.sin(i * 1.3) * 0.52 - 0.21,
      r = Math.sqrt(1 - h * h) * (1 - 0.11 * h) * (0.945 + 0.047 * Math.cos(6 * u));
    add(new T.SphereGeometry(0.036, 8, 6), 0xffc66d).position.set(
      Math.sin(u) * r,
      h * 0.9 - 0.1,
      Math.cos(u) * r,
    );
  }
  const canvas = renderer.domElement;
  canvas.className = "cocoaModel";
  return {
    canvas,
    draw: (spin: number) => {
      model.rotation.set(0.16 + Math.sin(spin) * 0.15, spin * 0.7, -0.27 - spin);
      renderer.render(scene, camera);
    },
    dispose: () => {
      model.children.forEach((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
export function createFetch(team: () => Runner[], capture: (v: boolean) => void, gravity: () => number) {
  let cleanup: (() => void) | undefined,
    aiming = false;
  function toggle() {
    if (cleanup) {
      cleanup();
      return;
    }
    const roster = team();
    if (!roster.length || !roster.every((r) => r.ready())) return;
    let start: Point | undefined,
      area: Area,
      id = -1,
      path: Point[] = [],
      raf = 0,
      spin = 0,
      hold = 0,
      launched = false,
      finished = false;
    let fruitView: ReturnType<typeof fruit>;
    try {
      fruitView = fruit();
    } catch (e) {
      console.warn("可可果渲染器不可用", e);
      return;
    }
    const root = document.createElement("div"),
      dots = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
      hint = document.createElement("div"),
      shadow = document.createElement("div");
    root.id = "cocoa";
    root.dataset.phase = "aim";
    hint.className = "aimHint";
    shadow.className = "cocoaShadow";
    hint.textContent = "可可果　按住左键拖出抛物线，松手投掷　·　右键或再次按快捷键取消";
    root.append(dots, shadow, fruitView.canvas, hint);
    document.body.append(root);
    const paint = (p: Point, scale = 1) => {
      fruitView.canvas.style.transform = "translate3d(" + p.x + "px," + p.y + "px,0) scale(" + scale + ")";
      fruitView.draw(spin);
      shadow.style.transform =
        "translate3d(" +
        p.x +
        "px," +
        (area?.floor ?? p.y + radius) +
        "px,0) scale(" +
        clamp(1 - ((area?.floor ?? p.y) - p.y) / 740, 0.25, 1) +
        ")";
    };
    const mark = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY });
    const preview = (e: PointerEvent) => {
      if (!start || e.pointerId !== id) return;
      const dx = e.clientX - start.x,
        dy = e.clientY - start.y;
      path = trajectory(start, { x: dx, y: dy }, area, gravity());
      const dest = path.at(-1)!;
      dots.replaceChildren();
      const dot = (p: Point, r: number) => {
        const c = document.createElementNS(dots.namespaceURI, "circle");
        c.setAttribute("cx", String(p.x));
        c.setAttribute("cy", String(p.y));
        c.setAttribute("r", String(r));
        dots.append(c);
      };
      for (let i = 5; i < path.length; i += Math.max(6, Math.ceil(path.length / 55))) dot(path[i], 2.4);
      dot(dest, 10);
      paint(path[0]);
      hint.textContent =
        "可可果　" +
        Math.round((Math.atan2(-dy, Math.abs(dx)) * 180) / Math.PI) +
        "°　" +
        (dx < 0 ? "向左" : "向右") +
        "　·　" +
        Math.round(Math.min(100, Math.hypot(dx, dy) / 3.8)) +
        "%　·　松手投出";
    };
    const controller = new AbortController(),
      opts = { signal: controller.signal };
    const release = () => {
      aiming = false;
      root.style.pointerEvents = "none";
      capture(false);
    };
    const end = (cleanup = () => {
      if (!controller.signal.aborted) {
        controller.abort();
        cancelAnimationFrame(raf);
        clearTimeout(hold);
        if (aiming) release();
        if (launched && !finished) roster.forEach((a) => a.end());
        root.remove();
        fruitView.dispose();
        cleanup = undefined;
      }
    });
    capture(true);
    aiming = true;
    paint({ x: innerWidth / 2, y: innerHeight / 2 });
    const timeout = () => {
      clearTimeout(hold);
      hold = window.setTimeout(end, 20000);
    };
    timeout();
    window.addEventListener("resize", end, opts);
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") end();
      },
      opts,
    );
    window.addEventListener(
      "blur",
      () => {
        if (aiming) end();
      },
      opts,
    );
    root.oncontextmenu = (e) => e.preventDefault();
    root.onpointercancel = () => {
      if (aiming) end();
    };
    root.onpointerdown = (e) => {
      e.stopPropagation();
      if (e.button !== 0) {
        end();
        return;
      }
      if (id !== -1) return;
      root.setPointerCapture(e.pointerId);
      id = e.pointerId;
      timeout();
      area = choose(roster[0].screens(), "auto", e.clientX, e.clientY);
      start = mark(e);
      preview(e);
    };
    root.onpointermove = (e) => {
      if (!aiming) return;
      if (!start) paint(mark(e));
      else {
        timeout();
        preview(e);
      }
    };
    root.onpointerup = (e) => {
      if (!start || id !== e.pointerId || !aiming) return;
      e.stopPropagation();
      preview(e);
      clearTimeout(hold);
      release();
      if (!roster.every((a) => a.ready())) {
        end();
        return;
      }
      launched = true;
      root.dataset.phase = "flight";
      hint.remove();
      dots.remove();
      const dest = path.at(-1)!,
        t0 = performance.now();
      root.dataset.landing = String(dest.x);
      // Reserve the landing lane for the earliest reachable snout.
      // The others close in on neighbouring lanes without stacking bodies.
      const eta = (r: Runner) => {
        const p = r.spot();
        return Math.hypot(p.x - dest.x, p.y - area.floor) / p.speed;
      };
      const order = roster.slice().sort((a, b) => eta(a) - eta(b));
      const gap = Math.min(
        area.width / (roster.length + 0.45),
        Math.max(...roster.map((r) => r.spot().size)) * 1.21,
      );
      const mid = clamp(dest.x, area.left + gap * 0.82, area.right - gap * 0.82);
      const places = [mid];
      for (const runner of order.slice(1)) {
        const options = [-1, 1, -2, 2]
          .map((i) => mid + i * gap)
          .filter((x) => x >= area.left + gap * 0.68 && x <= area.right - gap * 0.68 && !places.includes(x));
        const x = runner.spot().x;
        places.push(options.sort((l, r) => Math.abs(l - x) - Math.abs(r - x))[0] ?? mid);
      }
      order.forEach((r, i) => r.start({ x: places[i], y: dest.y }, area));
      let picked = 0,
        last = path[0],
        winner: Runner | undefined;
      const flight = (now: number) => {
        const t = (now - t0) * 0.001;
        if (t > 60) {
          end();
          return;
        }
        const i = Math.min(path.length - 1, Math.max(0, Math.floor(t * HZ)));
        let cur = path[i],
          scale = 1;
        if (i === path.length - 1 && !winner) {
          root.dataset.phase = "landed";
          if (order[0].spot().arrived) {
            winner = order[0];
            picked = now;
            root.dataset.phase = "pickup";
            finished = true;
            roster.forEach((r) => r.end(r === winner));
          }
        }
        if (winner) {
          const a = winner.spot(),
            k = clamp((now - picked) / 470, 0, 1);
          cur = {
            x: dest.x + (a.x - dest.x) * k,
            y: dest.y + (a.y - a.size * 0.56 - dest.y) * k - Math.sin(k * Math.PI) * 32,
          };
          scale = 1 - k * k;
          if (k >= 1) {
            end();
            return;
          }
        }
        spin += (cur.x - last.x) / radius;
        last = cur;
        paint(cur, scale);
        raf = requestAnimationFrame(flight);
      };
      raf = requestAnimationFrame(flight);
    };
  }
  return {
    toggle,
    cancel: () => cleanup?.(),
    get aiming() {
      return aiming;
    },
    get active() {
      return !!cleanup;
    },
  };
}
