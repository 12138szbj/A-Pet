import { Membrane } from "./membrane";
import { fieldSlot, fieldStep } from "./r19.js";
import { poster } from "./portal";
import { Player } from "../shared/player";
import { step } from "../shared/actions";
import { loadGif } from "../shared/gif";
import type { ClipTrimEdit } from "../shared/types";
const el = (id: string) => document.getElementById(id)!;
const field = el("actionField"),
  center = el("orb");
const wrap = (i: number, n: number) => ((i % n) + n) % n;

export class Field {
  private live: Player;
  private membrane = new Membrane();
  private method = 1;
  private page = 0;
  private clock = 0;
  private manual = false;
  private items: string[] = [];
  private pos = 0;
  private layout = 0;
  private last = 0;
  private morph = 0;
  private poses: ReturnType<typeof fieldSlot>[] = [];
  private before: ReturnType<typeof fieldSlot>[] = [];
  private kick = 0;
  private x = 0.5;
  private y = 0.5;
  private click = 0;
  private animated = true;
  private force = "ripple";
  private rhythm = "breathe";
  private paused = false;
  private lastInput = 0;
  private next = 0;
  private rotate = 0;
  private swap = 0;
  private pending = false;
  private ctx = (el("orbCanvas") as HTMLCanvasElement).getContext("2d")!;
  private thumbs = new Map<string, string>();
  constructor(
    private player: Player,
    private cut: (key: string) => ClipTrimEdit,
    private wake: (clip?: string) => void,
  ) {
    this.live = new Player(player.engine, player.config);
    this.live.gif.canvas.style.display = "none";
    const options = (id: string, set: (i: number) => void) => {
      const children = Array.from(el(id).querySelectorAll("button"));
      children.forEach((b, i) => {
        b.setAttribute("aria-pressed", String(!i));
        b.onclick = () => {
          children.forEach((a) => a.setAttribute("aria-pressed", String(a === b)));
          set(i);
        };
      });
    };
    options("layouts", (i) => {
      this.manual = true;
      this.layoutTo(i);
    });
    options("energy", (i) => (this.force = i ? "swell" : "ripple"));
    options("rhythm", (i) => (this.rhythm = i ? "float" : "breathe"));
    options("handoff", (i) => (this.method = i));
    el("handoff").querySelectorAll("button")[1].click();
    el("moreTiles").onclick = () => {
      this.page = (this.page + 23) % (this.items.length - 1);
      this.render();
      this.morph = performance.now();
      this.before = [];
    };
    const activity = () => {
      this.lastInput = performance.now();
      field.classList.remove("quiet");
    };
    for (const event of ["pointerdown", "keydown", "wheel"])
      window.addEventListener(
        event,
        () => {
          if (!field.hidden) activity();
        },
        true,
      );
    let pid = -1,
      lastX = 0;
    field.onpointerdown = (e) => {
      if (e.button === 0 && !(e.target as Element).closest("button")) {
        pid = e.pointerId;
        lastX = e.clientX;
        field.setPointerCapture(pid);
      }
    };
    field.onlostpointercapture = () => (pid = -1);
    field.onpointermove = (e) => {
      if (this.animated) this.membrane.swipe(e);
      if (e.pointerId === pid) {
        this.kick += (lastX - e.clientX) * 0.1;
        lastX = e.clientX;
      }
      this.x = e.clientX / innerWidth;
      this.y = e.clientY / innerHeight;
      this.lastInput = performance.now();
      field.classList.remove("quiet");
    };
    field.onwheel = (e) => {
      if (this.pending || !e.deltaY) return;
      e.preventDefault();
      this.kick += Math.sign(e.deltaY) * 1.8;
      this.rotate = performance.now() + 23000;
    };
    center.onclick = () => {
      clearTimeout(this.click);
      this.click = window.setTimeout(() => {
        this.paused = !this.paused;
        this.live.setPaused(this.paused);
        this.next = performance.now() + 7200;
        field.classList.toggle("paused", this.paused);
      }, 265);
    };
    center.ondblclick = () => this.exit(this.items[this.pos]);
    el("backEdit").onclick = () => this.exit();
    window.addEventListener("keydown", (e) => {
      if (field.hidden) return;
      if (e.code === "Space") {
        e.preventDefault();
        this.paused = !this.paused;
        this.live.setPaused(this.paused);
        field.classList.toggle("paused", this.paused);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        this.exit();
        return;
      }
      if (e.key === "Enter") this.exit(this.items[this.pos]);
      if (e.key.startsWith("Arrow")) this.choose(this.pos + (/Right|Down/.test(e.key) ? 1 : -1));
    });
  }
  private layoutTo(i: number) {
    this.before = this.poses.map((p) => ({ ...p }));
    this.morph = performance.now();
    this.rotate = this.morph + 23000;
    this.layout = i;
    this.render();
    if (this.animated)
      center.animate([{ scale: 1 }, { scale: 0.88, offset: 0.39 }, { scale: 1.04 }, { scale: 1 }], {
        duration: 950,
      });
  }
  enter(animated = true) {
    this.animated = animated && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    field.classList.toggle("steady", !this.animated);
    field.classList.remove("quiet");
    this.poses = [];
    this.before = [];
    this.lastInput = this.morph = performance.now();
    const p = this.player,
      c = p.config();
    this.items = [
      ...c.slices.map((s) => s.id),
      ...c.gifs.map((g) => g.id),
      ...p.engine.getClipNames(),
    ].filter((k) => p.duration(k) > 0);
    if (!this.items.length) return;
    this.pos = Math.max(0, this.items.indexOf(p.cue?.clip));
    this.layout = Math.floor(Math.random() * 3);
    this.manual = false;
    this.page = 0;
    this.membrane.refresh();
    this.last = 0;
    this.rotate = performance.now() + 23000;
    document.body.dataset.surface = "field";
    field.hidden = false;
    p.engine.resize(460, 460);
    p.engine.setStage(348, 8);
    p.engine.stageJump(0);
    p.engine.setShadowVisible(false);
    this.render();
    this.play();
  }
  exit(k?: string) {
    clearTimeout(this.swap);
    clearTimeout(this.click);
    this.pending = false;
    this.live.gif.hide();
    this.live.setPaused(true);
    field.hidden = true;
    this.thumbs.clear();
    el("tiles").replaceChildren();
    this.wake(k);
  }
  private choose(i: number) {
    if (this.pending || field.hidden) return;
    const pos = wrap(i, this.items.length);
    clearTimeout(this.click);
    this.before = this.poses.map((p) => ({ ...p }));
    this.morph = performance.now();
    this.pending = true;
    this.membrane.push(1, 0.5, this.method === 1 ? 410 : 180);
    const source = Array.from(el("tiles").children).find(
      (n) => (n as HTMLElement).dataset.clip === this.items[pos],
    );
    if (this.animated && source) {
      const r = source.getBoundingClientRect(),
        a = source.cloneNode(true) as HTMLElement;
      a.className = "transfer";
      field.append(a);
      const x = r.x + r.width / 2 - innerWidth / 2,
        y = r.y + r.height / 2 - innerHeight / 2;
      const path = Array.from({ length: 25 }, (_, i) => {
        const t = i / 24,
          arc = Math.sin(t * Math.PI),
          ang = arc * [0.66, 0.12, 1.6][this.method],
          scale = 1 - t;
        const dx = scale * (x * Math.cos(ang) - y * Math.sin(ang)),
          dy = scale * (x * Math.sin(ang) + y * Math.cos(ang));
        return {
          transform:
            "translate(-50%,-50%) translate(" +
            dx +
            "px," +
            dy +
            "px) rotate(" +
            arc * 6.5 +
            "deg) scale(" +
            (1 + 0.6 * t + arc * [0.24, 0.86, 0.12][this.method]) +
            ")",
          borderRadius: 12 + 64 * t + "px",
          opacity: 1 - t * t,
          filter: "blur(" + arc * 3 + "px)",
        };
      });
      a.animate(path, { duration: 520, easing: "ease-in-out" }).onfinish = () => a.remove();
    }
    center.classList.remove("warp");
    void center.offsetWidth;
    center.classList.add("warp");
    this.swap = window.setTimeout(() => {
      this.pos = pos;
      this.pending = false;
      this.play();
      this.render();
    }, 255);
  }
  private play() {
    const key = this.items[this.pos],
      edit = { ...this.cut(key), loop: true };
    this.live.play([{ ...step(key), clip: key, edit, slot: key, hold: Infinity, seconds: Infinity }]);
    this.paused = false;
    field.classList.remove("paused");
    this.live.heading.dir = -1;
    center.dataset.clip = key;
    el("fieldCaption").textContent =
      (this.player.config().gifs.some((g) => g.id === key) ? "GIF" : "3D") +
      "　·　" +
      this.player.name(key) +
      "　·　" +
      this.player.duration(key).toFixed(2) +
      "s";
    this.next = performance.now() + Math.min(13000, Math.max(7200, this.player.duration(key) * 1100));
  }
  private async image(img: HTMLImageElement, id: string) {
    const c = this.player.config(),
      name = this.player.original(id);
    const gif = c.gifs.find((g) => g.id === name),
      mod = c.modules.find((m) => m.id === name);
    if (gif) {
      if (!this.thumbs.has(name)) {
        try {
          const strip = await loadGif(gif);
          if (!img.isConnected) return;
          const canvas = document.createElement("canvas");
          canvas.width = strip.width;
          canvas.height = strip.height;
          const f = strip.frames.find((f) => f.pixels);
          if (!f?.pixels) return;
          canvas.getContext("2d")!.putImageData(f.pixels, f.x - strip.left, f.y - strip.top);
          if (this.thumbs.size >= 20) this.thumbs.delete(this.thumbs.keys().next().value!);
          this.thumbs.set(name, canvas.toDataURL("image/webp", 0.75));
        } catch {
          return;
        }
      }
      img.src = this.thumbs.get(name)!;
    } else {
      if (mod) img.parentElement!.dataset.custom = this.player.name(id);
      if (mod || !this.animated) img.src = poster(c, mod?.layer?.base || (mod ? "Idle" : name));
      else {
        const url = poster(c, name).replace("/portraits/", "/motion-preview/");
        const sprite = document.createElement("span");
        sprite.className = "strip";
        sprite.style.backgroundImage = 'url("' + url + '")';
        sprite.style.animationDuration = Math.max(0.3, this.player.duration(id)) / 0.35 + "s";
        const rate = (v: number) => sprite.getAnimations().forEach((a) => a.updatePlaybackRate(v));
        const b = img.parentElement!;
        b.onpointerenter = () => rate(0.72 / 0.35);
        b.onpointerleave = () => rate(1);
        img.replaceWith(sprite);
      }
    }
  }
  private render() {
    const tiles = el("tiles");
    el("moreTiles").hidden = this.items.length <= 24;
    this.membrane.refresh();
    field.dataset.layout = ["聚合", "卷带", "矩阵"][this.layout];
    el("layouts")
      .querySelectorAll("button")
      .forEach((b, i) => b.setAttribute("aria-pressed", String(i === this.layout)));
    const size = Math.min(23, this.items.length - 1);
    while (tiles.children.length < size) tiles.append(document.createElement("button"));
    Array.from(tiles.children).forEach((item, i) => {
      const button = item as HTMLButtonElement;
      const offset = wrap(this.page + i, this.items.length - 1);
      const n = wrap(this.pos + (offset % 2 ? 1 : -1) * Math.ceil((offset + 1) / 2), this.items.length),
        key = this.items[n];
      button.className = "satellite";
      button.style.setProperty("--prox", "0");
      button.style.setProperty("--delay", -i * 0.52 + "s");
      if (button.dataset.clip === key) return;
      button.title = this.player.name(key);
      button.dataset.clip = key;
      delete button.dataset.custom;
      const img = new Image();
      img.alt = button.title;
      img.draggable = false;
      button.replaceChildren(img);
      void this.image(img, key);
      button.onclick = () => {
        clearTimeout(this.click);
        this.click = window.setTimeout(() => this.choose(n), 255);
      };
      button.ondblclick = () => this.exit(key);
    });
  }
  private place(now: number, dt: number) {
    fieldStep(now * 0.001, dt, this.x, this.y, this.kick, this.animated, this.force, this.rhythm);
    this.kick = 0;
    const scale = Math.min(innerWidth / 1470, innerHeight / 862);
    const nodes = Array.from(el("tiles").children) as HTMLElement[];
    for (const [i, n] of nodes.entries()) {
      const goal = fieldSlot(this.layout, i, nodes.length);
      const a = this.before[i] || { ...goal, x: Math.sin(i) * 70, y: Math.cos(i) * 70, size: 46, alpha: 0 };
      const p = this.animated
        ? Math.max(
            0,
            Math.min(
              1,
              (now - this.morph - (i % 10) * 12 - (this.before.length ? 0 : 160)) /
                (this.before.length ? 860 : 720),
            ),
          )
        : 1;
      const t = p < 0.5 ? 8 * p ** 4 : 1 - (-2 * p + 2) ** 4 / 2,
        arc = Math.sin(Math.PI * t);
      const u = a.x + (goal.x - a.x) * t,
        v = a.y + (goal.y - a.y) * t;
      const angle = arc * (0.28 + (i % 4) * 0.05) * 0.32;
      const x = u * Math.cos(angle) - v * Math.sin(angle),
        y = v * Math.cos(angle) + u * Math.sin(angle);
      const size = (a.size + (goal.size - a.size) * t) * (1 + arc * 0.045);
      const alpha = a.alpha + (goal.alpha - a.alpha) * t;
      this.poses[i] = { ...goal, x, y, size, alpha };
      const dx = innerWidth * (this.x - 0.5) - x * scale,
        dy = innerHeight * (this.y - 0.5) - y * scale;
      const near = Math.hypot(dx, dy) < 265;
      if (near || n.style.getPropertyValue("--prox") !== "0") {
        n.style.setProperty("--prox", String(Math.max(0, 1 - Math.hypot(dx, dy) / 265)));
        n.style.setProperty("--lx", 70 + (dx * 140) / (size * scale) + "px");
        n.style.setProperty("--ly", 70 + (dy * 140) / (size * scale) + "px");
      }
      if (p === 1 && n.matches(":hover") && Math.abs(this.kick) < 0.01) continue;
      const breath = this.animated && this.rhythm === "float" ? Math.sin(now * 0.0017 + i) * 5 : 0;
      n.style.transform =
        "translate(-50%,-50%) translate3d(" +
        (x * scale).toFixed(1) +
        "px," +
        ((y + breath) * scale).toFixed(1) +
        "px,0) perspective(840px) rotateX(" +
        goal.rx +
        "deg) rotateY(" +
        goal.ry +
        "deg) rotate(" +
        arc * 1.6 +
        "deg) scale(" +
        (size * scale) / 140 +
        ")";
      n.style.opacity = String(alpha);
      n.style.pointerEvents = alpha < 0.22 ? "none" : "auto";
      n.style.zIndex = String(Math.min(490, Math.max(20, 300 + Math.round(goal.z))));
    }
    field.classList.toggle("quiet", now - this.lastInput > 7500);
  }
  tick(now: number) {
    if (document.hidden || now - this.last < 15) return;
    if (
      this.animated &&
      now > this.next &&
      now - this.lastInput > 7500 &&
      !this.paused &&
      !field.querySelector(".satellite:hover,#orb:hover")
    )
      this.choose(this.pos + 1);
    if (now > this.rotate && !this.manual && this.animated && !this.paused)
      this.layoutTo(wrap(this.layout + 1 + Math.floor(Math.random() * 2), 3));
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.place(now, dt);
    this.last = now;
    const p = this.live,
      engine = p.engine;
    p.draw(dt, p.advance(dt), true, 0);
    if (p.loading) return;
    const trim = p.cue.edit;
    this.membrane.draw(
      dt,
      Math.min(1, Math.max(0, (p.time - trim.inTime) / Math.max(0.001, trim.outTime - trim.inTime))),
      now,
      this.animated,
    );
    const ctx = this.ctx,
      cv = p.gif.active ? p.gif.canvas : engine.renderer.domElement;
    const b = engine.getBounds(),
      r = engine.renderer.getPixelRatio();
    const x = p.gif.active ? 0 : cv.width / 2 + b.left * r,
      y = p.gif.active ? 0 : cv.height - b.top * r;
    const w = p.gif.active ? cv.width : (b.right - b.left) * r,
      h = p.gif.active ? cv.height : (b.top - b.bottom) * r;
    const sc = 450 / Math.max(1, w, h);
    ctx.clearRect(0, 0, 480, 480);
    ctx.drawImage(cv, x, y, w, h, 240 - (sc * w) / 2, 240 - (sc * h) / 2, w * sc, h * sc);
  }
}
