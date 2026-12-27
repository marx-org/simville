/**
 * Direct TheCity protocol adaptation (#52): backend-authoritative tile coordinates
 * are converted to Simville's metre-based Point2 geometry at the API boundary.
 * No villager character rigs or people/people-look code are included.
 */
export type TilePoint = { x: number; y: number };
export type TileMap = { width: number; height: number };
export type WorldBounds = { minX: number; maxX: number; minZ: number; maxZ: number };
export type Point2 = { x: number; z: number };
export type Facing = 'n' | 'e' | 's' | 'w';

/** Affine tile→metre mapping: (0,0) → min corner; (width−1,height−1) → max corner. */
export function tileToPoint(point: TilePoint, map: TileMap, bounds: WorldBounds): Point2 {
  if (map.width < 2 || map.height < 2) {
    throw new Error('THE_CITY_PROTOCOL: map must have at least 2 tiles per axis');
  }
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new Error('THE_CITY_PROTOCOL: tile coordinates must be finite');
  }
  return {
    x: bounds.minX + (point.x / (map.width - 1)) * (bounds.maxX - bounds.minX),
    z: bounds.minZ + (point.y / (map.height - 1)) * (bounds.maxZ - bounds.minZ),
  };
}

/** TheCity CartTrip.path is flat [x0,y0,x1,y1,…]; convert each pair authoritatively. */
export function tilePathToPoints(path: number[], map: TileMap, bounds: WorldBounds): Point2[] {
  if (path.length % 2 !== 0) {
    throw new Error('THE_CITY_PROTOCOL: flat path must contain x/y pairs');
  }
  const points: Point2[] = [];
  for (let i = 0; i < path.length; i += 2) {
    points.push(tileToPoint({ x: path[i]!, y: path[i + 1]! }, map, bounds));
  }
  return points;
}

/** Heading uses atan2(z,x): east=0, south=π/2, west=π, north=−π/2. */
export function facingToHeading(facing: Facing): number {
  switch (facing) {
    case 'e': return 0;
    case 's': return Math.PI / 2;
    case 'w': return Math.PI;
    case 'n': return -Math.PI / 2;
  }
}
