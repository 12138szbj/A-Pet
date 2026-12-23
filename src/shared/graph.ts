import type { PetScene, Graph, Edge } from "./types";

// Node -1 is the input socket. Old step lists have a single implicit path.
export function graph(s: PetScene): Graph {
  return s.graph ?? { pos: {}, edges: s.steps.map((_, to) => ({ from: to - 1, to, weight: 40 })) };
}
export function next(edges: Edge[], i: number) {
  return edges.filter((e) => e.from === i);
}
export function cycle(edges: Edge[], start: number, target: number, seen = new Set<number>()): boolean {
  if (start === target) return true;
  if (seen.has(start)) return false;
  seen.add(start);
  return next(edges, start).some((e) => cycle(edges, e.to, target, seen));
}
// Voice wires do not consume an action's continuation port.
export function outputs(s: PetScene, i: number, voices = false, edges = graph(s).edges) {
  return next(edges, i).filter((e) => !!s.steps[e.to]?.voice === voices);
}
// Preserve old two-exit graphs. Assign explicit lane IDs before rewiring or deleting an edge.
export function lanes(s: PetScene) {
  for (const [i, n] of s.steps.entries())
    if ((n.wait || n.gate) && s.graph) outputs(s, i).forEach((e, j) => (e.branch ??= j === 1 ? 1 : 0));
}
export function siblings(s: PetScene, e: Edge, edges = graph(s).edges) {
  const a = s.steps[e.from],
    p = s.steps[e.to].part;
  return outputs(s, e.from, !!s.steps[e.to].voice, edges).filter((x) =>
    a?.wait || a?.gate ? x.branch === e.branch : !p || p === s.steps[x.to].part,
  );
}
export function connect(s: PetScene, from: number, to: number): string {
  const g = (s.graph ??= graph(s)),
    a = s.steps[from],
    b = s.steps[to];
  if (to < 0 || !b || (from !== -1 && !a)) return "请连接到卡片左端";
  if (a?.voice) return "台词不能再接动作";
  if (b.voice && (!a || a.pool || a.ref || a.wait)) return "台词请从具体动作接出";
  if (cycle(g.edges, to, from)) return "这条连线会产生循环";
  if (g.edges.some((e) => e.from === from && e.to === to)) return "";
  lanes(s);
  const out = outputs(s, from);
  const branch =
    a?.gate || a?.wait
      ? !out.some((e) => e.branch === 0)
        ? 0
        : !out.some((e) => e.branch === 1)
          ? 1
          : 0
      : undefined;
  g.edges.push({ from, to, weight: 40, branch });
  return "";
}
export function problem(s: PetScene): string {
  const { edges } = graph(s);
  lanes(s);
  if (!s.steps.length || !next(edges, -1).length) return "请从入口连线";
  const unique = new Set<string>();
  for (const e of edges) {
    const key = e.from + ":" + e.to;
    if (unique.has(key)) return "重复连线";
    unique.add(key);
    if (e.chance !== undefined && (!Number.isFinite(e.chance) || e.chance < 0 || e.chance > 100))
      return "概率应在 0 至 100 之间";
    const a = s.steps[e.from],
      b = s.steps[e.to];
    if ((e.from !== -1 && !a) || !b || !Number.isFinite(e.weight) || e.weight <= 0) return "连线或权重无效";
    if (a?.voice || (b.voice && (!a || a.pool || a.wait || a.ref))) return "台词只可从动作接出";
    if (cycle(edges, e.to, e.from)) return "存在循环连线";
  }
  const seen = new Set<number>();
  function walk(i: number) {
    if (seen.has(i)) return;
    seen.add(i);
    next(edges, i).forEach((e) => walk(e.to));
  }
  walk(-1);
  for (const [i, n] of s.steps.entries()) {
    const count = outputs(s, i, false, edges).length;
    if (!seen.has(i)) return "节点 " + (i + 1) + " 未接入";
    if (n.gate && (!outputs(s, i).some((e) => e.branch === 0) || !outputs(s, i).some((e) => e.branch === 1)))
      return "计数分支需要常规和升级两个出口";
    if (n.pool && !count) return "动作夹 " + (i + 1) + " 缺少候选";
    if (n.wait && !outputs(s, i).some((e) => e.branch === 0)) return "等待节点需要完成出口，可再接超时出口";
  }
  return "";
}
export function pickWeighted(edges: Edge[], random = Math.random) {
  edges = edges.filter((e) => !e.disabled);
  if (!edges.length) return -1;
  if (edges.length === 1 && !passes(edges[0], random)) return -1;
  let roll = edges.length > 1 ? random() * edges.reduce((a, v) => a + v.weight, 0) : 0;
  return (edges.find((e) => (roll -= e.weight) < 0) ?? edges[edges.length - 1]).to;
}
export function passes(e: Edge, random = Math.random) {
  return e.chance === undefined || e.chance >= 100 || (e.chance > 0 && random() * 100 < e.chance);
}
export class GateMemory {
  state = new Map<string, { n: number; last: number }>();
  clear() {
    this.state.clear();
  }
  next(key: string, gate: { after: number; reset: number }, now = Date.now()) {
    const prev = this.state.get(key);
    const n = prev && (!gate.reset || now - prev.last <= gate.reset * 1000) ? prev.n : 0;
    const upgraded = n >= gate.after;
    this.state.set(key, { n: upgraded ? 0 : n + 1, last: now });
    return upgraded ? 1 : 0;
  }
}
export function route(
  s: PetScene,
  random = Math.random,
  mem = new GateMemory(),
  key = "",
  now = Date.now(),
  start = -1,
  outcome?: number,
  part?: string,
) {
  if (problem(s)) return [];
  const path: number[] = [];
  let i = start;
  for (let n = 0; n < s.steps.length; n++) {
    const out = outputs(s, i);
    if (!out.length) break;
    const current = s.steps[i],
      gate = current?.gate;
    const branch = current?.wait ? (outcome ?? 0) : gate ? mem.next(key + "/" + i, gate, now) : undefined;
    const matching = out.filter((e) => s.steps[e.to].part === part);
    const candidates =
      branch !== undefined
        ? out.filter((e) => e.branch === branch)
        : part && i === -1 && out.some((e) => s.steps[e.to].part)
          ? matching.length
            ? matching
            : out.filter((e) => !s.steps[e.to].part)
          : out;
    i = pickWeighted(candidates, random);
    if (i < 0) break;
    if (!s.steps[i].pool) path.push(i);
    if (s.steps[i].wait) break;
  }
  return path;
}
export function removeNode(s: PetScene, i: number) {
  lanes(s);
  const g = (s.graph ??= graph(s)),
    after = outputs(s, i);
  const shift = (n: number) => (n > i ? n - 1 : n);
  const kept = g.edges.filter((e) => e.from !== i && e.to !== i);
  if (after.length === 1)
    for (const e of g.edges.filter((e) => e.to === i)) {
      if (!kept.some((k) => k.from === e.from && k.to === after[0].to)) kept.push({ ...e, to: after[0].to });
    }
  g.edges = kept.map((e) => ({ ...e, from: shift(e.from), to: shift(e.to) }));
  g.pos = Object.fromEntries(
    Object.entries(g.pos)
      .filter(([k]) => +k !== i)
      .map(([k, v]) => [shift(+k), v]),
  );
  s.steps.splice(i, 1);
  // Drop only orphaned voice cards owned by the removed action.
  for (let j = s.steps.length - 1; j >= 0; j--)
    if (s.steps[j]?.voice && !g.edges.some((e) => e.to === j)) removeNode(s, j);
}
