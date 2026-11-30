/**
 * Ground heights around the plot (src/plot/terrain.json, made by
 * scripts/plot_terrain.py from free ~30 m elevation data). It is a surface
 * model, so dense forest reads a few metres high: good for the general slope,
 * not for levels.
 */
import { contours } from "d3-contour";

import grid from "./terrain.json";
import { type LngLat, toLngLat, toXY, type XY } from "./geo.js";

const { west, south, step_m: STEP, nx: NX, ny: NY, m_per_deg_lon: MX, m_per_deg_lat: MY } = grid;
export const TERRAIN_SOURCE = grid.source;

/** Heights in metres, row 0 = south edge, lightly smoothed to calm the tree canopy. */
const H: Float32Array = (() => {
  const raw = Float32Array.from(grid.h, (v) => v / 10);
  const out = new Float32Array(raw.length);
  const k = [1, 2, 1];
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      let s = 0;
      let w = 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue;
          const f = k[di + 1]! * k[dj + 1]!;
          s += raw[jj * NX + ii]! * f;
          w += f;
        }
      out[j * NX + i] = s / w;
    }
  return out;
})();

const gi = (lng: number) => ((lng - west) * MX) / STEP;
const gj = (lat: number) => ((lat - south) * MY) / STEP;

/** Ground height (m above sea level) at a longitude/latitude, or null outside the grid. */
export function heightAt([lng, lat]: LngLat): number | null {
  const x = gi(lng);
  const y = gj(lat);
  if (x < 0 || y < 0 || x > NX - 1 || y > NY - 1) return null;
  const i = Math.min(NX - 2, Math.floor(x));
  const j = Math.min(NY - 2, Math.floor(y));
  const ax = x - i;
  const ay = y - j;
  const h = (ii: number, jj: number) => H[jj * NX + ii]!;
  return h(i, j) * (1 - ax) * (1 - ay) + h(i + 1, j) * ax * (1 - ay) + h(i, j + 1) * (1 - ax) * ay + h(i + 1, j + 1) * ax * ay;
}
export const heightAtXY = (p: XY) => heightAt(toLngLat(p));

/** Slope over about 20 m: percent, and the compass bearing the ground faces (downhill). */
export function slopeAt(p: LngLat): { pct: number; faces: number } | null {
  const c = toXY(p);
  const d = 10;
  const e = heightAtXY([c[0] + d, c[1]]);
  const w = heightAtXY([c[0] - d, c[1]]);
  const n = heightAtXY([c[0], c[1] + d]);
  const s = heightAtXY([c[0], c[1] - d]);
  if (e === null || w === null || n === null || s === null) return null;
  const gx = (e - w) / (2 * d);
  const gy = (n - s) / (2 * d);
  const pct = Math.hypot(gx, gy) * 100;
  const faces = ((Math.atan2(-gx, -gy) * 180) / Math.PI + 360) % 360;
  return { pct, faces };
}

export interface ContourLine {
  level: number;
  pts: LngLat[];
}

/** Contour lines every `interval` metres. */
export function contourLines(interval: number): ContourLine[] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of H) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const levels: number[] = [];
  for (let v = Math.ceil(lo / interval) * interval; v <= hi; v += interval) levels.push(v);
  const gen = contours().size([NX, NY]).thresholds(levels);
  const out: ContourLine[] = [];
  const onBorder = (x: number, y: number) => x <= 0.01 || y <= 0.01 || x >= NX - 0.01 || y >= NY - 0.01;
  for (const mp of gen(Array.from(H))) {
    for (const poly of mp.coordinates)
      for (const ring of poly) {
        let cur: LngLat[] = [];
        for (const [x, y] of ring as [number, number][]) {
          if (onBorder(x, y)) {
            if (cur.length > 1) out.push({ level: mp.value, pts: cur });
            cur = [];
            continue;
          }
          cur.push([west + ((x - 0.5) * STEP) / MX, south + ((y - 0.5) * STEP) / MY]);
        }
        if (cur.length > 1) out.push({ level: mp.value, pts: cur });
      }
  }
  return out;
}

/** Height grid for the 3D view: samples every `step` metres over a box in local metres. */
export function sampleGrid(x0: number, y0: number, x1: number, y1: number, step: number): { nx: number; ny: number; h: Float32Array } {
  const nx = Math.round((x1 - x0) / step) + 1;
  const ny = Math.round((y1 - y0) / step) + 1;
  const h = new Float32Array(nx * ny);
  let last = 0;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const v = heightAtXY([x0 + i * step, y0 + j * step]);
      h[j * nx + i] = v ?? last;
      if (v !== null) last = v;
    }
  return { nx, ny, h };
}
