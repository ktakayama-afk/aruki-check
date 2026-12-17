// iPad の機能: 知らせる音と振動・画面を消さない・コンパス。どれも「無ければ無いで動く」ようにする。

let actx = null;
/** 音を出せるようにする（iPad は、ボタンを押した中でだけ音を始められる）。「歩き始める」で呼ぶ */
export function unlockSound() {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch { actx = null; }
}
/** 区画・敷地の外に出た知らせ: ピッピッピッ ＋ 振動（iPad・iPhone の Safari には振動の機能が無いので、音と赤い画面が頼り） */
export function alarm(sound = true) {
  if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
  if (!sound || !actx) return;
  for (let i = 0; i < 3; i++) {
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * 0.28;
    o.type = 'square'; o.frequency.value = 1320; g.gain.setValueAtTime(0.35, t); g.gain.setValueAtTime(0, t + 0.18);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.2);
  }
}

let lock = null;
/** 画面を消さない。返す物: 'on' できた／'none' この iPad では使えない／'fail' 断られた */
export async function keepAwake() {
  if (!('wakeLock' in navigator)) return 'none';
  try { lock = await navigator.wakeLock.request('screen'); return 'on'; } catch { return 'fail'; }
}
export function letSleep() { try { lock && lock.release(); } catch { /* 何もしない */ } lock = null; }

/** コンパス（iPad の向き）。iPad は許可が要るので、ボタンを押した中で呼ぶ。向きが分かるたびに cb(度) */
export async function startCompass(cb) {
  try {
    const D = window.DeviceOrientationEvent;
    if (!D) return false;
    if (typeof D.requestPermission === 'function' && (await D.requestPermission()) !== 'granted') return false;
    window.addEventListener('deviceorientation', e => {
      if (typeof e.webkitCompassHeading !== 'number' || e.webkitCompassHeading < 0) return;
      const turn = (screen.orientation && screen.orientation.angle) || 0;   // 横に持ったぶんを足す
      cb((e.webkitCompassHeading + turn + 360) % 360);
    });
    return true;
  } catch { return false; }
}

/** 文字のファイルを渡す（iPad は共有の画面、ほかは保存） */
export async function giveFile(name, text, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
