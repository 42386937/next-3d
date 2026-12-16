/**
 * Road geometry for the dc.glb campus, measured from the asphalt mesh
 * "Rectangle308_Material #13208_0", whose triangles form one closed ring road
 * around the plant.
 *
 * All values are in dc.glb model units, which the scene treats as metres: the
 * campus footprint is ~291 x 277 units.
 *
 * The ring is NOT a uniform-width rectangle. Its four sides are 6.4-10 units
 * wide (measured perpendicular to the kerbs) and the inner corners are
 * filleted with arcs, so the asphalt is narrowest where it turns. The old
 * centreline was an inset of the outer corners by a single half-width, which
 * pushed the car onto the kerb and through the inner-corner walls.
 *
 * `ROAD_CENTERLINE` below was sampled from the actual mesh: along rays cast
 * from the campus centre, each point sits where the distance to the nearest
 * non-asphalt cell is largest (medial line of the ring), then simplified to
 * its corner-defining vertices. Every point keeps at least ~3.1 units of
 * clearance on both sides, enough for the 2.8-unit-wide car to stay on the
 * asphalt for the whole lap.
 */

export type Vec2 = { x: number; z: number };

/** Top of the asphalt in dc.glb model space; the car's wheels rest here. */
export const ROAD_SURFACE_Y = 0.114;

/**
 * Control points of the ring-road centreline, ordered around the loop
 * (left corner -> top corner -> right corner -> bottom corner). The first and
 * last points are neighbours on the closed loop.
 */
const ROAD_CENTERLINE: Vec2[] = [
  { x: -3.6, z: 111.66 },
  { x: -4.74, z: 113.56 },
  { x: -4.76, z: 114.91 },
  { x: -1.83, z: 120.09 },
  { x: 0.54, z: 122.92 },
  { x: 98.25, z: 231.49 },
  { x: 101.14, z: 233.76 },
  { x: 103.2, z: 234.52 },
  { x: 121.71, z: 235.57 },
  { x: 123.15, z: 235.35 },
  { x: 125.54, z: 233.65 },
  { x: 142.17, z: 218.81 },
  { x: 148.47, z: 212.55 },
  { x: 151.96, z: 209.88 },
  { x: 181.89, z: 182.97 },
  { x: 184.29, z: 180.45 },
  { x: 187.75, z: 175.27 },
  { x: 193.43, z: 172.32 },
  { x: 197.37, z: 169.05 },
  { x: 228.0, z: 141.48 },
  { x: 229.96, z: 139.31 },
  { x: 232.33, z: 137.61 },
  { x: 267.07, z: 106.33 },
  { x: 269.11, z: 104.2 },
  { x: 270.76, z: 101.83 },
  { x: 270.82, z: 101.21 },
  { x: 268.91, z: 98.1 },
  { x: 262.01, z: 90.25 },
  { x: 159.6, z: -23.47 },
  { x: 156.86, z: -25.92 },
  { x: 155.02, z: -27.19 },
  { x: 153.69, z: -27.65 },
  { x: 150.17, z: -26.56 },
  { x: 144.78, z: -22.66 },
  { x: 114.49, z: 4.58 },
  { x: 111.51, z: 7.72 },
  { x: 109.2, z: 9.37 },
  { x: 77.38, z: 38.02 },
  { x: 75.23, z: 40.08 },
  { x: 73.44, z: 42.37 },
  { x: 71.29, z: 46.06 },
  { x: 65.62, z: 48.84 },
  { x: 62.15, z: 51.62 },
  { x: 32.21, z: 78.59 },
  { x: 30.35, z: 80.76 },
  { x: 27.46, z: 82.88 },
  { x: 0.36, z: 107.29 },
];

/** Arc-length spacing of the sampled centreline, in model units. */
const SAMPLE_STEP = 0.75;

/** Smoothing passes applied after the loop is uniformly sampled. */
const SMOOTH_PASSES = 2;

