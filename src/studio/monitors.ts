import { scan, watch, type ScreenInfo } from "../shared/displays";
import type { PetRuntimeConfig } from "../shared/types";
export class MonitorPanel {
  screens: ScreenInfo[] = [];
  constructor(
    readonly config: () => PetRuntimeConfig,
    readonly changed: () => void,
  ) {
    const show = (list: ScreenInfo[]) => {
      this.screens = list;
      this.render();
    };
    const error = () => {
      document.getElementById("monitorNote")!.textContent = "无法读取屏幕，请重试";
    };
    watch(show).catch(error);
    document.getElementById("rescan")!.onclick = () => scan().then(show).catch(error);
  }
  render() {
    const list = this.screens,
      output = document.getElementById("monitorList")!,
      map = document.getElementById("monitorMap")!,
      select = document.getElementById("screenMode") as HTMLSelectElement;
    if (!list.length) return;
    const cfg = this.config().behavior.display;
    output.replaceChildren();
    map.replaceChildren();
    select.replaceChildren(new Option("自动 · 拖动跨屏", "auto"));
    const x = Math.min(...list.map((m) => m.x)),
      y = Math.min(...list.map((m) => m.y)),
      w = Math.max(...list.map((m) => m.x + m.w)) - x,
      h = Math.max(...list.map((m) => m.y + m.h)) - y;
    map.style.aspectRatio = String(w / h);
    map.style.width = "min(100%, " + Math.round((174 * w) / h) + "px)";
    for (const [i, m] of list.entries()) {
      const name = "屏幕 " + (i + 1) + (m.primary ? " · 主屏" : "");
      select.add(new Option("固定到" + name, m.id));
      const b = document.createElement("button");
      b.title = m.id;
      b.textContent = String(i + 1);
      b.className = cfg.id === m.id || cfg.id === "auto" ? "picked" : "";
      Object.assign(b.style, {
        left: (100 * (m.x - x)) / w + "%",
        top: (100 * (m.y - y)) / h + "%",
        width: (100 * m.w) / w + "%",
        height: (100 * m.h) / h + "%",
      });
      b.onclick = () => {
        cfg.id = m.id;
        this.changed();
        this.render();
      };
      map.append(b);
      const row = document.createElement("section"),
        title = document.createElement("b"),
        desc = document.createElement("p"),
        lab = document.createElement("label"),
        box = document.createElement("input"),
        slider = document.createElement("input"),
        hint = document.createElement("small");
      title.textContent = name + "　" + m.w + " × " + m.h + "　" + Math.round(m.scale * 100) + "%";
      desc.textContent = "位置 (" + m.x + ", " + m.y + ")　工作区 " + m.width + " × " + m.height;
      lab.className = "rangeField";
      slider.type = "range";
      box.type = "number";
      box.id = "floor-" + i;
      for (const f of [box, slider]) {
        f.min = String(Math.min(0, m.top + m.height - m.y - m.h));
        f.max = String(Math.max(0, m.height - 180));
        f.step = "1";
        f.ariaLabel = name + "脚底高度";
      }
      const set = (v: number) => {
        const n = Math.round(Math.max(+box.min, Math.min(+box.max, v || 0)));
        box.value = slider.value = String(n);
        hint.textContent = "脚底参考线 Y = " + (m.top + m.height - n) + " px";
        return n;
      };
      set(cfg.offsets[m.id] || 0);
      const update = (v: number) => {
        cfg.offsets[m.id] = set(v);
        this.changed();
      };
      box.onchange = () => update(+box.value);
      slider.oninput = () => update(+slider.value);
      const reset = document.createElement("button");
      reset.className = "mini-btn";
      reset.textContent = "贴工作区底边";
      reset.onclick = () => update(0);
      lab.append("脚底高度", slider, box, "px");
      row.append(title, desc, lab, hint, reset);
      output.append(row);
    }
    if (cfg.id !== "auto" && !list.some((m) => m.id === cfg.id))
      select.add(new Option("原屏幕已断开 · 暂用主屏", cfg.id));
    select.value = cfg.id;
    select.onchange = () => {
      cfg.id = select.value;
      this.changed();
      this.render();
    };
    document.getElementById("monitorNote")!.textContent =
      "检测到 " +
      list.length +
      " 块屏幕。0 对齐工作区底边，正值上移，负值进入任务栏区域，可能被遮挡。按物理像素设置。";
  }
}
