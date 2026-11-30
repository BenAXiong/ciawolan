/**
 * Land parcels for the plot planner, from docs/ciowayan-plot (BigGIS 2022
 * snapshot of 藍寶段). Each parcel gets a kind that decides how it is drawn:
 *
 *  core     27, 28, 36: the Ciowayan parcels to organise
 *  maybe    other parcels managed by 臺東農場 (26, 38): possibly available
 *           later, status unclear, not to be used yet
 *  public   other state land (財政部國有財產署)
 *  private  private neighbours
 *  context  the wider cadastre, drawn faintly
 */
import focusRaw from "../../../docs/ciowayan-plot/ciowayan_parcels_2022.geojson?raw";
import contextRaw from "../../../docs/ciowayan-plot/dulan_cadaster_2022.geojson?raw";
import { area, centroid, type LngLat, type Ring, toXY } from "./geo.js";

export type ParcelKind = "core" | "maybe" | "public" | "private" | "context";

export interface Parcel {
  no: string; // 地號, e.g. "27" or "39-1"
  kind: ParcelKind;
  ring: Ring; // local metres
  lnglat: LngLat[];
  centre: [number, number];
  registeredM2: number;
  drawnM2: number;
  owner: "公" | "私" | string;
  agency: string; // 管理機關
  landUse: string; // 土地使用編定, e.g. 農牧用地 / 丙種建築用地
  zone: string; // 土地使用分區
  current: string; // 利用現況 in 2022
  legalFlag: string;
  /** True for land where a building is normally allowed (建築用地). */
  buildingLand: boolean;
}

interface Feature {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates: number[][][] | number[][][][] };
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

function outerRing(g: Feature["geometry"]): LngLat[] {
  const rings = g.type === "MultiPolygon" ? (g.coordinates as number[][][][])[0]! : (g.coordinates as number[][][]);
  return rings[0]!.map((p) => [p[0]!, p[1]!] as LngLat);
}

function toParcel(f: Feature, kind: ParcelKind): Parcel {
  const p = f.properties;
  const lnglat = outerRing(f.geometry);
  const ring = lnglat.map(toXY);
  const landUse = str(p["土地使用編定"]);
  return {
    no: str(p["地號"]),
    kind,
    ring,
    lnglat,
    centre: centroid(ring),
    registeredM2: Number(p["登記面積"]) || 0,
    drawnM2: area(ring),
    owner: str(p["公私別"]),
    agency: str(p["管理機關"]),
    landUse,
    zone: str(p["土地使用分區"]),
    current: str(p["利用現況"]),
    legalFlag: str(p["legal_flag"]),
    buildingLand: landUse.includes("建築用地"),
  };
}

function kindOf(p: Record<string, unknown>): ParcelKind {
  if (p["ciowayan_scope"] === "core_disputed") return "core";
  if (p["farm_managed"] === true) return "maybe";
  return p["公私別"] === "私" ? "private" : "public";
}

const focus = (JSON.parse(focusRaw) as { features: Feature[] }).features;
const ctx = (JSON.parse(contextRaw) as { features: Feature[] }).features;
const focusNos = new Set(focus.map((f) => str(f.properties["地號"])));

/** The 15 study parcels (core, maybe and their neighbours). */
export const PARCELS: Parcel[] = focus.map((f) => toParcel(f, kindOf(f.properties)));
/** Wider cadastre for orientation (excludes the study parcels). */
export const CONTEXT: Parcel[] = ctx.filter((f) => !focusNos.has(str(f.properties["地號"]))).map((f) => toParcel(f, "context"));

export const CORE = PARCELS.filter((p) => p.kind === "core");
export const MAYBE = PARCELS.filter((p) => p.kind === "maybe");

export const KIND_LABEL: Record<ParcelKind, string> = {
  core: "Ciowayan (27 · 28 · 36)",
  maybe: "Maybe later: status unclear",
  public: "Other state land",
  private: "Private neighbour",
  context: "Other parcels",
};

/** Plain words for the legal flag recorded in the 2022 data. */
export function flagWords(f: string): string {
  switch (f) {
    case "reported_dispute_2024":
      return "Reported disputed in 2024 (history, see legal notes)";
    case "entrusted_2023_gazette":
      return "In the 2023–2026 entrusted-management agreement (association)";
    case "no_specific_case_identified":
      return "No specific case found";
    default:
      return f;
  }
}
