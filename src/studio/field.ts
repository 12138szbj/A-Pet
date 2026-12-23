import { poster } from "./portal";
import { Player } from "../shared/player";
import { step } from "../shared/actions";
import { loadGif } from "../shared/gif";
import type { ClipTrimEdit } from "../shared/types";
const el = (id: string) => document.getElementById(id)!;
const field = el("actionField"),
  center = el("orb");
const wrap = (i: number, n: number) => ((i % n) + n) % n;

function spot(layout: number, i: number) {
  if (layout === 0) {
    const a = Math.PI * ((2 * i) / 20 + 0.023),
      inner = i % 2;
    return [50 + Math.cos(a) * (inner ? 26 : 39), 50 + Math.sin(a) * (inner ? 29 : 39), inner ? 0.82 : 1.13];
  }
  if (layout === 1) {
    const col = i % 10,
      side = i < 10 ? -1 : 1;
    return [
      6 + 9.78 * col,
      50 + side * (26 + Math.sin(col * 0.67 + side) * 9) + 6 * Math.cos(col * 1.3),
      0.8 + 0.32 * Math.cos(col * 0.78 + side),
    ];
  }
  // Four rows, with the inner pair opening around the live preview.
  const k = i % 10,
    row = k < 3 ? 0 : k < 5 ? 1 : k < 7 ? 2 : 3,
    col = k - [0, 3, 5, 7][row];
  return [i < 10 ? 8 + 12 * col : 92 - 12 * col, 14 + row * 24, 1];
}
export class Field {
  private live: Player;
  private items: string[] = [];
  private pos = 0;
  private layout = 0;
  private last = 0;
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
    field.onwheel = (e) => {
      if (this.pending || !e.deltaY) return;
      e.preventDefault();
      this.choose(this.pos + Math.sign(e.deltaY));
    };
    center.ondblclick = () => this.exit(this.items[this.pos]);
    el("backEdit").onclick = () => this.exit();
    window.addEventListener("keydown", (e) => {
      if (field.hidden) return;
      if (e.key === "Escape") this.exit();
      if (e.key === "Enter") this.exit(this.items[this.pos]);
      if (e.key.startsWith("Arrow")) this.choose(this.pos + (/Right|Down/.test(e.key) ? 1 : -1));
    });
  }
  enter() {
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
    this.pending = true;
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
    this.live.heading.dir = -1;
    center.dataset.clip = key;
    el("fieldCaption").textContent = this.player.name(key) + "　·　双击剪辑";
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
      img.src = poster(c, mod?.layer?.base || (mod ? "Idle" : name));
    }
  }
  private render() {
    const tiles = el("tiles");
    field.dataset.layout = ["聚合", "卷带", "矩阵"][this.layout];
    const size = Math.min(20, this.items.length - 1);
    while (tiles.children.length < size) tiles.append(document.createElement("button"));
    Array.from(tiles.children).forEach((item, i) => {
      const button = item as HTMLButtonElement;
      const n = wrap(this.pos + (i % 2 ? 1 : -1) * Math.ceil((i + 1) / 2), this.items.length),
        key = this.items[n];
      const [x, y, s] = spot(this.layout, i);
      button.className = "satellite";
      button.style.left = x + "%";
      button.style.top = y + "%";
      button.style.transform =
        "translate(-50%,-50%) scale(" +
        s +
        ") rotate(" +
        (this.layout === 1 ? ((i % 5) - 2) * 4 : 0) +
        "deg)";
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
      button.onclick = () => this.choose(n);
    });
  }
  tick(now: number) {
    if (document.hidden || now - this.last < 41) return;
    if (now > this.next && !center.matches(":hover")) this.choose(this.pos + 1);
    if (now > this.rotate) {
      this.layout = wrap(this.layout + 1 + Math.floor(Math.random() * 2), 3);
      this.render();
      this.rotate = now + 23000;
      el("tiles").animate(
        [{ filter: "blur(0)" }, { filter: "blur(7px)", opacity: 0.53 }, { filter: "blur(0)" }],
        { duration: 1050 },
      );
    }
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const p = this.live,
      engine = p.engine;
    p.draw(dt, p.advance(dt), true, 0);
    if (p.loading) return;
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
