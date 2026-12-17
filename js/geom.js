// 平面の計算: 多角形の内外・道（折れ線）までの距離・向き。座標は x が東・y が北の m。

/** 点 (x, y) が多角形 poly（[[x, y], ...]）の中か */
export function inPoly(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function onSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  const x = ax + t * dx, y = ay + t * dy;
  return { d: Math.hypot(px - x, py - y), x, y };
}

/** 道（点の列）のうち (x, y) にいちばん近い点。返す物 {d 距離, x, y, i 何番目の辺か} */
export function nearestOnPath(path, x, y) {
  let best = { d: Infinity, x: NaN, y: NaN, i: 0 };
  if (path.length === 1) return { d: Math.hypot(x - path[0][0], y - path[0][1]), x: path[0][0], y: path[0][1], i: 0 };
  for (let i = 0; i + 1 < path.length; i++) {
    const r = onSeg(x, y, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1]);
    if (r.d < best.d) best = { ...r, i };
  }
  return best;
}

/** 多角形の縁（最後の点と最初の点も結ぶ）のうち、いちばん近い点 */
export function nearestOnRing(poly, x, y) {
  return nearestOnPath([...poly, poly[0]], x, y);
}

/** (x0, y0) から (x1, y1) への向き。北が 0°・東が 90°（時計回り） */
export function bearing(x0, y0, x1, y1) {
  const b = Math.atan2(x1 - x0, y1 - y0) * 180 / Math.PI;
  return (Math.round(b * 1e9) / 1e9 + 360) % 360;
}

const NAMES = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
export function compass8(deg) {
  return NAMES[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/** 道しるべ: 細かい点の列から、曲がり角だけを残す（tol m より小さな曲がりは捨てる）。始めと終わりは残す */
export function simplify(path, tol = 1.5) {
  if (path.length < 3) return path.slice();
  const keep = new Uint8Array(path.length); keep[0] = keep[path.length - 1] = 1;
  const stack = [[0, path.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let far = -1, fd = tol;
    for (let i = a + 1; i < b; i++) { const d = onSeg(path[i][0], path[i][1], path[a][0], path[a][1], path[b][0], path[b][1]).d; if (d > fd) { fd = d; far = i; } }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return path.filter((_, i) => keep[i]);
}

export function pathLength(path) {
  let s = 0;
  for (let i = 0; i + 1 < path.length; i++) s += Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
  return s;
}