export type RoadPath = {
  /** Closed loop of centreline samples, evenly spaced along the loop. */
  points: Vec2[];
  /** Arc length from the first point to each sample. */
  cumulative: number[];
  /** Total loop length. */
  total: number;
};

export type RoadSample = {
  x: number;
  z: number;
  /** Unit heading along the loop. */
  dirX: number;
  dirZ: number;
};

function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/**
 * Resample a closed polyline at a fixed arc-length spacing. Samples land on
 * exact multiples of the step, so consecutive points never coincide and the
 * tangent between them stays well defined.
 */
function resample(loop: Vec2[], step: number): Vec2[] {
  const vertexDistance: number[] = [];
  let total = 0;
  for (let i = 0; i < loop.length; i += 1) {
    vertexDistance.push(total);
    total += distance(loop[i], loop[(i + 1) % loop.length]);
  }

  const count = Math.max(8, Math.round(total / step));
  const actualStep = total / count;

  const points: Vec2[] = [];
  let segment = 0;

  for (let i = 0; i < count; i += 1) {
    const target = i * actualStep;

    while (
      segment < loop.length - 1 &&
      vertexDistance[segment + 1] <= target
    ) {
      segment += 1;
    }

    const a = loop[segment];
    const b = loop[(segment + 1) % loop.length];
    const segStart = vertexDistance[segment];
    const segEnd =
      segment + 1 < vertexDistance.length
        ? vertexDistance[segment + 1]
        : total;
    const segLen = segEnd - segStart;
    const t = segLen > 1e-9 ? (target - segStart) / segLen : 0;

    points.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }

  return points;
}

/**
 * Average each sample with its neighbours on the closed loop. Run only on evenly
 * spaced samples: on a polyline with mixed spacing this would drag the corners
 * out of shape and leave a kink at every straight.
 */
function smoothLoop(loop: Vec2[], passes: number): Vec2[] {
  let current = loop;
  for (let pass = 0; pass < passes; pass += 1) {
    const count = current.length;
    const next: Vec2[] = new Array(count);
    for (let i = 0; i < count; i += 1) {
      const a = current[(i - 1 + count) % count];
      const b = current[i];
      const c = current[(i + 1) % count];
      next[i] = {
        x: (a.x + b.x * 2 + c.x) / 4,
        z: (a.z + b.z * 2 + c.z) / 4,
      };
    }
    current = next;
  }
  return current;
}

/** Rebuild arc lengths so they match the final point positions. */
function withArcLength(points: Vec2[]): RoadPath {
  const cumulative: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length; i += 1) {
    cumulative.push(total);
    total += distance(points[i], points[(i + 1) % points.length]);
  }
  return { points, cumulative, total };
}

let cached: RoadPath | null = null;

/** Centreline of the ring road, built once and reused. */
export function buildRoadPath(): RoadPath {
  if (cached) return cached;
  // Uniform spacing first, then smoothing: the other order kinks every corner.
  const sampled = resample(ROAD_CENTERLINE, SAMPLE_STEP);
  cached = withArcLength(smoothLoop(sampled, SMOOTH_PASSES));
  return cached;
}

/** Position and heading at `distance` along the loop (wraps automatically). */
export function sampleRoad(path: RoadPath, distance: number): RoadSample {
  const { points, cumulative, total } = path;

  let d = distance % total;
  if (d < 0) d += total;

  let low = 0;
  let high = cumulative.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (cumulative[mid] <= d) low = mid;
    else high = mid - 1;
  }

  const nextIndex = (low + 1) % points.length;
  const a = points[low];
  const b = points[nextIndex];
  const span =
    nextIndex === 0 ? total - cumulative[low] : cumulative[nextIndex] - cumulative[low];
  const t = span > 1e-9 ? (d - cumulative[low]) / span : 0;

  const x = a.x + (b.x - a.x) * t;
  const z = a.z + (b.z - a.z) * t;

  let dx = b.x - a.x;
  let dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;

  return { x, z, dirX: dx, dirZ: dz };
}
