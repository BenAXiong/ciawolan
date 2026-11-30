/**
 * Ciowayan plot planner (/sim/plot/): parcel outlines over an aerial photo,
 * with buildings, areas and lines to place, per-person colours, warnings from
 * the 2022 parcel data, slope lines, named plans and a 3D view.
 */
import "./lglobal.js";
import "leaflet/dist/leaflet.css";
import "@geoman-io/leaflet-geoman-free";
import "@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css";
import "./style.css";

import L from "leaflet";

import { GROUPS, type Kind, KINDS, kindOf } from "../src/plot/catalog.js";
import { report, totals } from "../src/plot/checks.js";
import { compass, fmtArea, fmtLen, type LngLat, pointInRing, toLngLat, toXY } from "../src/plot/geo.js";
import { CONTEXT, CORE, flagWords, KIND_LABEL, PARCELS, type Parcel, type ParcelKind } from "../src/plot/parcels.js";
import {
  exportBackup, exportGeoJSON, type Geom, importFile, type Item, itemLngLat, ll, load, nextUserColor, type Plan, save, type Store, uid, type User,
} from "../src/plot/plan.js";
import { contourLines, heightAt, slopeAt, TERRAIN_SOURCE } from "../src/plot/terrain.js";

declare const __BUILD_VERSION__: string;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const latlng = (p: LngLat) => L.latLng(p[1], p[0]);
const fromLatLng = (p: L.LatLng): LngLat => ll([p.lng, p.lat]);

// ------------------------------------------------------------------ state

let store: Store = load();
const plan = (): Plan => store.plans.find((p) => p.id === store.current)!;
let selected: string | null = null;
let drawUser = store.users[0]?.id ?? "shared";
let undoStack: string[] = [];
let lastState = JSON.stringify(plan().items);

interface Prefs {
  base: string;
  opacity: number;
  parcels: boolean;
  context: boolean;
  contours: boolean;
  contourStep: number;
  labels: boolean;
  byUser: boolean;
  ghost: string;
}
const PREF_KEY = "ciowayan-plot:prefs";
const prefs: Prefs = (() => {
  const d: Prefs = { base: "nlsc", opacity: 100, parcels: true, context: true, contours: false, contourStep: 5, labels: true, byUser: false, ghost: "" };
  try {
    return { ...d, ...(JSON.parse(localStorage.getItem(PREF_KEY) ?? "{}") as Partial<Prefs>) };
  } catch {
    return d;
  }
})();
const savePrefs = () => {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
};

function persist(): void {
  plan().updated = new Date().toISOString();
  if (!save(store)) toast("Could not save in this browser: download a backup");
}

/** Record a change: keeps undo history and saves. */
function commit(): void {
  const now = JSON.stringify(plan().items);
  if (now !== lastState) {
    undoStack.push(lastState);
    if (undoStack.length > 80) undoStack.shift();
    lastState = now;
  }
  persist();
  $<HTMLButtonElement>("undo").disabled = undoStack.length === 0;
}

function undo(): void {
  const prev = undoStack.pop();
  if (prev === undefined) return;
  plan().items = JSON.parse(prev) as Item[];
  lastState = prev;
  persist();
  $<HTMLButtonElement>("undo").disabled = undoStack.length === 0;
  if (selected && !plan().items.some((i) => i.id === selected)) selected = null;
  renderItems();
  refreshPanel();
}

function resetHistory(): void {
  undoStack = [];
  lastState = JSON.stringify(plan().items);
  $<HTMLButtonElement>("undo").disabled = true;
}

let toastTimer = 0;
function toast(msg: string): void {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), 2600);
}

// ------------------------------------------------------------------ map

L.PM.setOptIn(true);
const map = L.map("map", { pmIgnore: false, zoomControl: false, maxZoom: 22, minZoom: 13, zoomSnap: 0.25, attributionControl: true, preferCanvas: false });
L.control.zoom({ position: "bottomleft" }).addTo(map);
L.control.scale({ position: "bottomleft", imperial: false, maxWidth: 140 }).addTo(map);
map.attributionControl.setPrefix(false);
map.pm.setGlobalOptions({ snappable: true, snapDistance: 14, allowSelfIntersection: true });
map.pm.setLang("en");

map.createPane("contours").style.zIndex = "330";
map.createPane("parcels").style.zIndex = "360";
map.createPane("ghost").style.zIndex = "390";
for (const n of ["contours", "parcels", "ghost"]) map.getPane(n)!.style.pointerEvents = "none";

const BASES: Record<string, { label: string; layer: () => L.TileLayer; note: string }> = {
  nlsc: {
    label: "Aerial photo 國土測繪中心",
    note: "Taiwan government aerial photos (正射影像), usually the sharpest and most recent here.",
    layer: () =>
      L.tileLayer("https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}", {
        maxNativeZoom: 20, maxZoom: 22, attribution: "Photo © 內政部國土測繪中心 (NLSC)",
      }),
  },
  esri: {
    label: "Aerial photo Esri",
    note: "Esri World Imagery: a second photo, often taken in another year.",
    layer: () =>
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
        maxNativeZoom: 19, maxZoom: 22, attribution: "Photo © Esri, Maxar, Earthstar Geographics",
      }),
  },
  emap: {
    label: "Map 通用版電子地圖",
    note: "Taiwan government street map with names.",
    layer: () =>
      L.tileLayer("https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}", {
        maxNativeZoom: 19, maxZoom: 22, attribution: "Map © 內政部國土測繪中心 (NLSC)",
      }),
  },
  osm: {
    label: "OpenStreetMap",
    note: "Community street map.",
    layer: () =>
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxNativeZoom: 19, maxZoom: 22, attribution: "© OpenStreetMap contributors",
      }),
  },
  none: { label: "None", note: "Parcels and plan only.", layer: () => L.tileLayer("", { attribution: "" }) },
};
let baseLayer: L.TileLayer | null = null;
let tileErrors = 0;
function setBase(id: string): void {
  if (!BASES[id]) id = "nlsc";
  prefs.base = id;
  savePrefs();
  if (baseLayer) map.removeLayer(baseLayer);
  tileErrors = 0;
  baseLayer = BASES[id]!.layer();
  if (id !== "none") {
    baseLayer.on("tileerror", () => {
      tileErrors++;
      if (tileErrors === 6) toast(`Photo not loading: try another background (Map tab)`);
    });
    baseLayer.addTo(map);
    baseLayer.bringToBack();
  }
  setOpacity(prefs.opacity);
  $("photoNote").textContent = BASES[id]!.note;
  for (const b of $("baseSel").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset["base"] === id));
}
function setOpacity(v: number): void {
  prefs.opacity = v;
  baseLayer?.setOpacity(v / 100);
  $("opOut").textContent = `${v} %`;
}

