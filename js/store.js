// iPad の中（localStorage）に残す物: 現場の設定・区画ごとの歩いた跡・好み。置き場（サーバー）には何も送らない。
const K = 'aruki.';

export function makeStore(ls = globalThis.localStorage) {
  const get = k => { try { return ls.getItem(K + k); } catch { return null; } };
  const set = (k, v) => { try { ls.setItem(K + k, v); return true; } catch { return false; } };   // いっぱいのとき false
  const del = k => { try { ls.removeItem(K + k); } catch { /* 何もしない */ } };
  const tk = (site, sec) => `track.${site}.${sec}`;
  return {
    loadSite: () => get('site'),
    saveSite: text => set('site', text),
    clearSite: () => del('site'),
    /** 跡 = [[時刻 ms, 緯度, 経度, 精度 m], ...]。最初の点が歩き始めた点 */
    loadTrack: (site, sec) => { try { return JSON.parse(get(tk(site, sec)) || '[]'); } catch { return []; } },
    saveTrack: (site, sec, pts) => set(tk(site, sec), JSON.stringify(pts)),
    clearTrack: (site, sec) => del(tk(site, sec)),
    pref: (k, d) => { const v = get('pref.' + k); return v == null ? d : JSON.parse(v); },
    setPref: (k, v) => set('pref.' + k, JSON.stringify(v)),
  };
}
