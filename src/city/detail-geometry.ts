import type { BuildingDetailPlan, DetailFacade } from './building-detail-types.ts';

export type DetailMaterial = 'body' | 'glass' | 'warm' | 'cool' | 'neon' | 'spill';
export interface DetailGeometryBatch {
  key: string; material: DetailMaterial; x: number; z: number;
  positions: number[]; normals: number[]; indices: number[]; colors: number[]; uvs: number[];
}
export interface DetailGeometry {
  batches: DetailGeometryBatch[]; buildings: number; facades: number; windows: number; signs: number; triangles: number;
}
export const SIGN_COLORS = ['#4DE8E4', '#F66CBA', '#FFBC68', '#9CE9FF', '#E1B2F9', '#BFF1CB'] as const;
export const SIGN_WORDS = [
  ['夜航', 'NIGHT FERRY'], ['沪上电讯', 'SIGNAL HOUSE'], ['霓虹食堂', 'NIGHT MARKET'],
  ['临江旅社', 'RIVER MOTEL'], ['云端修理', 'CIRCUIT LAB'], ['雾港咖啡', 'FOG HARBOR'],
] as const;
type P3 = [number, number, number];
type RGB = [number, number, number];
type UVRect = [number, number, number, number];
const TILE = 512, ATLAS = 1024;
const WHITE: RGB = [1, 1, 1];
const rgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
const swatch = (index: number): UVRect => [(index * 64 + 12) / ATLAS, 784 / ATLAS, (index * 64 + 52) / ATLAS, 816 / ATLAS];
const interior = (index: number): UVRect => [(512 + index % 8 * 64 + 2) / ATLAS, 770 / ATLAS, (512 + index % 8 * 64 + 62) / ATLAS, 830 / ATLAS];
const blankUV: UVRect = [0, 0, 0, 0];
const colors = {
  masonry: { wall: rgb('#ACA495'), trim: rgb('#C5BAA4'), frame: rgb('#394E52'), accent: rgb('#633F4C') },
  glass: { wall: rgb('#354F5E'), trim: rgb('#789197'), frame: rgb('#66858D'), accent: rgb('#374A67') },
  concrete: { wall: rgb('#788080'), trim: rgb('#ADB2AA'), frame: rgb('#3B5157'), accent: rgb('#775853') },
};
const metal = rgb('#31434A'), housing = rgb('#102029');
function hash(value: string): number {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) result = Math.imul(result ^ value.charCodeAt(i), 16777619);
  return result >>> 0;
}
function emptyBatch(key: string, material: DetailMaterial, x: number, z: number): DetailGeometryBatch {
  return { key, material, x, z, positions: [], normals: [], indices: [], colors: [], uvs: [] };
}

