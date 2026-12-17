// 現場の設定（現場.json）を読む。形は Mac の道具（tengun/site.py）と同じ。
// 区画は「範囲」（多角形）か「計画の道」＋「幅_m」（道からこの幅の内側）。両方あれば範囲が区画、計画の道は道しるべ。
import { zoneOf } from './geo.js';
import { inPoly, nearestOnPath, nearestOnRing, bearing, simplify } from './geom.js';

const isPts = (a, n) => Array.isArray(a) && a.length >= n && a.every(p => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite));

/** 現場.json の文字 → 設定。書き方の誤りは、日本語の言葉の Error で返す */
export function parseSite(text) {
  let raw;
  try { raw = JSON.parse(text); } catch (e) { throw new Error(`現場.json が読めません（JSON の書き方の誤り）: ${e.message}`); }
  if (!raw || typeof raw !== 'object' || !raw['区画'] || !Object.keys(raw['区画']).length) throw new Error('現場.json に「区画」がありません（区画の範囲か計画の道が要ります）');
  const epsg = Number(raw.epsg ?? 6677);
  zoneOf(epsg);
  const sections = {};
  for (const [name, s] of Object.entries(raw['区画'])) {
    const poly = s['範囲'] ?? null, route = s['計画の道'] ?? null;
    if (!poly && !route) throw new Error(`現場.json の区画 ${name} に「範囲」も「計画の道」もありません`);
    if (poly && !isPts(poly, 3)) throw new Error(`現場.json の区画 ${name} の「範囲」は 3 点以上の [x, y] で書いてください`);
    if (route && !isPts(route, 1)) throw new Error(`現場.json の区画 ${name} の「計画の道」は [x, y] の列で書いてください`);
    // marks = 道しるべ（番号を振る曲がり角）。計画の道が 1 m おきの細かい点でも、番号は角だけにする
    sections[name] = { name, poly, route, marks: route ? simplify(route) : null, width: Number(s['幅_m'] ?? 10) };
  }
  if (raw['敷地'] && !isPts(raw['敷地'], 3)) throw new Error('現場.json の「敷地」は 3 点以上の [x, y] で書いてください');
  return {
    name: String(raw['現場'] ?? ''), epsg, sections,
    boundary: raw['敷地'] ?? null,
    exclude: Object.entries(raw['除外'] ?? {}).map(([name, poly]) => ({ name, poly })),
    towers: (raw['鉄塔'] ?? []).filter(t => Number.isFinite(t.x) && Number.isFinite(t.y)).map(t => ({ name: String(t['名前'] ?? ''), x: t.x, y: t.y, r: Number(t['半径_m'] ?? 0) })),
  };
}

/** 升の中心 (x, y) が区画の升か（敷地の外・除外の中は外す）。tengun/site.py の section_mask と同じ決まり */
export function inSectionArea(site, name, x, y) {
  const s = site.sections[name];
  const inside = s.poly ? inPoly(s.poly, x, y) : nearestOnPath(s.route, x, y).d <= s.width;
  if (!inside) return false;
  if (site.boundary && !inPoly(site.boundary, x, y)) return false;
  return !site.exclude.some(e => inPoly(e.poly, x, y));
}

/** 区画を囲む点（升目を置く範囲・地図の最初の見え方を決める） */
export function sectionPoints(site, name) {
  const s = site.sections[name];
  if (s.poly) return s.poly;
  const w = s.width;
  return s.route.flatMap(([x, y]) => [[x + w, y + w], [x - w, y - w], [x + w, y - w], [x - w, y + w]]);
}

/** 今の位置 (x, y) が区画 name のどこか。
 *  inSection 中か／outBy 外に出た m／backBearing 戻る向き／planDist 計画の道から m（道が無ければ null）
 *  inSite 敷地の中か／siteOutBy・siteBackBearing 敷地の外に出た m と戻る向き／siteEdge 敷地の縁まで m／inExclude 除外の名前 */
export function locate(site, name, x, y) {
  const s = site.sections[name], r = { inSite: true, siteOutBy: 0, siteBackBearing: null, siteEdge: null, inExclude: null };
  if (site.boundary) {
    const e = nearestOnRing(site.boundary, x, y);
    r.inSite = inPoly(site.boundary, x, y);
    if (r.inSite) r.siteEdge = e.d; else { r.siteOutBy = e.d; r.siteBackBearing = bearing(x, y, e.x, e.y); }
  }
  r.inExclude = site.exclude.find(e => inPoly(e.poly, x, y))?.name ?? null;
  const plan = s.route ? nearestOnPath(s.route, x, y) : null;
  r.planDist = plan ? plan.d : null;
  let inside, edge;
  if (s.poly) { inside = inPoly(s.poly, x, y); edge = nearestOnRing(s.poly, x, y); r.outBy = inside ? 0 : edge.d; }
  else { inside = plan.d <= s.width; edge = plan; r.outBy = inside ? 0 : plan.d - s.width; }
  r.inSection = inside && r.inSite;
  r.backBearing = inside ? null : bearing(x, y, edge.x, edge.y);
  return r;
}
