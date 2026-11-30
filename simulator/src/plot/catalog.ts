/**
 * What can be placed on the plan. Sizes are starting points; every placed item
 * can be resized. Building footprints are the post plan, not the roof.
 */
export type Shape = "building" | "zone" | "line" | "point";

/** How the land-use check treats a building: a dwelling-type room, or a farm facility. */
export type Use = "dwelling" | "farm" | "none";

export interface Kind {
  id: string;
  label: string;
  zh: string;
  shape: Shape;
  color: string;
  group: "Buildings" | "Farm" | "Areas" | "Lines" | "Points";
  /** Buildings: length × width (m) and wall height for the 3D view. */
  size?: [number, number];
  height?: number;
  /** Buildings drawn with an existing 3D model. */
  model?: "ciowayan-1" | "amis-house";
  /** Points: radius in metres (tree crown, etc.). */
  radius?: number;
  use: Use;
}

export const KINDS: Kind[] = [
  // Buildings
  { id: "ciowayan-1", label: "Ciowayan 1號", zh: "Ciowayan 1號", shape: "building", color: "#e0a24a", group: "Buildings", size: [5.5, 3.5], height: 3.1, model: "ciowayan-1", use: "dwelling" },
  { id: "amis-house", label: "Thatched house", zh: "茅草屋", shape: "building", color: "#d8b25e", group: "Buildings", size: [4.2, 3.0], height: 3.3, model: "amis-house", use: "dwelling" },
  { id: "house", label: "House / room", zh: "房屋", shape: "building", color: "#e6c07a", group: "Buildings", size: [6, 4], height: 3.2, use: "dwelling" },
  { id: "kitchen", label: "Kitchen", zh: "廚房", shape: "building", color: "#f0a36b", group: "Buildings", size: [4, 3], height: 3, use: "dwelling" },
  { id: "toilet", label: "Toilet / shower", zh: "廁所／淋浴", shape: "building", color: "#9fc3e0", group: "Buildings", size: [2, 1.5], height: 2.4, use: "dwelling" },
  { id: "workshop", label: "Workshop", zh: "工作坊", shape: "building", color: "#c9a27a", group: "Buildings", size: [8, 5], height: 3.5, use: "dwelling" },
  { id: "container", label: "Container", zh: "貨櫃", shape: "building", color: "#b07a5a", group: "Buildings", size: [6.06, 2.44], height: 2.6, use: "dwelling" },
  { id: "deck", label: "Platform / deck", zh: "平台", shape: "building", color: "#c8b08c", group: "Buildings", size: [4, 4], height: 0.5, use: "none" },
  // Farm buildings
  { id: "coop", label: "Chicken coop", zh: "雞舍", shape: "building", color: "#f2d16b", group: "Farm", size: [3, 2], height: 2, use: "farm" },
  { id: "sheep-shed", label: "Sheep shelter", zh: "羊舍", shape: "building", color: "#e8e1cf", group: "Farm", size: [5, 3], height: 2.4, use: "farm" },
  { id: "shed", label: "Storage shed", zh: "工具間", shape: "building", color: "#a89a86", group: "Farm", size: [3, 2.5], height: 2.4, use: "farm" },
  { id: "tank", label: "Water tank", zh: "水塔", shape: "building", color: "#6fb6d8", group: "Farm", size: [2, 2], height: 2.2, use: "farm" },
  { id: "nursery", label: "Shade / nursery house", zh: "網室", shape: "building", color: "#8fd0a0", group: "Farm", size: [10, 5], height: 2.8, use: "farm" },
  // Areas
  { id: "garden", label: "Vegetable garden", zh: "菜園", shape: "zone", color: "#7ccf6b", group: "Areas", use: "none" },
  { id: "roselle", label: "Roselle field", zh: "洛神花田", shape: "zone", color: "#d9536f", group: "Areas", use: "none" },
  { id: "chicken-run", label: "Chicken run", zh: "雞場", shape: "zone", color: "#e8c34f", group: "Areas", use: "none" },
  { id: "pasture", label: "Sheep pasture", zh: "羊的牧地", shape: "zone", color: "#b7d77a", group: "Areas", use: "none" },
  { id: "orchard", label: "Orchard / fruit trees", zh: "果樹區", shape: "zone", color: "#5fae5a", group: "Areas", use: "none" },
  { id: "bamboo", label: "Bamboo grove", zh: "竹林", shape: "zone", color: "#3f9a63", group: "Areas", use: "none" },
  { id: "forest", label: "Forest to keep", zh: "保留林", shape: "zone", color: "#2f6f46", group: "Areas", use: "none" },
  { id: "pond", label: "Pond", zh: "水池", shape: "zone", color: "#4a90c8", group: "Areas", use: "none" },
  { id: "gathering", label: "Gathering place", zh: "聚會場", shape: "zone", color: "#e39a4f", group: "Areas", use: "none" },
  { id: "parking", label: "Parking", zh: "停車", shape: "zone", color: "#9aa0a6", group: "Areas", use: "none" },
  { id: "no-build", label: "Keep clear", zh: "不建區", shape: "zone", color: "#e05a5a", group: "Areas", use: "none" },
  { id: "area", label: "Other area", zh: "其他區域", shape: "zone", color: "#b48ad6", group: "Areas", use: "none" },
  // Lines
  { id: "path", label: "Footpath", zh: "步道", shape: "line", color: "#f3e2b8", group: "Lines", use: "none" },
  { id: "track", label: "Track / road", zh: "車道", shape: "line", color: "#d9c39a", group: "Lines", use: "none" },
  { id: "fence", label: "Fence", zh: "圍籬", shape: "line", color: "#c07f4a", group: "Lines", use: "none" },
  { id: "water", label: "Water pipe", zh: "水管", shape: "line", color: "#5ab4f0", group: "Lines", use: "none" },
  { id: "power", label: "Power line", zh: "電線", shape: "line", color: "#ffd84a", group: "Lines", use: "none" },
  { id: "ditch", label: "Drain / ditch", zh: "排水溝", shape: "line", color: "#6f8fc8", group: "Lines", use: "none" },
  { id: "measure", label: "Measure", zh: "量距離", shape: "line", color: "#ffffff", group: "Lines", use: "none" },
  // Points
  { id: "tree", label: "Big tree", zh: "大樹", shape: "point", color: "#3c8f4f", group: "Points", radius: 4, use: "none" },
  { id: "spring", label: "Spring / well", zh: "水源", shape: "point", color: "#4fb0e8", group: "Points", radius: 1, use: "none" },
  { id: "gate", label: "Gate / entrance", zh: "入口", shape: "point", color: "#f3ece1", group: "Points", radius: 1, use: "none" },
  { id: "note", label: "Note", zh: "備註", shape: "point", color: "#ff9f43", group: "Points", radius: 1, use: "none" },
];

export const KIND = new Map(KINDS.map((k) => [k.id, k]));
export const kindOf = (id: string): Kind => KIND.get(id) ?? KINDS.find((k) => k.id === "area")!;
export const GROUPS = ["Buildings", "Farm", "Areas", "Lines", "Points"] as const;
