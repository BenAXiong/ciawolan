/**
 * Flat local geometry for the plot planner. The site is about 1 km across, so a
 * plain equirectangular projection around one origin is accurate to well under
 * 0.1 %: x = metres east, y = metres north.
 */
import polygonClipping from "polygon-clipping";

export type LngLat = [number, number];
export type XY = [number, number];
export type Ring = XY[];

/** Origin: middle of parcels 27 / 28 / 36. */
export const ORIGIN: LngLat = [121.2152, 22.8875];

const rad = (d: number) => (d * Math.PI) / 180;
const PHI = rad(ORIGIN[1]);
/** Metres per degree at the origin latitude (WGS84 series). */
export const M_PER_DEG_LAT = 111132.92 - 559.82 * Math.cos(2 * PHI) + 1.175 * Math.cos(4 * PHI);
export const M_PER_DEG_LON = 111412.84 * Math.cos(PHI) - 93.5 * Math.cos(3 * PHI);

export const toXY = ([lng, lat]: LngLat): XY => [(lng - ORIGIN[0]) * M_PER_DEG_LON, (lat - ORIGIN[1]) * M_PER_DEG_LAT];
export const toLngLat = ([x, y]: XY): LngLat => [ORIGIN[0] + x / M_PER_DEG_LON, ORIGIN[1] + y / M_PER_DEG_LAT];

/** Drop a repeated closing point. */
export function open(r: Ring): Ring {
  if (r.length > 1) {
    const a = r[0]!;
    const b = r[r.length - 1]!;
    if (a[0] === b[0] && a[1] === b[1]) return r.slice(0, -1);
  }
  return r;
}

/** Signed area (counter-clockwise positive), m². */
export function signedArea(r: Ring): number {
  const p = open(r);
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
export const area = (r: Ring) => Math.abs(signedArea(r));

export function length(line: XY[]): number {
  let s = 0;
  for (let i = 1; i < line.length; i++) s += Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
  return s;
}
export const perimeter = (r: Ring) => {
  const p = open(r);
  return length([...p, p[0]!]);
};

export function centroid(r: Ring): XY {
  const p = open(r);
  const a = signedArea(p);
  if (Math.abs(a) < 1e-9) {
    const n = p.length || 1;
    return [p.reduce((s, q) => s + q[0], 0) / n, p.reduce((s, q) => s + q[1], 0) / n];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[i]!;
    const r2 = p[(i + 1) % p.length]!;
    const f = q[0] * r2[1] - r2[0] * q[1];
    cx += (q[0] + r2[0]) * f;
    cy += (q[1] + r2[1]) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

/**
 * Rectangle footprint: centre, size along its own axes and a bearing in
 * degrees (0 = the length runs north-south, clockwise like a compass).
 */
export function rect(c: XY, lengthM: number, widthM: number, bearingDeg: number): Ring {
  const t = rad(bearingDeg);
  const ux: XY = [Math.sin(t), Math.cos(t)]; // along the length
  const vx: XY = [Math.cos(t), -Math.sin(t)]; // along the width
  const hl = lengthM / 2;
  const hw = widthM / 2;
  return [
    [c[0] + ux[0] * hl + vx[0] * hw, c[1] + ux[1] * hl + vx[1] * hw],
    [c[0] + ux[0] * hl - vx[0] * hw, c[1] + ux[1] * hl - vx[1] * hw],
    [c[0] - ux[0] * hl - vx[0] * hw, c[1] - ux[1] * hl - vx[1] * hw],
    [c[0] - ux[0] * hl + vx[0] * hw, c[1] - ux[1] * hl + vx[1] * hw],
  ];
}

export function pointInRing(pt: XY, r: Ring): boolean {
  const p = open(r);
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i]!;
    const b = p[j]!;
    if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function distToSegment(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Shortest distance from a point to a ring's outline. */
export function distToRingEdge(p: XY, r: Ring): number {
  const q = open(r);
  let d = Infinity;
  for (let i = 0; i < q.length; i++) d = Math.min(d, distToSegment(p, q[i]!, q[(i + 1) % q.length]!));
  return d;
}

type Multi = [number, number][][][];
const multiArea = (m: Multi) => m.reduce((s, poly) => s + poly.reduce((t, ring, k) => t + (k ? -1 : 1) * area(ring as Ring), 0), 0);

/** Area of the overlap of two simple polygons, m². */
export function overlapArea(a: Ring, b: Ring): number {
  try {
    return multiArea(polygonClipping.intersection([open(a) as [number, number][]], [open(b) as [number, number][]]) as Multi);
  } catch {
    return 0;
  }
}

/** Length of a polyline that lies inside a ring (sampled every 0.5 m). */
export function lengthInside(line: XY[], r: Ring): number {
  let s = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(L / 0.5));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      if (pointInRing([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], r)) s += L / n;
    }
  }
  return s;
}

/** Compass words for a bearing in degrees. */
export function compass(deg: number): string {
  const names = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return names[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
}

export const fmtArea = (m2: number) => (m2 >= 10000 ? `${(m2 / 10000).toFixed(2)} ha` : `${Math.round(m2).toLocaleString("en")} m²`);
export const fmtLen = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : m >= 10 ? `${Math.round(m)} m` : `${m.toFixed(1)} m`);