// ------------------------------------------------------------------ parcels

const PSTYLE: Record<ParcelKind, L.PathOptions> = {
  core: { color: "#ffc35a", weight: 3, fillColor: "#ffc35a", fillOpacity: 0.07 },
  maybe: { color: "#b9a4ff", weight: 2.5, dashArray: "8 6", fillColor: "#9b87f5", fillOpacity: 0.1 },
  public: { color: "#e8e2d8", weight: 1.3, fillOpacity: 0, opacity: 0.8 },
  private: { color: "#e8e2d8", weight: 1.3, fillOpacity: 0, opacity: 0.8, dashArray: "2 4" },
  context: { color: "#ffffff", weight: 0.8, fillOpacity: 0, opacity: 0.45 },
};
const parcelLayer = L.layerGroup();
const contextLayer = L.layerGroup();
function buildParcels(): void {
  const add = (p: Parcel, group: L.LayerGroup) => {
    const poly = L.polygon(p.lnglat.map(latlng), { ...PSTYLE[p.kind], pane: "parcels", interactive: false, pmIgnore: false, snapIgnore: false } as L.PolylineOptions);
    poly.bindTooltip(p.no, {
      permanent: true, direction: "center", interactive: false,
      className: `parcel-label ${p.kind === "core" ? "core" : p.kind === "maybe" ? "maybe" : p.kind === "context" ? "ctx" : ""}`,
    });
    group.addLayer(poly);
  };
  for (const p of CONTEXT) add(p, contextLayer);
  for (const p of PARCELS) add(p, parcelLayer);
}
buildParcels();

function applyShow(): void {
  const on = (layer: L.Layer, v: boolean) => (v ? map.addLayer(layer) : map.removeLayer(layer));
  on(parcelLayer, prefs.parcels);
  on(contextLayer, prefs.context && prefs.parcels);
  on(contourLayer, prefs.contours);
  if (prefs.contours) buildContours();
  map.getContainer().classList.toggle("no-labels", !prefs.labels);
  renderItems();
  savePrefs();
}

function parcelAt(p: LngLat): Parcel | null {
  const xy = toXY(p);
  return PARCELS.find((q) => pointInRing(xy, q.ring)) ?? CONTEXT.find((q) => pointInRing(xy, q.ring)) ?? null;
}

// ------------------------------------------------------------------ contours

const contourLayer = L.layerGroup();
let contourBuiltFor = 0;
function buildContours(): void {
  if (contourBuiltFor === prefs.contourStep) return;
  contourBuiltFor = prefs.contourStep;
  contourLayer.clearLayers();
  const step = prefs.contourStep;
  for (const c of contourLines(step)) {
    const major = Math.round(c.level) % (step * 5) === 0;
    const line = L.polyline(c.pts.map(latlng), {
      pane: "contours", interactive: false, color: "#f2a65a", weight: major ? 1.8 : 0.9, opacity: major ? 0.85 : 0.55, smoothFactor: 1.5,
    });
    contourLayer.addLayer(line);
    if (major && c.pts.length > 12) {
      const mid = c.pts[Math.floor(c.pts.length / 2)]!;
      contourLayer.addLayer(
        L.tooltip({ permanent: true, direction: "center", className: "contour-label", interactive: false })
          .setLatLng(latlng(mid)).setContent(`${Math.round(c.level)} m`),
      );
    }
  }
}

// ------------------------------------------------------------------ items on the map

const itemLayer = L.featureGroup().addTo(map);
const ghostLayer = L.layerGroup().addTo(map);
const layers = new Map<string, L.Path>();

const userOf = (id: string): User => store.users.find((u) => u.id === id) ?? { id, name: id, color: "#cccccc" };

function styleFor(it: Item, sel: boolean): L.PathOptions {
  const k = kindOf(it.kind);
  const u = userOf(it.user);
  const fill = prefs.byUser ? u.color : k.color;
  const base: L.PathOptions = { color: sel ? "#ffffff" : u.color, weight: sel ? 3.5 : 2, opacity: 1, fillColor: fill, fillOpacity: k.shape === "building" ? 0.8 : 0.38 };
  if (k.shape === "line") {
    const w: Record<string, Partial<L.PathOptions>> = {
      path: { weight: 3, color: prefs.byUser ? u.color : k.color },
      track: { weight: 6, color: prefs.byUser ? u.color : k.color, opacity: 0.85 },
      fence: { weight: 2.5, dashArray: "6 4", color: prefs.byUser ? u.color : k.color },
      water: { weight: 2.5, dashArray: "2 5", color: k.color },
      power: { weight: 2, dashArray: "10 5", color: k.color },
      ditch: { weight: 3, dashArray: "1 6", color: k.color },
      measure: { weight: 2.5, dashArray: "4 4", color: "#ffffff" },
    };
    return { ...base, fill: false, ...(w[it.kind] ?? { weight: 3, color: k.color }), ...(sel ? { weight: 5, color: "#ffffff" } : {}) };
  }
  if (k.shape === "point") return { ...base, fillOpacity: it.kind === "tree" ? 0.45 : 0.9, weight: sel ? 3.5 : 1.5 };
  return base;
}

function labelFor(it: Item): string {
  const k = kindOf(it.kind);
  if (it.kind === "measure") {
    const r = report(it);
    return fmtLen(r.size);
  }
  return esc(it.name || (it.kind === "note" ? it.note.slice(0, 40) : k.label));
}

