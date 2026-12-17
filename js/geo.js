// 緯度経度 ⇔ 平面直角座標（x が東・y が北の m）。国土地理院の計算式（Krüger の級数・GRS80・縮尺係数 0.9999）。
// 現場.json の epsg（6669〜6687 = 平面直角座標 I〜XIX 系）から原点を決める。例: 6677 は IX 系（北緯 36°・東経 139°50′）。
// GPS の緯度経度（WGS84）は JGD2011 と同じ物として扱う（差は GPS の誤差よりずっと小さい）。
const A = 6378137, F = 1 / 298.257222101, K0 = 0.9999, RAD = Math.PI / 180;
const N = F / (2 - F), N2 = N * N, N3 = N2 * N, N4 = N3 * N;
const RA = A / (1 + N) * (1 + N2 / 4 + N4 / 64) * K0;
const AL = [N / 2 - 2 * N2 / 3 + 5 * N3 / 16 + 41 * N4 / 180, 13 * N2 / 48 - 3 * N3 / 5 + 557 * N4 / 1440, 61 * N3 / 240 - 103 * N4 / 140, 49561 * N4 / 161280];
const BE = [N / 2 - 2 * N2 / 3 + 37 * N3 / 96 - N4 / 360, N2 / 48 + N3 / 15 - 437 * N4 / 1440, 17 * N3 / 480 - 37 * N4 / 840, 4397 * N4 / 161280];
const DE = [2 * N - 2 * N2 / 3 - 2 * N3 + 116 * N4 / 45, 7 * N2 / 3 - 8 * N3 / 5 - 227 * N4 / 45, 56 * N3 / 15 - 136 * N4 / 35, 4279 * N4 / 630];
const C = 2 * Math.sqrt(N) / (1 + N);
// 系ごとの原点 [北緯, 東経]（度）。I 系から XIX 系。
const ORIGIN = [[33, 129.5], [33, 131], [36, 132 + 1 / 6], [33, 133.5], [36, 134 + 1 / 3], [36, 136], [36, 137 + 1 / 6], [36, 138.5],
  [36, 139 + 5 / 6], [40, 140 + 5 / 6], [44, 140.25], [44, 142.25], [44, 144.25], [26, 142], [26, 127.5], [26, 124], [26, 131], [20, 136], [26, 154]];

export function zoneOf(epsg) {
  const z = epsg - 6668;   // JGD2011。JGD2000（2443〜2461）も同じ原点
  const z2 = epsg - 2442;
  const i = z >= 1 && z <= 19 ? z : (z2 >= 1 && z2 <= 19 ? z2 : 0);
  if (!i) throw new Error(`epsg ${epsg} は平面直角座標（6669〜6687）ではないので、位置を合わせられません`);
  return ORIGIN[i - 1];
}

function xi0(lat0) {   // 原点の緯度までの子午線の長さ ÷ 半径
  const t = Math.sinh(Math.atanh(Math.sin(lat0 * RAD)) - C * Math.atanh(C * Math.sin(lat0 * RAD)));
  const xi = Math.atan(t);
  let s = xi;
  for (let j = 0; j < 4; j++) s += AL[j] * Math.sin(2 * (j + 1) * xi);
  return s;
}

/** 緯度・経度（度）→ [x 東, y 北]（m） */
export function toXY(lat, lon, epsg = 6677) {
  const [lat0, lon0] = zoneOf(epsg);
  const sp = Math.sin(lat * RAD), dl = (lon - lon0) * RAD;
  const t = Math.sinh(Math.atanh(sp) - C * Math.atanh(C * sp));
  const xi = Math.atan2(t, Math.cos(dl)), eta = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
  let n = xi, e = eta;
  for (let j = 0; j < 4; j++) {
    n += AL[j] * Math.sin(2 * (j + 1) * xi) * Math.cosh(2 * (j + 1) * eta);
    e += AL[j] * Math.cos(2 * (j + 1) * xi) * Math.sinh(2 * (j + 1) * eta);
  }
  return [RA * e, RA * (n - xi0(lat0))];
}

/** [x 東, y 北]（m）→ [緯度, 経度]（度） */
export function toLatLon(x, y, epsg = 6677) {
  const [lat0, lon0] = zoneOf(epsg);
  const xi = y / RA + xi0(lat0), eta = x / RA;
  let xp = xi, ep = eta;
  for (let j = 0; j < 4; j++) {
    xp -= BE[j] * Math.sin(2 * (j + 1) * xi) * Math.cosh(2 * (j + 1) * eta);
    ep -= BE[j] * Math.cos(2 * (j + 1) * xi) * Math.sinh(2 * (j + 1) * eta);
  }
  const chi = Math.asin(Math.sin(xp) / Math.cosh(ep));
  let lat = chi;
  for (let j = 0; j < 4; j++) lat += DE[j] * Math.sin(2 * (j + 1) * chi);
  return [lat / RAD, lon0 + Math.atan2(Math.sinh(ep), Math.cos(xp)) / RAD];
}
