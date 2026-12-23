import { clamp } from "../shared/actions";
import { durationOf, rateAt, normalizeKeys } from "../shared/tempo";
import type { ClipTrimEdit, RateKey } from "../shared/types";
const el = (id: string) => document.getElementById(id)!;
const field = (id: string) => el(id) as HTMLInputElement;

export class TempoEditor {
  constructor(
    readonly edit: () => ClipTrimEdit,
    readonly duration: () => number,
    readonly time: () => number,
    readonly save: (e: ClipTrimEdit, seek?: number) => void,
  ) {
    field("fixedRate").onchange = () => this.constant(+field("fixedRate").value);
    el("clearRates").onclick = () => this.constant(this.edit().speed);
    el("addRate").onclick = () => this.insert(this.time());
    el("timelineTrack").ondblclick = (ev) => {
      if ((ev.target as Element).closest("button")) return;
      const r = el("curve").getBoundingClientRect();
      this.insert(((ev.clientX - r.left) / r.width) * this.duration(), this.rate(ev.clientY));
    };
  }
  constant(rate: number) {
    this.save({ ...this.edit(), speed: clamp(rate || 1, 0.05, 8), keys: [] });
  }
  private rate(y: number) {
    const r = el("curve").getBoundingClientRect();
    return clamp(Math.round(2 ** (3 - (7.32 * (y - r.top)) / r.height) * 100) / 100, 0.05, 8);
  }
  private insert(at: number, rate?: number) {
    const e = this.edit(),
      t = clamp(at, e.inTime, e.outTime);
    const keys = e.keys ?? [];
    if (!keys.length) keys.push({ at: e.inTime, rate: e.speed }, { at: e.outTime, rate: e.speed });
    const value = rate ?? rateAt(t, e);
    e.keys = normalizeKeys(
      [...keys.filter((k) => Math.abs(k.at - t) > 0.001), { at: t, rate: value }],
      this.duration(),
    );
    this.save(e, t);
  }
  private plot(e: ClipTrimEdit) {
    const dur = this.duration(),
      keys = e.keys || [];
    const x = (t: number) => (100 * t) / dur;
    const y = (rate: number) => (100 * (3 - Math.log2(rate))) / 7.32;
    const pts = [0, ...keys.map((k) => k.at), dur];
    const line: string[] = [];
    for (let i = 1; i < pts.length; i++)
      for (let j = 0; j <= 16; j++) {
        const t = pts[i - 1] + ((pts[i] - pts[i - 1]) * j) / 16;
        line.push(x(t) * 10 + "," + y(rateAt(t, e)));
      }
    el("ratePath").setAttribute("points", line.join(" "));
    const dots = el("rateDots");
    while (dots.children.length > keys.length) dots.lastElementChild!.remove();
    keys.forEach((k, i) => {
      let b = dots.children[i] as HTMLButtonElement;
      if (!b) {
        b = document.createElement("button");
        b.className = "keyDot";
        dots.append(b);
      }
      b.style.left = x(k.at) + "%";
      b.style.top = y(k.rate) + "%";
      b.title = k.at.toFixed(3) + " s · " + k.rate.toFixed(2) + "×";
      b.onpointerdown = (ev) => {
        ev.stopPropagation();
        if (ev.button !== 0) return;
        ev.preventDefault();
        const r = dots.getBoundingClientRect(),
          copy = this.edit(),
          points = copy.keys!;
        b.setPointerCapture(ev.pointerId);
        let moved = false;
        b.onpointermove = (v) => {
          if (!moved && Math.hypot(v.clientX - ev.clientX, v.clientY - ev.clientY) < 3) return;
          moved = true;
          points[i] = {
            rate: this.rate(v.clientY),
            at: clamp(
              ((v.clientX - r.left) * dur) / r.width,
              points[i - 1] ? points[i - 1].at + 0.0001 : 0,
              points[i + 1] ? points[i + 1].at - 0.0001 : dur,
            ),
          };
          this.plot(copy);
        };
        b.onpointerup = (v) => {
          v.stopPropagation();
          b.onpointermove = null;
          this.save(copy, points[i].at);
        };
        b.onpointercancel = () => {
          b.onpointermove = null;
          this.render();
        };
      };
      b.oncontextmenu = (v) => {
        v.preventDefault();
        this.remove(i);
      };
    });
  }
  private remove(i: number) {
    const e = this.edit();
    e.keys?.splice(i, 1);
    this.save(e);
  }
  render() {
    const e = this.edit(),
      keys = e.keys || [];
    field("fixedRate").value = String(e.speed);
    field("fixedRate").disabled = keys.length > 0;
    (el("clearRates") as HTMLButtonElement).disabled = !keys.length;
    const len = durationOf(e);
    el("keyHint").textContent = keys.length
      ? "横向为源时间，纵向为倍率。拖动圆点或输入数值，右键删除。单次 " + len.toFixed(2) + " 秒。"
      : "可输入 0.05–8 倍。双击时间轴插帧，首尾自动补点。单次 " + len.toFixed(2) + " 秒。";
    const rows = el("rateRows");
    rows.replaceChildren();
    keys.forEach((k, i) => {
      const row = document.createElement("div");
      row.className = "keyRow";
      const go = document.createElement("button");
      go.textContent = "◆ " + (i + 1);
      go.title = "定位此帧";
      go.onclick = () => this.save(e, k.at);
      row.append(go);
      for (const [key, label, min, max] of [
        ["at", "秒", 0, this.duration()],
        ["rate", "倍", 0.05, 8],
      ] as const) {
        const f = document.createElement("input");
        f.type = "number";
        f.min = String(min);
        f.max = String(max);
        f.step = key === "at" ? ".001" : ".05";
        f.value = String(+k[key].toFixed(4));
        f.ariaLabel = "关键帧 " + (i + 1) + " " + label;
        f.onchange = () => {
          const cur = this.edit();
          const point = cur.keys![i];
          point[key] = clamp(Number.isFinite(f.valueAsNumber) ? f.valueAsNumber : k[key], min, max);
          this.save(cur, point.at);
        };
        row.append(f, label);
      }
      const del = document.createElement("button");
      del.textContent = "✕";
      del.title = "删除关键帧";
      del.onclick = () => this.remove(i);
      row.append(del);
      rows.append(row);
    });
    this.plot(e);
  }
}
