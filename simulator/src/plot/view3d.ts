/**
 * 3D view of a plan: the ground from the height grid, draped with the aerial
 * photo (Esri, which allows use in a canvas) and the plan drawn on it; buildings
 * standing on levelled pads, Ciowayan 1號 and the thatched house as their real
 * models, trees and fences. Metres, y up, x east, -z north.
 */
import {
  ACESFilmicToneMapping, AmbientLight, BoxGeometry, BufferAttribute, CanvasTexture, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog,
  type Group, Group as G3, HemisphereLight, Mesh, MeshStandardMaterial, type Object3D, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, Scene, SphereGeometry,
  SRGBColorSpace, Vector3, WebGLRenderer, BufferGeometry,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import hutJson from "../../../designs/huts/amis-small.hut.json";
import ciowayanJson from "../../../designs/huts/ciowayan-1.hut.json";
import { buildHut } from "../scene/hut/buildHut.js";
import { createHutMaterials, type HutMaterials } from "../scene/hut/hutMaterials.js";
import type { HutSpec } from "../scene/hut/hutSpec.js";
import { kindOf } from "./catalog.js";
import { type LngLat, M_PER_DEG_LAT, M_PER_DEG_LON, ORIGIN, toXY, type XY } from "./geo.js";
import { CORE, MAYBE, PARCELS } from "./parcels.js";
import { type Item, itemXY, type User } from "./plan.js";
import { heightAtXY, sampleGrid } from "./terrain.js";

export interface Controls3D {
  exag: HTMLInputElement;
  exOut: HTMLElement;
  photo: HTMLButtonElement;
  note: HTMLElement;
  focus?: string;
}

interface Ctx {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  controls: OrbitControls;
  world: G3;
  running: boolean;
}
let ctx: Ctx | null = null;
let hutMats: HutMaterials | null = null;
const hutCache = new Map<string, Group>();

const STEP = 2; // terrain sample spacing, m
const PX = 2048; // ground texture size

function hutModel(id: "ciowayan-1" | "amis-house"): Group {
  let g = hutCache.get(id);
  if (!g) {
    hutMats ??= createHutMaterials();
    g = buildHut((id === "ciowayan-1" ? ciowayanJson : hutJson) as unknown as HutSpec, hutMats, { lite: true }).group;
    g.traverse((o) => {
      if ((o as Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    hutCache.set(id, g);
  }
  return g.clone();
}

// ------------------------------------------------------------------ ground texture

/** Web-mercator tile helpers. */
const tileX = (lng: number, z: number) => ((lng + 180) / 360) * 2 ** z;
const tileY = (lat: number, z: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z;

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Paints the aerial photo into the box. Resolves false if the photo cannot be used (offline, blocked). */
async function paintPhoto(g: CanvasRenderingContext2D, box: Box): Promise<boolean> {
  const z = 19;
  const lng0 = ORIGIN[0] + box.x0 / M_PER_DEG_LON;
  const lng1 = ORIGIN[0] + box.x1 / M_PER_DEG_LON;
  const lat0 = ORIGIN[1] + box.y0 / M_PER_DEG_LAT;
  const lat1 = ORIGIN[1] + box.y1 / M_PER_DEG_LAT;
  const tx0 = Math.floor(tileX(lng0, z));
  const tx1 = Math.floor(tileX(lng1, z));
  const ty0 = Math.floor(tileY(lat1, z));
  const ty1 = Math.floor(tileY(lat0, z));
  // Canvas pixel for a fractional tile coordinate.
  const px = (tx: number) => ((tx - tileX(lng0, z)) / (tileX(lng1, z) - tileX(lng0, z))) * PX;
  const py = (ty: number) => ((ty - tileY(lat1, z)) / (tileY(lat0, z) - tileY(lat1, z))) * PX;
  const jobs: Promise<boolean>[] = [];
  for (let x = tx0; x <= tx1; x++)
    for (let y = ty0; y <= ty1; y++) {
      jobs.push(
        new Promise((res) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => {
            g.drawImage(img, px(x), py(y), px(x + 1) - px(x) + 0.5, py(y + 1) - py(y) + 0.5);
            res(true);
          };
          img.onerror = () => res(false);
          img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
        }),
      );
    }
  const ok = await Promise.race([Promise.all(jobs), new Promise<boolean[]>((r) => setTimeout(() => r([false]), 12000))]);
  if (!ok.some(Boolean)) return false;
  try {
    g.getImageData(0, 0, 1, 1); // throws if the canvas got tainted
    return true;
  } catch {
    return false;
  }
}

function paintPlan(g: CanvasRenderingContext2D, box: Box, items: Item[], users: User[]): void {
  const sx = PX / (box.x1 - box.x0);
  const sy = PX / (box.y1 - box.y0);
  const P = (p: XY): [number, number] => [(p[0] - box.x0) * sx, (box.y1 - p[1]) * sy];
  const path = (pts: XY[], close: boolean) => {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
    if (close) g.closePath();
  };
  g.lineJoin = "round";
  g.lineCap = "round";
  // Parcels
  for (const p of PARCELS) {
    path(p.ring, true);
    g.setLineDash(p.kind === "maybe" ? [14, 10] : []);
    g.strokeStyle = p.kind === "core" ? "#ffc35a" : p.kind === "maybe" ? "#b9a4ff" : "rgba(255,255,255,0.55)";
    g.lineWidth = p.kind === "core" ? 5 : p.kind === "maybe" ? 4 : 2;
    g.stroke();
  }
  g.setLineDash([]);
  const uc = (id: string) => users.find((u) => u.id === id)?.color ?? "#ccc";
  for (const it of items) {
    const k = kindOf(it.kind);
    const pts = itemXY(it);
    if (k.shape === "zone") {
      path(pts, true);
      g.fillStyle = `${k.color}88`;
      g.fill();
      g.strokeStyle = uc(it.user);
      g.lineWidth = 3;
      g.stroke();
    } else if (k.shape === "line" && it.kind !== "measure") {
      path(pts, false);
      g.strokeStyle = k.color;
      g.lineWidth = it.kind === "track" ? 3.2 * sx : it.kind === "path" ? 1.4 * sx : 4;
      g.setLineDash(it.kind === "water" || it.kind === "power" || it.kind === "ditch" ? [10, 10] : []);
      g.stroke();
      g.setLineDash([]);
    }
  }
}

// ------------------------------------------------------------------ objects

function std(color: string, rough = 0.85): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: new Color(color), roughness: rough, metalness: 0 });
}

function gableRoof(l: number, w: number, rise: number, mat: MeshStandardMaterial): Mesh {
  // Triangular prism along x.
  const hl = l / 2 + 0.3;
  const hw = w / 2 + 0.4;
  const v = [
    -hl, 0, -hw, hl, 0, -hw, hl, rise, 0, -hl, rise, 0, // back slope
    -hl, 0, hw, -hl, rise, 0, hl, rise, 0, hl, 0, hw, // front slope
    -hl, 0, -hw, -hl, rise, 0, -hl, 0, hw, // gable
    hl, 0, -hw, hl, 0, hw, hl, rise, 0, // gable
  ];
  const idx = [0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6, 8, 10, 9, 11, 13, 12];
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(v), 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new Mesh(geo, mat);
  m.material.side = DoubleSide;
  m.castShadow = true;
  return m;
}

function shadowed<T extends Object3D>(o: T): T {
  o.traverse((c) => {
    if ((c as Mesh).isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  return o;
}

/** Scene position of a local point at ground level. */
type Ground = (p: XY) => number;

function building(it: Item, ground: Ground, centre: XY): Object3D | null {
  const g = it.geom;
  if (g.type !== "rect") return null;
  const k = kindOf(it.kind);
  const corners = itemXY(it);
  const hs = corners.map(ground);
  const hc = ground(toXY(g.c));
  const top = Math.max(...hs, hc);
  const low = Math.min(...hs, hc);
  const holder = new G3();
  const c = toXY(g.c);
  holder.position.set(c[0] - centre[0], top, -(c[1] - centre[1]));
  holder.rotation.y = ((90 - g.bearing) * Math.PI) / 180;
  // Levelled pad: from the lowest corner up to the floor level.
  if (top - low > 0.15) {
    const pad = new Mesh(new BoxGeometry(g.l + 1, top - low + 0.4, g.w + 1), std("#7a6045"));
    pad.position.y = -(top - low + 0.4) / 2 + 0.05;
    holder.add(shadowed(pad));
  }
  if (k.model) {
    const spec = (k.model === "ciowayan-1" ? ciowayanJson : hutJson) as unknown as HutSpec;
    const inner = hutModel(k.model);
    inner.scale.set(g.l / spec.plan.length_mm, g.w / spec.plan.width_mm, 0.001);
    inner.rotation.x = -Math.PI / 2;
    holder.add(inner);
    return holder;
  }
  const h = k.height ?? 2.6;
  const wallMat = std(k.color);
  if (it.kind === "tank") {
    const r = Math.min(g.l, g.w) / 2;
    const tank = new Mesh(new CylinderGeometry(r, r, h, 24), std("#3f7fa8", 0.5));
    tank.position.y = h / 2;
    holder.add(shadowed(tank));
    return holder;
  }
  const walls = new Mesh(new BoxGeometry(g.l, h, g.w), wallMat);
  walls.position.y = h / 2;
  holder.add(shadowed(walls));
  if (it.kind !== "container" && it.kind !== "deck") {
    const roofCol = new Color(k.color).multiplyScalar(0.55).getStyle();
    const roof = gableRoof(g.l, g.w, Math.min(1.6, g.w * 0.35), std(roofCol));
    roof.position.y = h;
    holder.add(roof);
  }
  return holder;
}

function tree(it: Item, ground: Ground, centre: XY): Object3D | null {
  if (it.geom.type !== "point") return null;
  const c = toXY(it.geom.c);
  const y = ground(c);
  const r = it.geom.r;
  const g = new G3();
  g.position.set(c[0] - centre[0], y, -(c[1] - centre[1]));
  if (it.kind === "tree") {
    const trunkH = Math.max(2, r * 0.9);
    const trunk = new Mesh(new CylinderGeometry(0.18 + r * 0.03, 0.25 + r * 0.04, trunkH, 8), std("#5b4330"));
    trunk.position.y = trunkH / 2;
    const crown = new Mesh(new SphereGeometry(r, 14, 10), std("#3d7a3f"));
    crown.scale.y = 0.75;
    crown.position.y = trunkH + r * 0.6;
    g.add(shadowed(trunk), shadowed(crown));
  } else {
    const k = kindOf(it.kind);
    const post = new Mesh(new CylinderGeometry(0.06, 0.06, 1.6, 6), std("#ddd"));
    post.position.y = 0.8;
    const ball = new Mesh(new SphereGeometry(0.28, 12, 8), std(k.color, 0.4));
    ball.position.y = 1.7;
    g.add(shadowed(post), shadowed(ball));
  }
  return g;
}

function fence(it: Item, ground: Ground, centre: XY): Object3D | null {
  if (it.geom.type !== "line" || it.kind !== "fence") return null;
  const pts = itemXY(it);
  const g = new G3();
  const mat = std("#9a6a42");
  const H = 1.2;
  const pos: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    for (let k = 0; k < n; k++) {
      const p = (t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const p0 = p(k / n);
      const p1 = p((k + 1) / n);
      const y0 = ground(p0);
      const y1 = ground(p1);
      const X = (q: XY) => q[0] - centre[0];
      const Z = (q: XY) => -(q[1] - centre[1]);
      pos.push(X(p0), y0, Z(p0), X(p1), y1, Z(p1), X(p1), y1 + H, Z(p1), X(p0), y0, Z(p0), X(p1), y1 + H, Z(p1), X(p0), y0 + H, Z(p0));
      const post = new Mesh(new CylinderGeometry(0.05, 0.05, H + 0.1, 5), mat);
      post.position.set(X(p0), y0 + H / 2, Z(p0));
      g.add(post);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.computeVertexNormals();
  const net = new Mesh(geo, new MeshStandardMaterial({ color: "#c9b48a", transparent: true, opacity: 0.35, side: DoubleSide, roughness: 1 }));
  g.add(net);
  return g;
}

// ------------------------------------------------------------------ open / close

export async function open3d(canvas: HTMLCanvasElement, items: Item[], users: User[], mapCentre: { lat: number; lng: number }, ui: Controls3D): Promise<void> {
  if (!ctx) {
    const renderer = new WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;
    const scene = new Scene();
    scene.background = new Color("#a9c4d8");
    scene.fog = new Fog("#a9c4d8", 350, 1100);
    const camera = new PerspectiveCamera(50, 1, 0.5, 4000);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 4;
    controls.maxDistance = 900;
    scene.add(new HemisphereLight("#dfefff", "#4a5a3a", 1.1));
    scene.add(new AmbientLight("#ffffff", 0.15));
    const sun = new DirectionalLight("#fff3df", 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    scene.add(sun, sun.target);
    const world = new G3();
    scene.add(world);
    ctx = { renderer, scene, camera, controls, world, running: false };
    const resize = () => {
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    window.addEventListener("resize", resize);
    resize();
    (ctx as Ctx & { sun: DirectionalLight }).sun = sun;
  }
  const c = ctx;
  const sun = (c as Ctx & { sun: DirectionalLight }).sun;

  // Area: the core and maybe parcels, every item, plus a margin.
  const all: XY[] = [...CORE, ...MAYBE].flatMap((p) => p.ring);
  for (const it of items) all.push(...itemXY(it));
  const pad = 60;
  let box: Box = {
    x0: Math.min(...all.map((p) => p[0])) - pad, x1: Math.max(...all.map((p) => p[0])) + pad,
    y0: Math.min(...all.map((p) => p[1])) - pad, y1: Math.max(...all.map((p) => p[1])) + pad,
  };
  // Square it so the texture keeps its proportions.
  const side = Math.max(box.x1 - box.x0, box.y1 - box.y0);
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  box = { x0: cx - side / 2, x1: cx + side / 2, y0: cy - side / 2, y1: cy + side / 2 };
  const centre: XY = [cx, cy];

  const grid = sampleGrid(box.x0, box.y0, box.x1, box.y1, STEP);
  let base = Infinity;
  for (const v of grid.h) base = Math.min(base, v);

  // Ground textures: plan alone, and photo + plan.
  const planCanvas = document.createElement("canvas");
  planCanvas.width = planCanvas.height = PX;
  const pg = planCanvas.getContext("2d")!;
  pg.fillStyle = "#5d7a46";
  pg.fillRect(0, 0, PX, PX);
  paintPlan(pg, box, items, users);
  const planTex = new CanvasTexture(planCanvas);
  planTex.colorSpace = SRGBColorSpace;
  planTex.anisotropy = 8;
  const groundMat = new MeshStandardMaterial({ map: planTex, roughness: 0.95 });
  ui.note.textContent = "Loading the aerial photo…";

  let photoTex: CanvasTexture | null = null;
  const photoCanvas = document.createElement("canvas");
  photoCanvas.width = photoCanvas.height = PX;
  const phg = photoCanvas.getContext("2d")!;
  phg.fillStyle = "#5d7a46";
  phg.fillRect(0, 0, PX, PX);
  void paintPhoto(phg, box).then((ok) => {
    if (!ok) {
      ui.note.textContent = "Aerial photo not available here: showing the plan colours. Heights are approximate (30 m data, includes some trees).";
      ui.photo.hidden = true;
      return;
    }
    paintPlan(phg, box, items, users);
    photoTex = new CanvasTexture(photoCanvas);
    photoTex.colorSpace = SRGBColorSpace;
    photoTex.anisotropy = 8;
    ui.photo.hidden = false;
    if (ui.photo.getAttribute("aria-pressed") !== "false") {
      groundMat.map = photoTex;
      groundMat.needsUpdate = true;
    }
    ui.note.textContent = "Photo © Esri. Heights are approximate (30 m data, includes some trees); buildings stand on levelled pads.";
  });
  ui.photo.onclick = () => {
    const on = ui.photo.getAttribute("aria-pressed") === "false";
    ui.photo.setAttribute("aria-pressed", String(on));
    groundMat.map = on && photoTex ? photoTex : planTex;
    groundMat.needsUpdate = true;
  };

  const build = (exag: number) => {
    c.world.clear();
    const ground: Ground = (p) => ((heightAtXY(p) ?? base) - base) * exag;
    const geo = new PlaneGeometry(box.x1 - box.x0, box.y1 - box.y0, grid.nx - 1, grid.ny - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute("position") as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      // Plane rows run from north (top) to south after the rotation.
      const col = i % grid.nx;
      const row = Math.floor(i / grid.nx);
      const j = grid.ny - 1 - row;
      pos.setY(i, (grid.h[j * grid.nx + col]! - base) * exag);
    }
    geo.computeVertexNormals();
    const mesh = new Mesh(geo, groundMat);
    mesh.receiveShadow = true;
    c.world.add(mesh);
    for (const it of items) {
      const k = kindOf(it.kind);
      const o = k.shape === "building" ? building(it, ground, centre) : k.shape === "point" ? tree(it, ground, centre) : fence(it, ground, centre);
      if (o) c.world.add(o);
    }
    return ground;
  };

  let ground = build(Number(ui.exag.value) || 1);
  ui.exOut.textContent = ui.exag.value;
  ui.exag.oninput = () => {
    ui.exOut.textContent = ui.exag.value;
    ground = build(Number(ui.exag.value) || 1);
  };

  // Look at the selected item, or the map centre; from the sea side (south-east), above.
  let target: XY = toXY([mapCentre.lng, mapCentre.lat] as LngLat);
  let dist = 160;
  const f = ui.focus ? items.find((i) => i.id === ui.focus) : undefined;
  if (f) {
    const pts = itemXY(f);
    target = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    dist = 30;
  }
  const ty = ground(target);
  c.controls.target.set(target[0] - centre[0], ty, -(target[1] - centre[1]));
  const dir = new Vector3(0.55, 0.55, 0.62).normalize();
  c.camera.position.copy(c.controls.target).addScaledVector(dir, dist);
  c.controls.update();

  const half = side / 2;
  sun.position.set(half * 0.6, half * 1.2 + 120, half * 0.5);
  sun.target.position.set(0, 0, 0);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -half;
  sc.right = sc.top = half;
  sc.near = 1;
  sc.far = half * 4 + 400;
  sc.updateProjectionMatrix();

  window.dispatchEvent(new Event("resize"));
  if (!c.running) {
    c.running = true;
    const loop = () => {
      if (!c.running) return;
      c.controls.update();
      c.renderer.render(c.scene, c.camera);
      requestAnimationFrame(loop);
    };
    loop();
  }
}

export function close3d(): void {
  if (ctx) ctx.running = false;
}

