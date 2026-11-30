import { describe, expect, it } from "vitest";

import { report, totals } from "../src/plot/checks.js";
import { area, rect, toLngLat, toXY } from "../src/plot/geo.js";
import { CORE, MAYBE, PARCELS } from "../src/plot/parcels.js";
import { exportGeoJSON, freshStore, importFile, type Item } from "../src/plot/plan.js";
import { contourLines, heightAt, slopeAt } from "../src/plot/terrain.js";

const at = (no: string) => PARCELS.find((p) => p.no === no)!;
const hut = (c: [number, number], id = "a"): Item => ({
  id, kind: "ciowayan-1", name: "", user: "laway", note: "",
  geom: { type: "rect", c: toLngLat(c), l: 5.5, w: 3.5, bearing: 30 },
});

describe("plot planner", () => {
  it("projects back and forth", () => {
    const p: [number, number] = [121.214, 22.888];
    const q = toLngLat(toXY(p));
    expect(q[0]).toBeCloseTo(p[0], 9);
    expect(q[1]).toBeCloseTo(p[1], 9);
  });

  it("parcel areas match the registered areas", () => {
    for (const p of PARCELS) expect(Math.abs(p.drawnM2 / p.registeredM2 - 1)).toBeLessThan(0.01);
    expect(CORE.map((p) => p.no).sort()).toEqual(["27", "28", "36"]);
    expect(MAYBE.map((p) => p.no).sort()).toEqual(["26", "38"]);
    expect(at("27").buildingLand).toBe(true);
    expect(at("36").buildingLand).toBe(false);
  });

  it("rectangle has the right area", () => {
    expect(area(rect([0, 0], 5.5, 3.5, 37))).toBeCloseTo(19.25, 6);
  });

  it("warns for a house on farmland, not on building land", () => {
    const on36 = report(hut(at("36").centre));
    expect(on36.on[0]!.parcel.no).toBe("36");
    expect(on36.size).toBeCloseTo(19.25, 3);
    expect(on36.warnings.some((w) => w.text.includes("farmland"))).toBe(true);
    expect(on36.edgeDist).toBeGreaterThan(5);
    const on27 = report(hut(at("27").centre));
    expect(on27.warnings.some((w) => w.text.includes("farmland"))).toBe(false);
    const on38 = report(hut(at("38").centre));
    expect(on38.warnings.some((w) => w.text.includes("status unclear"))).toBe(true);
  });

  it("totals count overlapping shapes once", () => {
    const t = totals([hut(at("36").centre, "a"), hut(at("36").centre, "b")]);
    expect(t.byUser.get("laway")).toBeCloseTo(19.25, 2);
    expect(t.byParcel.get("36")).toBeCloseTo(19.25, 2);
  });

  it("GeoJSON export reads back", () => {
    const s = freshStore();
    const plan = s.plans[0]!;
    plan.items.push(hut(at("27").centre));
    const back = importFile(exportGeoJSON(plan, s.users), s);
    const g = back.plans[0]!.items[0]!.geom;
    expect(g.type).toBe("rect");
    if (g.type === "rect") expect(g.l).toBe(5.5);
    expect(back.users).toHaveLength(0);
  });

  it("terrain has heights and contours at the site", () => {
    const h = heightAt(toLngLat(at("36").centre));
    expect(h).not.toBeNull();
    expect(h!).toBeGreaterThan(20);
    expect(h!).toBeLessThan(400);
    expect(slopeAt(toLngLat(at("36").centre))).not.toBeNull();
    expect(contourLines(5).length).toBeGreaterThan(10);
  });
});
