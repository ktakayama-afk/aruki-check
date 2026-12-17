// 画面をつなぐ所。位置を受ける → 判定（status.js）→ 帯・下の 4 つ・地図（map.js）を描き直す。
// 計算は geo / geom / site / coverage / status にあり、ここには画面の動きだけを書く（索引は INDEX.md）。
import { toXY } from './geo.js';
import { bearing, compass8 } from './geom.js';
import { parseSite, sectionPoints } from './site.js';
import { makeGrid, newCover, paintSegment, paintTrack, percent, nearestRed, GAP } from './coverage.js';
import { judge, advanceTarget, LIMITS } from './status.js';
import { makeStore } from './store.js';
import { toGpx } from './gpx.js';
import { MapView } from './map.js';
import { hashData, decodeSite } from './share.js';
import { unlockSound, alarm, keepAwake, letSleep, startCompass, giveFile } from './device.js';

const $ = id => document.getElementById(id);
const pc = p => p >= 1 ? 100 : Math.floor(p * 100);   // 赤が 1 升でも残っていれば 100 % と言わない
const store = makeStore();
const st = {
  site: null, name: null, grid: null, cover: null,
  track: [], trackXY: [],          // 跡（残す形 [時刻, 緯度, 経度, 精度] と、地図の m）
  pos: null, posAt: 0, geoErr: null, compass: null,
  walking: false, targetIdx: 0, done: null, notice: null,   // notice = QR で設定を読んだ知らせ（区画を選ぶまで出す）
  headingUp: store.pref('headingUp', false), follow: true,
  sound: store.pref('sound', true), wake: '', lastAlarm: 0, unsaved: 0, compassAt: 0,
};
const map = new MapView($('map'), pan => { if (pan) st.follow = false; draw(); });
map.useTiles = store.pref('tiles', true); map.onTile = () => draw();

// ---------- 現場の設定 ----------
function setSite(text, save) {
  const site = parseSite(text);   // 誤りは Error（日本語）
  if (save && !store.saveSite(text)) throw new Error('この iPad に設定を残せませんでした（空きが足りません）');
  st.site = site; st.name = null; st.grid = null; st.walking = false; st.done = null;
  const box = $('secs'); box.querySelectorAll('button').forEach(b => b.remove());
  for (const name of Object.keys(site.sections)) {
    const b = document.createElement('button'); b.textContent = name; b.dataset.name = name; b.onclick = () => selectSection(name); box.append(b);
  }
  $('siteName').textContent = `現場: ${site.name || '（名前なし）'}・区画 ${Object.keys(site.sections).join(' ')}`;
  fitAll();
  if (st.rawPos) onPos(st.rawPos); else render();
}
function fitAll() {
  if (!st.site) return;
  map.resize();
  const pts = st.name && !st.fitSite ? sectionPoints(st.site, st.name) : [...(st.site.boundary || []), ...Object.keys(st.site.sections).flatMap(n => sectionPoints(st.site, n))];
  map.fit(pts); st.follow = false;
}
async function readFile(input) {
  const f = input.files[0]; input.value = '';
  if (!f) return;
  try { setSite(await f.text(), true); $('menu').hidden = true; }
  catch (e) { window.alert(e.message); }
}

// ---------- 区画・跡 ----------
function selectSection(name) {
  if (st.walking) return;
  st.name = name; st.done = null; st.notice = null; store.setPref('section', name);
  st.track = store.loadTrack(st.site.name, name);
  st.trackXY = st.track.map(p => toXY(p[1], p[2], st.site.epsg));
  st.grid = makeGrid(st.site, name); st.cover = newCover(st.grid); paintTrack(st.grid, st.cover, st.trackXY);
  const route = st.site.sections[name].marks;
  st.others = Object.keys(st.site.sections).filter(n => n !== name).map(n => store.loadTrack(st.site.name, n).map(p => toXY(p[1], p[2], st.site.epsg)));
  st.targetIdx = 0; st.fitSite = false;
  if (route) for (const [x, y] of st.trackXY) st.targetIdx = advanceTarget(route, st.targetIdx, x, y);
  fitAll(); render();
}
function saveTrack() {
  if (!st.site || !st.name) return;
  if (!store.saveTrack(st.site.name, st.name, st.track)) $('guideNote').textContent = '跡を残せませんでした（iPad の空きが足りません）';
  st.unsaved = 0;
}
function record(p, x, y) {
  const last = st.trackXY[st.trackXY.length - 1];
  if (last && Math.hypot(x - last[0], y - last[1]) < 1) return;   // 1 m 動くごとに 1 点
  st.track.push([p.timestamp || Date.now(), +p.coords.latitude.toFixed(7), +p.coords.longitude.toFixed(7), +p.coords.accuracy.toFixed(1)]);
  st.trackXY.push([x, y]);
  if (last && Math.hypot(x - last[0], y - last[1]) <= GAP) paintSegment(st.grid, st.cover, last[0], last[1], x, y);
  else paintSegment(st.grid, st.cover, x, y, x, y);
  if (++st.unsaved >= 5) saveTrack();
}

