import type { CityData, CityRoad } from './types.ts';

export type ExplorationStop = { id: string; title: string; description: string; x: number; z: number; roadId: string; radius: number };
export type ExplorationPlan = { id: string; title: string; description: string; stops: ExplorationStop[] };
export type ExplorationProgress = { version: 1; planId: string; started: boolean; completed: string[] };

type Blocked = (x: number, z: number) => boolean;
type Point = { x: number; z: number };
type Edge = { road: CityRoad; index: number; a: Point; b: Point; length: number };
type TrailSegment = { road: CityRoad; a: Point; b: Point; length: number; start: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });

function clearPoint(point: Point, blocked: Blocked, radius = 0.7): boolean {
  if (blocked(point.x, point.z)) return false;
  for (const r of [radius / 2, radius]) {
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8;
      if (blocked(point.x + Math.cos(angle) * r, point.z + Math.sin(angle) * r)) return false;
    }
  }
  return true;
}

/** Every edge is supplied geometry; only exactly adjoining ground roads can extend the route. */
function startingTrail(data: CityData): TrailSegment[] {
  const edges: Edge[] = [];
  for (const road of data.roads) {
    if (road.name !== '中山东一路' || road.bridge || road.tunnel || road.layer !== 0 || !Number.isFinite(road.width) || road.width <= 0) continue;
    for (let i = 1; i < road.points.length; i++) {
      const [ax, az] = road.points[i - 1], [bx, bz] = road.points[i];
      if (![ax, az, bx, bz].every(Number.isFinite)) continue;
      const length = Math.hypot(bx - ax, bz - az);
      if (length > 0.001) edges.push({ road, index: i - 1, a: { x: ax, z: az }, b: { x: bx, z: bz }, length });
    }
  }
  let seed: { edge: Edge; point: Point; gap: number } | null = null;
  for (const edge of edges) {
    if (edge.road.id !== data.spawn.roadId) continue;
    const dx = edge.b.x - edge.a.x, dz = edge.b.z - edge.a.z;
    const t = Math.max(0, Math.min(1, ((data.spawn.x - edge.a.x) * dx + (data.spawn.z - edge.a.z) * dz) / edge.length ** 2));
    const point = lerp(edge.a, edge.b, t), gap = distance(point, data.spawn);
    if (!seed || gap < seed.gap) seed = { edge, point, gap };
  }
  if (!seed || seed.gap > seed.edge.road.width / 2 + 2) return [];
  const facingX = Math.sin(data.spawn.yaw), facingZ = Math.cos(data.spawn.yaw);
  const forward = (seed.edge.b.x - seed.edge.a.x) * facingX + (seed.edge.b.z - seed.edge.a.z) * facingZ >= 0;
  let point = seed.point;
  let end = forward ? seed.edge.b : seed.edge.a;
  let edge = seed.edge;
  let directionX = (forward ? 1 : -1) * (edge.b.x - edge.a.x) / edge.length;
  let directionZ = (forward ? 1 : -1) * (edge.b.z - edge.a.z) / edge.length;
  let length = 0;
  const used = new Set<Edge>();
  const trail: TrailSegment[] = [];
  while (length < 220) {
    used.add(edge);
    const segmentLength = distance(point, end);
    if (segmentLength > 0.001) {
      trail.push({ road: edge.road, a: point, b: end, length: segmentLength, start: length });
      length += segmentLength;
    }
    if (length >= 220) break;
    point = end;
    const continuations: { edge: Edge; end: Point; dot: number }[] = [];
    for (const next of edges) {
      if (used.has(next)) continue;
      const nextEnd = distance(point, next.a) <= 0.001 ? next.b : distance(point, next.b) <= 0.001 ? next.a : null;
      if (!nextEnd) continue;
      const dot = ((nextEnd.x - point.x) * directionX + (nextEnd.z - point.z) * directionZ) / next.length;
      if (dot >= 0.5) continuations.push({ edge: next, end: nextEnd, dot });
    }
    continuations.sort((a, b) => b.dot - a.dot || (a.edge.road.id < b.edge.road.id ? -1 : a.edge.road.id > b.edge.road.id ? 1 : a.edge.index - b.edge.index));
    const next = continuations[0];
    if (!next) break;
    edge = next.edge;
    end = next.end;
    directionX = (end.x - point.x) / edge.length;
    directionZ = (end.z - point.z) / edge.length;
  }
  return trail;
}

function sampleTrail(trail: TrailSegment[], along: number): { segment: TrailSegment; point: Point } | null {
  const segment = trail.find(item => along >= item.start && along <= item.start + item.length);
  return segment ? { segment, point: lerp(segment.a, segment.b, (along - segment.start) / segment.length) } : null;
}

function routeClear(trail: TrailSegment[], along: number, blocked: Blocked): boolean {
  for (const segment of trail) {
    if (segment.start > along) break;
    const length = Math.min(segment.length, along - segment.start);
    const probes = Math.max(1, Math.ceil(length / 0.5));
    for (let i = 0; i <= probes; i++) {
      const point = lerp(segment.a, segment.b, length * i / probes / segment.length);
      if (blocked(point.x, point.z)) return false;
    }
  }
  return true;
}

function planHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Authored game viewpoints near source road geometry, never claims of surveyed facilities. */
export function planBundExploration(data: CityData, blocked: Blocked): ExplorationPlan | null {
  if (data.schemaVersion !== 1 || data.meta.units !== 'metres' || !data.meta.source.sha256 ||
      ![data.spawn.x, data.spawn.z, data.spawn.yaw].every(Number.isFinite)) return null;
  const trail = startingTrail(data);
  if (!trail.length) return null;
  const stops: ExplorationStop[] = [];
  const titles = ['沿江起点', '街角观察', '江岸回望'];
  const descriptions = ['从中山东一路出发，走到金色标记旁，记录今天的第一站。', '继续沿街北行，在新的视角驻足，看看街区的轮廓。', '抵达最后一站，转动视角，回望走过的沿江街道。'];
  for (const [index, target] of [18, 90, 180].entries()) {
    let selected: ExplorationStop | null = null;
    for (const adjustment of [0, -2, 2, -4, 4, -6, 6]) {
      const along = target + adjustment;
      const sample = sampleTrail(trail, along);
      if (!sample || !routeClear(trail, along, blocked)) continue;
      const { segment, point } = sample;
      const rightX = (segment.b.z - segment.a.z) / segment.length;
      const rightZ = -(segment.b.x - segment.a.x) / segment.length;
      for (const side of [1, -1]) {
        for (const margin of [1.1, 0.8, 1.8, 2.5]) {
          const offset = side * (segment.road.width / 2 + margin);
          const candidate = { x: point.x + rightX * offset, z: point.z + rightZ * offset };
          if (distance(candidate, data.spawn) > 350 || stops.some(stop => distance(candidate, stop) < 20) || !clearPoint(candidate, blocked)) continue;
          // Also require a clear short crossing from the actual road to its side.
          const probes = Math.ceil(Math.abs(offset) / 0.25);
          let accessible = true;
          for (let i = 0; i <= probes; i++) {
            if (!clearPoint(lerp(point, candidate, i / probes), blocked, 0.35)) { accessible = false; break; }
          }
          if (!accessible) continue;
          selected = {
            id: `bund-stop-${index + 1}`, title: titles[index],
            description: descriptions[index],
            x: candidate.x, z: candidate.z, roadId: segment.road.id, radius: 6,
          };
          break;
        }
        if (selected) break;
      }
      if (selected) break;
    }
    if (!selected) return null;
    stops.push(selected);
  }
  const identity = JSON.stringify([data.meta.id, data.meta.source, data.spawn.roadId,
    stops.map(stop => [stop.id, stop.roadId, stop.x, stop.z, stop.radius])]);
  return {
    id: `bund-v1-${planHash(identity)}`, title: '沿江三站探索',
    description: '沿中山东一路步行探访三个视点。到达金色标记附近，按 E 逐站记录。', stops,
  };
}

export function freshExploration(plan: ExplorationPlan): ExplorationProgress {
  return { version: 1, planId: plan.id, started: false, completed: [] };
}

function validProgress(input: unknown, plan: ExplorationPlan): input is ExplorationProgress {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const value = input as Partial<ExplorationProgress>;
  if (value.version !== 1 || value.planId !== plan.id || typeof value.started !== 'boolean' || !Array.isArray(value.completed)) return false;
  if (value.completed.length > plan.stops.length || (!value.started && value.completed.length > 0)) return false;
  for (let i = 0; i < value.completed.length; i++) if (value.completed[i] !== plan.stops[i].id) return false;
  return true;
}

export function readExploration(input: unknown, plan: ExplorationPlan): ExplorationProgress {
  return validProgress(input, plan)
    ? { version: 1, planId: plan.id, started: input.started, completed: [...input.completed] }
    : freshExploration(plan);
}

export function startExploration(progress: ExplorationProgress): ExplorationProgress {
  return { ...progress, started: true, completed: [...progress.completed] };
}

export function currentStop(plan: ExplorationPlan, progress: ExplorationProgress): ExplorationStop | null {
  return validProgress(progress, plan) ? plan.stops[progress.completed.length] ?? null : null;
}

/** Called only by the explicit E/button interaction, never by frame or camera updates. */
export function advanceExploration(plan: ExplorationPlan, progress: ExplorationProgress, actor: { mode: string; x: number; z: number; speed: number; y?:number }): { progress: ExplorationProgress; advanced: boolean; message: string } {
  const next = readExploration(progress, plan);
  const deny = (message: string) => ({ progress: next, advanced: false, message });
  if (!next.started) return deny('请先开始沿江探索。');
  const stop = currentStop(plan, next);
  if (!stop) return deny('沿江三站已全部记录。');
  if (actor.mode !== 'walk') return deny('请切换到步行控制，在点位附近按 E。');
  if (![actor.x, actor.z, actor.speed].every(Number.isFinite)) return deny('当前位置无效，请恢复步行后重试。');
  if(actor.y!==undefined&&(!Number.isFinite(actor.y)||Math.abs(actor.y-.075)>.4))return deny('请回到地面的沿江视点后记录。');
  const remaining = distance(actor, stop);
  if (!Number.isFinite(stop.radius) || stop.radius <= 0 || remaining > Math.min(6, stop.radius)) return deny(`请靠近「${stop.title}」后按 E（${Math.ceil(remaining)} 米）。`);
  next.completed.push(stop.id);
  return {
    progress: next, advanced: true,
    message: next.completed.length === plan.stops.length ? '沿江三站探索完成！已记录全部游戏点位。' : `已记录「${stop.title}」 · ${next.completed.length}/${plan.stops.length}`,
  };
}