function makeLayer(it: Item): L.Path {
  const sel = it.id === selected;
  const style = { ...styleFor(it, sel), pmIgnore: false, snapIgnore: !sel ? false : true } as L.PathOptions;
  const g = it.geom;
  let layer: L.Path;
  if (g.type === "line") layer = L.polyline(g.pts.map(latlng), style);
  else if (g.type === "point") layer = L.circle(latlng(g.c), { ...style, radius: g.r } as L.CircleOptions);
  else layer = L.polygon(itemLngLat(it).map(latlng), style);
  if (prefs.labels || it.kind === "measure") {
    layer.bindTooltip(labelFor(it), {
      permanent: true, direction: "center", interactive: false,
      className: it.kind === "measure" ? "measure-label" : "item-label",
    });
  }
  layer.on("click", (e) => {
    L.DomEvent.stopPropagation(e);
    if (drawing) return;
    select(it.id);
  });
  return layer;
}

function renderItems(): void {
  for (const l of layers.values()) l.pm?.disable?.();
  itemLayer.clearLayers();
  layers.clear();
  const items = plan().items;
  // Areas first, then lines, then buildings and points on top.
  const order = (it: Item) => ({ zone: 0, line: 1, building: 2, point: 3 })[kindOf(it.kind).shape];
  for (const it of [...items].sort((a, b) => order(a) - order(b))) {
    const l = makeLayer(it);
    l.addTo(itemLayer);
    layers.set(it.id, l);
  }
  if (selected) enableEditing(selected);
  renderGhost();
}

function renderGhost(): void {
  ghostLayer.clearLayers();
  const g = store.plans.find((p) => p.id === prefs.ghost && p.id !== store.current);
  if (!g) return;
  for (const it of g.items) {
    const pts = itemLngLat(it).map(latlng);
    const st: L.PathOptions = { pane: "ghost", interactive: false, color: "#ffffff", weight: 1.6, dashArray: "3 4", opacity: 0.75, fill: false };
    if (it.geom.type === "line") ghostLayer.addLayer(L.polyline(pts, st));
    else ghostLayer.addLayer(L.polygon(pts, st));
  }
}

// ------------------------------------------------------------------ editing the selected item

function itemById(id: string): Item | undefined {
  return plan().items.find((i) => i.id === id);
}

function enableEditing(id: string): void {
  const it = itemById(id);
  const layer = layers.get(id);
  if (!it || !layer) return;
  layer.bringToFront();
  const g = it.geom;
  if (g.type === "rect") {
    layer.pm.enableLayerDrag();
    layer.on("pm:dragend", () => {
      const lls = (layer as L.Polygon).getLatLngs()[0] as L.LatLng[];
      const c = lls.reduce((s, p) => [s[0] + p.lng / lls.length, s[1] + p.lat / lls.length] as LngLat, [0, 0] as LngLat);
      g.c = ll(c);
      commit();
      refreshPanel();
      renderItems();
    });
  } else if (g.type === "point") {
    layer.pm.enable({ draggable: true });
    layer.on("pm:edit", () => {
      const c = layer as L.Circle;
      g.c = fromLatLng(c.getLatLng());
      g.r = Math.round(c.getRadius() * 10) / 10;
      commit();
      refreshPanel();
    });
  } else {
    layer.pm.enable({ draggable: true, snappable: true, allowSelfIntersection: true });
    const read = () => {
      const raw = (layer as L.Polyline).getLatLngs();
      const flat = (g.type === "poly" ? (raw[0] as L.LatLng[]) : (raw as L.LatLng[])).map(fromLatLng);
      g.pts = flat;
      commit();
      refreshPanel();
      if (it.kind === "measure") layer.setTooltipContent(labelFor(it));
    };
    layer.on("pm:edit", read);
    layer.on("pm:dragend", read);
  }
}

function select(id: string | null, zoom = false): void {
  if (selected === id) return;
  selected = id;
  renderItems();
  if (id) {
    showPane("item");
    openSheet(true);
    if (zoom) {
      const l = layers.get(id);
      if (l && "getBounds" in l) map.fitBounds((l as unknown as L.Polygon).getBounds(), { maxZoom: 20, ...fitPad() });
    }
  } else showPane(currentTab);
  refreshPanel();
}

function addItem(it: Item): void {
  plan().items.push(it);
  commit();
  selected = null;
  select(it.id);
}

/** Middle of the part of the map not covered by the panel. */
function visibleCentre(): LngLat {
  const size = map.getSize();
  const r = $("panel").getBoundingClientRect();
  const m = map.getContainer().getBoundingClientRect();
  let x0 = 0, x1 = size.x, y0 = 0, y1 = size.y;
  if (r.width < m.width * 0.9) x0 = Math.min(size.x - 40, r.right - m.left);
  else y1 = Math.max(40, r.top - m.top);
  return fromLatLng(map.containerPointToLatLng([(x0 + x1) / 2, (y0 + y1) / 2]));
}

function placeKind(k: Kind): void {
  const c = visibleCentre();
  const base = { id: uid(), kind: k.id, name: "", user: drawUser, note: "" };
  if (k.shape === "building") {
    // Long side along the slope lines, as buildings on a hillside usually sit.
    const s = slopeAt(c);
    const bearing = s && s.pct > 3 ? Math.round((s.faces + 90) % 180) : 0;
    addItem({ ...base, geom: { type: "rect", c, l: k.size![0], w: k.size![1], bearing } });
    toast("Drag it into place");
  } else if (k.shape === "point") {
    addItem({ ...base, geom: { type: "point", c, r: k.radius ?? 1 } });
  } else startDraw(k);
}

// ------------------------------------------------------------------ drawing areas and lines

