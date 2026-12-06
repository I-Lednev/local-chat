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
    try { toast("Соединение восстановлено"); } catch(e){}
  }
}
function netMarkFail(){
  NET.fails = (NET.fails || 0) + 1;
  NET.oks = 0;
  if (!NET.failing && NET.fails >= 3 && netOnline()) {
    NET.failing = true;
    try { toast("Сервер не отвечает — переподключаюсь…"); } catch(e){}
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
  if (/нужен вход|ждём подтверждения|Ошибка 4\d\d|не найден|нет доступа|запрещ/i.test(m)) return false;
  return true;
}
function netWrap(fn){
  return async function(path, opts, signal){
    const method = String((opts && opts.method) || "GET").toUpperCase();
    const safe = (method === "GET" || method === "HEAD");
    const attempts = safe ? 3 : 1;
    let last = null;
    for (let i = 0; i < attempts; i++) {
      let timer = 0;
      try {
        const timeout = new Promise(function(_, reject){
          timer = setTimeout(function(){ reject(new Error("Сервер не отвечает")); }, 15000);
        });
        const r = await Promise.race([fn(path, opts, signal), timeout]);
        clearTimeout(timer);
        netMarkOk();
        return r;
      } catch(e) {
        if (timer) clearTimeout(timer);
        last = e;
        netMarkFail();
        if (!netRetryable(e) || i >= attempts - 1) throw e;
        await netSleep(400 * (i + 1));
      }
    }
    throw last || new Error("Сервер недоступен");
  };
}

if (typeof api === "function") api = netWrap(api);
if (typeof localApi === "function") localApi = netWrap(localApi);
if (typeof cloudApi === "function") cloudApi = netWrap(cloudApi);

window.addEventListener("offline", function(){
  NET.offline = true;
  try { toast("Нет сети — ждём подключения"); } catch(e){}
});
window.addEventListener("online", function(){
  NET.offline = false;
  try { toast("Сеть вернулась"); } catch(e){}
  netKick();
});
document.addEventListener("visibilitychange", function(){
  if (document.visibilityState === "visible" && (NET.failing || NET.offline)) {
    NET.offline = false;
    netKick();
  }
});
