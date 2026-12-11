/* ---------- сетевой слой: таймауты, повторы, восстановление ---------- */
const NET = { lastOk: 0, failing: false, offline: false, retryTimer: 0, fails: 0, oks: 0 };

function netSleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
function netOnline(){ return navigator.onLine !== false; }
function netMarkOk(){
  NET.lastOk = Date.now();
  NET.fails = 0;
  NET.oks = (NET.oks || 0) + 1;
  if (NET.retryTimer) { clearTimeout(NET.retryTimer); NET.retryTimer = 0; }
  if (NET.failing && NET.oks >= 2) {
    NET.failing = false;
  }
}
function netMarkFail(){
  NET.fails = (NET.fails || 0) + 1;
  NET.oks = 0;
  if (!NET.failing && NET.fails >= 4 && netOnline()) {
    NET.failing = true;
  }
  if (!NET.retryTimer && netOnline()) {
    NET.retryTimer = setTimeout(function(){
      NET.retryTimer = 0;
      if (netOnline()) netKick();
    }, 5000);
  }
}
function netKick(){
  if (!netOnline()) return;
  try { if (typeof pollNow === "function") pollNow(); } catch(e){}
}
function netRetryable(e){
  const m = String((e && e.message) || "");
  if (/нужен вход|нет интернета|ошибка 4\d\d|не найдено|не загрузился|отмена/i.test(m)) return false;
  return true;
}
function netWrap(fn){
  return async function(path, opts, signal){
    const method = String((opts && opts.method) || "GET").toUpperCase();
    const safe = (method === "GET" || method === "HEAD");
    // 5.97.1: long-poll сам управляет временем (wait=20, аборт 26 с).
    // Обёртка не должна обрывать его раньше и не должна повторять.
    const longPoll = safe && /[?&]wait=([1-9]\d*)/.test(String(path || ""));
    const attempts = longPoll ? 1 : (safe ? 3 : 1);
    const timeoutMs = longPoll ? 0 : 28000;
    let last = null;
    for (let i = 0; i < attempts; i++) {
      let timer = 0;
      try {
        const work = fn(path, opts, signal);
        let r;
        if (timeoutMs) {
          const timeout = new Promise(function(_, reject){
            timer = setTimeout(function(){ reject(new Error("сервер не ответил")); }, timeoutMs);
          });
          r = await Promise.race([work, timeout]);
        } else {
          r = await work;
        }
        if (timer) clearTimeout(timer);
        netMarkOk();
        return r;
      } catch(e) {
        if (timer) clearTimeout(timer);
        // намеренный аборт (смена чата, сворачивание) — не ошибка сети
        if (e && (e.name === "AbortError" || /abort/i.test(String(e.message || "")))) throw e;
        last = e;
        netMarkFail();
        if (!netRetryable(e) || i >= attempts - 1) throw e;
        await netSleep(400 * (i + 1));
      }
    }
    throw last || new Error("сервер недоступен");
  };
}

if (typeof api === "function") api = netWrap(api);
if (typeof localApi === "function") localApi = netWrap(localApi);
if (typeof cloudApi === "function") cloudApi = netWrap(cloudApi);

window.addEventListener("offline", function(){
  NET.offline = true;
});
window.addEventListener("online", function(){
  NET.offline = false;
  netKick();
});
document.addEventListener("visibilitychange", function(){
  if (document.visibilityState === "visible" && (NET.failing || NET.offline)) {
    NET.offline = false;
    netKick();
  }
});
