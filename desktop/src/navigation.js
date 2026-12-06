"use strict";

/** 接続先URLを決める。環境変数 QUBIT_AI_URL が package.json の既定値より優先。 */
function resolveAppUrl(envValue, fallback) {
  for (const candidate of [envValue, fallback]) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate.trim());
      const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
      if (url.protocol === "https:" || (url.protocol === "http:" && local)) return url.origin;
    } catch {
      // 不正な値は無視して次の候補へ
    }
  }
  throw new Error("接続先URLが不正です。QUBIT_AI_URL に https:// から始まるURLを指定してください。");
}

/** アプリ内で開いてよいか（同じオリジンのみ）。 */
function isAppUrl(target, appOrigin) {
  try {
    return new URL(target).origin === appOrigin;
  } catch {
    return false;
  }
}

/** 既定のブラウザで開いてよい外部リンクか（http/https のみ）。 */
function isSafeExternalUrl(target) {
  try {
    const url = new URL(target);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}

module.exports = { resolveAppUrl, isAppUrl, isSafeExternalUrl };