/** Local coordinates are along the source edge, up, and toward its supplied outside. */
function facadeBuilder(face: DetailFacade) {
  const length = Math.hypot(face.b[0] - face.a[0], face.b[1] - face.a[1]);
  const tx = (face.b[0] - face.a[0]) / length, tz = (face.b[1] - face.a[1]) / length;
  const nx = face.normal[0], nz = face.normal[1];
  const x = Math.floor((face.a[0] + face.b[0]) / 2 / TILE) * TILE;
  const z = Math.floor((face.a[1] + face.b[1]) / 2 / TILE) * TILE;
  const batches = new Map<DetailMaterial, DetailGeometryBatch>();
  const world = (u: number, depth: number): [number, number] => [face.a[0] + tx * u + nx * depth, face.a[1] + tz * u + nz * depth];
  const quad = (material: DetailMaterial, points: P3[], normal: P3, color: RGB = WHITE, uv = blankUV) => {
    let batch = batches.get(material);
    if (!batch) { batch = emptyBatch(`${x}:${z}:${material}`, material, x, z); batches.set(material, batch); }
    const offset = batch.positions.length / 3;
    const n: P3 = [tx * normal[0] + nx * normal[2], normal[1], tz * normal[0] + nz * normal[2]];
    const vertices: P3[] = points.map(([u, y, d]) => [face.a[0] + tx * u + nx * d - x, y, face.a[1] + tz * u + nz * d - z]);
    for (const point of vertices) {
      batch.positions.push(...point); batch.normals.push(...n); batch.colors.push(...color, 1);
    }
    batch.uvs.push(uv[0], uv[3], uv[2], uv[3], uv[2], uv[1], uv[0], uv[1]);
    const [a, b, c] = vertices;
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const dot = (ab[1] * ac[2] - ab[2] * ac[1]) * n[0] + (ab[2] * ac[0] - ab[0] * ac[2]) * n[1] + (ab[0] * ac[1] - ab[1] * ac[0]) * n[2];
    batch.indices.push(...(dot >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map(i => offset + i));
  };
  const panel = (material: DetailMaterial, left: number, bottom: number, right: number, top: number, depth: number, color: RGB = WHITE, uv = blankUV) => {
    if (right <= left || top <= bottom) return;
    // Source endpoints are canonical, so their tangent need not be screen-right outside.
    const readableUV: UVRect = tx * nz - tz * nx > 0 ? [uv[2], uv[1], uv[0], uv[3]] : uv;
    quad(material, [[left, bottom, depth], [right, bottom, depth], [right, top, depth], [left, top, depth]], [0, 0, 1], color, readableUV);
  };
  const box = (left: number, bottom: number, right: number, top: number, back: number, front: number, color: RGB) => {
    if (right <= left || top <= bottom || front <= back) return;
    panel('body', left, bottom, right, top, front, color);
    quad('body', [[right, bottom, back], [left, bottom, back], [left, top, back], [right, top, back]], [0, 0, -1], color);
    quad('body', [[left, bottom, back], [left, bottom, front], [left, top, front], [left, top, back]], [-1, 0, 0], color);
    quad('body', [[right, bottom, front], [right, bottom, back], [right, top, back], [right, top, front]], [1, 0, 0], color);
    quad('body', [[left, top, front], [right, top, front], [right, top, back], [left, top, back]], [0, 1, 0], color);
    quad('body', [[left, bottom, back], [right, bottom, back], [right, bottom, front], [left, bottom, front]], [0, -1, 0], color);
  };
  /** A single 24-triangle extruded ring includes the visible reveals, but no buried back. */
  const frame = (left: number, bottom: number, right: number, top: number, thick: number, back: number, front: number, color: RGB) => {
    const il = left + thick, ir = right - thick, ib = bottom + thick, it = top - thick;
    panel('body', left, bottom, il, top, front, color); panel('body', ir, bottom, right, top, front, color);
    panel('body', il, bottom, ir, ib, front, color); panel('body', il, it, ir, top, front, color);
    for (const [u, sign] of [[left, -1], [right, 1], [il, 1], [ir, -1]]) {
      const lower = u === left || u === right ? bottom : ib, upper = u === left || u === right ? top : it;
      quad('body', [[u, lower, back], [u, lower, front], [u, upper, front], [u, upper, back]], [sign, 0, 0], color);
    }
    for (const [y, sign] of [[bottom, -1], [top, 1], [ib, 1], [it, -1]]) {
      const l = y === bottom || y === top ? left : il, r = y === bottom || y === top ? right : ir;
      quad('body', [[l, y, back], [r, y, back], [r, y, front], [l, y, front]], [0, sign, 0], color);
    }
  };
  return { batches, length, world, quad, panel, box, frame };
}

function facadeGeometry(face: DetailFacade, groundBlocked: (x: number, z: number) => boolean) {
  const builder = facadeBuilder(face), { length, panel, box, frame } = builder;
  const palette = colors[face.style], columns = Math.max(1, Math.min(16, Math.floor(face.columns)));
  const bay = length / columns, seed = hash(face.id), colorIndex = ((face.signIndex % SIGN_COLORS.length) + SIGN_COLORS.length) % SIGN_COLORS.length;
  const neonUV = swatch(colorIndex), edge = .045;
  let windows = 0, signs = 0;
  // This opaque skin covers the lower legacy checker facade before adding reveals.
  panel('body', edge, face.minY, length - edge, face.maxY, .04, palette.wall);
  box(edge, face.minY, length - edge, Math.min(face.maxY, face.minY + .26), .041, .17, metal);

  for (let row = 0; row < Math.min(6, Math.floor(face.rows)); row++) {
    const bottom = 4.2 + row * 3.4, top = bottom + 2.2;
    if (bottom < face.minY || top > face.maxY + 1e-8) continue;
    for (let col = 0; col < columns; col++) {
      const centre = (col + .5) * bay, width = Math.min(face.style === 'glass' ? bay - .24 : bay * .57, 3.4);
      const left = centre - width / 2, right = centre + width / 2;
      const variant = (seed + col * 37 + row * 59 + row * col * 13) % 17;
      const light: DetailMaterial = variant < 5 ? 'warm' : variant < 8 ? 'cool' : 'glass';
      panel(light, left + .06, bottom + .06, right - .06, top - .06, .066, WHITE, interior(variant));
      frame(left, bottom, right, top, face.style === 'glass' ? .065 : .105, .052, face.style === 'masonry' ? .205 : .158, palette.frame);
      box(centre - .03, bottom + .06, centre + .03, top - .06, .068, .152, palette.frame);
      if (face.style === 'glass') {
        box(left + .06, top - .52, right - .06, top - .465, .068, .14, palette.frame);
      } else {
        box(left - .08, bottom, right + .08, bottom + .105, .041, .29, palette.trim);
        if (face.style === 'masonry') box(left - .08, top - .12, right + .08, top, .041, .245, palette.trim);
        else box(left - .035, top - .10, right + .035, top, .041, .29, palette.trim);
      }
      windows++;
    }
  }

  for (let i = 0; i <= columns; i++) {
    const u = Math.max(.15, Math.min(length - .15, i * bay));
    if (face.style === 'masonry') {
      box(u - .11, face.minY + .26, u + .11, face.maxY, .042, .19, palette.trim);
      if (face.maxY >= 4.2) box(u - .14, 3.74, u + .14, 4.1, .042, .25, palette.trim);
    } else if (face.style === 'glass') box(u - .034, face.minY + .26, u + .034, face.maxY, .042, .17, palette.trim);
    else panel('body', u - .02, face.minY + .26, u + .02, face.maxY, .043, metal);
  }
  const cornice = (bottom: number, top: number, projection: number) => {
    const hasBlade = length >= 16 && face.maxY >= 9.5;
    if (hasBlade && top > 4.45 && bottom < 8.705) {
      box(edge, bottom, .22, top, .041, projection, palette.trim);
      box(1.04, bottom, length - edge, top, .041, projection, palette.trim);
    } else box(edge, bottom, length - edge, top, .041, projection, palette.trim);
  };
  for (let y = 4.15; y < face.maxY - .04; y += 3.4) {
    cornice(y - (face.style === 'masonry' ? .14 : .045), y + .045, face.style === 'glass' ? .16 : .3);
    if (face.style === 'masonry' && y > 4.2) cornice(y - .23, y - .145, .22);
  }

  const shopBottom = face.minY + .32, shopTop = 2.82;
  if (shopBottom < shopTop - 1) {
    for (let col = 0; col < columns; col++) {
      const centre = (col + .5) * bay, width = Math.min(bay - .45, 6.5), left = centre - width / 2, right = centre + width / 2;
      panel(col % 3 === 0 ? 'cool' : 'warm', left + .06, shopBottom + .06, right - .06, shopTop - .06, .064, WHITE, interior(4 + col % 4));
      frame(left, shopBottom, right, shopTop, .085, .048, .165, metal);
      const doorLeft = centre - Math.min(.65, width / 3), doorRight = centre + Math.min(.65, width / 3);
      if (col === Math.floor(columns / 2)) {
        box(doorLeft, shopBottom, doorLeft + .055, shopTop - .14, .069, .185, palette.frame);
        box(doorRight - .055, shopBottom, doorRight, shopTop - .14, .069, .185, palette.frame);
        box(doorRight - .16, shopBottom + .78, doorRight - .125, shopBottom + 1.14, .18, .26, palette.trim);
        box(doorLeft, shopBottom, doorRight, shopBottom + .025, .065, .23, palette.trim);
      } else box(centre - .03, shopBottom + .07, centre + .03, shopTop - .07, .07, .16, palette.frame);
      box(left - .08, 3.055, right + .08, 3.16, .06, .69, palette.accent);
      box(left - .08, 3.04, right + .08, 3.075, .61, .69, metal);
      if (col % 2 === 0) panel('neon', left + .04, 3.068, right - .04, 3.10, .696, WHITE, neonUV);
    }
  }

  const signWidth = Math.min(7.2, length * .38), signCentre = Math.min(length - signWidth / 2 - .28, (Math.floor(columns / 2) + .5) * bay);
  if (face.maxY >= 4.12) {
    const left = signCentre - signWidth / 2, right = signCentre + signWidth / 2;
    box(left - .035, 3.16, right + .035, 4.04, .047, .275, housing);
    panel('neon', left, 3.20, right, 4.0, .282, WHITE, [2 / ATLAS, (colorIndex * 128 + 2) / ATLAS, 766 / ATLAS, (colorIndex * 128 + 126) / ATLAS]);
    panel('neon', left, 3.165, right, 3.19, .292, WHITE, neonUV);
    panel('neon', left, 4.007, right, 4.032, .292, WHITE, neonUV);
    signs++;
    if (length >= 16 && face.maxY >= 9.5) {
      const u = .63, bottom = 4.5, top = 8.66, vertical = colorIndex % 3;
      box(u - .355, bottom - .045, u + .355, top + .045, .065, .275, housing);
      panel('neon', u - .315, bottom, u + .315, top, .282, WHITE, [(768 + vertical * 80 + 2) / ATLAS, 2 / ATLAS, (768 + vertical * 80 + 78) / ATLAS, 510 / ATLAS]);
      panel('neon', u - .35, bottom, u - .329, top, .292, WHITE, neonUV);
      signs++;
    }
    // A short service light at a high cornice rather than emissive wall-sized surfaces.
    const stripY = Math.min(face.maxY - .17, 10.67);
    if (stripY > 4.3) panel('neon', .3, stripY, Math.min(length - .3, length * .7), stripY + .035, .299, WHITE, neonUV);
  }
  if (face.style === 'concrete' && face.maxY > 10) {
    for (let i = 0; i < 2; i++) {
      const u = (i === 0 ? .5 : columns - .5) * bay, y = 6.61 + i * 3.4;
      if (y + .43 > face.maxY) continue;
      box(u - .37, y, u + .37, y + .43, .046, .28, palette.trim);
      for (let slat = 0; slat < 5; slat++) panel('body', u - .30, y + .07 + slat * .057, u + .30, y + .092 + slat * .057, .284, metal);
      box(u + .31, y - .08, u + .34, y, .043, .13, metal);
    }
  }
  if (face.roofY >= face.maxY && face.roofY <= 45) {
    box(edge, face.roofY - .26, length - edge, face.roofY - .13, .041, .20, palette.trim);
    box(edge, face.roofY - .13, length - edge, face.roofY, .041, .29, palette.trim);
  }

  // Authored soft light spill: every 25 cm of its entire support must be dry clear ground.
  const spillHalf = Math.min(signWidth / 2, 3.2), l = signCentre - spillHalf, r = signCentre + spillHalf, near = .55, far = 4.4;
  let clear = signs > 0;
  for (let u = l; clear && u <= r + .25; u += .25) for (let d = near; clear && d <= far + .25; d += .25) {
    const [px, pz] = builder.world(Math.min(u, r), Math.min(d, far));
    if (groundBlocked(px, pz)) clear = false;
  }
  if (clear) builder.quad('spill', [[l, .13, near], [r, .13, near], [r, .13, far], [l, .13, far]], [0, 1, 0], rgb(SIGN_COLORS[colorIndex]), [2 / ATLAS, 834 / ATLAS, 510 / ATLAS, 1022 / ATLAS]);
  return { batches: [...builder.batches.values()], windows, signs };
}

export function buildDetailGeometry(plan: BuildingDetailPlan, groundBlocked: (x: number, z: number) => boolean): DetailGeometry {
  const batches = new Map<string, DetailGeometryBatch>(), buildings = new Set<string>(), ids = new Set<string>();
  let facades = 0, windows = 0, signs = 0, triangles = 0;
  for (const face of plan.facades) {
    if (ids.has(face.id) || facades >= 80 || !colors[face.style] ||
      ![...face.a, ...face.b, ...face.normal, face.minY, face.maxY, face.roofY, face.columns, face.rows, face.signIndex].every(Number.isFinite) ||
      Math.hypot(face.b[0] - face.a[0], face.b[1] - face.a[1]) < 8 || Math.abs(Math.hypot(...face.normal) - 1) > 1e-6 ||
      face.minY < 0 || face.maxY <= face.minY || face.columns < 1 || face.rows < 0) continue;
    const next = facadeGeometry(face, groundBlocked), count = next.batches.reduce((sum, batch) => sum + batch.indices.length / 3, 0);
    const added = next.batches.filter(batch => !batches.has(batch.key)).length;
    if (triangles + count > 300000 || batches.size + added >= 160 || windows + next.windows > 3600) continue;
    for (const batch of next.batches) {
      const target = batches.get(batch.key);
      if (!target) { batches.set(batch.key, batch); continue; }
      const offset = target.positions.length / 3;
      for (const value of batch.positions) target.positions.push(value);
      for (const value of batch.normals) target.normals.push(value);
      for (const value of batch.colors) target.colors.push(value);
      for (const value of batch.uvs) target.uvs.push(value);
      for (const value of batch.indices) target.indices.push(value + offset);
    }
    ids.add(face.id); buildings.add(face.buildingId); facades++; windows += next.windows; signs += next.signs; triangles += count;
  }
  return { batches: [...batches.values()], buildings: buildings.size, facades, windows, signs, triangles };
}
