import { atmosphere, extract } from "./r19.js";
import { localTheme, palette, readHome, saveHome, theme, weather, dayKey, type Palette } from "./today";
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

export class Portal {
  data = readHome();
  private index = 0;
  private slide = 0;
  private lastPeriod = localTheme();
  private keys: string[];
  private open = false;
  private day = "";
  private city = "";
  private version = 0;
  private drawing = atmosphere(
    el("firmament"),
    () => this.data.motion,
    () => this.current,
    () => ({ cards: this.cards, index: this.index, focus: this.open, slide: this.slide }),
  );
  private cards: HTMLElement[] = [];
  private loading = false;
  private timer = 0;
  constructor(
    private forms: Form[],
    private get: () => Profile,
    private edit: (k: string) => Promise<void>,
    private launch: (key: string) => Promise<void>,
    private swap: () => void,
    private openField: () => void,
  ) {
    this.keys = [...new Set(forms.map((f) => family(f.id)))];
    this.keys.sort(
      (a, b) => (a === "fire" ? -1 : a === "wolf" ? 0 : 1) - (b === "fire" ? -1 : b === "wolf" ? 0 : 1),
    );
    let openTimer = 0;
    const checkTheme = () => {
      if (this.data.autoTheme === false || this.lastPeriod === localTheme()) return;
      this.lastPeriod = localTheme();
      theme(palette(this.data, el("lobby").hidden ? family(this.get().formId) : this.key), true);
      this.drawing();
      this.lightLabel();
    };
    window.setInterval(checkTheme, 1000);
    window.addEventListener("focus", checkTheme);
    document.addEventListener("visibilitychange", checkTheme);
    el("fileCard").ondblclick = (e) => {
      if (!(e.target as HTMLElement).closest("button,input,label"))
        void this.enter(this.key, !this.data.direct);
    };

    const choose = (i: number) => {
      clearTimeout(openTimer);
      if (this.loading) return;
      this.index = Math.max(0, Math.min(i, this.keys.length - 1));
      this.open = false;
      this.render();
    };
    for (const [i, key] of this.keys.entries()) {
      const n = document.createElement("article");
      n.className = "album";
      n.dataset.key = key;
      const ph = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, tx: 0, ty: 0, tz: 0 };
      Object.assign(n, { phys: ph });
      n.onpointermove = (e) => {
        const r = n.getBoundingClientRect();
        ph.tx = -18 * ((e.clientY - r.y) / r.height - 0.5);
        ph.ty = 18 * ((e.clientX - r.x) / r.width - 0.5);
      };
      n.onpointerleave = () => {
        ph.tx = ph.ty = ph.tz = 0;
      };
      n.onpointerdown = () => (ph.tz = 1);
      n.onpointerup = () => (ph.tz = 0);
      n.innerHTML =
        '<button class="face"><span class="leaf"><canvas></canvas><img draggable="false"><span class="serial"></span><span class="tracks"></span><strong></strong></span></button><button class="start"></button>';
      const b = n.querySelector<HTMLButtonElement>(".face")!;
      b.title = "单击查看配色，双击进入伙伴空间";
      b.onclick = (e) => {
        if (e.detail > 1 || this.loading) return;
        if (e.detail === 0) {
          void this.enter(key, !this.data.direct);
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
        void this.enter(key, !this.data.direct);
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
    let velocity = 0,
      prev = 0,
      px = 0,
      anchor = 0,
      tracking = -1,
      drag = false;
    el("lobby").onpointerdown = (e) => {
      if (
        this.loading ||
        this.open ||
        e.button !== 0 ||
        (e.target as HTMLElement).closest("header,.today,.start,#fileCard")
      )
        return;
      prev = performance.now();
      velocity = 0;
      px = anchor = e.clientX;
      tracking = e.pointerId;
      drag = false;
    };
    el("lobby").onpointermove = (e) => {
      if (tracking !== e.pointerId) return;
      const dist = e.clientX - anchor;
      if (!drag && Math.abs(dist) < 6) return;
      if (!drag) {
        el("lobby").setPointerCapture(tracking);
        clearTimeout(openTimer);
      }
      drag = true;
      this.drawing.hold(true);
      const now = performance.now();
      velocity = (px - e.clientX) / Math.max(10, now - prev);
      prev = now;
      px = e.clientX;
      this.slide = -dist / Math.max(150, Math.min(innerWidth * 0.29, innerHeight * 0.54));
    };
    const finishDrag = (e: PointerEvent) => {
      if (tracking !== e.pointerId) return;
      tracking = -1;
      this.drawing.hold(false);
      if (!drag) return;
      const d = this.slide + (performance.now() - prev < 80 ? velocity * 0.22 : 0);
      this.slide = 0;
      if (e.type === "pointerup") choose(this.index + Math.round(d));
    };
    for (const ev of ["pointerup", "pointercancel"])
      window.addEventListener(ev, (e) => finishDrag(e as PointerEvent));
    el("carousel").addEventListener(
      "click",
      (e) => {
        if (drag) e.stopPropagation();
      },
      true,
    );
    el("firmament").onclick = () => {
      if (!drag && this.open) choose(this.index);
    };
    el("firmament").ondblclick = () => void this.enter(this.key, true);
    el("toSpace").onclick = () => void this.enter(this.key, true);
    el("colorFromPet").onclick = () => {
      const im = this.cards[this.index].querySelector("img")!;
      if (!im.naturalWidth) return this.message("伙伴图像尚未就绪");
      this.current.colors = extract(im);
      this.current.active = 1;
      this.persist();
      this.render();
    };
    el("homeLight").onclick = () => {
      this.data.autoTheme = false;
      this.current.theme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      this.persist();
      this.render();
    };
    el("closeFile").onclick = () => choose(this.index);
    el("navStudio").onclick = () => void this.enter(this.key);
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
      this.current.active = 1;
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
      input("autoTheme").checked = this.data.autoTheme !== false;
      input("directOpen").checked = !!this.data.direct;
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
        autoTheme: input("autoTheme").checked,
        direct: input("directOpen").checked,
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
      this.render();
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
  // A quick return must supersede the outgoing animation. Only the owner
  // of this navigation may finish changing visibility or the aperture.
  private transitionId = 0;
  async enter(key: string, space = false) {
    if (this.loading) return;
    this.loading = true;
    const ticket = ++this.transitionId;
    try {
      this.index = this.keys.indexOf(key);
      const home = el("lobby");
      const show = !home.hidden;
      if (show) home.classList.add("diving");
      await this.edit(key);
      if (ticket !== this.transitionId) return;
      if (space) this.openField();
      if (show) {
        home.hidden = false;
        this.drawing();
        await this.dive(false);
        if (ticket !== this.transitionId) return;
        home.hidden = true;
        home.classList.remove("diving");
      }
    } catch (e) {
      this.show();
      this.message(String(e));
    } finally {
      this.loading = false;
    }
  }
  private async dive(back: boolean) {
    const ticket = this.transitionId;
    const home = el("lobby"),
      start = performance.now();
    const draw = (now: number) => {
      if (ticket !== this.transitionId) return true;
      const x =
        this.data.motion && !document.hidden
          ? Math.max(0, Math.min(1, (now - start) / (back ? 720 : 860)))
          : 1;
      const a = x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
      const p = back ? 1 - a : a;
      this.drawing.portal(p);
      const k = Math.min(1, Math.max(0, (p - 0.14) / 0.58));
      home.style.opacity = String(1 - k * k * (3 - 2 * k));
      return x >= 1;
    };
    await new Promise<void>((done) => {
      const step = (now: number) => (draw(now) ? done() : requestAnimationFrame(step));
      step(start);
    });
  }
  lightLabel() {
    el("homeLight").textContent = document.documentElement.dataset.theme === "light" ? "☾" : "☀";
    el("homeLight").title =
      this.data.autoTheme === false ? "手动模式，可在首页设置恢复自动" : "跟随本地时间，点击切换到手动";
  }
  async resample(cfg: Profile) {
    const photo = new Image();
    photo.src = poster(cfg);
    const key = family(cfg.formId);
    try {
      await photo.decode();
    } catch {
      return;
    }
    if (this.get().formId !== cfg.formId || this.get().variantId !== cfg.variantId) return;
    const p = palette(this.data, key);
    p.colors = extract(photo);
    p.active = 1;
    this.persist();
    theme(p);
  }
  async reverse() {
    this.transitionId++;
    const home = el("lobby");
    this.open = false;
    this.index = Math.max(0, this.keys.indexOf(family(this.get().formId)));
    home.hidden = false;
    home.classList.add("diving");
    this.render();
    this.drawing.portal(1);
    await this.dive(true);
    home.classList.remove("diving");
  }
  show(back = false) {
    this.transitionId++;
    const home = el("lobby");
    home.classList.toggle("diving", back);
    this.drawing.portal(back ? 1 : 0);
    home.style.opacity = back ? "0" : "1";
    if (back) void this.dive(true).then(() => home.classList.remove("diving"));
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
    el("gestureText").textContent = this.data.direct ? "工作台" : "动作场";
    el("fileCard").hidden = !this.open;
    const p = this.current;
    theme(p);
    this.drawing();
    this.lightLabel();
    if (this.open) this.cards[this.index].append(el("fileCard"));
    for (const [i, n] of this.cards.entries()) {
      const f = this.card(i),
        count = this.cards.length;
      let diff = i - this.index;
      n.dataset.place = String(diff);
      n.inert = diff !== 0 && this.open;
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
          const title = ["曜石暗影", "角色主色", "星尘柔光", "虹彩点缀"][i];
          text.textContent = title + "　" + hex;
          pick.oninput = () => {
            p.colors[i] = pick.value;
            text.textContent = title + "　" + pick.value;
            theme(p);
            this.drawing();
            this.card(this.index);
          };
          pick.onchange = () => this.persist();
          label.classList.toggle("chosen", (p.active ?? 1) === i);
          label.title = "单击应用到工作台，双击编辑色值";
          let click = 0;
          label.onclick = (e) => {
            if (e.target === pick) return;
            e.preventDefault();
            clearTimeout(click);
            click = window.setTimeout(() => {
              p.active = i;
              theme(p);
              this.persist();
              this.render();
            }, 230);
          };
          label.ondblclick = (e) => {
            e.preventDefault();
            clearTimeout(click);
            pick.click();
          };
          label.append(pick, text);
          return label;
        }),
      );
    }
  }
}