let drawing: Kind | null = null;
function startDraw(k: Kind): void {
  select(null);
  drawing = k;
  const shape = k.shape === "zone" ? "Polygon" : "Line";
  const st = { color: userOf(drawUser).color, fillColor: k.color, fillOpacity: 0.35, weight: 2.5 };
  map.pm.enableDraw(shape, { snappable: true, snapDistance: 14, pathOptions: st, templineStyle: { color: "#fff", weight: 2 }, hintlineStyle: { color: "#fff", dashArray: "4 4", weight: 1.5 }, continueDrawing: false });
  $("drawtext").textContent = k.shape === "zone" ? `${k.label}: tap each corner` : `${k.label}: tap each point`;
  $("drawhint").hidden = false;
  if (window.matchMedia("(max-width: 819px)").matches) openSheet(false);
}
function endDraw(): void {
  drawing = null;
  map.pm.disableDraw();
  $("drawhint").hidden = true;
}
function finishDraw(): void {
  const d = drawing;
  if (!d) return;
  // Geoman finishes the shape itself; 'pm:create' then adds the item.
  const handler = (map.pm.Draw as unknown as Record<string, { _finishShape?: () => void; _layer?: L.Polyline }>)[d.shape === "zone" ? "Polygon" : "Line"];
  const n = (handler?._layer?.getLatLngs() as L.LatLng[] | undefined)?.length ?? 0;
  if (n < (d.shape === "zone" ? 3 : 2)) {
    toast(d.shape === "zone" ? "Tap at least 3 corners" : "Tap at least 2 points");
    return;
  }
  handler?._finishShape?.();
}
map.on("pm:create", (e: { layer: L.Layer }) => {
  const k = drawing;
  map.removeLayer(e.layer);
  endDraw();
  if (!k) return;
  const raw = (e.layer as L.Polyline).getLatLngs();
  const pts = (k.shape === "zone" ? (raw[0] as L.LatLng[]) : (raw as L.LatLng[])).map(fromLatLng);
  const geom: Geom = k.shape === "zone" ? { type: "poly", pts } : { type: "line", pts };
  addItem({ id: uid(), kind: k.id, name: "", user: drawUser, note: "", geom });
});

// ------------------------------------------------------------------ tap on the ground

map.on("click", (e: L.LeafletMouseEvent) => {
  if (drawing) return;
  if (selected) {
    select(null);
    return;
  }
  const p = fromLatLng(e.latlng);
  const h = heightAt(p);
  const s = slopeAt(p);
  const par = parcelAt(p);
  const parts: string[] = [];
  if (h !== null) parts.push(`<b>≈ ${Math.round(h)} m</b> above sea level`);
  if (s) parts.push(`slope ≈ ${Math.round(s.pct)} %, facing ${compass(s.faces)}`);
  if (par) {
    parts.push(
      `<br>Parcel <b>${esc(par.no)}</b> · ${esc(KIND_LABEL[par.kind])}<br><small>${esc(par.landUse)}${par.current ? ` · 2022: ${esc(par.current)}` : ""} · ${fmtArea(par.registeredM2)}</small>`,
    );
  }
  if (!parts.length) return;
  L.popup({ autoPan: false }).setLatLng(e.latlng).setContent(parts.join(" · ").replace(" · <br>", "<br>")).openOn(map);
});

// ------------------------------------------------------------------ panel

let currentTab = "add";
function showPane(name: string): void {
  document.querySelector<HTMLElement>("#panel .body")!.scrollTop = 0;
  for (const s of document.querySelectorAll<HTMLElement>("[data-pane]")) s.hidden = s.dataset["pane"] !== name;
  for (const b of document.querySelectorAll<HTMLElement>("[data-tab]")) b.setAttribute("aria-selected", String(b.dataset["tab"] === name));
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-tab]")) {
  b.onclick = () => {
    currentTab = b.dataset["tab"]!;
    if (selected) select(null);
    showPane(currentTab);
    openSheet(true);
    refreshPanel();
  };
}

function openSheet(open: boolean): void {
  $("panel").dataset["open"] = String(open);
  document.body.classList.toggle("sheet-closed", !open);
}
$("grip").onclick = () => openSheet($("panel").dataset["open"] !== "true");

function fitPad(): L.FitBoundsOptions {
  const wide = window.matchMedia("(min-width: 820px)").matches;
  return wide ? { paddingTopLeft: [390, 30], paddingBottomRight: [80, 30] } : { paddingTopLeft: [20, 20], paddingBottomRight: [70, Math.min(window.innerHeight * 0.58, 560) + 20] };
}
function fitCore(): void {
  const b = L.latLngBounds(CORE.flatMap((p) => p.lnglat.map(latlng)));
  map.fitBounds(b, fitPad());
}

function userChips(el: HTMLElement, current: string, onPick: (id: string) => void): void {
  el.innerHTML = store.users
    .map((u) => `<button class="chip" data-u="${u.id}" aria-pressed="${u.id === current}"><span class="dot" style="background:${u.color}"></span>${esc(u.name)}</button>`)
    .join("");
  for (const b of el.querySelectorAll<HTMLButtonElement>("button")) b.onclick = () => onPick(b.dataset["u"]!);
}

function renderCatalog(): void {
  $("catalog").innerHTML = GROUPS.map(
    (g) => `<div class="cat-group"><h4>${g}</h4><div class="cat">${KINDS.filter((k) => k.group === g)
      .map((k) => `<button data-k="${k.id}"><b><span class="swatch" style="background:${k.color}"></span>${esc(k.label)}</b><small>${esc(k.zh)}${k.size ? ` · ${k.size[0]}×${k.size[1]} m` : ""}</small></button>`)
      .join("")}</div></div>`,
  ).join("");
  for (const b of $("catalog").querySelectorAll<HTMLButtonElement>("button")) b.onclick = () => placeKind(kindOf(b.dataset["k"]!));
}

function planSelect(): void {
  const opts = store.plans.map((p) => `<option value="${p.id}"${p.id === store.current ? " selected" : ""}>${esc(p.name)}</option>`).join("");
  $<HTMLSelectElement>("planSel").innerHTML = opts;
  $<HTMLSelectElement>("ghostSel").innerHTML =
    `<option value="">(none)</option>` + store.plans.filter((p) => p.id !== store.current).map((p) => `<option value="${p.id}"${p.id === prefs.ghost ? " selected" : ""}>${esc(p.name)}</option>`).join("");
}

