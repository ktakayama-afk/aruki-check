// QR で渡された現場の設定を読む。アドレスの # の後ろに site=<データ> が付いて開かれる。
// データ = 現場.json を縮めて raw deflate し、base64url にした文字。# の後ろはサーバーに送られない（この端末の中だけで読む）。

/** アドレスの # の後ろ（location.hash）から site= のデータを取り出す。無ければ null */
export function hashData(hash) {
  const m = /(?:^#|&)site=([^&]+)/.exec(hash || '');
  return m ? m[1] : null;
}

/** データ → 現場.json の文字。読めないときは日本語の Error */
export async function decodeSite(data, env = globalThis) {
  const DS = env.DecompressionStream;
  if (!DS) throw new Error('この端末では読めません。ファイルから選んでください');
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(data)) throw new Error('文字');
    const bin = atob(data.replace(/-/g, '+').replace(/_/g, '/')), bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DS('deflate-raw'));
    return await new Response(stream).text();
  } catch {
    throw new Error('QR の設定が読めません（途中で切れたか、壊れています）。QR を読み直すか、ファイルから選んでください');
  }
}