// ---------- 位置 ----------
function onPos(p) {
  if (!st.site) { st.rawPos = p; return; }
  const [x, y] = toXY(p.coords.latitude, p.coords.longitude, st.site.epsg), c = p.coords;
  let heading = st.compass;
  if (heading == null && Number.isFinite(c.heading) && c.speed > 0.5) heading = c.heading;
  if (heading == null) {   // 進んだ向き（2 m 以上動いた所から）
    const from = st.moveFrom || (st.moveFrom = [x, y]);
    if (Math.hypot(x - from[0], y - from[1]) >= 2) { st.course = bearing(from[0], from[1], x, y); st.moveFrom = [x, y]; }
    heading = st.course ?? null;
  }
  st.pos = { x, y, acc: c.accuracy, heading }; st.posAt = Date.now(); st.geoErr = null; st.rawPos = p;
  if (st.walking && st.name && c.accuracy <= LIMITS.coarse) {
    record(p, x, y);
    const route = st.site.sections[st.name].marks;
    if (route) st.targetIdx = advanceTarget(route, st.targetIdx, x, y);
  }
  render();
}
function onGeoErr(e) { st.geoErr = e.code === 1 ? 'denied' : 'lost'; render(); }
function watch() {
  if (!('geolocation' in navigator) || !window.isSecureContext) { st.geoErr = 'none'; render(); return; }
  navigator.geolocation.watchPosition(onPos, onGeoErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}

// ---------- 歩き始める・終わる ----------
async function start() {
  if (!st.site || !st.name) return;
  st.walking = true; st.done = null; st.follow = true; map.scale = Math.min(map.scale, 12);   // 周り 40 m ほどが入る寄せ方から始める
  unlockSound(); store.setPref('guided', true); $('guide').hidden = true;
  if (st.rawPos && st.pos && st.pos.acc <= LIMITS.coarse) record(st.rawPos, st.pos.x, st.pos.y);
  render();
  const w = await keepAwake();
  st.wake = w === 'on' ? '画面を消さない: 効いています' : '画面を消さない機能がこの iPad では使えません。設定 →「画面表示と明るさ」→「自動ロック」を「なし」にしてください';
  if (st.compass == null) startCompass(d => { st.compass = d; if (st.pos) st.pos.heading = d; if (Date.now() - st.compassAt > 200) { st.compassAt = Date.now(); render(); } });
  render();
}
function stop() {
  if (!st.walking) return;
  st.walking = false; saveTrack(); letSleep();
  const pct = pc(percent(st.grid, st.cover)), s = st.trackXY[0];
  store.setPref('pct.' + st.site.name + '.' + st.name, pct);
  const back = s && st.pos ? Math.hypot(st.pos.x - s[0], st.pos.y - s[1]) : null;
  st.done = `区画 ${st.name} を終わりました・撮れた見込み ${pct} %・` + (back == null ? '歩き始めた点は分かりません'
    : back <= LIMITS.arrive ? `歩き始めた点まで ${Math.round(back)} m（戻れています）` : `歩き始めた点まで ${Math.round(back)} m（戻れていません。戻ってから終わる）`);
  render();
}

// ---------- 描く ----------
function setTile(id, big, sub, deg, cls = '') {
  const t = $(id); t.querySelector('.big').textContent = big; t.querySelector('.sub').textContent = sub; t.className = 'tile ' + cls;
  const a = t.querySelector('.arrow');
  if (a) { a.classList.toggle('off', deg == null); if (deg != null) a.style.transform = `rotate(${deg - map.rot}deg)`; }
}
const way = (p, to) => { const d = Math.hypot(to[0] - p.x, to[1] - p.y), b = bearing(p.x, p.y, to[0], to[1]); return { d, b, word: compass8(b) }; };

function render() {
  view();
  const p = st.pos, pct = st.grid ? percent(st.grid, st.cover) : 0;
  const s = judge({ site: st.site, name: st.name, x: p && p.x, y: p && p.y, acc: p && p.acc, percent: pct, walking: st.walking });
  let level = s.level, text = s.text;
  if (st.site && st.name && !p && st.geoErr) {
    text = { denied: '位置の許可がありません。iPad の「設定」で、このアプリ（Safari）の位置情報を「許可」にしてから開き直してください',
      lost: '位置が取れません。空の開けた所で少し待ってください', none: '位置が使えません（https のアドレスで開いてください）' }[st.geoErr];
    level = 'coarse';
  }
  const stale = p && Date.now() - st.posAt > 15000;
  if (stale && st.site && st.name) { level = 'coarse'; text = `位置が ${Math.round((Date.now() - st.posAt) / 1000)} 秒 止まっています。画面を消していないか、空が開けているか確かめる`; }
  if (st.done && !st.walking) { level = 'done'; text = st.done; }
  if (st.notice) { level = st.notice.ok ? 'done' : 'coarse'; text = st.notice.text; }
  const band = $('band'); band.className = level; band.textContent = text;
  const ring = s.alarm && !stale;
  document.body.classList.toggle('alarm', ring);
  if (ring && Date.now() - st.lastAlarm > 4000) { st.lastAlarm = Date.now(); alarm(st.sound); }

  // 撮れた見込みの棒
  $('bar').firstElementChild.style.width = `${pct * 100}%`;
  $('bar').classList.toggle('none', !st.grid);
  $('barText').textContent = st.grid ? `撮れた見込み ${pc(pct)} %（緑）・まだ ${100 - pc(pct)} %（赤）` : '';

  // 下の 4 つ
  const route = st.name && st.site.sections[st.name].marks, ok = p && p.acc <= LIMITS.coarse;
  st.target = route ? route[st.targetIdx] : null;
  const closed = route && route.length > 1 && route[0][0] === route[route.length - 1][0] && route[0][1] === route[route.length - 1][1];
  const no = route && (closed && st.targetIdx === route.length - 1 ? '1 番（始めの点）' : `${st.targetIdx + 1} 番`);
  if (!route) setTile('tNext', st.name ? '道なし' : '—', st.name ? 'この区画には計画の道がありません' : '', null);
  else if (!p) setTile('tNext', no, '位置を待っています', null);
  else { const w = way(p, st.target); setTile('tNext', `${Math.round(w.d)} m`, `${no}へ・${w.word}`, w.b); }
  $('prevPt').disabled = !route || st.targetIdx === 0; $('nextPt').disabled = !route || st.targetIdx >= route.length - 1;

  st.red = st.grid && p ? nearestRed(st.grid, st.cover, p.x, p.y) : null;
  if (!st.grid) setTile('tRed', '—', '', null);
  else if (pct >= 1) setTile('tRed', '赤なし', '全部 緑になりました', null, 'good');
  else if (!st.red) setTile('tRed', '—', '位置を待っています', null);
  else { const w = way(p, [st.red.x, st.red.y]); setTile('tRed', `${Math.round(w.d)} m`, `${w.word}へ`, w.b); }

  const s0 = st.trackXY[0];
  if (!s0) setTile('tStart', '—', st.name ? 'まだ歩いていません' : '', null);
  else if (!p) setTile('tStart', '—', '位置を待っています', null);
  else { const w = way(p, s0), home = w.d <= LIMITS.arrive; setTile('tStart', `${Math.round(w.d)} m`, home ? '戻れています' : `${w.word}へ`, home ? null : w.b, home ? 'good' : ''); }

  if (!p) setTile('tGps', '—', st.geoErr === 'denied' ? '許可がありません' : '位置を待っています', null, st.geoErr ? 'bad' : '');
  else setTile('tGps', `±${Math.round(p.acc)} m`, ok ? '良い' : `位置が粗い（${LIMITS.coarse} m より悪い）。跡に入れません`, null, ok ? 'good' : 'bad');

  // ボタンと案内
  document.querySelectorAll('#secs button').forEach(b => {
    const done = store.pref('pct.' + st.site.name + '.' + b.dataset.name, null);
    b.innerHTML = b.dataset.name + (done == null ? '' : `<span class="pct">${done}%</span>`);   // 終えた区画には撮れた見込みを添える
    b.classList.toggle('on', b.dataset.name === st.name); b.disabled = st.walking && b.dataset.name !== st.name;
  });
  $('start').disabled = !st.site || !st.name || st.walking; $('stop').disabled = !st.walking;
  $('start').textContent = st.walking ? '歩いています' : st.track.length ? '続きを歩く' : '歩き始める';
  $('fit').textContent = st.name && st.fitSite ? '現場の全体' : '区画の全体';
  $('rot').textContent = st.headingUp ? '進む向きが上' : '北が上';
  $('sound').textContent = `音: ${st.sound ? '鳴らす' : '鳴らさない'}`; $('tiles').textContent = `航空写真: ${map.useTiles ? '出す' : '出さない'}`;
  $('wake').textContent = st.wake;
  $('g1').className = st.site ? 'done' : 'now'; $('g2').className = st.name ? 'done' : st.site ? 'now' : ''; $('g3').className = st.site && st.name ? 'now' : '';
  $('legend').hidden = !st.grid;
  draw();
}
/** 地図の真ん中と向きを決める（今の位置を追う・進む向きを上にする） */
function view() {
  if (st.pos && st.follow) { map.cx = st.pos.x; map.cy = st.pos.y; }
  if (!st.headingUp) map.rot = 0; else if (st.pos && st.pos.heading != null) map.rot = st.pos.heading;
}
function draw() {
  view();
  map.draw({ site: st.site, name: st.name, grid: st.grid, cover: st.cover, others: st.others, track: st.trackXY, start: st.trackXY[0], pos: st.pos, target: st.pos && st.target, targetIdx: st.targetIdx, red: st.red });
}

// ---------- ボタン ----------
document.querySelectorAll('.siteFile').forEach(i => i.addEventListener('change', () => readFile(i)));
$('start').onclick = start; $('stop').onclick = stop;
$('menuBtn').onclick = () => { $('menu').hidden = false; }; $('menuClose').onclick = () => { $('menu').hidden = true; };
$('guideClose').onclick = () => { $('guide').hidden = true; store.setPref('guided', true); };
$('showGuide').onclick = () => { $('guide').hidden = false; $('menu').hidden = true; };
$('rot').onclick = () => { st.headingUp = !st.headingUp; st.follow = true; store.setPref('headingUp', st.headingUp); render(); };
$('follow').onclick = () => { st.follow = true; map.scale = Math.max(4, Math.min(map.scale, 12)); render(); };
$('fit').onclick = () => { fitAll(); st.fitSite = !st.fitSite; render(); };   // 押すたびに 区画の全体 ⇔ 現場の全体
$('prevPt').onclick = () => { st.targetIdx = Math.max(0, st.targetIdx - 1); render(); };
$('nextPt').onclick = () => { const r = st.site.sections[st.name].marks; st.targetIdx = Math.min(r.length - 1, st.targetIdx + 1); render(); };
$('sound').onclick = () => { st.sound = !st.sound; store.setPref('sound', st.sound); if (st.sound) { unlockSound(); alarm(true); } render(); };
$('tiles').onclick = () => { map.useTiles = !map.useTiles; store.setPref('tiles', map.useTiles); render(); };
$('gpx').onclick = () => {
  if (!st.name || !st.track.length) { window.alert('書き出す跡がありません（区画を選んで歩いてから）'); return; }
  const d = new Date(st.track[0][0]), z = n => String(n).padStart(2, '0');
  giveFile(`歩いた跡_${st.name}_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}.gpx`, toGpx(`${st.site.name} 区画 ${st.name}`, st.track), 'application/gpx+xml');
};
$('clearTrack').onclick = () => {
  if (!st.name) { window.alert('先に区画を選んでください'); return; }
  if (st.walking) { window.alert('歩いている間は消せません。「終わる」を押してから'); return; }
  if (!window.confirm(`区画 ${st.name} の歩いた跡（${st.track.length} 点）を消します。元に戻せません。よいですか？`)) return;
  store.clearTrack(st.site.name, st.name); $('menu').hidden = true; selectSection(st.name);
};
$('clearSite').onclick = () => {
  if (!window.confirm('現場の設定をこの iPad から消します（歩いた跡は残ります）。よいですか？')) return;
  store.clearSite(); location.reload();
};
window.addEventListener('resize', () => { map.resize(); draw(); });
if (window.ResizeObserver) new ResizeObserver(() => { map.resize(); draw(); }).observe($('map'));   // 持ち替え・帯の行数が変わったとき
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveTrack();
  else if (st.walking) keepAwake();   // 戻ってきたら、画面を消さないのを掛け直す
});
window.addEventListener('pagehide', saveTrack);
setInterval(() => { if (st.pos && Date.now() - st.posAt > 15000) render(); }, 5000);

// ---------- 始まり ----------
map.resize();
const saved = store.loadSite();
if (saved) { try { setSite(saved, false); const n = store.pref('section', null); if (n && st.site.sections[n]) selectSection(n); } catch (e) { window.alert(e.message); } }
$('guide').hidden = store.pref('guided', false) && !!st.site;
render(); watch();
// QR から開かれたとき: # の後ろの設定を読み、ファイルから選んだときと同じ確かめと保存をして、# を消す
const qr = hashData(location.hash);
if (qr) decodeSite(qr).then(text => {
  setSite(text, true);
  st.notice = { ok: true, text: `現場の設定を読みました（${st.site.name || '名前なし'}・区画 ${Object.keys(st.site.sections).length} つ）。区画を選んでください` };
}).catch(e => { st.notice = { ok: false, text: e.message }; }).finally(() => {
  history.replaceState(null, '', location.pathname + location.search); render();
});
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__aruki = st; window.__arukiMap = map;   // 確かめ用（画面の写しを撮る道具が状態を読む）
