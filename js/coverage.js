// 撮れた見込み: 区画を 2 m の升に切り、歩いた跡から 10 m 以内に中心が入った升を「撮れた見込み」（緑）にする。
// 升の置き方は Mac の道具（tengun/grid.py の Grid.around）と同じ。物の陰は分からないので、あくまで見込み。
import { inSectionArea, sectionPoints } from './site.js';

export const CELL = 2, REACH = 10, GAP = 30;

/** 区画の升目。mask[i]=1 が区画の升（i = iy * nx + ix。iy は北向き）。total = 区画の升の数 */
export function makeGrid(site, name, cell = CELL) {
  const pts = sectionPoints(site, name);
  const lo = [0, 1].map(k => Math.floor((Math.min(...pts.map(p => p[k])) - cell) / cell) * cell);
  const hi = [0, 1].map(k => Math.ceil((Math.max(...pts.map(p => p[k])) + cell) / cell) * cell);
  const nx = Math.max(1, Math.round((hi[0] - lo[0]) / cell)), ny = Math.max(1, Math.round((hi[1] - lo[1]) / cell));
  const g = { x0: lo[0], y0: lo[1], cell, nx, ny, mask: new Uint8Array(nx * ny), total: 0 };
  for (let i = 0; i < nx * ny; i++) {
    const [x, y] = cellCenter(g, i);
    if (inSectionArea(site, name, x, y)) { g.mask[i] = 1; g.total++; }
  }
  return g;
}

export const cellCenter = (g, i) => [g.x0 + (i % g.nx + 0.5) * g.cell, g.y0 + (Math.floor(i / g.nx) + 0.5) * g.cell];
export const newCover = g => new Uint8Array(g.nx * g.ny);

/** (ax, ay)→(bx, by) と歩いた 1 区間から reach m 以内の升を緑（1）にする */
export function paintSegment(g, cover, ax, ay, bx, by, reach = REACH) {
  const c = g.cell, dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const ix0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - g.x0) / c)), ix1 = Math.min(g.nx - 1, Math.floor((Math.max(ax, bx) + reach - g.x0) / c));
  const iy0 = Math.max(0, Math.floor((Math.min(ay, by) - reach - g.y0) / c)), iy1 = Math.min(g.ny - 1, Math.floor((Math.max(ay, by) + reach - g.y0) / c));
  for (let iy = iy0; iy <= iy1; iy++) for (let ix = ix0; ix <= ix1; ix++) {
    const i = iy * g.nx + ix;
    if (!g.mask[i] || cover[i]) continue;
    const x = g.x0 + (ix + 0.5) * c, y = g.y0 + (iy + 0.5) * c;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= reach) cover[i] = 1;
  }
}

/** 歩いた跡（[[x, y], ...]）を塗る。GAP m より離れた 2 点は、間を歩いたか分からないので線でつながない */
export function paintTrack(g, cover, pts, reach = REACH) {
  for (let i = 0; i < pts.length; i++) {
    const [bx, by] = pts[i], a = i ? pts[i - 1] : null;
    if (a && Math.hypot(bx - a[0], by - a[1]) <= GAP) paintSegment(g, cover, a[0], a[1], bx, by, reach);
    else paintSegment(g, cover, bx, by, bx, by, reach);
  }
}

/** 区画の升のうち緑の割合（0〜1） */
export function percent(g, cover) {
  if (!g.total) return 0;
  let n = 0;
  for (let i = 0; i < cover.length; i++) n += g.mask[i] & cover[i];
  return n / g.total;
}

/** (x, y) からいちばん近い赤（まだの升）の中心。赤が無ければ null */
export function nearestRed(g, cover, x, y) {
  let best = null;
  for (let i = 0; i < cover.length; i++) {
    if (!g.mask[i] || cover[i]) continue;
    const [cx, cy] = cellCenter(g, i), d = Math.hypot(cx - x, cy - y);
    if (!best || d < best.d) best = { x: cx, y: cy, d };
  }
  return best;
}
