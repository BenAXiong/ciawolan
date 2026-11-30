/**
 * Plain checks for one item: which parcels it sits on, how close it is to the
 * edge of the Ciowayan parcels, and warnings worth a second look. These are
 * reminders from the 2022 parcel data, not legal advice.
 */
import polygonClipping from "polygon-clipping";

import { kindOf } from "./catalog.js";
import { area, distToRingEdge, length, lengthInside, open, overlapArea, pointInRing, type Ring, type XY } from "./geo.js";
import { CONTEXT, PARCELS, type Parcel } from "./parcels.js";
import { type Item, itemRing, itemXY } from "./plan.js";

export interface OnParcel {
  parcel: Parcel;
  /** Area (zones, buildings) or length (lines) inside this parcel. */
  amount: number;
}

export interface Warning {
  level: "warn" | "info";
  text: string;
}

export interface ItemReport {
  /** m² for areas and buildings, m for lines. */
  size: number;
  /** Lines: length; others: perimeter. */
  on: OnParcel[];
  outside: number;
  /** Distance from the footprint to the nearest edge of the core parcels (inside), m. */
  edgeDist: number | null;
  warnings: Warning[];
}

const ALL = [...PARCELS, ...CONTEXT];

function bboxHit(a: XY[], r: Ring): boolean {
  let ax0 = Infinity, ax1 = -Infinity, ay0 = Infinity, ay1 = -Infinity;
  for (const p of a) { ax0 = Math.min(ax0, p[0]); ax1 = Math.max(ax1, p[0]); ay0 = Math.min(ay0, p[1]); ay1 = Math.max(ay1, p[1]); }
  let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
  for (const p of r) { bx0 = Math.min(bx0, p[0]); bx1 = Math.max(bx1, p[0]); by0 = Math.min(by0, p[1]); by1 = Math.max(by1, p[1]); }
  return ax0 <= bx1 && bx0 <= ax1 && ay0 <= by1 && by0 <= ay1;
}

