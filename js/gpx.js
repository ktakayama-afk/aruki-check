// 歩いた跡を GPX（どの地図の道具でも読める形）の文字にする。Mac の道具の結果と比べるため。
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** pts = [[時刻 ms, 緯度, 経度, 精度 m], ...] */
export function toGpx(name, pts) {
  const body = pts.map(([t, lat, lon, acc]) =>
    `<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><time>${new Date(t).toISOString()}</time><extensions><精度_m>${acc}</精度_m></extensions></trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="歩きながら見る" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>${esc(name)}</name><trkseg>\n${body}\n</trkseg></trk>\n</gpx>\n`;
}
