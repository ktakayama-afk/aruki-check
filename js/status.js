// 画面のいちばん上の 1 行（今の状態）を決める。画面に依らない計算だけ（テストできる）。
import { locate } from './site.js';
import { compass8 } from './geom.js';

/** 決めた値（理由は README の「決めたこと」） */
export const LIMITS = {
  coarse: 10,    // GPS の精度がこの m より悪いと「位置が粗い」。跡にも入れない
  siteEdge: 3,   // 敷地の縁までこの m より近いと知らせる
  arrive: 5,     // 計画の点にこの m まで近づいたら次の点へ／歩き始めの点にこの m 以内で「戻れています」
};

const m = d => Math.round(d);

/** 返す物 {level, text, alarm, loc}。level: wait 待ち／coarse 位置が粗い／site-out 敷地の外／out 区画の外／edge 敷地の縁が近い／in 中 */
export function judge({ site, name, x, y, acc, percent, walking }) {
  if (!site) return { level: 'wait', text: '現場の設定（現場.json）を読み込んでください', alarm: false };
  if (!name) return { level: 'wait', text: '区画を選んでください', alarm: false };
  if (x == null || y == null) return { level: 'wait', text: '位置を待っています…（空の開けた所で）', alarm: false };
  const loc = locate(site, name, x, y);
  if (acc > LIMITS.coarse) return { level: 'coarse', loc, alarm: false, text: `位置が粗い（±${m(acc)} m）。中か外かは言えません。空の開けた所で少し待つ` };
  const pct = `撮れた見込み ${percent >= 1 ? 100 : Math.floor(percent * 100)} %`;
  if (!loc.inSite) return { level: 'site-out', loc, alarm: !!walking, text: `敷地の外に ${m(loc.siteOutBy)} m 出ています → ${compass8(loc.siteBackBearing)}へ戻る` };
  if (!loc.inSection) return { level: 'out', loc, alarm: !!walking, text: `区画 ${name} の外に ${m(loc.outBy)} m 出ています → ${compass8(loc.backBearing)}へ戻る` };
  if (loc.siteEdge != null && loc.siteEdge < LIMITS.siteEdge) return { level: 'edge', loc, alarm: false, text: `敷地の縁まで ${m(loc.siteEdge)} m（区画 ${name} の中・${pct}）` };
  const plan = loc.planDist == null ? '' : `・計画の道から ${m(loc.planDist)} m`;
  return { level: 'in', loc, alarm: false, text: `区画 ${name} の中${plan}・${pct}` };
}

/** 計画の道の「次の点」の番号。今の点に arrive m まで近づいたら次へ。最後の点で止まる */
export function advanceTarget(route, idx, x, y) {
  while (idx < route.length - 1 && Math.hypot(route[idx][0] - x, route[idx][1] - y) <= LIMITS.arrive) idx++;
  return idx;
}
