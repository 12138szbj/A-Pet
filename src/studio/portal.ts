import { palette, readHome, saveHome, theme, weather, dayKey, type Palette } from "./today";
import { family, profileFor, archiveKey, actors } from "../shared/companions";
import type { PetRuntimeConfig as Profile, PetFormManifest as Form } from "../shared/types";
import "./portal.css";

const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const TAU = Math.PI * 2;
export const poster = (c: Profile, k = "Idle") =>
  "/portraits/" + [c.formId, c.variantId, k].map(encodeURIComponent).join("/") + ".webp";

// R19's 32 offset ellipses. Paint only when the card or palette changes.
function grooves(canvas: HTMLCanvasElement, index: number, p: Palette) {
  const ctx = canvas.getContext("2d")!;
  canvas.width = canvas.height = 800;
  ctx.scale(800 / 300, 800 / 300);
  for (let i = 0; i < 32; i++) {
    const q = i / 31,
      ph = q * 3.1 + index * 0.9;
    ctx.strokeStyle = i % 5 ? p.colors[1] : p.colors[2];
    ctx.globalAlpha = i % 5 ? 0.74 : 0.4;
    ctx.lineWidth = i % 7 ? 0.45 : 0.75;
    ctx.beginPath();
    for (let j = 0; j <= 88; j++) {
      const t = (j * TAU) / 88,
        x = Math.cos(t) * (98 + q * 24),
        y = Math.sin(t) * (34 + q * 64),
        a = -0.62 + q * 1.18;
      ctx.lineTo(
        150 + x * Math.cos(a) - y * Math.sin(a) + 6 * Math.sin(t * 3 + ph),
        142 + x * Math.sin(a) + y * Math.cos(a) + 8 * Math.cos(t * 2 + ph),
      );
    }
    ctx.stroke();
  }
}

// A single 2D canvas behind all cards, throttled and suspended off the homepage.
function atmosphere(moving: () => boolean) {
  const cv = el("firmament") as HTMLCanvasElement,
    g = cv.getContext("2d")!;
  let last = -100,
    dx = 0,
    dy = 0,
    x = 0,
    y = 0,
    raf = 0;
  const dust = Array.from({ length: 2500 }, (_, i) => [
    Math.random() * TAU,
    Math.sqrt(Math.random()),
    Math.random() * 0.9 + 0.1,
    i % 3,
  ]);
  cv.onpointermove = (e) => {
    dx = (e.clientX / innerWidth - 0.5) * 38;
    dy = (e.clientY / innerHeight - 0.5) * 26;
  };
  function paint(t: number) {
    if (el("lobby").hidden || document.hidden) {
      raf = 0;
      return;
    }
    raf = moving() ? requestAnimationFrame(paint) : 0;
    if (t - last < 48 && raf) return;
    last = t;
    if (cv.width !== innerWidth || cv.height !== innerHeight) {
      cv.width = innerWidth;
      cv.height = innerHeight;
    }
    g.clearRect(0, 0, cv.width, cv.height);
    x += (dx - x) * 0.08;
    y += (dy - y) * 0.08;
    const r = Math.min(innerWidth * 0.5, innerHeight * 0.56);
    g.save();
    g.translate(cv.width / 2 + x, cv.height * 0.54 + y);
    g.rotate(t * 0.000018);
    g.fillStyle = "#ede4ff";
    for (const [a, h, z, l] of dust) {
      const rad = r * Math.pow(h, 0.62) * (1 + 0.035 * Math.sin(5 * a + t * 0.00036 + l));
      g.globalAlpha = 0.6 * z * h;
      g.fillRect(rad * Math.cos(a), rad * Math.sin(a), z + 0.48, z + 0.48);
    }
    g.strokeStyle = "#dacfff";
    g.lineWidth = 0.65;
    for (let j = 0; j < 18; j++) {
      g.globalAlpha = 0.05 + (j % 5) * 0.017;
      g.beginPath();
      for (let i = 0; i <= 90; i++) {
        const a = (TAU * i) / 90,
          rad =
            r *
            (0.64 +
              j * 0.021 +
              0.029 * Math.sin(a * 6 + t * 0.00025 + j * 0.33) +
              0.017 * Math.cos(a * 11 + j * 0.14));
        g.lineTo(rad * Math.cos(a), rad * Math.sin(a));
      }
      g.closePath();
      g.stroke();
    }
    g.restore();
  }
  const refresh = () => {
    cancelAnimationFrame(raf);
    last = -100;
    paint(performance.now());
  };
  window.addEventListener("resize", refresh);
  document.addEventListener("visibilitychange", refresh);
  return refresh;
}

