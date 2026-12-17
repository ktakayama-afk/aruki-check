// 地図を描く（canvas）。北が上か、進む向きが上。指 1 本で動かし、2 本で寄せる。
// 背景は、ネットがあるときだけ国土地理院の航空写真。無ければ線と升だけ。
import { toXY, toLatLon } from './geo.js';
import { cellCenter } from './coverage.js';

const TILE = 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg';
const RAD = Math.PI / 180;

export class MapView {
  constructor(canvas, onUserMove) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.cx = 0; this.cy = 0; this.scale = 8; this.rot = 0;   // scale = 1 m が何 px か。rot = 画面の上に来る向き（度）
    this.tiles = new Map(); this.useTiles = true; this.onTile = null;
    this.ptr = new Map(); this.onUserMove = onUserMove;
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) canvas.addEventListener(ev, e => this.pointer(e));
    canvas.addEventListener('wheel', e => { e.preventDefault(); this.scale = clamp(this.scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2)); this.onUserMove(false); }, { passive: false });
  }

  resize() {
    const r = this.cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    this.w = r.width; this.h = r.height; this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d); this.dpr = d;
  }

  /** 点の列が全部入るように寄せる */
  fit(pts, margin = 50) {
    if (!pts.length || !this.w) return;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2; this.rot = 0;
    this.scale = clamp(Math.min((this.w - 2 * margin) / Math.max(x1 - x0, 1), (this.h - 2 * margin) / Math.max(y1 - y0, 1)));
  }

  /** 地面の (x, y) → 画面の [px, px] */
  S(x, y) {
    const dx = x - this.cx, dy = y - this.cy, c = Math.cos(this.rot * RAD), s = Math.sin(this.rot * RAD);
    return [this.w / 2 + this.scale * (dx * c - dy * s), this.h / 2 - this.scale * (dx * s + dy * c)];
  }

  pointer(e) {
    if (e.type === 'pointerdown') { this.cv.setPointerCapture(e.pointerId); this.ptr.set(e.pointerId, [e.clientX, e.clientY]); return; }
    if (!this.ptr.has(e.pointerId)) return;
    if (e.type !== 'pointermove') { this.ptr.delete(e.pointerId); return; }
    const old = [...this.ptr.values()], prev = this.ptr.get(e.pointerId);
    this.ptr.set(e.pointerId, [e.clientX, e.clientY]);
    const now = [...this.ptr.values()];
    if (now.length === 1) {   // 動かす
      const mx = (e.clientX - prev[0]) / this.scale, my = (e.clientY - prev[1]) / this.scale, c = Math.cos(this.rot * RAD), s = Math.sin(this.rot * RAD);
      this.cx -= mx * c - my * s; this.cy += mx * s + my * c;
    } else if (now.length === 2) {   // 寄せる
      const d = p => Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
      if (d(old) > 0) this.scale = clamp(this.scale * d(now) / d(old));
    }
    this.onUserMove(now.length === 1);
  }

  draw(m) {
    const g = this.ctx; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#dfe3e6'; g.fillRect(0, 0, this.w, this.h);
    if (!m.site) return;
    if (this.useTiles) this.drawTiles(m.site.epsg);
    const line = (pts, close) => { g.beginPath(); pts.forEach((p, i) => { const [x, y] = this.S(p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); if (close) g.closePath(); };
    const label = (t, x, y, px = 18, fill = '#111') => { g.font = `bold ${px}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = '#fff'; g.strokeText(t, x, y); g.fillStyle = fill; g.fillText(t, x, y); };

    // 升（緑 = 撮れた見込み、赤 = まだ）
    if (m.grid) {
      const gr = m.grid, half = gr.cell / 2, corners = [[-half, -half], [half, -half], [half, half], [-half, half]];
      for (const [val, color] of [[0, 'rgba(225,40,40,.50)'], [1, 'rgba(30,170,70,.50)']]) {
        g.beginPath();
        for (let i = 0; i < gr.mask.length; i++) {
          if (!gr.mask[i] || (m.cover[i] ? 1 : 0) !== val) continue;
          const [x, y] = cellCenter(gr, i);
          corners.forEach(([ox, oy], k) => { const [sx, sy] = this.S(x + ox, y + oy); k ? g.lineTo(sx, sy) : g.moveTo(sx, sy); });
          g.closePath();
        }
        g.fillStyle = color; g.fill(); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 0.5; g.stroke();
      }
    }
    // 除外（撮らない所）
    for (const e of m.site.exclude) { line(e.poly, true); g.fillStyle = 'rgba(90,90,90,.55)'; g.fill(); }
    // ほかの区画（細い線と名前）と、選んだ区画（太い線）
    for (const s of Object.values(m.site.sections)) {
      const sel = s.name === m.name;
      if (s.poly) { line(s.poly, true); g.lineWidth = sel ? 5 : 2; g.strokeStyle = sel ? '#0b5cd6' : 'rgba(40,40,40,.7)'; g.setLineDash(sel ? [] : [6, 5]); g.stroke(); g.setLineDash([]); }
      else if (!sel) { line(s.route); g.lineWidth = 2; g.strokeStyle = 'rgba(40,40,40,.6)'; g.setLineDash([6, 5]); g.stroke(); g.setLineDash([]); }
      if (!sel) { const p = s.poly || s.route, c = this.S(p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length); label(s.name, c[0], c[1], 26, 'rgba(40,40,40,.75)'); }
    }
    // 敷地の線
    if (m.site.boundary) { line(m.site.boundary, true); g.lineWidth = 6; g.strokeStyle = '#111'; g.stroke(); g.lineWidth = 3; g.strokeStyle = '#ffd400'; g.setLineDash([14, 10]); g.stroke(); g.setLineDash([]); }
    // 鉄塔
    for (const t of m.site.towers) {
      const [x, y] = this.S(t.x, t.y);
      if (t.r) { g.beginPath(); g.arc(x, y, t.r * this.scale, 0, 7); g.strokeStyle = 'rgba(20,20,20,.6)'; g.lineWidth = 2; g.stroke(); }
      g.beginPath(); g.moveTo(x, y - 13); g.lineTo(x + 11, y + 9); g.lineTo(x - 11, y + 9); g.closePath(); g.fillStyle = '#222'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
      label(t.name, x, y + 24, 16);
    }
    // 計画の道（番号付き）
    const route = m.name && m.site.sections[m.name].route;
    if (route) {
      line(route); g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.75)'; g.stroke(); g.lineWidth = 4; g.strokeStyle = '#ffffff'; g.stroke();
      const marks = m.site.sections[m.name].marks, last = marks.length - 1, closed = last > 0 && marks[0][0] === marks[last][0] && marks[0][1] === marks[last][1];
      marks.forEach((p, i) => {
        if (closed && i === last) return;   // 始めと終わりが同じ点なら、番号は 1 つだけ
        const [x, y] = this.S(p[0], p[1]), next = i === m.targetIdx || (closed && m.targetIdx === last && i === 0);
        g.beginPath(); g.arc(x, y, next ? 17 : 13, 0, 7); g.fillStyle = next ? '#ff9500' : '#fff'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#111'; g.stroke();
        g.font = `bold ${next ? 19 : 15}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#111'; g.fillText(String(i + 1), x, y + 1);
      });
    }
    // ほかの区画で歩いた跡（細い線）
    for (const t of m.others || []) if (t.length > 1) { line(t); g.lineWidth = 2; g.strokeStyle = 'rgba(10,62,168,.75)'; g.stroke(); }
    // 歩いた跡
    if (m.track && m.track.length > 1) { line(m.track); g.lineWidth = 4; g.strokeStyle = '#0a3ea8'; g.lineJoin = 'round'; g.stroke(); }
    // 歩き始めた点
    if (m.start) { const [x, y] = this.S(m.start[0], m.start[1]); g.beginPath(); g.arc(x, y, 12, 0, 7); g.fillStyle = '#0a3ea8'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke(); g.font = 'bold 14px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText('始', x, y + 1); }
    // 今の位置（精度の円・向き）と、次の点・いちばん近い赤への線
    if (m.pos) {
      const [x, y] = this.S(m.pos.x, m.pos.y);
      const dash = (to, color) => { if (!to) return; const [tx, ty] = this.S(to[0], to[1]); g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.setLineDash([10, 8]); g.lineWidth = 3; g.strokeStyle = color; g.stroke(); g.setLineDash([]); };
      dash(m.target, '#ff9500'); dash(m.red && [m.red.x, m.red.y], '#c40000');
      g.beginPath(); g.arc(x, y, Math.max(m.pos.acc * this.scale, 6), 0, 7); g.fillStyle = 'rgba(10,110,255,.16)'; g.fill(); g.strokeStyle = 'rgba(10,110,255,.7)'; g.lineWidth = 1.5; g.stroke();
      if (m.pos.heading != null) {
        const a = (m.pos.heading - this.rot) * RAD;
        g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, -30); g.lineTo(13, -6); g.lineTo(-13, -6); g.closePath(); g.fillStyle = '#0a6eff'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); g.restore();
      }
      g.beginPath(); g.arc(x, y, 11, 0, 7); g.fillStyle = '#0a6eff'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3.5; g.stroke();
    }
    // 北の印と物差し
    g.save(); g.translate(this.w - 40, 64); g.rotate(-this.rot * RAD); g.beginPath(); g.moveTo(0, -22); g.lineTo(10, 12); g.lineTo(0, 5); g.lineTo(-10, 12); g.closePath(); g.fillStyle = '#c40000'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); g.restore();
    label('北', this.w - 40 + 34 * Math.sin(-this.rot * RAD), 64 - 34 * Math.cos(-this.rot * RAD), 17);
    const bar = [50, 20, 10, 5, 2].find(v => v * this.scale <= 160) || 1;
    g.fillStyle = '#111'; g.fillRect(14, this.h - 22, bar * this.scale, 5); label(`${bar} m`, 14 + bar * this.scale / 2, this.h - 34, 15);
    if (this.useTiles && this.anyTile) { g.font = '12px sans-serif'; g.textAlign = 'right'; g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 3; g.strokeText('航空写真: 国土地理院', this.w - 8, this.h - 10); g.fillText('航空写真: 国土地理院', this.w - 8, this.h - 10); }
  }

  drawTiles(epsg) {
    const g = this.ctx, [lat0, lon0] = toLatLon(this.cx, this.cy, epsg);
    const z = Math.max(14, Math.min(18, Math.round(Math.log2(156543.034 * Math.cos(lat0 * RAD) * this.scale))));
    const n = 2 ** z, tx = lon => (lon + 180) / 360 * n, ty = lat => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * n;
    const lonOf = x => x / n * 360 - 180, latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) / RAD;
    const half = Math.hypot(this.w, this.h) / 2 / this.scale;   // 画面に入る半径（m）
    const [la1, lo1] = toLatLon(this.cx - half, this.cy - half, epsg), [la2, lo2] = toLatLon(this.cx + half, this.cy + half, epsg);
    const X0 = Math.floor(tx(Math.min(lo1, lo2))), X1 = Math.floor(tx(Math.max(lo1, lo2))), Y0 = Math.floor(ty(Math.max(la1, la2))), Y1 = Math.floor(ty(Math.min(la1, la2)));
    if ((X1 - X0 + 1) * (Y1 - Y0 + 1) > 80) return;
    for (let X = X0; X <= X1; X++) for (let Y = Y0; Y <= Y1; Y++) {
      const key = `${z}/${X}/${Y}`;
      let im = this.tiles.get(key);
      if (!im) {
        im = new Image(); im.onload = () => { im.ok = true; this.anyTile = true; this.onTile && this.onTile(); };
        im.src = TILE.replace('{z}', z).replace('{x}', X).replace('{y}', Y); this.tiles.set(key, im);
        if (this.tiles.size > 300) this.tiles.delete(this.tiles.keys().next().value);
      }
      if (!im.ok) continue;
      const P = (x, y) => this.S(...toXY(latOf(y), lonOf(x), epsg)), a = P(X, Y), b = P(X + 1, Y), c = P(X, Y + 1), d = this.dpr;
      g.setTransform((b[0] - a[0]) / 256 * d, (b[1] - a[1]) / 256 * d, (c[0] - a[0]) / 256 * d, (c[1] - a[1]) / 256 * d, a[0] * d, a[1] * d);
      g.drawImage(im, 0, 0, 256.5, 256.5);
    }
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, 0, this.w, this.h);   // 線が読めるよう、写真を少し白くする
  }
}

const clamp = s => Math.max(0.4, Math.min(60, s));