function refreshPanel(): void {
  planSelect();
  userChips($("userPick"), drawUser, (id) => {
    drawUser = id;
    refreshPanel();
  });
  if (selected) refreshItemPane();
  else if (currentTab === "list") refreshList();
  else if (currentTab === "info") refreshInfo();
}

function refreshItemPane(): void {
  const it = itemById(selected!);
  if (!it) return;
  const k = kindOf(it.kind);
  $("itemSwatch").style.background = k.color;
  $("itemKind").textContent = `${k.label} · ${k.zh}`;
  const name = $<HTMLInputElement>("itemName");
  if (document.activeElement !== name) name.value = it.name;
  const note = $<HTMLTextAreaElement>("itemNote");
  if (document.activeElement !== note) note.value = it.note;
  userChips($("itemUser"), it.user, (id) => {
    it.user = id;
    commit();
    renderItems();
    refreshPanel();
  });
  const ks = $<HTMLSelectElement>("itemKindSel");
  ks.innerHTML = KINDS.filter((x) => x.shape === k.shape).map((x) => `<option value="${x.id}"${x.id === k.id ? " selected" : ""}>${esc(x.label)} · ${esc(x.zh)}</option>`).join("");
  const g = it.geom;
  $("rectFields").hidden = g.type !== "rect";
  $("radiusField").hidden = g.type !== "point";
  if (g.type === "rect") {
    const L1 = $<HTMLInputElement>("itemL");
    const W1 = $<HTMLInputElement>("itemW");
    if (document.activeElement !== L1) L1.value = String(g.l);
    if (document.activeElement !== W1) W1.value = String(g.w);
    $<HTMLInputElement>("itemBearing").value = String(((g.bearing % 180) + 180) % 180);
    $("itemBearingOut").textContent = `${Math.round(((g.bearing % 180) + 180) % 180)}° (length runs ${compass(g.bearing)}–${compass(g.bearing + 180)})`;
  }
  if (g.type === "point") {
    const r = $<HTMLInputElement>("itemR");
    if (document.activeElement !== r) r.value = String(g.r);
  }
  $("itemReport").innerHTML = reportHTML(it);
}

