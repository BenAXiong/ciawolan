/**
 * Plans and their items, kept in the browser (localStorage) and exchanged as
 * files: a full backup (.json) or one plan as GeoJSON (opens in QGIS / Google Earth).
 * Coordinates are stored as longitude/latitude so files stay valid anywhere.
 */
import { kindOf } from "./catalog.js";
import { type LngLat, type Ring, type XY, rect, toLngLat, toXY } from "./geo.js";

export type Geom =
  | { type: "rect"; c: LngLat; l: number; w: number; bearing: number }
  | { type: "poly"; pts: LngLat[] }
  | { type: "line"; pts: LngLat[] }
  | { type: "point"; c: LngLat; r: number };

export interface Item {
  id: string;
  kind: string;
  name: string;
  user: string; // User.id
  note: string;
  geom: Geom;
}

export interface User {
  id: string;
  name: string;
  color: string;
}

export interface Plan {
  id: string;
  name: string;
  items: Item[];
  updated: string;
}

export interface Store {
  version: 1;
  users: User[];
  plans: Plan[];
  current: string;
}

const KEY = "ciowayan-plot:v1";

export const uid = () => Math.random().toString(36).slice(2, 10);
const round7 = (v: number) => Math.round(v * 1e7) / 1e7;
export const ll = (p: LngLat): LngLat => [round7(p[0]), round7(p[1])];

export const DEFAULT_USERS: User[] = [
  { id: "laway", name: "Laway", color: "#4cc9f0" },
  { id: "panay", name: "Panay", color: "#f472b6" },
  { id: "shared", name: "Shared", color: "#cbd5e1" },
];

const USER_COLORS = ["#a3e635", "#fb923c", "#a78bfa", "#facc15", "#34d399", "#f87171"];
export const nextUserColor = (n: number) => USER_COLORS[n % USER_COLORS.length]!;

export function freshStore(): Store {
  const now: Plan = { id: uid(), name: "Now", items: [], updated: new Date().toISOString() };
  return { version: 1, users: DEFAULT_USERS.map((u) => ({ ...u })), plans: [now], current: now.id };
}

function valid(s: unknown): s is Store {
  const o = s as Store;
  return !!o && o.version === 1 && Array.isArray(o.plans) && o.plans.length > 0 && Array.isArray(o.users);
}

export function load(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as unknown;
      if (valid(s)) {
        if (!s.plans.some((p) => p.id === s.current)) s.current = s.plans[0]!.id;
        return s;
      }
    }
  } catch {
    /* private window or blocked storage: start fresh */
  }
  return freshStore();
}

export function save(s: Store): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ geometry in metres

/** Outline in local metres: rectangle corners, polygon, or the line's points. */
export function itemXY(it: Item): XY[] {
  const g = it.geom;
  switch (g.type) {
    case "rect":
      return rect(toXY(g.c), g.l, g.w, g.bearing);
    case "poly":
    case "line":
      return g.pts.map(toXY);
    case "point": {
      const c = toXY(g.c);
      const n = 24;
      return Array.from({ length: n }, (_, i) => [c[0] + g.r * Math.cos((i / n) * 2 * Math.PI), c[1] + g.r * Math.sin((i / n) * 2 * Math.PI)] as XY);
    }
  }
}

/** Footprint ring for area checks (lines have none). */
export const itemRing = (it: Item): Ring | null => (it.geom.type === "line" ? null : itemXY(it));

export function itemLngLat(it: Item): LngLat[] {
  return itemXY(it).map(toLngLat);
}

export function moveItem(it: Item, dx: number, dy: number): void {
  const sh = (p: LngLat): LngLat => {
    const q = toXY(p);
    return ll(toLngLat([q[0] + dx, q[1] + dy]));
  };
  const g = it.geom;
  if (g.type === "rect" || g.type === "point") g.c = sh(g.c);
  else g.pts = g.pts.map(sh);
}

// ------------------------------------------------------------------ files

export function exportBackup(s: Store): string {
  return JSON.stringify({ ...s, exported: new Date().toISOString(), app: "Ciowayan plot planner" }, null, 1);
}

/** One plan as a GeoJSON FeatureCollection (rectangles become polygons, keeping their size in properties). */
export function exportGeoJSON(p: Plan, users: User[]): string {
  const uname = (id: string) => users.find((u) => u.id === id)?.name ?? id;
  const features = p.items.map((it) => {
    const k = kindOf(it.kind);
    const pts = itemLngLat(it).map(ll);
    const g = it.geom;
    const geometry =
      g.type === "line"
        ? { type: "LineString", coordinates: pts }
        : g.type === "point"
          ? { type: "Point", coordinates: ll(g.c) }
          : { type: "Polygon", coordinates: [[...pts, pts[0]]] };
    return {
      type: "Feature",
      geometry,
      properties: {
        id: it.id,
        kind: it.kind,
        kind_label: k.label,
        kind_zh: k.zh,
        name: it.name,
        user: uname(it.user),
        note: it.note,
        ...(g.type === "rect" ? { length_m: g.l, width_m: g.w, bearing_deg: g.bearing, centre: ll(g.c) } : {}),
        ...(g.type === "point" ? { radius_m: g.r } : {}),
      },
    };
  });
  return JSON.stringify({ type: "FeatureCollection", name: p.name, features }, null, 1);
}

interface GJFeature {
  geometry: { type: string; coordinates: unknown };
  properties: Record<string, unknown>;
}

/** Read a backup (all plans) or a GeoJSON plan. Returns the plans and any users found. */
export function importFile(text: string, s: Store): { plans: Plan[]; users: User[] } {
  const o = JSON.parse(text) as Record<string, unknown>;
  if (valid(o)) return { plans: o.plans.map((p) => ({ ...p, id: uid() })), users: o.users };
  if (o["type"] !== "FeatureCollection") throw new Error("Not a plan file");
  const users: User[] = [];
  const userId = (name: string) => {
    const all = [...s.users, ...users];
    const u = all.find((x) => x.name === name);
    if (u) return u.id;
    const nu = { id: uid(), name, color: nextUserColor(all.length) };
    users.push(nu);
    return nu.id;
  };
  const items: Item[] = [];
  for (const f of (o["features"] as GJFeature[]) ?? []) {
    const pr = f.properties ?? {};
    const kind = String(pr["kind"] ?? "area");
    const base = { id: uid(), kind, name: String(pr["name"] ?? ""), user: userId(String(pr["user"] ?? "Shared")), note: String(pr["note"] ?? "") };
    const c = f.geometry.coordinates;
    let geom: Geom;
    if (pr["length_m"] && pr["centre"]) {
      geom = { type: "rect", c: pr["centre"] as LngLat, l: Number(pr["length_m"]), w: Number(pr["width_m"]), bearing: Number(pr["bearing_deg"] ?? 0) };
    } else if (f.geometry.type === "Point") geom = { type: "point", c: c as LngLat, r: Number(pr["radius_m"] ?? 1) };
    else if (f.geometry.type === "LineString") geom = { type: "line", pts: c as LngLat[] };
    else if (f.geometry.type === "Polygon") geom = { type: "poly", pts: ((c as LngLat[][])[0] ?? []).slice(0, -1) };
    else continue;
    items.push({ ...base, geom });
  }
  const name = String(o["name"] ?? "Imported plan");
  return { plans: [{ id: uid(), name, items, updated: new Date().toISOString() }], users };
}
