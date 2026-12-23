import type { Edge, Graph } from "../shared/types";
type Pt = { x: number; y: number };
type Card = {
  speech?: boolean;
  dialogue?: boolean;
  id: number;
  name: string;
  detail: string;
  input: boolean;
  output: boolean;
  pos: Pt;
};
type Options = {
  zoom: number;
  chip: (e: Edge) => { label: string; locked: boolean; voice: boolean; chance?: boolean } | null;
  swap?: (e: Edge) => void;
  weight: (e: Edge, value: number) => void;
  cards: Card[];
  edges: Edge[];
  active: number;
  pick: (i: number, add: boolean) => void;
  trash?: (i: number) => void;
  clear?: () => void;
  move?: (i: number, p: Pt) => void;
  link?: (from: number, to: number) => void;
  unlink?: (e: Edge) => void;
};
const svgNS = "http://www.w3.org/2000/svg";
export function layout(g: Graph, n: number) {
  const points: Record<number, Pt> = {},
    depth = new Map<number, number>(),
    placedNodes = new Set<number>();
  function visit(i: number, d: number) {
    if ((depth.get(i) ?? -1) >= d || d > n + 1) return;
    depth.set(i, d);
    for (const e of g.edges) if (e.from === i) visit(e.to, d + 1);
  }
  visit(-1, 0);
  // Keep a chain aligned to its own parent. Each new leaf gets a separate row.
  let row = 0;
  function placeBranch(i: number): number {
    placedNodes.add(i);
    const children: number[] = [];
    for (const e of g.edges) if (e.from === i && !placedNodes.has(e.to)) children.push(placeBranch(e.to));
    const y = children.length ? (children[0] + children[children.length - 1]) / 2 : 12 + row++ * 74;
    points[i] = g.pos[i] ? { ...g.pos[i] } : { x: 22 + (depth.get(i) ?? 1) * 237, y };
    return y;
  }
  placeBranch(-1);
  for (let i = 0; i < n; i++)
    if (!placedNodes.has(i)) {
      visit(i, 1);
      placeBranch(i);
    }
  // Inserting a branch should not wipe positions the user has arranged.
  const placed = Object.values(g.pos);
  for (let i = -1; i < n; i++) {
    if (g.pos[i]) continue;
    const point = points[i];
    while (placed.some((p) => Math.abs(p.x - point.x) < 162 && Math.abs(p.y - point.y) < 58)) point.y += 66;
    placed.push(point);
  }
  return points;
}
export function board(root: HTMLElement, o: Options) {
  const trash = document.getElementById("trash")!;
  const overTrash = (ev: PointerEvent) => {
    const r = trash.getBoundingClientRect();
    return (
      !trash.hidden &&
      ev.clientX >= r.left &&
      ev.clientX <= r.right &&
      ev.clientY >= r.top &&
      ev.clientY <= r.bottom
    );
  };
  const surface = document.createElement("div");
  surface.className = "surface";
  surface.style.zoom = String(o.zoom);
  const svg = document.createElementNS(svgNS, "svg");
  surface.append(svg);
  const cards = new Map(o.cards.map((c) => [c.id, c]));
  function size() {
    surface.style.width = Math.max(...o.cards.map((c) => c.pos.x + 172)) + "px";
    surface.style.height = Math.max(...o.cards.map((c) => c.pos.y + 90)) + "px";
  }
  const line = (x: number, y: number, a: number, b: number) => {
    const v = Math.max(35, Math.abs(x - a) * 0.42);
    return "M" + x + " " + y + " C" + (x + v) + " " + y + " " + (a - v) + " " + b + " " + a + " " + b;
  };
  function speechWire(a: Pt, p: Pt) {
    const y = Math.max(a.y + 73, p.y);
    return "M" + (a.x + 72) + " " + (a.y + 52) + " V" + y + " H" + (p.x - 24) + " V" + p.y + " H" + p.x;
  }
  function wire(from: number, p: Pt, e?: Edge) {
    const a = cards.get(from)!.pos;
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute(
      "d",
      e && cards.get(e.to)?.dialogue ? speechWire(a, p) : line(a.x + 144, a.y + 26, p.x, p.y),
    );
    if (e) {
      path.dataset.from = String(e.from);
      path.dataset.to = String(e.to);
      if (o.unlink) {
        const cut = (ev: MouseEvent) => {
          ev.preventDefault();
          o.unlink!(e);
        };
        path.onclick = (ev) => {
          if (ev.ctrlKey) cut(ev);
        };
        path.ondblclick = cut;
        path.oncontextmenu = cut;
        const hit = path.cloneNode() as SVGPathElement;
        hit.setAttribute("class", "wireHit");
        hit.onclick = path.onclick;
        hit.ondblclick = cut;
        hit.oncontextmenu = cut;
        svg.append(hit);
      }
    } else path.setAttribute("class", "pendingWire");
    svg.append(path);
    return path;
  }
  function draw() {
    surface.querySelectorAll(".weightChip").forEach((c) => c.remove());
    const labels: { x: number; y: number }[] = [];
    svg.replaceChildren();
    size();
    for (const e of o.edges) {
      const p = cards.get(e.to)?.pos;
      if (!p || !cards.has(e.from)) continue;
      const path = wire(e.from, { x: p.x, y: p.y + 26 }, e),
        chip = o.chip(e);
      if (!chip) continue;
      path.classList.add(chip.voice ? "voiceWire" : chip.locked ? "gateWire" : "choiceWire");
      const a = cards.get(e.from)!.pos;
      // Evaluate the same cubic as the SVG path, even before the surface is mounted.
      const t = 0.62,
        d = 1 - t,
        v = Math.max(35, Math.abs(p.x - a.x - 144) * 0.42);
      let x =
        (d * d * d + 3 * d * d * t) * (a.x + 144) +
        (3 * d * t * t + t * t * t) * p.x +
        3 * d * t * (d - t) * v;
      let y = 26 + (1 - t * t * (3 - 2 * t)) * a.y + t * t * (3 - 2 * t) * p.y;
      if (chip.voice) {
        y = Math.max(a.y + 73, p.y + 26);
        x = (a.x + 72 + p.x - 24) * 0.5;
        if (p.y + 26 < y - 36) {
          x = p.x - 33;
          y = p.y + 26;
        }
      }
      while (labels.some((l) => Math.abs(l.x - x) < 50 && Math.abs(l.y - y) < 21)) y += 22;
      labels.push({ x, y });
      const badge = document.createElement("span");
      badge.className = "weightChip" + (chip.voice ? " voiceWeight" : "");
      badge.style.left = x + "px";
      badge.style.top = y + "px";
      badge.dataset.wire = e.from + "-" + e.to;
      badge.textContent = chip.label;
      badge.title =
        (chip.chance ? "点击编辑通过概率（0 至 100%）" : "点击编辑相对权重 " + e.weight) +
        "，Ctrl 点击断开" +
        (e.branch !== undefined ? "，Shift 点击切换分支" : "");
      badge.tabIndex = 0;
      badge.setAttribute("role", "button");
      const open = () => {
        if (chip.locked || badge.firstElementChild) return;
        const f = document.createElement("input");
        f.ariaLabel = chip.chance ? "通过概率（百分比）" : "连线权重";
        f.type = "number";
        f.min = chip.chance ? "0" : "1";
        f.max = chip.chance ? "100" : "10000";
        const old = chip.chance ? (e.chance ?? 100) : e.weight;
        f.value = String(old);
        badge.replaceChildren(f);
        let done = false;
        const finish = (save: boolean) => {
          if (done) return;
          done = true;
          const value = Number.isFinite(f.valueAsNumber)
            ? Math.max(+f.min, Math.min(+f.max, Math.round(f.valueAsNumber)))
            : old;
          badge.textContent = chip.label;
          if (save && (old !== value || e.disabled)) o.weight(e, value);
        };
        f.onblur = () => finish(true);
        f.onkeydown = (ev) => {
          ev.stopPropagation();
          if (ev.key === "Escape" || ev.key === "Enter") finish(ev.key === "Enter");
        };
        f.focus();
        f.select();
      };
      badge.onclick = (ev) => {
        ev.stopPropagation();
        if (ev.ctrlKey) o.unlink?.(e);
        else if (ev.shiftKey && e.branch !== undefined) o.swap?.(e);
        else open();
      };
      badge.onkeydown = (ev) => {
        if (ev.key === "Enter") open();
      };
      surface.append(badge);
    }
  }
  let pending: number | null = null,
    cutMode = false,
    voiceOnly = false;
  const choose = (v: number | null) => {
    pending = v;
    surface
      .querySelectorAll("[data-out]")
      .forEach((p) =>
        p.classList.toggle("armed", v !== null && Number((p as HTMLElement).dataset.out) === v),
      );
  };
  surface.onpointerdown = (e) => {
    if (e.target === surface || e.target === svg) {
      choose(null);
      o.clear?.();
    }
  };
  for (const c of o.cards) {
    const box = document.createElement("div");
    box.className = "battery";
    box.dataset.node = String(c.id);
    const place = () => {
      box.style.left = c.pos.x + "px";
      box.style.top = c.pos.y + "px";
    };
    place();
    const b = document.createElement("button");
    b.classList.toggle("active", o.active === c.id);
    b.title = c.name + " · " + c.detail;
    const title = document.createElement("b"),
      sub = document.createElement("span");
    title.textContent = c.name;
    sub.textContent = c.detail;
    b.append(title, sub);
    box.append(b);
    surface.append(box);
    let moved = false;
    b.onclick = (e) => {
      if (!moved) o.pick(c.id, e.shiftKey);
      moved = false;
    };
    if (o.move)
      b.onpointerdown = (e) => {
        if (e.button !== 0) return;
        moved = false;
        const x = e.clientX,
          y = e.clientY,
          p = { ...c.pos };
        b.setPointerCapture(e.pointerId);
        b.onpointermove = (ev) => {
          const dx = (ev.clientX - x) / o.zoom,
            dy = (ev.clientY - y) / o.zoom;
          if (!moved && Math.hypot(dx, dy) < 4) return;
          moved = true;
          trash.classList.toggle("hot", c.id >= 0 && overTrash(ev));
          c.pos = { x: Math.max(12, p.x + dx), y: Math.max(4, p.y + dy) };
          place();
          draw();
        };
        b.onpointerup = (ev) => {
          trash.classList.remove("hot");
          if (c.id >= 0 && moved && overTrash(ev) && o.trash) {
            b.onlostpointercapture = null;
            o.trash(c.id);
          }
        };
        b.onlostpointercapture = () => {
          trash.classList.remove("hot");
          b.onpointermove = null;
          if (moved) o.move!(c.id, c.pos);
        };
      };
    const connect = (a: number, b: number, remove: boolean) => {
      if (voiceOnly && !cards.get(b)?.dialogue) return;
      if (remove) {
        const edge = o.edges.find((e) => e.from === a && e.to === b);
        if (edge) o.unlink?.(edge);
      } else o.link?.(a, b);
    };
    for (const side of ["in", "out", ...(c.speech ? ["speech"] : [])]) {
      const output = side !== "in",
        speech = side === "speech";
      if (!(output ? c.output : c.input)) continue;
      const dot = document.createElement("i");
      dot.className = "socket " + side;
      dot.dataset[output ? "out" : "in"] = String(c.id);
      dot.title = speech ? "台词出口 · 拖到台词卡" : output ? "从这里拖到输入点，也可以依次点击两端" : "输入";
      box.append(dot);
      if (!o.link) {
        dot.classList.add("locked");
        continue;
      }
      dot.onpointerdown = (e) => {
        e.preventDefault();
        if (e.button !== 0) return;
        if (!output) {
          if (pending !== null) {
            connect(pending, c.id, e.ctrlKey || cutMode);
            choose(null);
          }
          return;
        }
        voiceOnly = speech;
        cutMode = e.ctrlKey;
        choose(c.id);
        dot.setPointerCapture(e.pointerId);
        const tmp = wire(c.id, { x: c.pos.x + 150, y: c.pos.y + 26 });
        if (speech) tmp.classList.add("voiceWire");
        dot.onpointermove = (ev) => {
          const r = surface.getBoundingClientRect();
          tmp.setAttribute(
            "d",
            speech
              ? speechWire(c.pos, { x: (ev.clientX - r.left) / o.zoom, y: (ev.clientY - r.top) / o.zoom })
              : line(
                  c.pos.x + 144,
                  c.pos.y + 26,
                  (ev.clientX - r.left) / o.zoom,
                  (ev.clientY - r.top) / o.zoom,
                ),
          );
        };
        dot.onlostpointercapture = () => {
          tmp.remove();
          dot.onpointermove = null;
        };
        dot.onpointerup = (ev) => {
          const dest = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-in]");
          if (dest) {
            choose(null);
            connect(c.id, Number(dest.dataset.in), cutMode || ev.ctrlKey);
          } else if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 6) choose(null);
        };
      };
    }
  }
  draw();
  root.replaceChildren(surface);
}
