const px = (v: number) => Math.round(v) + "px";
const clamp = (n: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, n)));
type Layout = { rail?: number; dock?: number; inspector?: number };
type Divider = keyof Layout;
const find = (sel: string) => document.querySelector<HTMLElement>(sel)!;
export function installSplitters(family: () => string, resize: () => void) {
  const body = document.body,
    rail = find(".right-rail"),
    card = find(".inspector-card"),
    dock = find(".nle-dock");
  let key = "",
    custom: Layout = {},
    frame = 0;
  const handles = {} as Record<Divider, HTMLElement>;
  function sync() {
    const tab = body.dataset.panel;
    const scene = tab === "scene",
      split = tab === "motion" || tab === "model";
    const wide = ["render", "game", "physics"].includes(tab || "");
    const width = clamp(custom.rail ?? (scene ? 354 : 368), 304, Math.max(304, innerWidth * 0.54));
    const reserved = clamp(
      custom.dock ?? (scene ? innerHeight * 0.47 : wide ? innerHeight * 0.35 : innerHeight > 740 ? 186 : 150),
      scene ? 214 : wide ? 164 : 124,
      Math.min(innerHeight * 0.66, innerHeight - 296),
    );
    body.style.setProperty("--rail", px(width));
    body.style.setProperty("--dock", px(reserved));
    const height = clamp(
      custom.inspector ?? Math.min(card.scrollHeight + 2, rail.clientHeight * 0.58),
      116,
      rail.clientHeight - 146,
    );
    card.style.height = split ? px(height) : "";
    for (const id of Object.keys(handles) as Divider[]) {
      const bar = handles[id];
      bar.hidden = id === "dock" ? dock.hidden && !wide : id === "inspector" ? !split : wide;
      if (bar.hidden) continue;
      const box = (
        id === "rail" ? rail : id === "dock" ? (wide ? rail : dock) : card
      ).getBoundingClientRect();
      if (id === "rail")
        Object.assign(bar.style, { left: px(box.left - 12), top: px(box.top), height: px(box.height) });
      else
        Object.assign(bar.style, {
          left: px(box.left + 10),
          top: px(id === "dock" ? box.top - 10 : box.bottom),
          width: px(box.width - 20),
        });
      bar.setAttribute("aria-valuetext", px(id === "rail" ? width : id === "dock" ? reserved : height));
    }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(resize);
  }
  function save() {
    try {
      localStorage.setItem(key, JSON.stringify(custom));
    } catch {
      /* memory-only layout */
    }
  }
  function restore() {
    const id = "apet.split.1." + family() + "." + body.dataset.panel;
    if (key !== id) {
      key = id;
      custom = {};
      try {
        const old = JSON.parse(localStorage.getItem(id) || "{}");
        for (const n of ["rail", "dock", "inspector"] as Divider[])
          if (Number.isFinite(old[n])) custom[n] = old[n];
      } catch {
        /* defaults */
      }
    }
    sync();
  }
  for (const id of ["rail", "dock", "inspector"] as Divider[]) {
    const b = (handles[id] = document.createElement("div"));
    b.id = id + "Resizer";
    b.className = "splitter";
    b.tabIndex = 0;
    b.role = "separator";
    b.setAttribute("aria-orientation", id === "rail" ? "vertical" : "horizontal");
    b.title =
      { rail: "侧栏宽度", dock: "下方面板高度", inspector: "属性与动作库分区" }[id] + " · 拖动调整，双击还原";
    b.setAttribute("aria-label", b.title);
    body.append(b);
    let pos = 0,
      base = 0;
    const current = () =>
      id === "rail"
        ? rail.offsetWidth
        : id === "dock"
          ? (dock.hidden ? rail : dock).offsetHeight
          : card.offsetHeight;
    const point = (e: PointerEvent) => (id === "rail" ? e.clientX : e.clientY);
    const shift = (n: number) => {
      custom[id] = base + (id === "inspector" ? 1 : -1) * n;
      sync();
      custom[id] = current();
    };
    const reset = () => {
      delete custom[id];
      if (id === "inspector") card.style.height = "";
      sync();
      save();
    };
    b.onpointerdown = (e) => {
      if (e.button) return;
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      base = current();
      pos = point(e);
    };
    b.onpointermove = (e) => {
      if (b.hasPointerCapture(e.pointerId)) shift(point(e) - pos);
    };
    b.onlostpointercapture = save;
    b.ondblclick = reset;
    b.onkeydown = (e) => {
      if (e.key === "Home") {
        reset();
        return;
      }
      if (!e.key.startsWith("Arrow")) return;
      e.preventDefault();
      e.stopPropagation();
      base = current();
      shift((/Down|Right/.test(e.key) ? 1 : -1) * (e.shiftKey ? 32 : 8));
      save();
    };
  }
  const pop = find("#comboInspector"),
    title = find(".popHead");
  let x = 0,
    y = 0;
  title.onpointerdown = (e) => {
    if (e.button || (e.target as Element).closest("button")) return;
    title.setPointerCapture(e.pointerId);
    x = e.clientX - pop.offsetLeft;
    y = e.clientY - pop.offsetTop;
  };
  title.onpointermove = (e) => {
    if (!title.hasPointerCapture(e.pointerId)) return;
    pop.style.left = px(clamp(e.clientX - x, 6, innerWidth - pop.offsetWidth - 6));
    pop.style.top = px(clamp(e.clientY - y, 54, innerHeight - pop.offsetHeight - 6));
  };
  title.ondblclick = () => {
    pop.style.width = pop.style.height = "";
  };
  window.addEventListener("resize", sync);
  return { restore };
}