export class Portal {
  data = readHome();
  private index = 0;
  private keys: string[];
  private open = false;
  private day = "";
  private city = "";
  private version = 0;
  private drawing = atmosphere(() => this.data.motion);
  private cards: HTMLElement[] = [];
  private loading = false;
  private timer = 0;
  constructor(
    private forms: Form[],
    private get: () => Profile,
    private edit: (k: string) => Promise<void>,
    private launch: (key: string) => Promise<void>,
    private swap: () => void,
  ) {
    this.keys = [...new Set(forms.map((f) => family(f.id)))];
    let openTimer = 0;
    const choose = (i: number) => {
      clearTimeout(openTimer);
      if (this.loading) return;
      this.index = (i + this.keys.length) % this.keys.length;
      this.open = false;
      this.render();
    };
    for (const [i, key] of this.keys.entries()) {
      const n = document.createElement("article");
      n.className = "album";
      n.dataset.key = key;
      n.innerHTML =
        '<button class="face"><canvas></canvas><img draggable="false"><span class="serial"></span><span class="tracks"></span><strong></strong></button><button class="start"></button>';
      const b = n.querySelector<HTMLButtonElement>(".face")!;
      b.title = "单击查看配色，双击进入工作台";
      b.onclick = (e) => {
        if (e.detail > 1 || this.loading) return;
        if (e.detail === 0) {
          void this.enter(key);
          return;
        }
        clearTimeout(openTimer);
        openTimer = window.setTimeout(() => {
          if (!el("lobby").hidden) {
            this.index = i;
            this.open = true;
            this.render();
          }
        }, 285);
      };
      b.ondblclick = () => {
        clearTimeout(openTimer);
        void this.enter(key);
      };
      const start = n.querySelector<HTMLButtonElement>(".start")!;
      start.onclick = async (ev) => {
        if (ev.detail > 1 || this.loading) return;
        this.loading = true;
        try {
          await this.launch(key);
          this.render();
        } catch (e) {
          this.message(String(e));
        } finally {
          this.loading = false;
        }
      };
      this.cards.push(n);
      el("carousel").append(n);
    }
    let last = 0;
    el("lobby").onwheel = (e) => {
      if (this.open || performance.now() - last < 310 || Math.abs(e.deltaY) < 5) return;
      last = performance.now();
      choose(this.index + Math.sign(e.deltaY));
    };
    let anchor = 0,
      drag = false;
    el("carousel").onpointerdown = (e) => {
      anchor = e.clientX;
      drag = false;
    };
    el("carousel").onpointerup = (e) => {
      if (Math.abs(e.clientX - anchor) > 50) {
        drag = true;
        choose(this.index + Math.sign(anchor - e.clientX));
      }
    };
    el("carousel").addEventListener(
      "click",
      (e) => {
        if (drag) e.stopPropagation();
      },
      true,
    );
    el("firmament").onclick = () => choose(this.index);
    el("closeFile").onclick = () => choose(this.index);
    el("into").onclick = () => void this.enter(this.key);
    el("swapFire").onclick = () => {
      this.swap();
      this.render();
      this.message("已交换旧版火神档案，进入工作台后可同步");
    };
    input("nickname").oninput = () => {
      this.current.name = input("nickname").value;
      this.persist();
      this.card(this.index);
    };
    el("resetTint").onclick = () => {
      this.current.colors = palette({ ...this.data, cards: {} }, this.key).colors;
      this.persist();
      this.render();
    };
    el("cover").onclick = () => input("bgFile").click();
    el("clearCover").onclick = () => {
      this.current.cover = "";
      this.persist();
      this.render();
    };
    input("bgFile").onchange = async () => {
      const f = input("bgFile").files?.[0],
        p = this.current;
      input("bgFile").value = "";
      if (!f) return;
      try {
        if (!/^image\/(webp|jpeg|png)$/.test(f.type) || f.size > 16 * 1024 * 1024)
          throw Error("请选择 16 MB 以内的 PNG、JPG 或 WebP");
        const image = await createImageBitmap(f, {
          resizeWidth: 640,
          resizeHeight: 640,
          resizeQuality: "high",
        });
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 640;
        canvas.getContext("2d")!.drawImage(image, 0, 0);
        image.close();
        const cover = canvas.toDataURL("image/webp", 0.78);
        if (cover.length > 400000) throw Error("背景过大，请选择更简单的图案");
        p.cover = cover;
        this.persist();
        this.render();
      } catch (e) {
        this.message(String(e));
      }
    };
    const dlg = el("todaySettings") as HTMLDialogElement;
    const settings = () => {
      input("showClock").checked = this.data.clock;
      input("showWeather").checked = this.data.weather;
      input("showWork").checked = this.data.showWork;
      input("animate").checked = this.data.motion;
      input("idleSeconds").value = String(this.data.idle);
      input("city").value = this.data.city;
      const day = dayKey();
      el("workDate").textContent = day;
      input("tasks").value = this.data.work[day] || "";
      dlg.showModal();
    };
    el("homeSettings").onclick = settings;
    el("todayWork").onclick = () => {
      settings();
      input("tasks").focus();
    };
    el("sky").onclick = () => {
      settings();
      input("city").focus();
    };
    el("cancelHome").onclick = () => dlg.close();
    el("settingsForm").onsubmit = (e) => {
      e.preventDefault();
      const day = el("workDate").textContent!;
      this.data.work[day] = input("tasks").value.trim();
      Object.assign(this.data, {
        idle: +input("idleSeconds").value,
        city: input("city").value.trim(),
        showWork: input("showWork").checked,
        weather: input("showWeather").checked,
        motion: input("animate").checked,
        clock: input("showClock").checked,
      });
      this.persist();
      dlg.close();
      this.today(true);
      this.drawing();
    };
    window.addEventListener("keydown", (e) => {
      if (
        el("lobby").hidden ||
        document.querySelector("dialog[open]") ||
        (e.target as HTMLElement)?.matches("input,textarea")
      )
        return;
      if (e.key === "Escape") choose(this.index);
      if (e.key === "ArrowRight" || e.key === "ArrowLeft")
        choose(this.index + (e.key === "ArrowRight" ? 1 : -1));
    });
    setInterval(() => this.today(), 10000);
    this.show();
  }
  get key() {
    return this.keys[this.index];
  }
  get current() {
    return palette(this.data, this.key);
  }
  persist() {
    try {
      saveHome(this.data);
    } catch {
      this.message("首页未保存，请检查存储空间或减小背景图");
    }
  }
  message(msg: string) {
    el("homeNote").textContent = msg;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => (el("homeNote").textContent = ""), 3600);
  }
  async enter(key: string) {
    if (this.loading) return;
    this.loading = true;
    try {
      this.index = this.keys.indexOf(key);
      await this.edit(key);
    } catch (e) {
      this.show();
      this.message(String(e));
    } finally {
      this.loading = false;
    }
  }
  show() {
    el("lobby").hidden = false;
    document.body.dataset.surface = "home";
    this.open = false;
    this.index = Math.max(0, this.keys.indexOf(family(this.get().formId)));
    this.render();
    this.today(true);
    this.drawing();
  }
  private today(force = false) {
    if (el("lobby").hidden) return;
    const d = new Date();
    el("now").textContent = d.toTimeString().slice(0, 5);
    if (this.day !== dayKey() || force) {
      this.day = dayKey();
      el("calendar").textContent = d.toLocaleDateString("zh-CN", {
        month: "long",
        day: "numeric",
        weekday: "long",
      });
      el("timeBox").hidden = !this.data.clock;
      el("sky").hidden = !this.data.weather;
      el("todayWork").hidden = !this.data.showWork;
      el("dayInfo").hidden = !this.data.showWork && !this.data.weather;
      el("nextTask").textContent =
        this.data.work[this.day]?.split("\n").slice(0, 2).join("　·　") || "添加今天的安排";
    }
    const { city, weather: enabled } = this.data;
    const current = city + enabled + Math.floor(Date.now() / 1800000);
    if (this.city !== current || force) {
      this.city = current;
      const ver = ++this.version;
      el("sky").textContent = city ? city + " · 查询中" : "设置天气城市";
      if (enabled && city)
        void weather(city)
          .then((msg) => {
            if (ver === this.version) el("sky").textContent = msg;
          })
          .catch(() => {
            if (ver === this.version) el("sky").textContent = city + " · 天气暂不可用";
          });
    }
  }
  private card(i: number) {
    const node = this.cards[i],
      key = this.keys[i],
      p = palette(this.data, key),
      cfg = profileFor(this.get(), key);
    const form = this.forms.find((f) => f.id === cfg.formId)!;
    node.style.setProperty("--tint", p.colors[0]);
    node.style.setProperty("--tint-light", p.colors[2]);
    node.style.setProperty("--cover", p.cover ? 'url("' + p.cover + '")' : "none");
    node.querySelector("strong")!.textContent = p.name.trim() || cfg.nickname || form.name;
    const pic = node.querySelector("img")!;
    if (pic.getAttribute("src") !== poster(cfg)) pic.src = poster(cfg);
    pic.alt = form.name;
    node.querySelector(".serial")!.textContent = "COMPANION  /  " + String(i + 1).padStart(2, "0");
    node.querySelector(".tracks")!.textContent = form.animations.allClips.length + " CLIPS";
    grooves(node.querySelector("canvas")!, i, p);
    const active = actors(this.get()).includes(key);
    const b = node.querySelector(".start")!;
    b.textContent = active ? "●　收起伙伴" : "▶　启动伙伴";
    b.setAttribute("aria-pressed", String(active));
    return form;
  }
  render() {
    const lobby = el("lobby");
    lobby.classList.toggle("expanded", this.open);
    el("fileCard").hidden = !this.open;
    const p = this.current;
    theme(p);
    for (const [i, n] of this.cards.entries()) {
      const f = this.card(i),
        count = this.cards.length;
      let diff = i - this.index;
      if (diff > count / 2) diff -= count;
      if (diff < -count / 2) diff += count;
      n.dataset.place = String(diff);
      n.inert = (diff !== 0 && this.open) || Math.abs(diff) > 1;
      if (diff !== 0 || !this.open) continue;
      el("cardTitle").textContent = f.name;
      el("cardMeta").textContent =
        f.animations.allClips.length + " 个原生动作　·　" + (f.bones?.length ?? 106) + " 骨骼";
      input("nickname").value = p.name || profileFor(this.get(), this.key).nickname || "";
      el("swapFire").hidden = !(this.key === "fire" && this.get().roster.profiles[archiveKey]);
      el("clearCover").hidden = !p.cover;
      el("palette").replaceChildren(
        ...p.colors.map((hex, i) => {
          const label = document.createElement("label"),
            pick = document.createElement("input"),
            text = document.createElement("span");
          pick.type = "color";
          pick.value = hex;
          const title = ["卡片底色", "工作台主色", "浅色高光", "交互提示"][i];
          text.textContent = title + "　" + hex;
          pick.oninput = () => {
            p.colors[i] = pick.value;
            text.textContent = title + "　" + pick.value;
            theme(p);
            this.card(this.index);
          };
          pick.onchange = () => this.persist();
          label.append(pick, text);
          return label;
        }),
      );
    }
  }
}