function reportHTML(it: Item): string {
  const k = kindOf(it.kind);
  const r = report(it, plan().items);
  const g = it.geom;
  const lines: string[] = [];
  if (g.type === "line") lines.push(`<div class="big">${fmtLen(r.size)}</div>`);
  else if (g.type === "rect") lines.push(`<div class="big">${fmtArea(r.size)}</div><div>${g.l} × ${g.w} m</div>`);
  else if (g.type === "poly") {
    const per = itemLngLat(it).map(toXY);
    let p = 0;
    for (let i = 0; i < per.length; i++) {
      const a = per[i]!;
      const b = per[(i + 1) % per.length]!;
      p += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    lines.push(`<div class="big">${fmtArea(r.size)}</div><div>Around it: ${fmtLen(p)}${k.id === "pasture" || k.id === "chicken-run" ? " of fence" : ""}</div>`);
  } else lines.push(`<div class="big">${g.r} m radius</div>`);
  const c = g.type === "rect" || g.type === "point" ? g.c : toLngLat(per0(it));
  const h = heightAt(c);
  const s = slopeAt(c);
  if (h !== null) lines.push(`<div>Ground ≈ ${Math.round(h)} m${s ? `, slope ≈ ${Math.round(s.pct)} % facing ${compass(s.faces)}` : ""}</div>`);
  if (g.type === "rect" && s && s.pct > 3) {
    const drop = (s.pct / 100) * across(g.bearing, s.faces, g.l, g.w);
    lines.push(`<div>Ground drops about ${drop.toFixed(1)} m across the footprint</div>`);
  }
  if (r.on.length) {
    const unit = g.type === "line" ? "m" : "m²";
    lines.push(
      `<ul>${r.on.slice(0, 4).map((o) => `<li>Parcel <b>${esc(o.parcel.no)}</b> (${esc(o.parcel.landUse || KIND_LABEL[o.parcel.kind])}): ${Math.round(o.amount)} ${unit}</li>`).join("")}</ul>`,
    );
  }
  const crosses = r.on.some((o) => o.parcel.kind !== "core") || r.outside > 0.5;
  if (r.edgeDist !== null) lines.push(crosses ? `<div>Crosses the Ciowayan boundary</div>` : `<div>Nearest Ciowayan boundary: ${fmtLen(r.edgeDist)}</div>`);
  const warns = r.warnings.map((w) => `<div class="warn ${w.level === "info" ? "info" : ""}">${esc(w.text)}</div>`).join("");
  return `<div class="report">${lines.join("")}</div>${warns}`;
}

/** Centre of an item's outline (for polygons and lines). */
function per0(it: Item): [number, number] {
  const pts = itemLngLat(it).map(toXY);
  const n = pts.length || 1;
  return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
}

/** Footprint extent along the downhill direction, m. */
function across(bearing: number, faces: number, l: number, w: number): number {
  const d = ((faces - bearing) * Math.PI) / 180;
  return Math.abs(Math.cos(d)) * l + Math.abs(Math.sin(d)) * w;
}

function refreshList(): void {
  const items = plan().items;
  const t = totals(items);
  const users = store.users.filter((u) => t.byUser.has(u.id));
  let html = `<h3>Ground used</h3>`;
  if (!items.length) html += `<p class="hint">Nothing on this plan yet. Add buildings, areas and paths from the Add tab.</p>`;
  else {
    html += `<table><tr><th>Person</th><th class="num">Area</th></tr>${users
      .map((u) => `<tr><td><span class="tag" style="background:${u.color};color:#111">${esc(u.name)}</span></td><td class="num">${fmtArea(t.byUser.get(u.id)!)}</td></tr>`)
      .join("")}<tr><td><b>Everything</b></td><td class="num"><b>${fmtArea(t.all)}</b></td></tr></table>`;
    html += `<h3>Per parcel</h3><table><tr><th>Parcel</th><th class="num">Used</th><th class="num">Size</th><th class="num">Free</th></tr>${CORE.map((p) => {
      const used = t.byParcel.get(p.no) ?? 0;
      return `<tr><td><b>${p.no}</b> <small>${esc(p.landUse)}</small></td><td class="num">${fmtArea(used)}</td><td class="num">${fmtArea(p.registeredM2)}</td><td class="num">${Math.round(100 - (used / p.registeredM2) * 100)} %</td></tr>`;
    }).join("")}</table><p class="hint">Areas and buildings only; overlaps counted once. Forest to keep and keep-clear areas are not counted as used.</p>`;
  }
  $("totals").innerHTML = html;

  const list = $("itemList");
  list.innerHTML = items.length
    ? `<h3>On this plan (${items.length})</h3>` +
      store.users
        .filter((u) => items.some((i) => i.user === u.id))
        .map((u) => {
          const mine = items.filter((i) => i.user === u.id);
          return `<div class="lbl" style="margin-top:10px"><span class="tag" style="background:${u.color};color:#111">${esc(u.name)}</span></div>${mine
            .map((i) => {
              const k = kindOf(i.kind);
              const r = report(i, items);
              const warn = r.warnings.some((w) => w.level === "warn");
              const size = i.geom.type === "line" ? fmtLen(r.size) : i.geom.type === "point" ? "" : fmtArea(r.size);
              return `<button class="li" data-id="${i.id}"><span class="swatch" style="background:${k.color}"></span><span class="n">${esc(i.name || k.label)} <small>${esc(k.zh)}</small></span><small>${size}</small>${warn ? `<span class="w" title="Has warnings">!</span>` : ""}</button>`;
            })
            .join("")}`;
        })
        .join("")
    : "";
  for (const b of list.querySelectorAll<HTMLButtonElement>(".li")) b.onclick = () => select(b.dataset["id"]!, true);

  const ue = $("userEdit");
  ue.innerHTML = store.users
    .map((u) => `<div class="u"><input type="color" value="${u.color}" data-c="${u.id}" aria-label="Colour"><input type="text" value="${esc(u.name)}" data-n="${u.id}" aria-label="Name">${
      store.users.length > 1 ? `<button class="icon" data-del="${u.id}" aria-label="Remove ${esc(u.name)}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>` : ""
    }</div>`)
    .join("");
  for (const i of ue.querySelectorAll<HTMLInputElement>("input[data-c]")) i.onchange = () => {
    userOf(i.dataset["c"]!).color = i.value;
    persist();
    renderItems();
    refreshPanel();
  };
  for (const i of ue.querySelectorAll<HTMLInputElement>("input[data-n]")) i.onchange = () => {
    const u = store.users.find((x) => x.id === i.dataset["n"]);
    if (u && i.value.trim()) u.name = i.value.trim();
    persist();
    renderItems();
    refreshPanel();
  };
  for (const b of ue.querySelectorAll<HTMLButtonElement>("button[data-del]")) b.onclick = () => {
    const id = b.dataset["del"]!;
    const used = store.plans.some((p) => p.items.some((i) => i.user === id));
    const u = userOf(id);
    if (used && !confirm(`${u.name} has things on a plan. Remove anyway? They will move to "${store.users.find((x) => x.id !== id)!.name}".`)) return;
    store.users = store.users.filter((x) => x.id !== id);
    const to = store.users[0]!.id;
    for (const p of store.plans) for (const i of p.items) if (i.user === id) i.user = to;
    if (drawUser === id) drawUser = to;
    persist();
    renderItems();
    refreshPanel();
  };
}

function refreshInfo(): void {
  const sw = (k: ParcelKind) => {
    const s = PSTYLE[k];
    return `<i style="border:${Math.max(1, s.weight ?? 1)}px ${s.dashArray ? "dashed" : "solid"} ${s.color};background:${s.fillOpacity ? `${s.fillColor}33` : "transparent"}"></i>`;
  };
  $("legend").innerHTML = `<h3>Parcels</h3>${(["core", "maybe", "public", "private", "context"] as ParcelKind[])
    .map((k) => `<div class="legend-row">${sw(k)}${esc(KIND_LABEL[k])}</div>`)
    .join("")}`;
  const rows = PARCELS.filter((p) => p.kind === "core" || p.kind === "maybe")
    .sort((a, b) => (a.kind === b.kind ? Number.parseFloat(a.no) - Number.parseFloat(b.no) : a.kind === "core" ? -1 : 1))
    .map(
      (p) => `<tr data-p="${esc(p.no)}" style="cursor:pointer"><td><b>${esc(p.no)}</b><br><small>${p.kind === "core" ? "Ciowayan" : "maybe"}</small></td><td class="num">${fmtArea(p.registeredM2)}</td><td>${esc(p.landUse)}<br><small>2022: ${esc(p.current || "—")}</small></td><td><small>${esc(flagWords(p.legalFlag))}</small></td></tr>`,
    )
    .join("");
  $("parcelTable").innerHTML = `<h3>Ciowayan and maybe-later parcels</h3><table><tr><th>No.</th><th class="num">Area</th><th>Land use</th><th>Notes</th></tr>${rows}</table>
    <p class="hint">All are state land managed in 2022 by 臺東農場 (退輔會), zoned 風景區. Only parcel 27 is building land (丙種建築用地); the others are farmland (農牧用地). Tap a row to go there.</p>`;
  for (const tr of $("parcelTable").querySelectorAll<HTMLElement>("tr[data-p]")) tr.onclick = () => {
    const p = PARCELS.find((x) => x.no === tr.dataset["p"])!;
    map.fitBounds(L.latLngBounds(p.lnglat.map(latlng)), fitPad());
  };
  $("terrainNote").textContent = `Slope lines and heights: ${TERRAIN_SOURCE}. Good for the general lie of the land, not for exact levels.`;
}

// ------------------------------------------------------------------ item pane inputs

const sel = () => (selected ? itemById(selected) : undefined);
$("itemBack").onclick = () => select(null);
$<HTMLInputElement>("itemName").oninput = (e) => {
  const it = sel();
  if (!it) return;
  it.name = (e.target as HTMLInputElement).value;
  persist();
};
$<HTMLInputElement>("itemName").onchange = () => {
  commit();
  renderItems();
};
$<HTMLTextAreaElement>("itemNote").oninput = (e) => {
  const it = sel();
  if (!it) return;
  it.note = (e.target as HTMLTextAreaElement).value;
  persist();
};
$<HTMLTextAreaElement>("itemNote").onchange = () => {
  commit();
  renderItems();
};
$<HTMLSelectElement>("itemKindSel").onchange = (e) => {
  const it = sel();
  if (!it) return;
  it.kind = (e.target as HTMLSelectElement).value;
  const k = kindOf(it.kind);
  if (it.geom.type === "rect" && k.size) {
    it.geom.l = k.size[0];
    it.geom.w = k.size[1];
  }
  commit();
  renderItems();
  refreshPanel();
};
function rectChange(f: (g: Extract<Geom, { type: "rect" }>) => void): void {
  const it = sel();
  if (!it || it.geom.type !== "rect") return;
  f(it.geom);
  commit();
  renderItems();
  refreshPanel();
}
$<HTMLInputElement>("itemL").onchange = (e) => rectChange((g) => (g.l = Math.max(0.3, Number((e.target as HTMLInputElement).value) || g.l)));
$<HTMLInputElement>("itemW").onchange = (e) => rectChange((g) => (g.w = Math.max(0.3, Number((e.target as HTMLInputElement).value) || g.w)));
$<HTMLInputElement>("itemBearing").oninput = (e) => rectChange((g) => (g.bearing = Number((e.target as HTMLInputElement).value)));
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-turn]")) b.onclick = () => rectChange((g) => (g.bearing = (((g.bearing + Number(b.dataset["turn"])) % 180) + 180) % 180));
$<HTMLInputElement>("itemR").onchange = (e) => {
  const it = sel();
  if (!it || it.geom.type !== "point") return;
  it.geom.r = Math.max(0.3, Number((e.target as HTMLInputElement).value) || it.geom.r);
  commit();
  renderItems();
  refreshPanel();
};
$("itemDel").onclick = () => {
  const id = selected;
  if (!id) return;
  plan().items = plan().items.filter((i) => i.id !== id);
  commit();
  selected = null;
  renderItems();
  showPane(currentTab);
  refreshPanel();
  toast("Deleted (Undo to bring it back)");
};
$("itemDup").onclick = () => {
  const it = sel();
  if (!it) return;
  const copy: Item = JSON.parse(JSON.stringify(it)) as Item;
  copy.id = uid();
  const shift = (p: LngLat): LngLat => {
    const q = toXY(p);
    return ll(toLngLat([q[0] + 3, q[1] - 3]));
  };
  const g = copy.geom;
  if (g.type === "rect" || g.type === "point") g.c = shift(g.c);
  else g.pts = g.pts.map(shift);
  addItem(copy);
};
$("itemFront").onclick = () => {
  const it = sel();
  if (!it) return;
  plan().items = [...plan().items.filter((i) => i !== it), it];
  commit();
  renderItems();
};

// ------------------------------------------------------------------ plans menu

$<HTMLSelectElement>("planSel").onchange = (e) => switchPlan((e.target as HTMLSelectElement).value);
function switchPlan(id: string): void {
  store.current = id;
  if (prefs.ghost === id) prefs.ghost = "";
  selected = null;
  persist();
  resetHistory();
  renderItems();
  showPane(currentTab);
  refreshPanel();
}
const menu = $("planMenu");
$("planMenuBtn").onclick = (e) => {
  e.stopPropagation();
  menu.hidden = !menu.hidden;
};
document.addEventListener("click", (e) => {
  if (!menu.hidden && !menu.contains(e.target as Node)) menu.hidden = true;
});
function download(name: string, text: string, type: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
const stamp = () => new Date().toISOString().slice(0, 10);
const safe = (s: string) => s.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-|-$/g, "") || "plan";
for (const b of menu.querySelectorAll<HTMLButtonElement>("button")) {
  b.onclick = () => {
    menu.hidden = true;
    const act = b.dataset["act"];
    const p = plan();
    if (act === "new" || act === "dup") {
      const name = prompt("Name of the new plan", act === "dup" ? `${p.name} (copy)` : `Option ${String.fromCharCode(65 + store.plans.length - 1)}`);
      if (!name) return;
      const np: Plan = { id: uid(), name, items: act === "dup" ? (JSON.parse(JSON.stringify(p.items)) as Item[]).map((i) => ({ ...i, id: uid() })) : [], updated: new Date().toISOString() };
      store.plans.push(np);
      switchPlan(np.id);
      toast(`Now on "${name}"`);
    } else if (act === "rename") {
      const name = prompt("New name", p.name);
      if (!name) return;
      p.name = name;
      persist();
      refreshPanel();
    } else if (act === "delete") {
      if (store.plans.length === 1) {
        if (!confirm(`Empty "${p.name}"? Everything on it is removed.`)) return;
        p.items = [];
        commit();
        renderItems();
        refreshPanel();
        return;
      }
      if (!confirm(`Delete the plan "${p.name}"? Download a backup first if unsure.`)) return;
      store.plans = store.plans.filter((x) => x !== p);
      switchPlan(store.plans[0]!.id);
    } else if (act === "export-geo") download(`ciowayan-${safe(p.name)}-${stamp()}.geojson`, exportGeoJSON(p, store.users), "application/geo+json");
    else if (act === "export-all") download(`ciowayan-plans-${stamp()}.json`, exportBackup(store), "application/json");
    else if (act === "import") $<HTMLInputElement>("importFile").click();
  };
}
$<HTMLInputElement>("importFile").onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = "";
  if (!f) return;
  try {
    const got = importFile(await f.text(), store);
    for (const u of got.users) if (!store.users.some((x) => x.id === u.id)) store.users.push(u);
    const names = new Set(store.plans.map((p) => p.name));
    for (const p of got.plans) {
      if (names.has(p.name)) p.name = `${p.name} (opened ${stamp()})`;
      store.plans.push(p);
    }
    switchPlan(got.plans[0]!.id);
    toast(`Opened ${got.plans.length} plan${got.plans.length > 1 ? "s" : ""}`);
  } catch (err) {
    toast(`Could not read that file: ${(err as Error).message}`);
  }
};
$("userAdd").onclick = () => {
  const name = prompt("Name");
  if (!name?.trim()) return;
  store.users.push({ id: uid(), name: name.trim(), color: nextUserColor(store.users.length) });
  persist();
  refreshPanel();
};

// ------------------------------------------------------------------ map tab

$("baseSel").innerHTML = Object.entries(BASES).map(([id, b]) => `<button class="chip" data-base="${id}">${esc(b.label)}</button>`).join("");
for (const b of $("baseSel").querySelectorAll<HTMLButtonElement>("button")) b.onclick = () => setBase(b.dataset["base"]!);
const op = $<HTMLInputElement>("opacity");
op.value = String(prefs.opacity);
op.oninput = () => {
  setOpacity(Number(op.value));
  savePrefs();
};
const bindCheck = (id: string, key: "parcels" | "context" | "contours" | "labels" | "byUser") => {
  const c = $<HTMLInputElement>(id);
  c.checked = prefs[key];
  c.onchange = () => {
    prefs[key] = c.checked;
    applyShow();
    refreshPanel();
  };
};
bindCheck("showParcels", "parcels");
bindCheck("showContext", "context");
bindCheck("showContours", "contours");
bindCheck("showLabels", "labels");
bindCheck("byUser", "byUser");
const cs = $<HTMLSelectElement>("contourStep");
cs.value = String(prefs.contourStep);
cs.onchange = () => {
  prefs.contourStep = Number(cs.value);
  if (!prefs.contours) {
    prefs.contours = true;
    $<HTMLInputElement>("showContours").checked = true;
  }
  applyShow();
};
$<HTMLSelectElement>("ghostSel").onchange = (e) => {
  prefs.ghost = (e.target as HTMLSelectElement).value;
  savePrefs();
  renderGhost();
};

// Labels for small parcels and items only when zoomed in far enough to read them.
function zoomClasses(): void {
  const z = map.getZoom();
  const c = map.getContainer().classList;
  c.toggle("z-far", z < 16.5);
  c.toggle("z-mid", z < 18);
}
map.on("zoomend", zoomClasses);
const zcss = document.createElement("style");
zcss.textContent = `
  .z-far .parcel-label.ctx, .z-far .parcel-label:not(.core):not(.maybe) { display: none; }
  .z-mid .item-label { display: none; }
  .no-labels .item-label { display: none; }
`;
document.head.appendChild(zcss);

// ------------------------------------------------------------------ buttons and keys

$("fit").onclick = fitCore;
$("undo").onclick = undo;
$("drawdone").onclick = finishDraw;
$("drawcancel").onclick = endDraw;

let locating = false;
let locMarker: L.CircleMarker | null = null;
let locCircle: L.Circle | null = null;
let firstFix = true;
$("locate").onclick = () => {
  locating = !locating;
  $("locate").setAttribute("aria-pressed", String(locating));
  if (locating) {
    firstFix = true;
    map.locate({ watch: true, enableHighAccuracy: true, setView: false });
    toast("Finding where you are…");
  } else {
    map.stopLocate();
    locMarker?.remove();
    locCircle?.remove();
    locMarker = locCircle = null;
  }
};
map.on("locationfound", (e: L.LocationEvent) => {
  if (!locMarker) {
    locCircle = L.circle(e.latlng, { radius: e.accuracy, color: "#5aa0ff", weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
    locMarker = L.circleMarker(e.latlng, { radius: 7, color: "#fff", weight: 2.5, fillColor: "#2a7bff", fillOpacity: 1, interactive: false }).addTo(map);
  } else {
    locMarker.setLatLng(e.latlng);
    locCircle!.setLatLng(e.latlng).setRadius(e.accuracy);
  }
  if (firstFix) {
    firstFix = false;
    map.setView(e.latlng, Math.max(map.getZoom(), 18));
    toast(`Within about ${Math.round(e.accuracy)} m`);
  }
});
map.on("locationerror", () => {
  toast("Location not available");
  locating = false;
  $("locate").setAttribute("aria-pressed", "false");
});

document.addEventListener("keydown", (e) => {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) {
    e.preventDefault();
    undo();
  } else if (e.key === "Escape") {
    if (drawing) endDraw();
    else if (selected) select(null);
  } else if ((e.key === "Delete" || e.key === "Backspace") && selected && !typing) {
    e.preventDefault();
    $("itemDel").click();
  } else if (e.key === "Enter" && drawing && !typing) finishDraw();
});

// ------------------------------------------------------------------ 3D

$("go3d").onclick = async () => {
  if (drawing) endDraw();
  const v = $("view3d");
  v.hidden = false;
  const { open3d } = await import("../src/plot/view3d.js");
  open3d($<HTMLCanvasElement>("c3d"), plan().items, store.users, map.getCenter(), {
    exag: $<HTMLInputElement>("exag"),
    exOut: $("exOut"),
    photo: $<HTMLButtonElement>("photo3d"),
    note: $("note3d"),
    focus: selected ?? undefined,
  });
};
$("close3d").onclick = async () => {
  $("view3d").hidden = true;
  const { close3d } = await import("../src/plot/view3d.js");
  close3d();
};

// ------------------------------------------------------------------ start

$("version").textContent = `v ${__BUILD_VERSION__}`;
renderCatalog();
setBase(prefs.base);
applyShow();
zoomClasses();
fitCore();
showPane("add");
refreshPanel();
if (window.matchMedia("(max-width: 819px)").matches) openSheet(false);

if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("./sw.js").catch(() => undefined);
