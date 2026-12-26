import '../../../shared/contracts/index.ts';
import { buildLayout, type LayoutBuild } from '../../../shared/src/content/layout.ts';

export const WALK_M_PER_STEP = 2.5;
export const NAV_GRID_MAX_CELLS = 40000;
export const PATH_QUOTA_PER_FRAME = 16;
const GRID_METRES = 2;
const AGENT_RADIUS = 0.28;

export type Point = { x: number; z: number };
export type PathResult = { id: string; path: Point[] | null; queued: boolean };

type SolidRect = { cx: number; cz: number; w: number; d: number };

function solidRects(layout: LayoutBuild['layout']): SolidRect[] {
  return layout.places.filter((p) => p.solid)
    .map((p) => ({ cx: p.position.x, cz: p.position.z, w: p.width, d: p.depth }));
}

function inRect(x: number, z: number, r: SolidRect, margin: number): boolean {
  return Math.abs(x - r.cx) <= r.w / 2 + margin && Math.abs(z - r.cz) <= r.d / 2 + margin;
}

function riverDistance(layout: LayoutBuild['layout'], x: number, z: number): number {
  let best = Number.POSITIVE_INFINITY;
  const centre = layout.river.centre;
  for (let i = 0; i < centre.length - 1; i++) {
    const a = centre[i]!, b = centre[i + 1]!;
    const vx = b.x - a.x, vz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz)));
    best = Math.min(best, Math.hypot(x - (a.x + t * vx), z - (a.z + t * vz)));
  }
  return best;
}

/** 18 §18.6 authoritative position validation: on clearance grid, outside inflated static footprints. */
export function validatePosition(layout: LayoutBuild['layout'], point: Point, radius = AGENT_RADIUS): { ok: boolean; reason?: string } {
  if (point.x < layout.bounds.minX || point.x > layout.bounds.maxX ||
      point.z < layout.bounds.minZ || point.z > layout.bounds.maxZ) {
    return { ok: false, reason: 'outside bounds' };
  }
  const bridge = layout.bridges.some((b) =>
    point.x >= b.minX - radius && point.x <= b.maxX + radius &&
    point.z >= b.minZ - radius && point.z <= b.maxZ + radius);
  if (!bridge && riverDistance(layout, point.x, point.z) <= layout.river.halfWidth + radius) {
    return { ok: false, reason: 'inside river' };
  }
  for (const rect of solidRects(layout)) {
    if (inRect(point.x, point.z, rect, radius)) return { ok: false, reason: 'inside solid footprint' };
  }
  return { ok: true };
}

/** 18 §18.6 A* on the 1–2 m clearance grid with flow-field cache and deterministic quota. */
export class PathFinder {
  private readonly layout: LayoutBuild['layout'];
  private readonly grid: Uint8Array;
  private readonly cols: number;
  private readonly rows: number;
  private geometryRevision = 0;
  private flowFields = new Map<string, Map<number, number>>();
  private quota = PATH_QUOTA_PER_FRAME;

  constructor(layoutSource: LayoutBuild['layout'] | LayoutBuild) {
    this.layout = 'layout' in layoutSource ? layoutSource.layout : layoutSource;
    this.cols = Math.floor((this.layout.bounds.maxX - this.layout.bounds.minX) / GRID_METRES) + 1;
    this.rows = Math.floor((this.layout.bounds.maxZ - this.layout.bounds.minZ) / GRID_METRES) + 1;
    if (this.cols * this.rows > NAV_GRID_MAX_CELLS) throw new Error('navigation grid exceeds 40000 cells');
    this.grid = this.buildGrid();
  }

  private cellIndex(x: number, z: number): number {
    const gx = Math.round((x - this.layout.bounds.minX) / GRID_METRES);
    const gz = Math.round((z - this.layout.bounds.minZ) / GRID_METRES);
    return gz * this.cols + gx;
  }

  private cellPoint(index: number): Point {
    const gx = index % this.cols;
    const gz = Math.floor(index / this.cols);
    return { x: this.layout.bounds.minX + gx * GRID_METRES, z: this.layout.bounds.minZ + gz * GRID_METRES };
  }