export function report(it: Item, others: Item[] = []): ItemReport {
  const k = kindOf(it.kind);
  const pts = itemXY(it);
  const ring = itemRing(it);
  const isLine = !ring;
  const size = ring ? area(ring) : length(pts);
  const on: OnParcel[] = [];
  for (const p of ALL) {
    if (!bboxHit(pts, p.ring)) continue;
    const amount = ring ? overlapArea(ring, p.ring) : lengthInside(pts, p.ring);
    if (amount > (isLine ? 0.25 : 0.05)) on.push({ parcel: p, amount });
  }
  on.sort((a, b) => b.amount - a.amount);
  const inside = on.reduce((s, o) => s + o.amount, 0);
  const outside = Math.max(0, size - inside);

  const core = on.filter((o) => o.parcel.kind === "core");
  let edgeDist: number | null = null;
  if (ring && core.length) {
    // Distance from each corner to the outline of the core block (shared edges between 27/28/36 don't count).
    const coreParcels = PARCELS.filter((p) => p.kind === "core");
    const outerEdge = (q: XY) => {
      let d = Infinity;
      for (const p of coreParcels) {
        const r = open(p.ring);
        for (let i = 0; i < r.length; i++) {
          const a = r[i]!;
          const b = r[(i + 1) % r.length]!;
          const mid: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          // Skip an edge shared with another core parcel: its midpoint, nudged outward, lands in that parcel.
          const nx = -(b[1] - a[1]);
          const ny = b[0] - a[0];
          const L = Math.hypot(nx, ny) || 1;
          const probeA: XY = [mid[0] + (nx / L) * 0.6, mid[1] + (ny / L) * 0.6];
          const probeB: XY = [mid[0] - (nx / L) * 0.6, mid[1] - (ny / L) * 0.6];
          const shared = coreParcels.some((o) => o !== p && (pointInRing(probeA, o.ring) || pointInRing(probeB, o.ring)));
          if (shared) continue;
          d = Math.min(d, distToRingEdge(q, [a, b]));
        }
      }
      return d;
    };
    edgeDist = Math.min(...open(ring).map(outerEdge));
  }

  const warnings: Warning[] = [];
  const unit = isLine ? "m" : "m²";
  const amt = (v: number) => `${Math.round(v)} ${unit}`;
  const list = (xs: OnParcel[]) => xs.map((o) => `${o.parcel.no} (${amt(o.amount)})`).join(", ");
  const big = on.filter((o) => o.amount >= 1);
  for (const o of big.filter((x) => x.parcel.kind === "maybe")) warnings.push({ level: "warn", text: `${amt(o.amount)} on parcel ${o.parcel.no}: status unclear, keep for later.` });
  const priv = big.filter((x) => x.parcel.kind === "private");
  if (priv.length) warnings.push({ level: "warn", text: `On private land: parcel ${list(priv)}.` });
  const other = big.filter((x) => x.parcel.kind === "public" || x.parcel.kind === "context");
  if (other.length) warnings.push({ level: "warn", text: `Outside the Ciowayan parcels: ${other.length > 1 ? "parcels" : "parcel"} ${list(other)}.` });
  if (outside > (isLine ? 1 : 0.5)) warnings.push({ level: "info", text: `${amt(outside)} outside every mapped parcel (often a road or stream).` });

  if (k.shape === "building" && k.use !== "none") {
    for (const o of core) {
      const p = o.parcel;
      if (p.buildingLand) continue;
      warnings.push(
        k.use === "dwelling"
          ? { level: "warn", text: `Parcel ${p.no} is farmland (${p.landUse}). A room or house here is not allowed as such; only approved farm facilities are. In 2025 the Control Yuan report flagged structures on 28 and 36 for this.` }
          : { level: "info", text: `Parcel ${p.no} is farmland (${p.landUse}): a ${k.label.toLowerCase()} needs agricultural-facility approval (農業設施容許).` },
      );
    }
  }

  if (ring && k.shape === "building") {
    for (const o of others) {
      if (o.id === it.id || kindOf(o.kind).shape !== "building") continue;
      const r2 = itemRing(o);
      if (r2 && overlapArea(ring, r2) > 0.05) warnings.push({ level: "warn", text: `Overlaps ${o.name || kindOf(o.kind).label}.` });
    }
  }
  return { size, on, outside, edgeDist, warnings };
}

/** Ground used per user and per core parcel (overlapping shapes counted once). Forest and keep-clear areas are left out. */
export function totals(items: Item[]): { byUser: Map<string, number>; byParcel: Map<string, number>; all: number } {
  const ringsBy = new Map<string, Ring[]>();
  const every: Ring[] = [];
  for (const it of items) {
    const k = kindOf(it.kind);
    if (k.shape === "line" || k.shape === "point" || it.kind === "forest" || it.kind === "no-build") continue;
    const ring = itemRing(it);
    if (!ring) continue;
    ringsBy.set(it.user, [...(ringsBy.get(it.user) ?? []), ring]);
    every.push(ring);
  }
  const byUser = new Map<string, number>();
  for (const [u, rs] of ringsBy) byUser.set(u, unionArea(rs));
  const byParcel = new Map<string, number>();
  const merged = union(every);
  for (const p of PARCELS) if (p.kind === "core") byParcel.set(p.no, merged.reduce((s, poly) => s + overlapMulti(poly, p.ring), 0));
  return { byUser, byParcel, all: unionArea(every) };
}

type Poly = [number, number][][];
function union(rs: Ring[]): Poly[] {
  if (!rs.length) return [];
  try {
    return polygonClipping.union(...(rs.map((r) => [open(r)]) as [Poly, ...Poly[]])) as Poly[];
  } catch {
    return rs.map((r) => [open(r)] as Poly);
  }
}
const polyArea = (p: Poly) => p.reduce((t, ring, k) => t + (k ? -1 : 1) * area(ring as Ring), 0);
const unionArea = (rs: Ring[]) => union(rs).reduce((s, p) => s + polyArea(p), 0);
function overlapMulti(poly: Poly, r: Ring): number {
  try {
    return (polygonClipping.intersection(poly, [open(r)] as Poly) as Poly[]).reduce((s, p) => s + polyArea(p), 0);
  } catch {
    return 0;
  }
}