  private buildGrid(): Uint8Array {
    const grid = new Uint8Array(this.cols * this.rows);
    for (let i = 0; i < grid.length; i++) {
      const point = this.cellPoint(i);
      grid[i] = validatePosition(this.layout, point, AGENT_RADIUS + 0.5).ok ? 0 : 1;
    }
    return grid;
  }

  invalidateGeometry(revision: number): void {
    this.geometryRevision = revision;
    this.flowFields.clear();
  }

  cachedFlowFields(): number { return this.flowFields.size; }

  findPath(from: Point, to: Point): Point[] | null {
    const key = `${from.x},${from.z}->${to.x},${to.z}`;
    const cached = this.flowFields.get(key);
    if (cached) return this.reconstruct(cached, from, to);
    const start = this.cellIndex(from.x, from.z);
    const goal = this.cellIndex(to.x, to.z);
    if (this.grid[start] === 1 || this.grid[goal] === 1) return null;
    const cameFrom = this.astar(start, goal);
    if (!cameFrom) return null;
    const path = this.reconstruct(cameFrom, from, to);
    this.flowFields.set(key, cameFrom);
    return path;
  }

  private astar(start: number, goal: number): Map<number, number> | null {
    const open: number[] = [start];
    const cameFrom = new Map<number, number>();
    const gScore = new Map<number, number>([[start, 0]]);
    const fScore = new Map<number, number>([[start, this.heuristic(start, goal)]]);
    const closed = new Set<number>();
    while (open.length > 0) {
      open.sort((a, b) => (fScore.get(a) ?? Infinity) - (fScore.get(b) ?? Infinity));
      const current = open.shift()!;
      if (current === goal) return cameFrom;
      closed.add(current);
      for (const neighbor of this.neighbors(current)) {
        if (closed.has(neighbor)) continue;
        const tentative = (gScore.get(current) ?? Infinity) + GRID_METRES;
        if (tentative < (gScore.get(neighbor) ?? Infinity)) {
          cameFrom.set(neighbor, current);
          gScore.set(neighbor, tentative);
          fScore.set(neighbor, tentative + this.heuristic(neighbor, goal));
          if (!open.includes(neighbor)) open.push(neighbor);
        }
      }
    }
    return null;
  }

  private heuristic(a: number, b: number): number {
    const pa = this.cellPoint(a), pb = this.cellPoint(b);
    return Math.hypot(pa.x - pb.x, pa.z - pb.z);
  }

  private neighbors(index: number): number[] {
    const gx = index % this.cols;
    const gz = Math.floor(index / this.cols);
    const result: number[] = [];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = gx + dx, nz = gz + dz;
      if (nx < 0 || nx >= this.cols || nz < 0 || nz >= this.rows) continue;
      const next = nz * this.cols + nx;
      if (this.grid[next] === 0) result.push(next);
    }
    return result;
  }

  private reconstruct(cameFrom: Map<number, number>, from: Point, to: Point): Point[] {
    const goal = this.cellIndex(to.x, to.z);
    const start = this.cellIndex(from.x, from.z);
    const cells: number[] = [goal];
    let current = goal;
    while (current !== start && cameFrom.has(current)) {
      current = cameFrom.get(current)!;
      cells.push(current);
    }
    cells.reverse();
    const path = cells.map((cell) => this.cellPoint(cell));
    path[0] = { ...from };
    path[path.length - 1] = { ...to };
    return path;
  }

  /** Deterministic quota: priority then ID, no wall-time cutoff (18 §18.6). */
  requestPaths(requests: { id: string; priority: number; from: Point; to: Point }[]): PathResult[] {
    const ordered = [...requests].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
    this.quota = PATH_QUOTA_PER_FRAME;
    return ordered.map((request) => {
      if (this.quota <= 0) return { id: request.id, path: null, queued: true };
      this.quota--;
      const path = this.findPath(request.from, request.to);
      return { id: request.id, path, queued: false };
    });
  }
}

export { buildLayout };
