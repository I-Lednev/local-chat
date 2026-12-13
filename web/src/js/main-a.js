
(function(){
"use strict";

/* ============================ база ============================ */
const $ = (s) => document.querySelector(s);
const isFine = window.matchMedia("(pointer:fine)").matches;
const NATIVE = !!window.Native;                 // приложение на Android
const CLIENT_MODE = (function(){
  try {
    const m = location.search.match(/[?&]client=(tv|pc|web)/);
    return m ? m[1] : "";
  } catch(e){ return ""; }
})();
// телевизор: либо нативное приложение на ТВ, либо WebView клиента (в UA нет "Mobile")
const TV = NATIVE
  ? (() => { try { return !!Native.isTv(); } catch(e){ return false; } })()
  : ((/Android/i.test(navigator.userAgent) && !/Mobile/i.test(navigator.userAgent))
      || /SmartTV|Smart-TV|GoogleTV|Google TV|Android TV|Tizen|WebOS|webOS|BRAVIA|HbbTV|NetCast|Viera|AQUOS|Roku|AppleTV|CrKey/i.test(navigator.userAgent)
      || CLIENT_MODE === "tv");
if (TV) document.documentElement.classList.add("tv");
if (NATIVE) document.documentElement.classList.add("native");
// веб/ПК (не телефон и не ТВ) — постоянная левая колонка и две панели
const PC_WEB = !NATIVE && !TV;
if (PC_WEB) document.documentElement.classList.add("pc-web");

/* 5.91: экран загрузки с «дышащим» логотипом (веб/ПК) */
const BOOT = { info: false, chats: false, prefetch: false, firstChat: false, done: false, timer: 0, total: 0, n: 0 };
function bootText(t){ const e = document.getElementById("bootText"); if (e) e.textContent = t; }
function bootDone(){
  if (BOOT.done) return;
  BOOT.done = true;
  if (BOOT.timer) { clearTimeout(BOOT.timer); BOOT.timer = 0; }
  const el = document.getElementById("bootSplash");
  if (!el) return;
  el.classList.add("off");
  setTimeout(function(){ el.classList.add("gone"); }, 450);
}
function bootMaybeDone(){
  if (BOOT.done) return;
  if (!BOOT.info || !BOOT.chats || !BOOT.prefetch) return;
  if (PC_WEB && !BOOT.firstChat) return;
  bootDone();
}
function bootInit(){
  const el = document.getElementById("bootSplash");
  if (!el) return;
  if (NATIVE && !PC_WEB) { el.classList.add("gone"); BOOT.done = true; return; }
  bootText("Загружаю…");
  el.addEventListener("click", bootDone);
  BOOT.timer = setTimeout(function(){ bootText("Открываю кэш…"); bootDone(); }, 15000);
}
try { bootInit(); } catch(e){}
/* 5.85: при клавиатуре шапка/затемнение остаются у видимой области */
function syncVvTop(){
  try {
    const vv = window.visualViewport;
    const top = vv ? Math.max(0, vv.offsetTop || 0) : 0;
    document.documentElement.style.setProperty("--vv-top", top + "px");
  } catch(e){}
}
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", syncVvTop);
  window.visualViewport.addEventListener("scroll", syncVvTop);
}
syncVvTop();
const LS = {
  get(k, d){ try { const v = localStorage.getItem(k); return v === null ? d : v; } catch(e){ return d; } },
  set(k, v){ try { localStorage.setItem(k, v); } catch(e){} },
  del(k){ try { localStorage.removeItem(k); } catch(e){} }
};
const SS = {
  get(k, d){ try { const v = sessionStorage.getItem(k); return v === null ? d : v; } catch(e){ return d; } },
  set(k, v){ try { sessionStorage.setItem(k, v); } catch(e){} },
  del(k){ try { sessionStorage.removeItem(k); } catch(e){} }
};
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const now = () => Date.now();
function uuid(){
  try { if (crypto.randomUUID) return crypto.randomUUID().replace(/-/g,""); } catch(e){}
  return "n" + now().toString(36) + Math.random().toString(36).slice(2,10);
}
function pad(n){ return n < 10 ? "0" + n : "" + n; }
function fmtSize(n){
  if (!n && n !== 0) return "";
  const u = ["Б","КБ","МБ","ГБ","ТБ"]; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i === 0 ? n : n.toFixed(1)) + " " + u[i];
}
function fmtDate(ts){
  const d = new Date(ts), t = new Date();
  const same = (a,b) => a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate();
  if (same(d,t)) return "сегодня " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  const y = new Date(t.getTime() - 86400000);
  if (same(d,y)) return "вчера " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  return pad(d.getDate()) + "." + pad(d.getMonth()+1) + "." + d.getFullYear();
}
function toast(msg, ms){
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("on"), ms || 2400);
}
async function copyText(text){
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch(e){}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(ta);
    ta.focus(); ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch(e){ return false; }
}
function uiConfirm(message, okLabel){
  return new Promise((resolve) => {
    $("#confirmMsg").textContent = message;
    $("#confirmYes").textContent = okLabel || "Удалить";
    $("#confirm").classList.add("on");
    const done = (v) => {
      $("#confirm").classList.remove("on");
      $("#confirmYes").onclick = null;
      $("#confirmNo").onclick = null;
      resolve(v);
    };
    $("#confirmYes").onclick = () => done(true);
    $("#confirmNo").onclick = () => done(false);
  });
}

const EDIT_ALL_KEY = "lc.edit.all";
function editAllowed(){ return LS.get(EDIT_ALL_KEY, "1") !== "0"; }
function uiPrompt(title, value, placeholder){
  return new Promise((resolve) => {
    const box = $("#prompt");
    const inp = $("#promptInput");
    $("#promptTitle").textContent = title || "Название";
    inp.value = value || "";
    inp.placeholder = placeholder || "";
    box.hidden = false;
    setTimeout(() => { try { inp.focus(); inp.select(); } catch(e){} }, 60);
    const done = (v) => {
      box.hidden = true;
      $("#promptOk").onclick = null;
      inp.onkeydown = null;
      box.querySelectorAll("[data-pclose]").forEach(el => el.onclick = null);
      resolve(v);
    };
    $("#promptOk").onclick = () => done(inp.value);
    inp.onkeydown = (e) => {
      if (e.key === "Enter") done(inp.value);
      if (e.key === "Escape") done(null);
    };
    box.querySelectorAll("[data-pclose]").forEach(el => el.onclick = () => done(null));
  });
}

function uiChoice(title, options){
  return new Promise((resolve) => {
    const box = $("#choice");
    $("#choiceTitle").textContent = title || "";
    const list = $("#choiceList");
    list.innerHTML = "";
    options.forEach(o => {
      const b = document.createElement("button");
      b.className = "btn" + (o.danger ? " danger" : "");
      b.style.width = "100%";
      b.style.marginTop = "8px";
      b.textContent = o.label;
      b.addEventListener("click", () => { box.hidden = true; resolve(o.id); });
      list.appendChild(b);
    });
    box.hidden = false;
    box.querySelectorAll("[data-cclose]").forEach(el => el.onclick = () => { box.hidden = true; resolve(null); });
  });
}

/* ============================ платформа ============================ */
// На телефоне по умолчанию работаем со своим же сервером (127.0.0.1),
// чтобы история была одна: и в приложении, и у гостей с компьютера.
if (NATIVE && !TV && LS.get("lc.hub", "") !== "1") {
  LS.del("lc.server");
  LS.set("lc.hub", "1");
}
const LOCAL_SRV = (NATIVE && window.Native && Native.localServerUrl)
  ? (Native.localServerUrl() || "") : "";
// на телевизоре по умолчанию работаем с сервером телефона, а не со своим
const TV_SRV = (NATIVE && TV && window.Native && Native.tvServer)
  ? (Native.tvServer() || "") : "";
let API = LS.get("lc.server", "") || TV_SRV || (NATIVE ? LOCAL_SRV : "");
const origin = () => API || location.origin;

function guessName(){
  try {
    if (NATIVE && window.Native && Native.deviceName) {
      const n = String(Native.deviceName() || "").trim();
      if (n) return n.slice(0, 40);
    }
  } catch(e){}
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "Телефон";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iPhone";
  if (/Windows/i.test(ua)) return "ПК";
  if (/Mac OS X/i.test(ua)) return "Mac";
  return "Устройство";
}
/* коротко: модель · ОС · браузер */
function guessInfo(){
  try {
    if (NATIVE && window.Native && Native.deviceInfo) {
      const s = String(Native.deviceInfo() || "").trim();
      if (s) return s.slice(0, 60);
    }
  } catch(e){}
  const ua = navigator.userAgent;
  const parts = [];
  let m;
  if ((m = ua.match(/Android\s+([\d.]+)/i))) {
    const model = (ua.match(/Android\s+[\d.]+;\s*([^;)]+?)(?:\s+Build|\))/i) || [])[1];
    if (model) parts.push(model.trim());
    parts.push("Android " + m[1]);
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    parts.push("iOS");
  } else if (/Windows NT 1[01]/.test(ua) || /Windows/i.test(ua)) {
    parts.push("Windows");
  } else if (/Mac OS X/i.test(ua)) {
    parts.push("macOS");
  } else if (/Linux/i.test(ua)) {
    parts.push("Linux");
  }
  if ((m = ua.match(/YaBrowser\/([\d.]+)/))) parts.push("Яндекс " + m[1].split(".")[0]);
  else if ((m = ua.match(/Edg\/([\d.]+)/))) parts.push("Edge " + m[1].split(".")[0]);
  else if ((m = ua.match(/OPR\/([\d.]+)/))) parts.push("Opera " + m[1].split(".")[0]);
  else if ((m = ua.match(/Firefox\/([\d.]+)/))) parts.push("Firefox " + m[1].split(".")[0]);
  else if ((m = ua.match(/Chrome\/([\d.]+)/))) parts.push("Chrome " + m[1].split(".")[0]);
  else if (/Safari/.test(ua)) parts.push("Safari");
  return parts.join(" · ").slice(0, 60);
}
/* id устройства, общий с l-chat.ru (cookie .l-chat.ru), чтобы телефон
   не просил подтверждение заново при заходе из облака */
function readSharedDid(){
  try {
    const m = String(document.cookie || "").match(/(?:^|;\s*)lc_did=([^;]+)/);
    if (!m) return "";
    const v = decodeURIComponent(m[1] || "");
    return /^[A-Za-z0-9_-]{4,64}$/.test(v) ? v : "";
  } catch(e) { return ""; }
}
function readSharedPhone(){
  try {
    const m = String(document.cookie || "").match(/(?:^|;\s*)lc_phone=([^;]+)/);
    if (!m) return "";
    const v = decodeURIComponent(m[1] || "");
    if (!/^[A-Za-z0-9.\-]+(:\d{1,5})?$/.test(v)) return "";
    return "http://" + v + "/";
  } catch(e) { return ""; }
}
/* общие cookie для l-chat.ru: единый id устройства и маркеры входа.
   Так сайт знает, что этот ПК уже доверенный, и подключается сам. */
function writeSharedCookie(name, value, maxAge){
  try {
    const h = location.hostname || "";
    if (!/(^|\.)l-chat\.ru$/i.test(h)) return;
    const del = value === null || value === undefined;
    const v = del ? "" : encodeURIComponent(value);
    document.cookie = name + "=" + v + "; Domain=.l-chat.ru; Path=/; Max-Age=" +
      (del ? 0 : (maxAge || 31536000)) + "; SameSite=Lax; Secure";
  } catch(e){}
}
function shareDidCookie(id){
  if (!id) return;
  writeSharedCookie("lc_did", id);
}
function shareCloudMarker(on){
  writeSharedCookie("lc_cloud", on ? "1" : null);
}
function shareStayMarker(on){
  writeSharedCookie("lc_stay", on ? "1" : "0");
}
const S = {
  id: readSharedDid() || LS.get("lc.id", "") || SS.get("lc.id", ""),
  name: LS.get("lc.name", ""),
  pin: LS.get("lc.pin", ""),
  last: 0, epoch: 0,
  info: null,
  seen: new Set(),
  msgs: [],
  fails: 0,
  running: true,
  lastDay: "", lastAuthor: "",
  offline: false,
  connected: !NATIVE || !!API
};
const STT_TEXT = new Map();
/* id устройства из ссылки l-chat.ru: ?did=...&remember=0|1 */
(function takeDeviceFromUrl(){
  try {
    const m = location.search.match(/[?&]did=([^&]+)/);
    if (!m) return;
    const did = decodeURIComponent(m[1] || "");
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(did)) return;
    const remember = !/[?&]remember=0/.test(location.search);
    S.id = did;
    if (remember) { LS.set("lc.id", did); SS.del("lc.id"); }
    else { SS.set("lc.id", did); LS.del("lc.id"); }
    // убираем только свои параметры, не трогая auth/token/invite
    const rest = location.search.replace(/^\?/, "").split("&")
      .filter((p) => p && !/^(did|remember)=/.test(p)).join("&");
    history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
  } catch(e){}
})();
if (!S.id) { S.id = "d" + Math.random().toString(36).slice(2, 10); LS.set("lc.id", S.id); }
/* делимся id с l-chat.ru, чтобы сайт открывал телефон без повторного подтверждения */
try { if (LS.get("lc.id", "")) shareDidCookie(S.id); } catch(e){}
if (!S.name) { S.name = guessName(); LS.set("lc.name", S.name); }
/* обновляем имя телефона, если приложение теперь умеет отдавать модель */
try {
  if (NATIVE && window.Native && Native.deviceName) {
    const dn = String(Native.deviceName() || "").trim();
    if (dn && (S.name === "Телефон" || !S.name)) { S.name = dn.slice(0, 40); LS.set("lc.name", S.name); }
  }
} catch(e){}
const DEVINFO = guessInfo();

/* гостевой токен: даёт доступ только к одному чату (живёт в рамках вкладки) */
const TOKEN = (function(){
  try {
    const m = location.search.match(/[?&]token=([^&]+)/);
    if (m) {
      const t = decodeURIComponent(m[1]);
      sessionStorage.setItem("lc.token", t);
      return t;
    }
    return sessionStorage.getItem("lc.token") || "";
  } catch(e){ return ""; }
})();

const INVITE_CODE = (function(){
  try {
    const m = location.search.match(/[?&]invite=([^&]+)/);
    return m ? decodeURIComponent(m[1]) : "";
  } catch(e){ return ""; }
})();

/* «оставаться в облаке без телефона»: флаг ?stay=1|0 (l-chat.ru передаёт его вместе с auth) */
(function takeStayFromUrl(){
  try {
    const s = location.search || "";
    if (/[?&]stay=1(?:&|$)/.test(s)) LS.set("lc.cloud.stay", "1");
    else if (/[?&]stay=0(?:&|$)/.test(s)) LS.set("lc.cloud.stay", "0");
    shareStayMarker(LS.get("lc.cloud.stay", "1") !== "0");
  } catch(e){}
})();
function stayOn(){ return LS.get("lc.cloud.stay", "1") !== "0"; }
function setStay(v){ LS.set("lc.cloud.stay", v ? "1" : "0"); shareStayMarker(!!v); }

/* сессия, переданная со страницы l-chat.ru: /?auth=ТОКЕН */
let AUTH_FROM_URL = false;
let AUTH_TOKEN = (function(){
  try {
    const m = location.search.match(/[?&]auth=([^&]+)/);
    if (m) {
      AUTH_FROM_URL = true;
      const remembered = /[?&]remember=0/.test(location.search) ? false
        : (/[?&]remember=1/.test(location.search) ? true
          : (LS.get("lc.remember.auth", "1") !== "0"));
      saveAuthToken(decodeURIComponent(m[1]), remembered);
      history.replaceState(null, "", location.pathname + location.hash);
    }
    return LS.get("lc.auth.token", "") || SS.get("lc.auth.token", "");
  } catch(e){ return ""; }
})();

/* PIN можно передать ссылкой: /?pin=... */
(function takePinFromUrl(){
  try {
    const m = location.search.match(/[?&]pin=([^&]+)/);
    if (m) {
      S.pin = decodeURIComponent(m[1]);
      LS.set("lc.pin", S.pin);
      history.replaceState(null, "", location.pathname + location.hash);
    }
  } catch(e){}
})();

function headers(extra){
  let clientPing = "";
  try {
    if (isPhonePage() && PHONE.lastPing != null) clientPing = String(PHONE.lastPing);
  } catch(e){}
  return Object.assign({
    "X-Device-Id": S.id,
    "X-Device-Name": encodeURIComponent(S.name),
    "X-Device-Info": encodeURIComponent(DEVINFO || ""),
    "X-Pin": S.pin || "",
    "X-Token": TOKEN || "",
    "Authorization": AUTH_TOKEN ? ("Bearer " + AUTH_TOKEN) : "",
    "X-Client-Ping": clientPing
  }, extra || {});
}

function askPin(){
  const p = prompt("Введите PIN для этого чата:");
  if (p !== null && p.trim()) { S.pin = p.trim(); LS.set("lc.pin", S.pin); location.reload(); }
}

/* --- вход в облако --- */
let authBusy = false;
function authError(msg){
  const el = $("#authErr");
  if (el) el.textContent = msg || "";
}
/* Парольные поля создаются только на время открытой формы входа —
   чтобы менеджеры паролей (Google/1Password) не предлагали сохранение в обычных чатах. */
function makePasswordInput(id, placeholder, onEnter){
  const inp = document.createElement("input");
  inp.className = "inp";
  inp.id = id;
  inp.type = "password";
  inp.placeholder = placeholder || "Пароль";
  inp.removeAttribute("name");
  inp.setAttribute("autocomplete", "new-password");
  inp.setAttribute("data-lpignore", "true");
  inp.setAttribute("data-1p-ignore", "true");
  inp.setAttribute("autocapitalize", "off");
  inp.setAttribute("spellcheck", "false");
  if (onEnter) inp.addEventListener("keydown", (e) => { if (e.key === "Enter") onEnter(); });
  return inp;
}
function ensureAuthPass(reg){
  const slot = $(reg ? "#authRegPassSlot" : "#authPassSlot");
  const id = reg ? "authRegPass" : "authPass";
  if (!slot) return;
  let inp = slot.querySelector("#" + id);
  if (!inp) {
    inp = makePasswordInput(id, reg ? "Пароль (от 8 символов)" : "Пароль", reg ? doRegister : doLogin);
    slot.appendChild(inp);
  }
  inp.value = "";
}
function clearAuthPass(){
  ["#authPassSlot", "#authRegPassSlot"].forEach((s) => { const el = $(s); if (el) el.innerHTML = ""; });
}
function ensureCloudPass(){
  const slot = $("#cloudPassSlot");
  if (!slot) return;
  let inp = slot.querySelector("#cloudPass");
  if (!inp) {
    inp = makePasswordInput("cloudPass", "Пароль", cloudLoginSubmit);
    slot.appendChild(inp);
  }
  inp.value = "";
}
function clearCloudPass(){
  const slot = $("#cloudPassSlot");
  if (slot) slot.innerHTML = "";
}
function showAuth(mode){
  const reg = mode === "register";
  $("#authLoginBox").hidden = reg;
  $("#authRegBox").hidden = !reg;
  $("#authLogin").value = LS.get("lc.cloud.login", "");
  clearAuthPass();
  ensureAuthPass(reg);
  $("#authRemember").checked = LS.get("lc.remember.auth", "1") !== "0";
  $("#authStay").checked = stayOn();
  if (INVITE_CODE) $("#authInvite").value = INVITE_CODE;
  authError("");
  $("#authScreen").hidden = false;
  document.body.classList.add("authing");
  try { bootDone(); } catch(e){}
  setTimeout(() => { try { (reg ? $("#authRegLogin") : $("#authLogin")).focus(); } catch(e){} }, 60);
}
function hideAuth(){
  $("#authScreen").hidden = true;
  document.body.classList.remove("authing");
  clearAuthPass();
}
function saveAuthToken(t, remember){
  if (remember === undefined) { const cb = document.getElementById("authRemember"); remember = cb ? cb.checked : true; }
  if (remember) { LS.set("lc.auth.token", t); SS.del("lc.auth.token"); LS.set("lc.remember.auth", "1"); }
  else { SS.set("lc.auth.token", t); LS.del("lc.auth.token"); LS.set("lc.remember.auth", "0"); }
  // на облачном домене сообщаем l-chat.ru, что вход в облако сохранён
  try {
    if (/(^|\.)chat\.l-chat\.ru$/i.test(location.hostname || "")) shareCloudMarker(!!(remember && t));
  } catch(e){}
}
function saveCloudToken(t, remember){
  if (remember === undefined) { const cb = document.getElementById("cloudRemember"); remember = cb ? cb.checked : true; }
  if (remember) { LS.set("lc.cloud.token", t); SS.del("lc.cloud.token"); LS.set("lc.remember.cloud", "1"); }
  else { SS.set("lc.cloud.token", t); LS.del("lc.cloud.token"); LS.set("lc.remember.cloud", "0"); }
  shareCloudMarker(!!(remember && t));
}

/* --- доверенные устройства и автовход в облако --- */
const DEVICE_KEY = "lc.cloud.device";
let deviceLoginAttempted = false;

function getCloudDevice(){
  try {
    const d = JSON.parse(LS.get(DEVICE_KEY, "null"));
    return (d && d.id && d.token) ? d : null;
  } catch(e){ return null; }
}
function setCloudDevice(d){
  try { if (d) LS.set(DEVICE_KEY, JSON.stringify(d)); else LS.del(DEVICE_KEY); } catch(e){}
}
function rememberAuth(){ return LS.get("lc.remember.auth", "1") !== "0"; }
function rememberCloud(){ return LS.get("lc.remember.cloud", "1") !== "0"; }
function isCloudApp(){ return !!(S.info && S.info.cloud); }
/* База для /api/devices: в облачном приложении — свой origin, в локальном UI — выбранное облако. */
function cloudDeviceBase(){
  if (isCloudApp()) return String(API || location.origin || CLOUD.base || "").replace(/\/+$/, "");
  const host = String(location.hostname || "");
  const local = /^(127\.|localhost$|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || /\.local$/i.test(host);
  if (!local && location.origin) return String(location.origin).replace(/\/+$/, "");
  return String(CLOUD.base || "").replace(/\/+$/, "");
}
function nativeSetCloudSession(token, account){
  try {
    if (NATIVE && window.Native && Native.setCloudSession) {
      Native.setCloudSession(token || "", JSON.stringify(account || null));
    }
  } catch(e){}
}
function nativeClearCloudSession(){
  try { if (NATIVE && window.Native && Native.clearCloudSession) Native.clearCloudSession(); } catch(e){}
}
/* сообщаем приложению, какой чат открыт: по нему не показываем уведомление */
function nativeSetCurrentChat(id){
  try {
    if (NATIVE && window.Native && typeof Native.setCurrentChat === "function") {
      Native.setCurrentChat(String(id || ""), S.id || "", S.name || "");
    }
  } catch(e){}
}
/* fetch с таймаутом: не подвешиваем локальный чат, если облако недоступно */
async function fetchWithTimeout(url, opts, ms){
  if (!window.AbortController) return fetch(url, opts);
  const ctrl = new AbortController();
  const tm = setTimeout(() => { try { ctrl.abort(); } catch(e){} }, ms || 5000);
  try {
    return await fetch(url, Object.assign({}, opts || {}, { signal: ctrl.signal }));
  } finally {
    clearTimeout(tm);
  }
}

/* Регистрирует устройство в облаке и ротирует его токен.
   kind: "auth" — сессия облачного приложения, "cloud" — отдельный облачный вход. */
async function enrollCloudDevice(sessionToken, kind){
  if (!sessionToken) return null;
  const old = getCloudDevice();
  const body = { name: S.name || "Браузер", info: DEVINFO || "" };
  if (old && old.id) body.id = old.id;
  let r;
  try {
    r = await fetchWithTimeout(cloudDeviceBase() + "/api/devices", {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Authorization": "Bearer " + sessionToken
      },
      body: JSON.stringify(body)
    }, 6000);
  } catch(e){ return null; }
  if (r.status === 404) return null; // старая версия облака — тихо пропускаем
  if (!r.ok) return null;
  let j = {};
  try { j = await r.json(); } catch(e){ return null; }
  if (!j || !j.device || !j.token) return null;
  const rec = { id: j.device.id, token: j.token, name: j.device.name || body.name };
  setCloudDevice(rec);
  const sess = j.session || "";
  const use = kind || (isCloudApp() ? "auth" : "cloud");
  if (sess) {
    if (use === "auth") {
      saveAuthToken(sess, rememberAuth());
      AUTH_TOKEN = sess;
      if (isCloudApp()) nativeSetCloudSession(sess, CLOUD.account);
    } else {
      saveCloudToken(sess, rememberCloud());
      CLOUD.token = sess;
      nativeSetCloudSession(sess, CLOUD.account);
      if (isCloudApp()) { saveAuthToken(sess, rememberAuth()); AUTH_TOKEN = sess; }
    }
  }
  return rec;
}

/* Автовход по сохранённому доверенному устройству. Одна попытка за загрузку. */
async function tryDeviceLogin(){
  if (deviceLoginAttempted) return false;
  deviceLoginAttempted = true;
  if (CLOUD.token || AUTH_TOKEN) return false;
  const d = getCloudDevice();
  if (!d) return false;
  try {
    const r = await fetchWithTimeout(cloudDeviceBase() + "/api/auth/device-login", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ id: d.id, token: d.token })
    }, 4000);
    if (r.status === 401) { setCloudDevice(null); return false; }
    if (!r.ok) return false;
    let j = {};
    try { j = await r.json(); } catch(e){ return false; }
    if (!j || !j.token) return false;
    const sess = j.token;
    CLOUD.token = sess;
    CLOUD.account = j.account || CLOUD.account || null;
    saveCloudToken(sess, rememberCloud());
    if (CLOUD.account) LS.set("lc.cloud.account", JSON.stringify(CLOUD.account));
    // В облачном приложении это основная сессия; в локальном — только облачная.
    const sameCloud = (API || "").replace(/\/+$/, "") === CLOUD.base.replace(/\/+$/, "")
      || (!API && (location.origin || "").replace(/\/+$/, "") === CLOUD.base.replace(/\/+$/, ""));
    if (isCloudApp() || sameCloud) {
      saveAuthToken(sess, rememberAuth());
      AUTH_TOKEN = sess;
    }
    nativeSetCloudSession(sess, CLOUD.account);
    return true;
  } catch(e){ return false; }
}
async function doLogin(){
  if (authBusy) return;
  const login = ($("#authLogin").value || "").trim();
  const passEl = $("#authPass");
  const password = passEl ? (passEl.value || "") : "";
  if (!login || !password) { authError("Введите логин и пароль"); return; }
  authBusy = true; authError("");
  try {
    const r = await fetch(API + "/api/auth/login", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, headers()),
      body: JSON.stringify({ login, password })
    });
    if (!r.ok) {
      let msg = "Не удалось войти";
      try { const j = await r.json(); if (j && j.error) msg = j.error; } catch(e){}
      authError(msg);
      return;
    }
    let session = "";
    try {
      const j = await r.json();
      if (j && j.token) {
        session = j.token;
        saveAuthToken(j.token, !!($("#authRemember") && $("#authRemember").checked));
      }
    } catch(e){}
    LS.set("lc.cloud.login", login);
    if (session && $("#authStay") && $("#authStay").checked) {
      LS.set("lc.device.enrollPending", "1");
    }
    location.reload();
  } catch(e) {
    authError("Нет связи с сервером");
  } finally {
    authBusy = false;
  }
}
async function doRegister(){
  if (authBusy) return;
  const invite = ($("#authInvite").value || "").trim();
  const login = ($("#authRegLogin").value || "").trim();
  const name = ($("#authRegName").value || "").trim();
  const regPassEl = $("#authRegPass");
  const password = regPassEl ? (regPassEl.value || "") : "";
  if (!invite || !login || !password) { authError("Заполните код, логин и пароль"); return; }
  authBusy = true; authError("");
  try {
    const r = await fetch(API + "/api/auth/register", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, headers()),
      body: JSON.stringify({ invite, login, password, name })
    });
    if (!r.ok) {
      let msg = "Не удалось создать аккаунт";
      try { const j = await r.json(); if (j && j.error) msg = j.error; } catch(e){}
      authError(msg);
      return;
    }
    try { const j = await r.json(); if (j && j.token) saveAuthToken(j.token, !!($("#authRemember") && $("#authRemember").checked)); } catch(e){}
    LS.set("lc.cloud.login", login);
    location.href = location.pathname;
  } catch(e) {
    authError("Нет связи с сервером");
  } finally {
    authBusy = false;
  }
}
async function doLogout(){
  try { await fetch(API + "/api/auth/logout", { method: "POST", headers: headers() }); } catch(e){}
  try { sessionStorage.removeItem("lc.token"); } catch(e){}
  try { LS.del("lc.auth.token"); } catch(e){}
  try { SS.del("lc.auth.token"); } catch(e){}
  try { shareCloudMarker(false); } catch(e){}
  setCloudDevice(null);
  nativeClearCloudSession();
  location.href = location.pathname;
}
async function doChangePassword(){
  const old = prompt("Текущий пароль:");
  if (old === null) return;
  const nw = prompt("Новый пароль (от 8 символов):");
  if (nw === null || !nw.trim()) return;
  try {
    await api("/api/auth/password", { method: "POST", body: JSON.stringify({ old, new: nw }) });
    toast("Пароль изменён");
  } catch(e) { toast(e.message || "Не удалось"); }
}
async function doInvite(){
  const note = prompt("Заметка к приглашению (необязательно):", "");
  if (note === null) return;
  try {
    const r = await api("/api/admin/invites", { method: "POST", body: JSON.stringify({ note }) });
    prompt("Ссылка для нового аккаунта (скопируйте и отправьте):", r.url);
  } catch(e) { toast(e.message || "Не удалось"); }
}
$("#authDoLogin").addEventListener("click", doLogin);
$("#authDoRegister").addEventListener("click", doRegister);
$("#authToRegister").addEventListener("click", () => showAuth("register"));
$("#authToLogin").addEventListener("click", () => showAuth("login"));
$("#authLocal").addEventListener("click", () => { location.href = "https://l-chat.ru"; });
$("#authPass") && $("#authPass").addEventListener("keydown", (e) => { if (e.key === "Enter") doLogin(); });
$("#authRegPass") && $("#authRegPass").addEventListener("keydown", (e) => { if (e.key === "Enter") doRegister(); });
$("#dLogout").addEventListener("click", doLogout);
$("#dPass").addEventListener("click", doChangePassword);
$("#dAdmin").addEventListener("click", doInvite);

/* --- допуск устройств: вместо пароля подтверждение на телефоне --- */
function showApprovalWait(){
  const el = $("#approveWait");
  if (el) el.classList.add("on");
  if (window.__approveTimer) return;
  window.__approveTimer = setInterval(async () => {
    try {
      const r = await fetch(API + "/api/info", { headers: headers(), cache: "no-store" });
      const j = await r.json();
      if (j && j.approved) {
        clearInterval(window.__approveTimer);
        window.__approveTimer = null;
        const w = $("#approveWait");
        if (w) w.classList.remove("on");
        S.last = 0; S.epoch = 0; S.seen.clear();
        pollNow();
        // после одобрения пробуем снова забрать облачную сессию с телефона
        try {
          cloudPullTried = false;
          pullCloudFromPhone().then(() => { if (CLOUD.token) { loadCloudInfo(); loadCloudChats(); } });
        } catch(e){}
      }
    } catch(e){}
  }, 2000);
}

function cloudHeaders(){
  return {
    "Authorization": "Bearer " + CLOUD.token,
    "X-Device-Id": S.id,
    "X-Device-Name": encodeURIComponent(S.name),
    "X-Device-Info": encodeURIComponent(DEVINFO || "")
  };
}
function reqBase(){ return MODE === "cloud" ? CLOUD.base : API; }
function reqHeaders(){ return MODE === "cloud" ? cloudHeaders() : headers(); }
function jsonHeaders(){
  return MODE === "cloud"
    ? Object.assign({ "Content-Type": "application/json; charset=utf-8" }, cloudHeaders())
    : headers({ "Content-Type": "application/json; charset=utf-8" });
}
async function requestJson(base, hdrs, path, opts, signal, cloud){
  const init = Object.assign({}, opts || {});
  init.headers = Object.assign({}, hdrs, (opts && opts.headers) || {});
  if (signal) init.signal = signal;
  const r = await fetch(base + path, init);
  if (r.status === 401) {
    if (cloud) { cloudNeedLogin(); }
    else if (S.account || (S.info && S.info.cloud)) { S.running = false; showAuth("login"); }
    else { askPin(); }
    throw new Error("нужен вход");
  }
  if (!r.ok) {
    let msg = "Ошибка " + r.status, code = "";
    try { const j = await r.json(); if (j && j.error) { msg = j.error; code = j.error; } } catch(e){}
    if (!cloud && r.status === 403 && code === "approval_required") {
      showApprovalWait();
      throw new Error("ждём подтверждения на телефоне");
    }
    throw new Error(msg);
  }
  return r.json();
}
async function api(path, opts, signal){
  return requestJson(reqBase(), reqHeaders(), path, opts, signal, MODE === "cloud");
}
async function localApi(path, opts, signal){
  return requestJson(API, headers(), path, opts, signal, false);
}
async function cloudApi(path, opts, signal){
  return requestJson(CLOUD.base, cloudHeaders(), path, opts, signal, true);
}

/* ============================ состояние чатов ============================
   /api/state: { lastRead: { "<key>": <id сообщения> }, pins: ["<key>"] }
   ключи: cloud:<chatId>, phone:<chatId>, lan:<chatId> */
const CHAT_STATE = { lastRead: {}, pins: new Set(), overrides: new Map(), readLast: new Map(), loaded: false, loading: false };
function chatKeyOf(src, c){
  if (c && c.key) return String(c.key);
  const id = (c && c.id != null) ? c.id : c;
  const s = src === "cloud" ? "cloud" : src === "lan" ? "lan" : "phone";
  return s + ":" + String(id == null ? "" : id);
}
function srcOfChat(c, fallback){
  if (c && c.type === "lan") return "lan";
  if (c && c.kind === "cloud") return "cloud";
  return fallback || "phone";
}
function mergeChatState(j, cloudScope){
  if (!j || typeof j !== "object") return;
  if (j.lastRead && typeof j.lastRead === "object") {
    Object.keys(j.lastRead).forEach(function(k){
      const v = Number(j.lastRead[k]);
      if (isFinite(v)) CHAT_STATE.lastRead[String(k)] = v;
    });
  }
  if (Array.isArray(j.pins)) {
    let base = Array.from(CHAT_STATE.pins);
    if (cloudScope === true) base = base.filter(function(k){ return String(k).indexOf("cloud:") !== 0; });
    else if (cloudScope === false) base = base.filter(function(k){ return String(k).indexOf("cloud:") === 0; });
    else base = [];
    j.pins.forEach(function(k){ base.push(String(k)); });
    CHAT_STATE.pins = new Set(base);
  }
  CHAT_STATE.loaded = true;
  try { saveStateCache(); } catch(e){}
}
let stateLoading = false;
async function loadChatState(){
  if (stateLoading) return;
  const mode = MODE;
  stateLoading = true;
  try {
    const j = await api("/api/state", { cache: "no-store" });
    if (mode !== MODE) return;
    mergeChatState(j, mode === "cloud");
  } catch(e) { /* старый сервер может не поддерживать /api/state */ }
  // закрепления/прочитанное облака нужны и в локальном режиме (общий список)
  if (mode !== "cloud" && CLOUD.token) {
    try {
      const jc = await cloudApi("/api/state", { cache: "no-store" });
      if (mode === MODE) mergeChatState(jc, true);
    } catch(e) {}
  }
  try { renderHomeLists(); } catch(e) {}
  finally { stateLoading = false; }
}
async function putChatState(patch, src){
  const p = Object.assign({}, patch || {});
  const cloud = src === "cloud";
  if (Array.isArray(p.pins)) {
    p.pins = p.pins.filter(function(k){
      return cloud ? String(k).indexOf("cloud:") === 0 : String(k).indexOf("cloud:") !== 0;
    });
  }
  const call = src ? (cloud ? cloudApi : localApi) : api;
  let hdr;
  if (src) hdr = cloud
    ? Object.assign({ "Content-Type": "application/json; charset=utf-8" }, cloudHeaders())
    : headers({ "Content-Type": "application/json; charset=utf-8" });
  else hdr = jsonHeaders();
  try {
    const j = await call("/api/state", {
      method: "PUT",
      headers: hdr,
      body: JSON.stringify(p)
    });
    mergeChatState(j, src ? cloud : MODE === "cloud");
    return j;
  } catch(e) { return null; }
}
function cachedUnread(src, c){
  try {
    if (!c || !c.id) return 0;
    const key = chatKeyOf(src, c);
    const lr = Number(CHAT_STATE.lastRead[key]) || 0;
    if (!lr) return 0;
    const hk = src === "cloud"
      ? ("lc.hist:cloud:" + CLOUD.base + ":" + c.id)
      : ("lc.hist:" + (API || "local") + ":" + c.id);
    const raw = LS.get(hk, "");
    if (!raw) return 0;
    const d = JSON.parse(raw);
    const msgs = Array.isArray(d.msgs) ? d.msgs : [];
    let n = 0;
    msgs.forEach(function(m){
      if (Number(m && m.id) > lr && !(m.fromId && m.fromId === S.id)) n++;
    });
    return n;
  } catch(e) { return 0; }
}
function chatUnread(src, c){
  const key = chatKeyOf(src, c);
  const n = Number(c && c.unread);
  const count = isFinite(n) && n > 0 ? Math.floor(n) : 0;
  // локально прочитанный чат: пока last не ушёл вперёд, серверный unread не показываем
  if (CHAT_STATE.readLast.has(key)) {
    const last = Number(c && c.last) || 0;
    if (last <= (Number(CHAT_STATE.readLast.get(key)) || 0)) return 0;
  }
  // запасной подсчёт по кэшу: если сервер отдал 0, но в истории есть новые
  return Math.max(count, cachedUnread(src, c));
}
/* Базовая отметка прочтения для чатов без lastRead: старые сообщения не горят,
   а новые после первого показа считаются непрочитанными. */
const BASELINED = new Set();
async function ensureUnreadBaseline(src){
  const cloud = src === "cloud";
  const list = cloud ? (CLOUD.chats || []) : (C.list || []);
  const patch = {};
  list.forEach(function(c){
    if (!c || !c.id) return;
    const key = cloud ? chatKeyOf("cloud", c) : chatKeyOf(srcOfChat(c, "phone"), c);
    const lastId = Number(c.lastId) || 0;
    if (lastId <= 0 || BASELINED.has(key)) return;
    if (CHAT_STATE.lastRead[key] != null) { BASELINED.add(key); return; }
    CHAT_STATE.lastRead[key] = lastId;
    patch[key] = lastId;
    BASELINED.add(key);
    c.unread = 0;
  });
  if (!Object.keys(patch).length) return;
  try { await putChatState({ lastRead: patch }, cloud ? "cloud" : "phone"); } catch(e){}
  try { renderHomeLists(); } catch(e){}
}
function chatPinned(src, c){
  const key = chatKeyOf(src, c);
  if (CHAT_STATE.overrides.has(key)) return !!CHAT_STATE.overrides.get(key);
  if (CHAT_STATE.pins.has(key)) return true;
  if (c && typeof c.pinned !== "undefined") return !!c.pinned;
  return false;
}
function findChatByKey(key){
  const lists = [["phone", C.list], ["cloud", CLOUD.chats], ["lan", LAN.chats]];
  for (let i = 0; i < lists.length; i++) {
    const src = lists[i][0], list = lists[i][1] || [];
    for (let k = 0; k < list.length; k++) {
      const c = list[k];
      if (c && chatKeyOf(srcOfChat(c, src), c) === key) return c;
    }
  }
  return null;
}
function zeroUnreadByKey(key){
  let hit = false;
  const lists = [["phone", C.list], ["cloud", CLOUD.chats], ["lan", LAN.chats]];
  lists.forEach(function(pair){
    (pair[1] || []).forEach(function(c){
      if (c && chatKeyOf(srcOfChat(c, pair[0]), c) === key) { c.unread = 0; hit = true; }
    });
  });
  return hit;
}
function currentChatSrc(){
  if (MODE === "cloud") return "cloud";
  const inLocal = (C.list || []).find(function(x){ return x && x.id === C.id; });
  if (inLocal) return srcOfChat(inLocal, "phone");
  if ((CLOUD.chats || []).some(function(x){ return x && x.id === C.id; })) return "cloud";
  return "phone";
}
function currentChatKey(){ return chatKeyOf(currentChatSrc(), C.id); }
function maxSeenMessageId(){
  let max = Number(S.last) || 0;
  (S.msgs || []).forEach(function(m){
    const n = Number(m && m.id);
    if (isFinite(n) && n > max) max = n;
  });
  return max;
}
/* Отметить текущий чат прочитанным до max(id). Свои сообщения тоже входят в id. */
async function markCurrentRead(extraId){
  // на главной/в других разделах чат не считается прочитанным
  if (VIEW !== "chat" || !C.id) return;
  const key = currentChatKey();
  let max = maxSeenMessageId();
  const ex = Number(extraId) || 0;
  if (ex > max) max = ex;
  if (!max) return;
  const prev = Number(CHAT_STATE.lastRead[key]) || 0;
  const cc = findChatByKey(key);
  const lastTs = (cc && Number(cc.last)) || 0;
  if (lastTs > 0) CHAT_STATE.readLast.set(key, Math.max(lastTs, Number(CHAT_STATE.readLast.get(key)) || 0));
  const changed = zeroUnreadByKey(key) || max > prev;
  if (max > prev) {
    CHAT_STATE.lastRead[key] = max;
    putChatState({ lastRead: (function(){ const o = {}; o[key] = max; return o; })() });
  }
  if (changed) renderHomeChats();
}
/* закрепление: PUT pins (replace) */
async function toggleChatPin(src, cOrId, name){
  const cObj = (cOrId && typeof cOrId === "object") ? cOrId : null;
  const key = chatKeyOf(src, cObj || cOrId);
  const id = cObj ? cObj.id : cOrId;
  const c = findChatByKey(key) || cObj;
  const on = chatPinned(src, c || { id: id, key: key });
  const pins = on
    ? Array.from(CHAT_STATE.pins).filter(function(k){ return k !== key; })
    : Array.from(new Set(Array.from(CHAT_STATE.pins).concat(key)));
  CHAT_STATE.pins = new Set(pins);
  CHAT_STATE.overrides.set(key, !on);
  CHAT_STATE.loaded = true;
  const nm = name || (c && c.name) || "Чат";
  // перерисовываем сразу, не ждём ответ сервера
  if (c) c.pinned = !on;
  renderHomeLists();
  renderChats();
  renderCloudChats();
  const j = await putChatState({ pins: pins }, src);
  if (!j) { // сервер не принял — откатываем
    CHAT_STATE.overrides.delete(key);
    if (on) CHAT_STATE.pins.add(key); else CHAT_STATE.pins.delete(key);
    if (c) c.pinned = on;
    toast("Не удалось изменить закрепление");
  } else {
    toast(on ? ("«" + nm + "» откреплён") : ("«" + nm + "» закреплён"));
  }
  renderHomeLists();
  renderChats();
  renderCloudChats();
}


/* ============================ заметки ============================ */
const Notes = {
  async list(){
    if (NATIVE) return JSON.parse(Native.list() || "[]");
    const r = await api("/api/notes");
    return r.notes || [];
  },
  async get(id){
    if (NATIVE) return JSON.parse(Native.get(id) || "null");
    return await api("/api/notes/" + encodeURIComponent(id));
  },
  async save(note){
    if (NATIVE) return JSON.parse(Native.save(JSON.stringify(note)));
    const body = { title: note.title || "", body: note.body || "", updated: note.updated || now() };
    delete body.id;
    return await api("/api/notes/" + encodeURIComponent(note.id), {
      method: "PUT", headers: headers({ "Content-Type": "application/json; charset=utf-8" }), body: JSON.stringify(body)
    });
  },
  async remove(id){
    if (NATIVE) { Native.remove(id); return; }
    await api("/api/notes/" + encodeURIComponent(id), { method: "DELETE" });
  }
};

const N = { meta: [], cache: {}, filter: "", editing: null, dirty: false, saveTimer: null, loading: false };

function noteTitle(n){ return (n.title || "").trim() || "Без названия"; }
function noteSnippet(body){
  return String(body || "").replace(/\s+/g, " ").trim().slice(0, 160);
}

async function loadNotes(force){
  if (TOKEN) return; // гостю заметки недоступны
  if (S.info && S.info.cloud) return; // в облаке заметок нет
  if (MODE === "cloud" && VIEW === "chat") return; // смотрим облачный чат — заметки локальные
  try {
    N.meta = await Notes.list();
    LS.set("lc.notesCache", JSON.stringify(N.meta));
    renderNotes();
  } catch(e) {
    if (!N.meta.length) {
      try { N.meta = JSON.parse(LS.get("lc.notesCache", "[]")); renderNotes(); } catch(e2){}
    }
  }
}

function renderNotes(){
  const box = $("#noteList");
  const q = N.filter.trim().toLowerCase();
  const rows = N.meta.filter(n => !q || noteTitle(n).toLowerCase().includes(q));
  if (VIEW === "notes") {
    $("#sub").textContent = N.meta.length ? ("на этом устройстве: " + N.meta.length) : "пока пусто";
  }
  if (!rows.length) {
    box.innerHTML =
      '<div class="nempty">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M6 3h9l4 4v14H6z"/><path d="M9 9h7M9 13h7M9 17h4"/></svg>' +
      (q ? "<b>Ничего не найдено</b><span>Попробуйте другой запрос</span>"
         : "<b>Заметок пока нет</b><span>Нажмите «+», чтобы создать первую</span>") +
      "</div>";
    updateHomeHead();
    return;
  }
  box.innerHTML = rows.map(n => {
    const body = N.cache[n.id] || n.snippet || "";
    const sn = noteSnippet(body);
    return '<div class="note" data-id="' + esc(n.id) + '">' +
      '<div class="nt">' + esc(noteTitle(n)) + "</div>" +
      (sn ? '<div class="ns">' + esc(sn) + "</div>" : "") +
      '<div class="nd"><span>' + esc(fmtDate(n.updated)) + "</span>" +
      (n.size ? "<span>" + fmtSize(n.size) + "</span>" : "") + "</div></div>";
  }).join("");
  box.querySelectorAll(".note").forEach(el => {
    el.addEventListener("click", () => openEditor(el.dataset.id));
  });
  updateHomeHead();
}

async function openEditor(id){
  let note = null;
  try { note = await Notes.get(id); } catch(e){}
  if (!note) note = { id: id, title: "", body: "", created: now(), updated: now() };
  N.editing = note;
  N.dirty = false;
  $("#edTitle").value = note.title || "";
  $("#edBody").value = note.body || "";
  $("#edMeta").textContent = fmtDate(note.updated || now());
  $("#edPush").hidden = !(NATIVE && S.connected);
  $("#editor").hidden = false;
  setTimeout(() => { try { $("#edBody").focus(); } catch(e){} }, 60);
}

function closeEditor(){
  flushNote();
  $("#editor").hidden = true;
  const n = N.editing;
  N.editing = null;
  if (n && !String(n.title || "").trim() && !String(n.body || "").trim()) {
    Notes.remove(n.id).then(() => loadNotes()).catch(() => {});
  }
  loadNotes();
}

function scheduleSave(){
  N.dirty = true;
  $("#edMeta").textContent = "сохранение…";
  clearTimeout(N.saveTimer);
  N.saveTimer = setTimeout(flushNote, 600);
}

async function flushNote(){
  clearTimeout(N.saveTimer);
  const n = N.editing;
  if (!n || !N.dirty) return;
  N.dirty = false;
  n.title = $("#edTitle").value;
  n.body = $("#edBody").value;
  n.updated = now();
  try {
    const saved = await Notes.save(n);
    if (saved && saved.updated) n.updated = saved.updated;
    N.cache[n.id] = n.body;
    $("#edMeta").textContent = "сохранено · " + fmtDate(n.updated);
    const i = N.meta.findIndex(m => m.id === n.id);
    const meta = { id: n.id, title: n.title, updated: n.updated, size: (n.body || "").length };
    if (i >= 0) N.meta[i] = meta; else N.meta.unshift(meta);
    N.meta.sort((a, b) => b.updated - a.updated);
  } catch(e) {
    $("#edMeta").textContent = "не сохранено: " + (e.message || "ошибка");
  }
}

async function newNote(){
  const note = { id: uuid(), title: "", body: "", created: now(), updated: now() };
  try { await Notes.save(note); } catch(e){ toast("Не удалось создать заметку"); return; }
  N.meta.unshift({ id: note.id, title: "", updated: note.updated, size: 0 });
  N.cache[note.id] = "";
  renderNotes();
  openEditor(note.id);
}

/* ============================ синхронизация ============================ */
const SY = { dir: "push", picked: new Set(), remote: [], local: [] };

function setSyncStatus(text, cls){
  const el = $("#syncStatus");
  el.textContent = text;
  el.className = "hint" + (cls ? " " + cls : "");
}

async function openSync(){
  SY.picked = new Set();
  $("#syncSheet").hidden = false;
  $("#syncBody").hidden = true;
  $("#syncPc").hidden = true;
  if (!NATIVE) {
    $("#syncPc").hidden = false;
    setSyncStatus("Заметки этого ПК: " + N.meta.length);
    return;
  }
  setSyncStatus("проверяю связь с ПК…");
  try {
    await api("/api/info");
    S.connected = true;
  } catch(e) {
    setSyncStatus("ПК недоступен. Включите компьютер и проверьте, что вы в одной Wi-Fi сети.");
    return;
  }
  setSyncStatus("связь с ПК есть. Выберите, что синхронизировать.");
  $("#syncBody").hidden = false;
  await buildSyncList();
}

async function buildSyncList(){
  try {
    if (SY.dir === "push") {
      SY.local = await Notes.list();
      SY.remote = (await api("/api/notes")).notes || [];
    } else {
      SY.local = await Notes.list();
      SY.remote = (await api("/api/notes")).notes || [];
    }
  } catch(e) {
    setSyncStatus("Не удалось получить список: " + (e.message || "нет связи"));
    return;
  }
  const rows = SY.dir === "push" ? SY.local : SY.remote;
  const other = new Set((SY.dir === "push" ? SY.remote : SY.local).map(n => n.id));
  const box = $("#syncList");
  if (!rows.length) {
    box.innerHTML = '<div class="nempty" style="padding:26px"><span>' +
      (SY.dir === "push" ? "На этом устройстве нет заметок" : "На ПК нет заметок") + "</span></div>";
    $("#syncCount").textContent = "";
    updateSyncButton();
    return;
  }
  box.innerHTML = rows.map(n => {
    const both = other.has(n.id);
    return '<label class="srow"><input type="checkbox" value="' + esc(n.id) + '">' +
      '<span class="st">' + esc(noteTitle(n)) + "</span>" +
      '<span class="sd">' + (both ? "есть на обоих" : "") + "</span></label>";
  }).join("");
  box.querySelectorAll("input").forEach(inp => {
    inp.addEventListener("change", () => {
      if (inp.checked) SY.picked.add(inp.value); else SY.picked.delete(inp.value);
      updateSyncButton();
    });
  });
  $("#syncAll").checked = false;
  updateSyncButton();
}

function updateSyncButton(){
  const n = SY.picked.size;
  $("#syncCount").textContent = n ? ("выбрано: " + n) : "";
  $("#syncGo").disabled = !n;
  $("#syncGo").textContent = SY.dir === "push"
    ? "Отправить на ПК" + (n ? " (" + n + ")" : "")
    : "Забрать с ПК" + (n ? " (" + n + ")" : "");
}

async function doSync(){
  const ids = Array.from(SY.picked);
  if (!ids.length) return;
  $("#syncGo").disabled = true;
  try {
    if (SY.dir === "push") {
      const notes = [];
      for (const id of ids) {
        const n = await Notes.get(id);
        if (n) notes.push({ id: n.id, title: n.title || "", body: n.body || "", updated: n.updated || now() });
      }
      const res = await api("/api/notes/import", {
        method: "POST", headers: headers({ "Content-Type": "application/json; charset=utf-8" }),
        body: JSON.stringify({ notes: notes })
      });
      toast("Отправлено: новых " + res.added + ", обновлено " + res.updated + (res.skipped ? ", без изменений " + res.skipped : ""));
    } else {
      const all = (await api("/api/notes/export")).notes || [];
      const picked = all.filter(n => ids.includes(n.id));
      for (const n of picked) {
        await Notes.save({ id: n.id, title: n.title || "", body: n.body || "", created: n.created, updated: n.updated });
      }
      toast("Получено заметок: " + picked.length);
    }
    SY.picked = new Set();
    $("#syncSheet").hidden = true;
    loadNotes();
  } catch(e) {
    toast("Не получилось: " + (e.message || "нет связи"), 3500);
  } finally {
    updateSyncButton();
  }
}

/* ============================ чат ============================ */
const feed = $("#feed");
const MAX_CACHE = 5000;

/* состояние мультивыделения сообщений (long-press → выбрать → удалить) */
const SEL = { on:false, ids:new Set(), hist:false, suppress:false, suppressT:0 };

/* история хранится и локально (в браузере), чтобы пережить перезагрузку
   и показываться, даже если сервер временно недоступен */
function histKey(){
  if (MODE === "cloud") return "lc.hist:cloud:" + CLOUD.base + ":" + C.id;
  return "lc.hist:" + (API || "local") + ":" + C.id;
}
function saveHist(){
  try {
    LS.set(histKey(), JSON.stringify({ epoch: S.epoch, last: S.last, msgs: S.msgs.slice(-MAX_CACHE) }));
  } catch(e){}
}
function restoreHist(){
  try {
    const raw = LS.get(histKey(), "");
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.msgs) || !d.msgs.length) return false;
    S.epoch = d.epoch || 0;
    S.last = d.last || 0;
    S.msgs = [];
    S.seen.clear(); S.lastDay = ""; S.lastAuthor = "";
    feed.querySelectorAll(".msg,.day").forEach(n => n.remove());
    d.msgs.forEach(m => renderMessage(m));
    showEmpty(!S.msgs.length);
    scrollBottom(true);
    return true;
  } catch(e){ return false; }
}
function resetHist(){
  S.msgs = [];
  try { LS.del(histKey()); } catch(e){}
}
let historyLoading = false;
async function loadFullHistory(){
  if (historyLoading || !S.running) return;
  const myChat = C.id, mySeq = CHAT_SWITCH;
  historyLoading = true;
  try {
    const r = await api("/api/messages?chat=" + encodeURIComponent(myChat) + "&since=0&epoch=0&wait=0");
    if (C.id !== myChat || mySeq !== CHAT_SWITCH) return;
    if (!r || !Array.isArray(r.messages) || !r.messages.length) return;
    const msgs = r.messages;
    if (msgs.length <= (S.msgs || []).length && String(r.epoch || "") === String(S.epoch || "")) return;
    S.epoch = r.epoch || S.epoch;
    S.last = 0; S.seen.clear(); S.lastDay = ""; S.lastAuthor = "";
    S.msgs = [];
    feed.querySelectorAll(".msg,.day").forEach(n => n.remove());
    msgs.forEach(m => renderMessage(m));
    S.last = r.last || (msgs.length ? (Number(msgs[msgs.length - 1].id) || 0) : 0);
    showEmpty(!S.msgs.length);
    saveHist();
    scrollBottom(true);
    if (STICK.on) stickTick();
    try { updateChatScroll(); } catch(e){}
  } catch(e) {
  } finally {
    historyLoading = false;
  }
}

/* ---------- офлайн-кэш: списки чатов, состояние и переписка ---------- */
const CACHE_VER = 1;
function cacheKey(name){ return "lc.cache.v" + CACHE_VER + "." + name; }
function cacheGet(name){
  try { const raw = LS.get(cacheKey(name), ""); return raw ? JSON.parse(raw) : null; } catch(e){ return null; }
}
function cacheSet(name, value){
  try { LS.set(cacheKey(name), JSON.stringify(value)); } catch(e){}
}
function saveChatsCache(){
  try {
    cacheSet("chats.phone", { at: Date.now(), list: C.list || [] });
    cacheSet("chats.cloud", { at: Date.now(), list: CLOUD.chats || [] });
    cacheSet("chats.lan", { at: Date.now(), list: LAN.chats || [] });
    cacheSet("info", { at: Date.now(), info: S.info || null });
  } catch(e){}
}
function restoreChatsCache(){
  try {
    const p = cacheGet("chats.phone");
    if (p && Array.isArray(p.list) && p.list.length) C.list = p.list;
    const c = cacheGet("chats.cloud");
    if (c && Array.isArray(c.list) && c.list.length) CLOUD.chats = c.list;
    const l = cacheGet("chats.lan");
    if (l && Array.isArray(l.list) && l.list.length) LAN.chats = l.list;
    const inf = cacheGet("info");
    if (inf && inf.info && !S.info) S.info = inf.info;
  } catch(e){}
}
function saveStateCache(){
  try {
    cacheSet("state", {
      lastRead: CHAT_STATE.lastRead,
      pins: Array.from(CHAT_STATE.pins),
      readLast: Array.from(CHAT_STATE.readLast.entries())
    });
  } catch(e){}
}
function restoreStateCache(){
  try {
    const d = cacheGet("state");
    if (!d) return;
    if (d.lastRead && typeof d.lastRead === "object") CHAT_STATE.lastRead = d.lastRead;
    if (Array.isArray(d.pins)) CHAT_STATE.pins = new Set(d.pins);
    if (Array.isArray(d.readLast)) CHAT_STATE.readLast = new Map(d.readLast);
    if (Object.keys(CHAT_STATE.lastRead || {}).length || CHAT_STATE.pins.size) CHAT_STATE.loaded = true;
  } catch(e){}
}
/* заранее кэшируем по 30 последних сообщений каждого чата */
let prefetchBusy = false;
const prefetchAt = { phone: 0, cloud: 0 };
async function prefetchHistories(src){
  if (prefetchBusy || S.offline) return;
  // не чаще раза в 5 минут на источник
  if (Date.now() - (prefetchAt[src] || 0) < 5 * 60 * 1000) return;
  prefetchAt[src] = Date.now();
  const list = src === "cloud" ? (CLOUD.chats || []) : (C.list || []);
  if (!list.length) return;
  prefetchBusy = true;
  try {
    const call = src === "cloud" ? cloudApi : localApi;
    const baseKey = src === "cloud"
      ? ("lc.hist:cloud:" + CLOUD.base + ":")
      : ("lc.hist:" + (API || "local") + ":");
    let n = 0;
    for (let i = 0; i < list.length && n < 30; i++) {
      const c = list[i];
      if (!c || !c.id) continue;
      try {
        const r = await call("/api/messages?chat=" + encodeURIComponent(c.id) + "&since=0&wait=0");
        const msgs = Array.isArray(r && r.messages) ? r.messages : [];
        if (msgs.length) {
          LS.set(baseKey + c.id, JSON.stringify({
            epoch: r.epoch || 0,
            last: r.last || 0,
            msgs: msgs.slice(-Math.min(MAX_CACHE, 60))
          }));
        }
      } catch(e) { break; }
      n++;
      await new Promise((res) => setTimeout(res, 80));
    }
  } finally {
    prefetchBusy = false;
  }
}

function nearBottom(){ return feed.scrollHeight - feed.scrollTop - feed.clientHeight < 140; }
function scrollBottom(force){ if (force || nearBottom()) feed.scrollTop = feed.scrollHeight; setTimeout(updateChatScroll, 0); }

/* 5.91.2: при входе в чат держим ленту внизу, пока догружается содержимое */
const STICK = { on: false, until: 0, lastTop: 0, timer: 0 };
function stickJump(){
  if (!STICK.on) return;
  try { feed.scrollTop = feed.scrollHeight; } catch(e){}
  STICK.lastTop = feed.scrollTop;
}
function stickTick(){
  if (!STICK.on) return;
  if (Date.now() > STICK.until) { STICK.on = false; return; }
  const top = feed.scrollTop;
  if (top < STICK.lastTop - 24) { STICK.on = false; return; } // пользователь сам ушёл вверх
  const max = feed.scrollHeight - feed.clientHeight;
  if (max > 0 && max - top > 8) { try { feed.scrollTop = max; } catch(e){} }
  STICK.lastTop = feed.scrollTop;
}
function stickToBottom(ms){
  STICK.on = true;
  STICK.until = Date.now() + (ms || 2000);
  STICK.lastTop = feed.scrollTop;
  stickJump();
  requestAnimationFrame(stickJump);
  setTimeout(stickJump, 40);
  setTimeout(stickJump, 160);
  clearTimeout(STICK.timer);
  (function loop(){
    if (!STICK.on) return;
    stickTick();
    if (STICK.on) STICK.timer = setTimeout(loop, 120);
  })();
}
function stickRelease(){ STICK.on = false; clearTimeout(STICK.timer); STICK.timer = 0; }
try {
  feed.addEventListener("load", function(){ if (STICK.on) stickTick(); }, true);
  feed.addEventListener("error", function(){ if (STICK.on) stickTick(); }, true);
  feed.addEventListener("loadedmetadata", function(){ if (STICK.on) stickTick(); }, true);
  try {
    const mo = new MutationObserver(function(){ if (STICK.on) stickTick(); });
    mo.observe(feed, { childList: true });
  } catch(e){}
} catch(e){}

/* ТВ-веб: пузыри прокрутки ленты справа */
function updateChatScroll(){
  const box = $("#chatScroll");
  if (!box) return;
  const up = box.querySelector(".cscroll.up");
  const down = box.querySelector(".cscroll.down");
  const max = Math.max(0, feed.scrollHeight - feed.clientHeight);
  const top = feed.scrollTop;
  if (up) up.disabled = top <= 4;
  if (down) down.disabled = top >= max - 4;
}
function chatScrollBy(dir){
  const step = Math.max(160, Math.round(feed.clientHeight * 0.8));
  const max = Math.max(0, feed.scrollHeight - feed.clientHeight);
  const to = Math.min(max, Math.max(0, feed.scrollTop + (dir === "up" ? -step : step)));
  feed.scrollTop = to;
  setTimeout(updateChatScroll, 60);
}
(function initChatScroll(){
  const box = $("#chatScroll");
  if (!box) return;
  box.querySelectorAll(".cscroll").forEach(function(b){
    b.addEventListener("click", function(ev){
      ev.preventDefault();
      chatScrollBy(b.getAttribute("data-scroll"));
    });
  });
  feed.addEventListener("scroll", updateChatScroll, { passive: true });
  window.addEventListener("resize", updateChatScroll);
  updateChatScroll();
})();
function showEmpty(show){ $("#empty").style.display = show ? "" : "none"; }
function vpnActive(){
  try { return !!(NATIVE && window.Native && Native.isVpnActive && Native.isVpnActive()); } catch(e){ return false; }
}
function setOffline(v){
  S.offline = v;
  $("#dot").classList.toggle("off", v);
  const off = $("#offline");
  if (off) {
    off.classList.toggle("on", v);
    off.textContent = v
      ? (vpnActive()
        ? "VPN включён — локальный сервер может быть недоступен · нажмите, чтобы повторить"
        : (MODE !== "cloud"
          ? "Телефон не в сети — локальные чаты только для чтения, облачные работают · нажмите, чтобы повторить"
          : "нет связи с сервером, переподключаюсь… · нажмите, чтобы повторить"))
      : "нет связи с сервером, переподключаюсь…";
  }
  if (!v) HB.fails = 0; // связь вернулась — счётчик heartbeat сбрасываем
  try { updateSend(); } catch(e){}
}

/* телефон/сервер пропал: остаёмся в приложении, локальные чаты — только чтение */
function enterOfflineMode(reason){
  const was = S.offline;
  setOffline(true);
  const off = $("#offline");
  if (off) {
    off.classList.add("on");
    const tail = (MODE !== "cloud" && !isServerApp())
      ? "работаем без телефона · показан кэш чатов"
      : "локальные чаты только для чтения, облачные работают";
    off.textContent = (reason ? reason + " · " : "") + tail + " · нажмите, чтобы повторить";
  }
  if (!was) {
    try { renderChats(); renderHomeLists(); } catch(e){}
    try { if (CLOUD.token) renderCloudChats(); } catch(e){}
  }
}

/* ===== локальный сервер пропал → быстро уходим в облако ===== */
const CLOUD_FALLBACK_URL = "https://chat.l-chat.ru/";
const HB = { fails: 0, oks: 0, down: false, timer: 0, redirecting: false, busy: false };
const PHONE = { ping: null, lastPing: null, lastOk: 0, fails: 0, softUntil: 0, cardOpen: false,
  cloudBase: "", cloudSeen: 0, cloudProbe: null };
const CLIENTS = { list: [], pending: 0, server: null, error: false, lastOk: 0, timer: 0, loading: false };

/* страница открыта с локального адреса (не приложение и не облако) */
function isLocalPage(){
  if (NATIVE) return false;
  const h = String(location.hostname || "").toLowerCase();
  if (!h) return false;
  if (/(^|\.)l-chat\.ru$/.test(h)) return false; // облако и l-chat.ru — не локальные
  if (h === "localhost") return true;
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || /\.local$/.test(h);
}
function isCloudView(){ return MODE === "cloud" || !!(S.info && S.info.cloud); }
function cloudFallbackUrl(){
  const t = (typeof CLOUD !== "undefined" && CLOUD && CLOUD.token) || "";
  return t ? CLOUD_FALLBACK_URL + "?auth=" + encodeURIComponent(t) : CLOUD_FALLBACK_URL;
}
function heartbeatUrl(){
  const base = String(API || "").replace(/\/+$/, "");
  return base + "/api/info";
}
/* клиент (не сервер телефона) умеет мерить пинг и показывать иконку телефона */
function isPingableClient(){
  if (isCloudView()) return false;
  if (NATIVE) return !!S.info && !isServerApp() && !!API;
  return isLocalPage();
}
/* лёгкий heartbeat: два сетевых промаха подряд — сразу в облако */
async function heartbeatTick(){
  HB.timer = 0;
  if (HB.busy || !isPingableClient() || HB.redirecting) return;
  HB.busy = true;
  let ctrl = null, tm = 0;
  const t0 = performance.now();
  try {
    if (window.AbortController) {
      ctrl = new AbortController();
      tm = setTimeout(() => { try { ctrl.abort(); } catch(e){} }, 4000);
    }
    await fetch(heartbeatUrl(), {
      headers: headers(),
      cache: "no-store",
      signal: ctrl ? ctrl.signal : undefined
    });
    const ms = Math.max(0, Math.round(performance.now() - t0));
    const wasOffline = S.offline;
    HB.fails = 0;
    if (PHONE.fails > 0) PHONE.softUntil = Date.now() + 15000;
    PHONE.fails = 0;
    PHONE.ping = ms;
    PHONE.lastPing = ms;
    PHONE.lastOk = Date.now();
    setOffline(false);
    updatePhoneStatus();
    // связь вернулась — подтягиваем свежие списки и историю
    if (wasOffline) {
      try {
        prefetchAt.phone = 0; prefetchAt.cloud = 0;
        loadInfo(); loadChats(); loadChatState();
        if (CLOUD.token) loadCloudChats();
        pollNow();
        syncStart();
      } catch(err) {}
    }
  } catch(e) {
    if (HB.redirecting || !isPingableClient()) return;
    HB.fails += 1;
    PHONE.fails = HB.fails;
    PHONE.ping = null;
    updatePhoneStatus();
    // не уходим в облако сами: остаёмся в кэше, локальные чаты только для чтения
    if (HB.fails >= 4) enterOfflineMode("Телефон не в сети");
  } finally {
    if (tm) clearTimeout(tm);
    HB.busy = false;
  }
  if (!HB.redirecting) HB.timer = setTimeout(heartbeatTick, document.visibilityState === "hidden" ? 15000 : 2500);
}
function startCloudHeartbeat(){
  if (!isPingableClient() || HB.redirecting || HB.timer) return;
  heartbeatTick();
}
function stopCloudHeartbeat(){
  if (HB.timer) { clearTimeout(HB.timer); HB.timer = 0; }
}
function goCloudNow(){
  if (HB.redirecting) return;
  if (!isLocalPage() || isCloudView()) return;
  HB.redirecting = true;
  stopCloudHeartbeat();
  closePhoneCard();
  const el = $("#cloudFallback");
  if (el) { el.hidden = false; el.classList.add("on"); }
  const url = cloudFallbackUrl();
  // replace: кнопка «назад» не должна возвращать на мёртвую страницу
  setTimeout(() => {
    try { location.replace(url); } catch(e) { location.href = url; }
  }, 300);
}

/* ===== иконка: телефон (клиент) или клиенты (сервер телефона) ===== */
function isPhonePage(){
  if (isServerApp() || isCloudView()) return false;
  if (!isLocalPage() && !NATIVE) return false;
  return !!localPhoneConnected();
}
function phoneLabel(st){ return st === "green" ? "Отлично" : st === "yellow" ? "Средне" : st === "red" ? "Плохо" : "Нет данных"; }
/* облако не может fetch'ить http-телефон (mixed content), но может найти его
   через https-адрес в сети и предложить/выполнить переход на страницу телефона */
function cloudPhoneFound(){
  return isCloudView() && !isServerApp() && !!PHONE.cloudBase &&
    (Date.now() - PHONE.cloudSeen < 60000);
}
function cloudPhoneHost(){
  try { return new URL(PHONE.cloudBase).host; } catch(e) { return String(PHONE.cloudBase || "").replace(/^https?:\/\//, "").replace(/\/+$/, ""); }
}
function phoneState(){
  if (cloudPhoneFound()) return "green";
  if (!isPhonePage()) return "black";
  const fails = Math.max(HB.fails || 0, PHONE.fails || 0);
  if (fails >= 4) return "black";
  if (fails > 0) return "yellow";
  if (PHONE.ping == null) return "black"; // не показываем зелёный до первого успеха
  if (PHONE.ping > 400) return "red";
  if (PHONE.ping > 150) return "yellow";
  if (PHONE.softUntil && Date.now() < PHONE.softUntil) return "yellow"; // был сбой
  return "green";
}
function onlineClients(){ return (CLIENTS.list || []).filter(c => c && c.online); }
function clientLastMs(c){
  const n = Number(c && c.last);
  if (!isFinite(n) || n <= 0) return 0;
  return n < 1e12 ? n * 1000 : n;
}
function clientStale(c){
  const ms = clientLastMs(c);
  return !!ms && (Date.now() - ms) > 45000;
}
function clientColor(c){
  if (!c || !c.online) return "black";
  const p = Number(c.ping);
  if (isFinite(p) && p > 400) return "red";
  if (isFinite(p) && p > 150) return "yellow";
  if (clientStale(c)) return "yellow";
  return "green";
}
function serverState(){
  if (CLIENTS.error) return "red";
  const online = onlineClients();
  if (online.some(c => { const p = Number(c.ping); return isFinite(p) && p > 400; })) return "red";
  if (CLIENTS.pending > 0) return "yellow";
  if (!online.length) return "black";
  if (online.some(c => { const p = Number(c.ping); return isFinite(p) && p > 150; })) return "yellow";
  if (online.some(clientStale)) return "yellow";
  return "green";
}
function updatePhoneStatus(){
  const el = $("#phoneStatus");
  if (!el) return;
  const server = isServerIndicator();
  const st = server ? serverState() : phoneState();
  el.dataset.state = st;
  const phoneIcon = el.querySelector(".ps-phone");
  const clientsIcon = el.querySelector(".ps-clients");
  if (phoneIcon) phoneIcon.hidden = server;
  if (clientsIcon) clientsIcon.hidden = !server;
  const dot = $("#phoneDot");
  if (dot) dot.className = "ps-dot " + st;
  const online = server ? onlineClients().length : 0;
  const badge = $("#phoneBadge");
  if (badge) {
    badge.hidden = !server || online <= 0;
    badge.textContent = String(online);
    badge.style.display = (server && online > 0) ? "" : "none";
  }
  const pend = $("#phonePending");
  if (pend) {
    // отдельный бейдж «+N» перегружал иконку; ожидание видно по жёлтой лампе и в карточке
    pend.hidden = true;
    pend.textContent = "+" + CLIENTS.pending;
    pend.style.display = "none";
  }
  let label;
  if (server) label = "Клиенты: " + online + " онлайн" + (CLIENTS.pending ? ", ожидают " + CLIENTS.pending : "");
  else if (cloudPhoneFound()) label = "Телефон в сети: " + cloudPhoneHost() + " — нажмите, чтобы подключиться";
  else if (isPhonePage()) label = "Телефон: " + phoneLabel(st) + (PHONE.ping != null ? ", " + PHONE.ping + " мс" : "");
  else label = "Телефон не подключён";
  el.title = label;
  el.setAttribute("aria-label", label);
  if (isCloudView() && !server) startCloudPhoneProbe();
  positionPhoneStatus();
  if (PHONE.cardOpen) renderPhoneCard();
}
function agoText(v){
  const ms = clientLastMs({ last: v });
  if (!ms) return "неизвестно";
  const d = Date.now() - ms;
  if (d < 60000) return "только что";
  const m = Math.floor(d / 60000);
  if (m < 60) return m + " мин назад";
  const h = Math.floor(m / 60);
  if (h < 24) return h + " ч назад";
  return new Date(ms).toLocaleDateString("ru-RU");
}
function renderPhoneCard(){
  const title = $("#phoneCardTitle"), sub = $("#phoneCardSub"), body = $("#phoneCardBody"), acts = $("#phoneCardActions");
  if (!title || !body || !acts) return;
  if (isServerIndicator()){
    const onlineList = onlineClients();
    const online = onlineList.length;
    title.textContent = "Клиенты";
    if (sub) sub.textContent = online + " онлайн" + (CLIENTS.pending ? " · " + CLIENTS.pending + " ожидают" : "");
    let html = "";
    if (!onlineList.length) {
      html = '<div class="pc-none">Нет подключённых клиентов. Нажмите «Подключить», чтобы открыть QR и ссылку.</div>';
    } else {
      html = '<div class="pc-list">';
      onlineList.forEach(c => {
        const p = Number(c.ping);
        const ping = isFinite(p) ? (p + " мс") : "—";
        html += '<div class="pc-client"><span class="pc-cdot ' + clientColor(c) + '"></span>' +
          '<div class="pc-cmain"><div class="pc-cname">' + esc(c.name || "Клиент") + '</div>' +
          '<div class="pc-cinfo">' + esc(c.info || "") + '</div></div>' +
          '<div class="pc-cmeta">' + esc(ping) + '<br>онлайн</div></div>';
      });
      html += "</div>";
    }
    if (CLIENTS.pending > 0) {
      html += '<div class="pc-pending"><span>Ожидают подтверждения: ' + CLIENTS.pending + '</span>' +
        '<button type="button" class="btn" data-pc="approve">Подтвердить</button></div>';
    }
    body.innerHTML = html;
    acts.innerHTML = '<button type="button" class="btn" data-pc="devices">Устройства</button>' +
      (online ? "" : '<button type="button" class="btn pri" data-pc="connect">Подключить</button>');
  } else if (isPhonePage()){
    const st = phoneState();
    title.textContent = (S.info && S.info.name) || "Телефон";
    if (sub) sub.textContent = "Локальный сервер";
    const ping = PHONE.ping == null ? "—" : (PHONE.ping + " мс");
    const addr = localPhoneAddress() || location.host || origin();
    body.innerHTML =
      '<div class="pc-state ' + st + '">' + phoneLabel(st) + '</div>' +
      '<div class="pc-row"><span>Адрес</span><b>' + esc(addr) + '</b></div>' +
      '<div class="pc-row"><span>Пинг</span><b>' + esc(ping) + '</b></div>';
    acts.innerHTML =
      '<button type="button" class="btn" data-pc="settings">Настройки</button>' +
      ((st === "red" || st === "black") ? '<button type="button" class="btn pri" data-pc="connectPhone">Подключиться</button>' : '') +
      '<button type="button" class="btn danger" data-pc="off">Отключиться</button>';
  } else {
    if (cloudPhoneFound()) {
      title.textContent = "Телефон в сети";
      if (sub) sub.textContent = cloudPhoneHost();
      body.innerHTML = '<div class="pc-none">Телефон доступен в локальной сети. Нажмите «Подключиться» — откроется его страница, без экрана входа.</div>' +
        '<div class="pc-row" id="pcConnectState" hidden><span>Состояние</span><b>подключаюсь…</b></div>';
    } else {
      title.textContent = "Телефон не подключён";
      if (sub) sub.textContent = "";
      body.innerHTML = '<div class="pc-none">Этот сервер работает без телефона. Подключитесь к телефону в локальной сети — страница останется на месте.</div>' +
        '<div class="pc-row" id="pcConnectState" hidden><span>Состояние</span><b>подключаюсь…</b></div>';
    }
    acts.innerHTML =
      '<button type="button" class="btn pri" data-pc="connectPhone">Подключиться</button>' +
      '<a class="btn" href="https://chat.l-chat.ru">Облако</a>';
  }
}
function openPhoneCard(){
  PHONE.cardOpen = true;
  renderPhoneCard();
  const card = $("#phoneCard");
  if (card) { card.hidden = false; card.classList.add("on"); }
}
function closePhoneCard(){
  PHONE.cardOpen = false;
  const card = $("#phoneCard");
  if (card) { card.hidden = true; card.classList.remove("on"); }
}
function togglePhoneCard(){ if (PHONE.cardOpen) closePhoneCard(); else openPhoneCard(); }
function openSettingsLocal(){
  try { openSettings(); } catch(e){}
  try { if (typeof openLocalNet === "function") openLocalNet(); } catch(e){}
}
/* Куда пробовать подключаться без перехода на страницу входа. */
function phoneConnectCandidates(){
  const out = [];
  function push(u){
    u = String(u || "").trim().replace(/\/+$/, "");
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = "http://" + u;
    if (out.indexOf(u) < 0) out.push(u);
  }
  if (API && !/^https?:\/\/(chat\.)?l-chat\.ru/i.test(API)) push(API);
  push(LS.get("lc.phone.base", ""));
  if (NATIVE && window.Native) {
    try { if (Native.localServerUrl) push(Native.localServerUrl()); } catch(e){}
    try { if (Native.serverUrlIp) push(Native.serverUrlIp()); } catch(e){}
  }
  if (!NATIVE && isLocalPage()) push(origin());
  const info = S.info || {};
  (info.urls || []).forEach(push);
  return out;
}
/* Поиск телефона в сети через ту же публичную тему, что и на l-chat.ru. */
async function discoverPhoneBase(){
  try {
    const r = await fetchWithTimeout("https://ntfy.sh/lc-9f4b7c1e6a2d8f3b5c0e/json?poll=1&since=all", { cache: "no-store" }, 3500);
    if (!r.ok) return "";
    const text = await r.text();
    let last = null;
    text.split("\n").forEach(line => {
      line = line.trim();
      if (!line) return;
      try {
        const o = JSON.parse(line);
        if (o.event === "message" && o.message) last = o;
      } catch(e){}
    });
    if (!last) return "";
    const d = JSON.parse(last.message);
    if (!d || !d.ip) return "";
    const ts = Number(d.ts) || (Number(last.time) * 1000) || 0;
    if (ts && Date.now() - ts > 10 * 60 * 1000) return "";
    return "http://" + d.ip + (Number(d.port) === 80 ? "" : ":" + (d.port || 8080)) + "/";
  } catch(e) { return ""; }
}
/* Проверка «телефон снова в сети» из облака. Fetch к http-телефону из https
   запрещён, поэтому проверяем только адрес и предлагаем переход. */
async function probeCloudPhone(){
  if (!isCloudView() || isServerApp()) return;
  const found = await discoverPhoneBase();
  if (found) { PHONE.cloudBase = found; PHONE.cloudSeen = Date.now(); }
  else if (!cloudPhoneFound()) { PHONE.cloudBase = ""; PHONE.cloudSeen = 0; }
  updatePhoneStatus();
  // ПК в облаке: телефон снова в сети — один раз за вкладку открываем локальные чаты.
  if (found && isCloudHost() && VIEW !== "chat") {
    let done = false;
    try { done = sessionStorage.getItem("lc.cloud.autophone") === "1"; } catch(e){}
    if (!done) {
      try { sessionStorage.setItem("lc.cloud.autophone", "1"); } catch(e){}
      toast("Телефон в сети — открываю локальные чаты…", 1800);
      const did = encodeURIComponent(S.id || "");
      const url = found.replace(/\/+$/, "") + "/?did=" + did + "&remember=1";
      setTimeout(function(){ location.href = url; }, 1200);
    }
  }
}
function startCloudPhoneProbe(){
  if (PHONE.cloudProbe || !isCloudView() || isServerApp()) return;
  PHONE.cloudProbe = setInterval(probeCloudPhone, 20000);
  probeCloudPhone();
}
let phoneConnecting = false;
async function connectPhoneInline(){
  if (phoneConnecting) return;
  const btn = document.querySelector('#phoneCardActions [data-pc="connectPhone"]');
  const state = $("#pcConnectState");
  const stateText = state ? state.querySelector("b") : null;
  const ps = $("#phoneStatus");
  phoneConnecting = true;
  if (state) state.hidden = false;
  if (btn) { btn.disabled = true; btn.textContent = "Подключаюсь…"; }
  if (ps) ps.classList.add("connecting");
  let last = "";
  if (location.protocol === "https:") {
    try {
      let found = cloudPhoneFound() ? PHONE.cloudBase : "";
      if (!found) {
        if (stateText) stateText.textContent = "ищу телефон в сети…";
        found = await discoverPhoneBase();
      }
      if (!found) found = readSharedPhone();
      if (found) {
        if (stateText) stateText.textContent = "подключаюсь к " + found.replace(/^https?:\/\//, "") + "…";
        const did = encodeURIComponent(S.id || "");
        const url = found.replace(/\/+$/, "") + "/?did=" + did + "&remember=1";
        PHONE.cloudBase = found; PHONE.cloudSeen = Date.now();
        setTimeout(() => { location.href = url; }, 250);
        return;
      }
      if (stateText) stateText.textContent = "телефон не найден в сети";
      toast("Телефон не найден. Проверьте, что приложение открыто и устройства в одной Wi-Fi.", 4200);
      return;
    } finally {
      phoneConnecting = false;
      if (btn) { btn.disabled = false; btn.textContent = "Подключиться"; }
      if (ps) ps.classList.remove("connecting");
    }
  }
  const cands = phoneConnectCandidates();
  async function attempt(base){
    if (stateText) stateText.textContent = "проверяю " + base.replace(/^https?:\/\//, "") + "…";
    const r = await fetchWithTimeout(base + "/api/info", { headers: headers(), cache: "no-store" }, 3500);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    if (!(j && (j.host_os === "android" || j.role === "phone"))) throw new Error("это не телефон");
    API = base.replace(/\/+$/, "");
    LS.set("lc.server", API);
    LS.set("lc.phone.base", API);
    if (NATIVE) { try { Native.setServer(API); } catch(e){} }
    MODE = "local";
    document.body.classList.remove("cloudmode");
    S.connected = true; S.fails = 0; S.last = 0; S.epoch = 0; S.seen.clear(); S.info = j;
    hideConnectPanel();
    closePhoneCard();
    toast("Подключено к телефону");
    await loadInfo();
    await loadChats();
    pollNow();
    loadNotes();
    if (VIEW === "chat" && C.id && !(C.list || []).some(c => c.id === C.id)) showHomeTab("chats", false);
  }
  try {
    for (const base of cands) {
      try { await attempt(base); return; }
      catch(e) { last = e.message || "нет связи"; }
    }
    // ни один сохранённый адрес не ответил — ищем телефон в сети
    if (stateText) stateText.textContent = "ищу телефон в сети…";
    const found = await discoverPhoneBase();
    if (found && cands.indexOf(found) < 0) {
      try { await attempt(found); return; }
      catch(e) { last = e.message || "нет связи"; }
    }
    if (stateText) stateText.textContent = last || "телефон не найден";
    if (isLocalPage() && (CLOUD.token || getCloudDevice())) {
      if (stateText) stateText.textContent = "телефон не найден — открываю облако…";
      setTimeout(() => goCloudNow(), 400);
      return;
    }
    toast("Не удалось подключиться: " + (last || "нет связи"), 3200);
  } finally {
    phoneConnecting = false;
    if (btn) { btn.disabled = false; btn.textContent = "Подключиться"; }
    if (ps) ps.classList.remove("connecting");
  }
}
function clientsDelay(){ return document.visibilityState === "hidden" ? 12000 : 5000; }
function scheduleClients(){
  if (!isServerApp()) { if (CLIENTS.timer) { clearTimeout(CLIENTS.timer); CLIENTS.timer = 0; } return; }
  if (CLIENTS.timer) clearTimeout(CLIENTS.timer);
  CLIENTS.timer = setTimeout(fetchClients, clientsDelay());
}
async function fetchClients(){
  CLIENTS.timer = 0;
  if (!isServerApp() || CLIENTS.loading) return;
  CLIENTS.loading = true;
  try {
    const localBase = String(LOCAL_SRV || "").replace(/\/+$/, "");
    let base = String(API || "").replace(/\/+$/, "");
    // в облачном режиме телефон-сервер всё равно опрашиваем напрямую
    if (isCloudView() && localBase) base = localBase;
    if (!base) base = localBase;
    if (!base) base = String(location.origin || "").replace(/\/+$/, "");
    const r = await fetchWithTimeout(base + "/api/clients", { headers: headers(), cache: "no-store" }, 3000);
    if (!r.ok) throw new Error("clients " + r.status);
    const j = await r.json();
    CLIENTS.list = Array.isArray(j.clients) ? j.clients : [];
    CLIENTS.pending = Number(j.pending) || 0;
    CLIENTS.server = j.server || null;
    CLIENTS.error = false;
    CLIENTS.lastOk = Date.now();
  } catch(e) {
    CLIENTS.error = true;
  } finally {
    CLIENTS.loading = false;
    updatePhoneStatus();
  }
  scheduleClients();
}
function startClientsPolling(){
  if (!isServerApp() || CLIENTS.timer || CLIENTS.loading) return;
  fetchClients();
}
/* Ставим индикатор ровно в ряд с крайней правой кнопкой активной шапки. */
function positionPhoneStatus(){
  const el = $("#phoneStatus");
  if (!el) return;
  const body = document.body;
  let ref = null;
  function lastVisible(sel){
    const arr = Array.prototype.slice.call(document.querySelectorAll(sel));
    for (let i = arr.length - 1; i >= 0; i--) {
      const r = arr[i].getBoundingClientRect();
      if (arr[i].offsetParent !== null && r.width > 0) return arr[i];
    }
    return null;
  }
  if (body.classList.contains("settings-open")) ref = lastVisible(".sethead .hbtns .ibtn");
  else if (body.classList.contains("in-chat")) ref = lastVisible("#chatHeader .hbtns .ibtn");
  else ref = lastVisible(".homehead .hbtns .ibtn");
  if (ref) {
    const r = ref.getBoundingClientRect();
    const h = el.offsetHeight || 38;
    el.style.top = Math.round(r.top + (r.height - h) / 2) + "px";
    el.style.right = Math.max(8, Math.round(window.innerWidth - r.right - 6 - el.offsetWidth)) + "px";
    syncPhoneCardPos();
    return;
  }
  // если справа кнопок нет — центрируем по высоте видимой шапки
  const sel = body.classList.contains("in-chat") ? "#chatHeader"
    : body.classList.contains("settings-open") ? ".sethead" : ".homehead";
  let hdr = null;
  Array.prototype.slice.call(document.querySelectorAll(sel)).some(function(el){
    if (el.offsetParent !== null) { hdr = el; return true; }
    return false;
  });
  if (!hdr) return;
  const hr = hdr.getBoundingClientRect();
  const h = el.offsetHeight || 38;
  el.style.top = Math.round(hr.top + (hr.height - h) / 2) + "px";
  el.style.right = "";
  syncPhoneCardPos();
}
function syncPhoneCardPos(){
  const el = $("#phoneStatus"), card = $("#phoneCard");
  if (!el || !card) return;
  card.style.right = el.style.right || "";
  card.style.top = Math.round(el.getBoundingClientRect().bottom + 6) + "px";
}
function initPhoneStatus(){
  const btn = $("#phoneStatus");
  if (btn) btn.addEventListener("click", (e) => { e.stopPropagation(); togglePhoneCard(); });
  const card = $("#phoneCard");
  if (card) card.addEventListener("click", (e) => e.stopPropagation());
  const x = $("#phoneCardClose");
  if (x) x.addEventListener("click", (e) => { e.stopPropagation(); closePhoneCard(); });
  const acts = $("#phoneCardActions");
  if (acts) acts.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest("[data-pc]") : null;
    if (!b) return;
    const a = b.dataset.pc;
    if (a === "settings") { closePhoneCard(); openSettingsLocal(); }
    else if (a === "off") { closePhoneCard(); S.running = false; location.href = "https://l-chat.ru"; }
    else if (a === "devices") { closePhoneCard(); openSettingsDevices(); }
    else if (a === "connectPhone") { connectPhoneInline(); }
    else if (a === "connect") {
      closePhoneCard();
      try {
        Promise.resolve(openShare()).catch(() => { try { openSheet("qr"); } catch(e2) { toast("Откройте QR-код для подключения"); } });
      } catch(err) { try { openSheet("qr"); } catch(e2) { toast("Откройте QR-код для подключения"); } }
    }
    else if (a === "approve") { closePhoneCard(); try { if (typeof checkPendingDevices === "function") checkPendingDevices(); } catch(err){} }
  });
  document.addEventListener("click", () => { if (PHONE.cardOpen) closePhoneCard(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && PHONE.cardOpen) closePhoneCard(); });
  window.addEventListener("resize", positionPhoneStatus);
  if (window.MutationObserver) {
    try {
      new MutationObserver(function(){
        positionPhoneStatus();
        setTimeout(positionPhoneStatus, 60);
        setTimeout(positionPhoneStatus, 380);
      }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    } catch(e){}
  }
  updatePhoneStatus();
}
function dayKey(ts){ const d = new Date(ts); return d.getFullYear()+"-"+d.getMonth()+"-"+d.getDate(); }
function dayLabel(ts){
  const d = new Date(ts), t = new Date();
  const same = (a,b) => a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate();
  if (same(d,t)) return "Сегодня";
  const y = new Date(t.getTime() - 86400000);
  if (same(d,y)) return "Вчера";
  return pad(d.getDate()) + "." + pad(d.getMonth()+1) + "." + d.getFullYear();
}
function hhmm(ts){ const d = new Date(ts); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
function domainOf(u){ try { return new URL(u).host.replace(/^www\./, ""); } catch(e){ return u; } }
function colorFor(name){
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return "hsl(" + h + ",62%,62%)";
}
function avatar(name){
  const d = document.createElement("div");
  d.className = "ava";
  d.style.background = colorFor(name || "?");
  d.textContent = (name || "?").trim().charAt(0).toUpperCase();
  d.title = name || "";
  return d;
}
function linkifyHTML(text){
  const re = /((?:https?:\/\/|www\.)[^\s<>"']+|(?:[a-z0-9-]+\.)+(?:ru|com|net|org|io|me|app|dev|tv|info|pro|site|xyz|рф)(?:\/[^\s<>"']*)?)/gi;
  let out = "", last = 0, m;
  while ((m = re.exec(text))) {
    out += esc(text.slice(last, m.index));
    let url = m[0], trail = "";
    while (/[.,;:!?)\]]$/.test(url)) { trail = url.slice(-1) + trail; url = url.slice(0, -1); }
    const href = /^https?:\/\//i.test(url) ? url : "http://" + url;
    out += '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + esc(url) + "</a>" + esc(trail);
    last = m.index + m[0].length;
  }
  out += esc(text.slice(last));
  return out;
}
function addDay(ts){
  const k = dayKey(ts);
  if (k === S.lastDay) return;
  S.lastDay = k;
  const d = document.createElement("div");
  d.className = "day";
  d.innerHTML = "<span>" + esc(dayLabel(ts)) + "</span>";
  feed.appendChild(d);
}
const ICONS = {
  file: '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5"/></svg>'
};

/* ---------- OpenCode: помощник в чате ---------- */
function removeOcStatus(id){
  if (id == null) return;
  const key = String(id);
  const el = document.getElementById("m" + key);
  if (el) el.remove();
  for (let i = S.msgs.length - 1; i >= 0; i--) {
    if (S.msgs[i] && String(S.msgs[i].id) === key) S.msgs.splice(i, 1);
  }
  S.seen.forEach(v => { if (String(v) === key) S.seen.delete(v); });
  updateOcBar();
}
function ocTok(n){
  n = Number(n) || 0;
  return n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n);
}
function ocDur(ms){
  ms = Math.max(0, Number(ms) || 0);
  if (ms < 60000) return (ms / 1000).toFixed(1) + " с";
  let min = Math.floor(ms / 60000);
  let sec = Math.round((ms % 60000) / 1000);
  if (sec === 60) { min += 1; sec = 0; }
  return sec ? (min + " мин " + sec + " с") : (min + " мин");
}
function ocUsd(v){
  v = Number(v);
  if (!isFinite(v) || v <= 0) return "$0";
  return "$" + (v >= 0.01 ? v.toFixed(3) : v.toFixed(6));
}
function ocSend(text, onFail){
  return api("/api/messages", {
    method: "POST", headers: jsonHeaders(),
    body: JSON.stringify({ text: text, chat: C.id })
  }).catch(e => { if (onFail) onFail(e); });
}
function renderOcStatus(m, wrap){
  const col = document.createElement("div");
  col.className = "col";
  const card = document.createElement("div");
  card.className = "ocstatus";
  const dots = document.createElement("span");
  dots.className = "ocdots";
  dots.innerHTML = "<i></i><i></i><i></i>";
  const txt = document.createElement("span");
  txt.className = "octext";
  txt.textContent = m.text || "OpenCode работает…";
  const stop = document.createElement("button");
  stop.type = "button";
  stop.className = "ocstop";
  stop.textContent = "Стоп";
  stop.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    stop.disabled = true;
    stop.textContent = "Останавливаю…";
    const sent = await ocSend("стоп", (e) => {
      stop.disabled = false; stop.textContent = "Стоп";
      toast(e.message || "Не получилось");
    });
    if (sent) { pollNow(); }
  });
  card.appendChild(dots); card.appendChild(txt); card.appendChild(stop);
  col.appendChild(card);
  wrap.appendChild(col);
  addDay(m.ts);
  feed.appendChild(wrap);
  scrollBottom();
  updateOcBar();
  return wrap;
}

/* постоянная панель OpenCode над полем ввода */
let ocBarTimer = null;
function ocBarActiveChat(){
  if (VIEW !== "chat") return null;
  const list = MODE === "cloud" ? (CLOUD.chats || []) : (C.list || []);
  const c = (list || []).find(x => x.id === C.id);
  if (c && isOpenCodeChat(c)) return c;
  if (C.name === "OpenCode") return { id: C.id, name: "OpenCode" };
  return null;
}
function ocBarPill(box, text){
  const s = document.createElement("span");
  s.className = "ocpill";
  s.textContent = text;
  box.appendChild(s);
}
function updateOcBar(){
  const bar = $("#ocBar");
  if (!bar) return;
  const chat = ocBarActiveChat();
  const status = $("#ocBarStatus");
  const pills = $("#ocBarPills");
  const stop = $("#ocBarStop");
  if (!chat) {
    bar.hidden = true;
    if (ocBarTimer) { clearInterval(ocBarTimer); ocBarTimer = null; }
    return;
  }
  bar.hidden = false;
  let last = null;
  for (let i = S.msgs.length - 1; i >= 0; i--) {
    if (S.msgs[i] && S.msgs[i].meta) { last = S.msgs[i]; break; }
  }
  const meta = (last && last.meta) || {};
  bar.classList.toggle("working", meta.kind === "status");
  bar.classList.toggle("error", meta.kind === "reply" && (meta.state === "error" || meta.state === "timeout"));
  pills.innerHTML = "";
  if (ocBarTimer) { clearInterval(ocBarTimer); ocBarTimer = null; }
  if (meta.kind === "status") {
    const start = Number(last.ts) || Date.now();
    const tick = () => {
      const s = Math.max(0, Math.floor((Date.now() - start) / 1000));
      status.textContent = "OpenCode работает · " + ocDur(s * 1000);
    };
    tick();
    ocBarTimer = setInterval(tick, 1000);
    stop.hidden = false; stop.disabled = false; stop.textContent = "Стоп";
    return;
  }
  if (meta.kind === "question") {
    status.textContent = "OpenCode ждёт ответа";
    stop.hidden = false; stop.disabled = false; stop.textContent = "Стоп";
    return;
  }
  const st = { stopped: "остановлено", timeout: "таймаут", error: "ошибка" }[meta.state];
  status.textContent = st ? ("OpenCode · " + st) : "OpenCode";
  stop.hidden = true;
  if (meta.ms != null && isFinite(Number(meta.ms))) ocBarPill(pills, "⏱ " + ocDur(meta.ms));
  if (meta.in != null || meta.out != null) {
    const parts = [];
    if (meta.in != null && isFinite(Number(meta.in))) parts.push("↑ " + ocTok(meta.in));
    if (meta.out != null && isFinite(Number(meta.out))) parts.push("↓ " + ocTok(meta.out));
    if (parts.length) ocBarPill(pills, parts.join(" · "));
  }
  if (meta.cost != null && isFinite(Number(meta.cost))) ocBarPill(pills, ocUsd(meta.cost));
  if (meta.model) ocBarPill(pills, String(meta.model).split("/").pop());
  const tools = Array.isArray(meta.tools) ? meta.tools : [];
  if (tools.length) ocBarPill(pills, "⚙ " + tools.slice(0, 6).map(t => String(t).split(":")[0]).join(" · "));
}
$("#ocBarStop").addEventListener("click", async (ev) => {
  ev.stopPropagation();
  const b = $("#ocBarStop");
  b.disabled = true; b.textContent = "Останавливаю…";
  const sent = await ocSend("стоп", (e) => {
    b.disabled = false; b.textContent = "Стоп";
    toast(e.message || "Не получилось");
  });
  if (sent) pollNow();
});

/* кадр-постер для видео: очередь, чтобы много видео не забивали декодер */
const videoPosterCache = new Map();
const posterQueue = [];
let posterActive = 0;
const POSTER_MAX = 2;
function getVideoPoster(url, key){
  if (key) {
    return posterGet(key).then(function(saved){
      if (saved) return saved;
      return getVideoPoster(url, "").then(function(data){
        if (data) { try { posterPut(key, data); } catch(e){} return data; }
        return new Promise(function(resolve){
          posterQueue.push({ url: url, key: key, resolve: resolve });
          pumpPosterQueue();
        });
      });
    });
  }
  if (videoPosterCache.has(url)) return Promise.resolve(videoPosterCache.get(url));
  return new Promise(function(resolve){
    posterQueue.push({ url: url, resolve: resolve });
    pumpPosterQueue();
  });
}
function pumpPosterQueue(){
  while (posterActive < POSTER_MAX && posterQueue.length) {
    const job = posterQueue.shift();
    posterActive++;
    makeVideoPoster(job.url).then(function(data){
      if (data) {
        videoPosterCache.set(job.url, data);
        if (job.key) posterPut(job.key, data);
      }
      try { job.resolve(data || ""); } catch(e){}
      posterActive--;
      pumpPosterQueue();
    });
  }
}
function makeVideoPoster(url){
  return new Promise(function(resolve){
    let done = false, retried = false;
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    const tm = setTimeout(grab, 6500);
    function finish(data){
      if (done) return;
      done = true;
      clearTimeout(tm);
      try { v.pause(); v.removeAttribute("src"); v.load(); } catch(e){}
      resolve(data || "");
    }
    function grab(){
      if (done) return;
      let data = "";
      try {
        if (v.videoWidth && v.videoHeight && v.readyState >= 2) {
          const w = Math.min(1280, v.videoWidth);
          const h = Math.max(1, Math.round(w * v.videoHeight / v.videoWidth));
          const c = document.createElement("canvas");
          c.width = w; c.height = h;
          c.getContext("2d").drawImage(v, 0, 0, w, h);
          data = c.toDataURL("image/jpeg", 0.92);
        }
      } catch(e){}
      if (data && data.length > 200) { finish(data); return; }
      if (!retried && v.readyState >= 1) {
        retried = true;
        try { v.currentTime = 0.001; } catch(e){}
        setTimeout(grab, 450);
        return;
      }
      finish("");
    }
    v.addEventListener("loadedmetadata", function(){
      // 5.70: всегда берём самый первый кадр
      try { v.currentTime = 0.001; } catch(e){}
      setTimeout(grab, 300);
    });
    v.addEventListener("loadeddata", function(){ setTimeout(grab, 250); });
    v.addEventListener("seeked", grab);
    v.addEventListener("error", function(){ finish(""); });
  });
}
function videoPosterPlaceholder(){
  const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 640 360'>" +
    "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>" +
    "<stop offset='0' stop-color='#12202f'/><stop offset='1' stop-color='#0b0f14'/></linearGradient></defs>" +
    "<rect width='640' height='360' fill='url(#g)'/>" +
    "<path d='M320 96c-70 0-128 48-128 107 0 34 19 63 50 83l-11 52 59-32c10 2 20 3 30 3 70 0 128-48 128-107S390 96 320 96z' fill='#4c9aff' opacity='0.9'/>" +
    "<circle cx='272' cy='190' r='14' fill='#0b0f14'/><circle cx='320' cy='190' r='14' fill='#0b0f14'/><circle cx='368' cy='190' r='14' fill='#0b0f14'/>" +
    "<text x='320' y='292' text-anchor='middle' font-family='Segoe UI,Arial' font-size='26' fill='#cfe3ff'>ВИДЕО</text></svg>";
  return "data:image/svg+xml," + encodeURIComponent(svg);
}
/* загрузка фото с прогрессом: placeholder + кружок КБ, без прогрессивной отрисовки */
/* ---------- кэш медиа 2 ГБ (IndexedDB, LRU) ---------- */
const MEDIA_CACHE_DB = "lcMediaCache";
const MEDIA_CACHE_LIMIT = 2 * 1024 * 1024 * 1024;
let mediaCachePromise = null;
function mediaCacheOpen(){
  if (mediaCachePromise) return mediaCachePromise;
  mediaCachePromise = new Promise(function(resolve){
    try {
      const rq = indexedDB.open(MEDIA_CACHE_DB, 2);
      rq.onupgradeneeded = function(){
        const db = rq.result;
        if (!db.objectStoreNames.contains("items")) db.createObjectStore("items", { keyPath: "key" });
        if (!db.objectStoreNames.contains("posters")) db.createObjectStore("posters", { keyPath: "key" });
      };
      rq.onsuccess = function(){ resolve(rq.result); };
      rq.onerror = function(){ resolve(null); };
    } catch(e){ resolve(null); }
  });
  return mediaCachePromise;
}
async function mediaCacheGet(key){
  const db = await mediaCacheOpen();
  if (!db) return null;
  return new Promise(function(resolve){
    try {
      const tx = db.transaction("items", "readonly");
      const rq = tx.objectStore("items").get(key);
      rq.onsuccess = function(){ resolve(rq.result && rq.result.blob ? rq.result.blob : null); };
      rq.onerror = function(){ resolve(null); };
    } catch(e){ resolve(null); }
  });
}
async function mediaCachePut(key, blob){
  const db = await mediaCacheOpen();
  if (!db || !blob) return;
  try {
    const tx = db.transaction("items", "readwrite");
    tx.objectStore("items").put({ key: key, blob: blob, size: blob.size || 0, ts: Date.now() });
    await new Promise(function(r){ tx.oncomplete = r; tx.onerror = r; tx.onabort = r; });
    const tx2 = db.transaction("items", "readonly");
    const rq = tx2.objectStore("items").getAll();
    rq.onsuccess = function(){
      const all = rq.result || [];
      let total = all.reduce(function(a,x){ return a + (x.size || 0); }, 0);
      if (total <= MEDIA_CACHE_LIMIT) return;
      all.sort(function(a,b){ return (a.ts || 0) - (b.ts || 0); });
      const tx3 = db.transaction("items", "readwrite");
      const st = tx3.objectStore("items");
      for (const x of all) {
        if (total <= MEDIA_CACHE_LIMIT) break;
        total -= (x.size || 0);
        st.delete(x.key);
      }
    };
  } catch(e){}
}
async function posterGet(key){
  const db = await mediaCacheOpen();
  if (!db || !key) return null;
  return new Promise(function(resolve){
    try {
      const tx = db.transaction("posters", "readonly");
      const rq = tx.objectStore("posters").get(key);
      rq.onsuccess = function(){ resolve(rq.result && rq.result.data ? rq.result.data : null); };
      rq.onerror = function(){ resolve(null); };
    } catch(e){ resolve(null); }
  });
}
async function posterPut(key, data){
  const db = await mediaCacheOpen();
  if (!db || !key || !data) return;
  try {
    const tx = db.transaction("posters", "readwrite");
    tx.objectStore("posters").put({ key: key, data: data, ts: Date.now() });
  } catch(e){}
}
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch(e){}

/* 5.75: полное фото грузим скрыто и показываем только после decode,
   превью/миниатюра остаётся видимой до этого момента. */
function showFullImage(img, url){
  return new Promise(function(resolve){
    let done = false;
    const finish = function(){
      if (done) return;
      done = true;
      try { img.src = url; img.style.opacity = "1"; } catch(e){}
      resolve();
    };
    const pre = new Image();
    pre.onload = function(){
      if (pre.decode) pre.decode().then(finish, finish); else finish();
    };
    pre.onerror = function(){ resolve(); };
    pre.src = url;
  });
}
async function loadChatImage(img, tw, url, size){
  if (!img || !tw) return;
  const cached = await mediaCacheGet("full:" + url);
  if (cached) {
    try { await showFullImage(img, URL.createObjectURL(cached)); } catch(e){}
    return;
  }
  const thumbUrl = url + (url.indexOf("?") >= 0 ? "&" : "?") + "thumb=1";
  try { img.src = thumbUrl; img.style.opacity = "1"; } catch(e){}
  try {
    let resp = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        resp = await fetch(url, { headers: headers(), cache: "no-store" });
        if (resp.ok) break;
      } catch(e) { resp = null; }
      if (attempt < 2) await new Promise(function(r){ setTimeout(r, 500 * (attempt + 1)); });
    }
    if (!resp || !resp.ok) return;
    const blob = await resp.blob();
    await mediaCachePut("full:" + url, blob);
    await showFullImage(img, URL.createObjectURL(blob));
  } catch(e) {
    /* оставляем лёгкое превью */
  }
}
function updateVoiceTranscript(audioId, txt){
  if (audioId == null || !txt) return;
  STT_TEXT.set(String(audioId), txt);
  const row = document.getElementById("m" + audioId);
  if (!row) return;
  const panel = row.querySelector(".vtrans");
  const btn = row.querySelector(".vtt");
  if (panel) panel.textContent = txt;
  if (btn) btn.classList.remove("wait");
}
function renderMessage(m){
  if (!m) return null;
  if (m.hidden) {
    S.seen.add(m.id);
    if (m.meta && m.meta.sttFor != null) {
      const txt = String(m.text || "").replace(/^🎤\s*/, "").trim();
      if (txt) updateVoiceTranscript(m.meta.sttFor, txt);
    }
    return null;
  }
  if (S.seen.has(m.id)) return null;
  S.seen.add(m.id);
  const oc = (m.meta && typeof m.meta === "object") ? m.meta : null;
  // ответ OpenCode убирает из ленты сообщение-статус
  if (oc && oc.statusId != null && String(oc.statusId) !== String(m.id)) removeOcStatus(oc.statusId);
  S.msgs.push(m);
  showEmpty(false);
  const accOwn = (S.info && S.info.account) || CLOUD.account || null;
  const own = (!!m.fromId && (m.fromId === S.id || (accOwn && m.fromId === accOwn.id)))
    || (!!m.from && (m.from === S.name || (accOwn && m.from === (accOwn.name || accOwn.login))));
  const authorKey = own ? "__own__" : (m.from || "");
  const isGrp = S.lastAuthor !== authorKey;
  S.lastAuthor = authorKey;
  const wrap = document.createElement("div");
  wrap.className = "msg" + (own ? " own" : "") + (isGrp ? " grp" : "") +
    (oc && oc.kind === "status" ? " ocmsg" : "");
  wrap.id = "m" + m.id;
  wrap.dataset.mid = String(m.id);
  if (oc && oc.kind === "status") return renderOcStatus(m, wrap);
  if (!own) wrap.appendChild(avatar(m.from));

  const col = document.createElement("div");
  col.className = "col";
  if (!own && m.from) {
    const who = document.createElement("div");
    who.className = "who";
    who.textContent = m.from;
    if (m.fromInfo) {
      const inf = document.createElement("span");
      inf.textContent = " · " + m.fromInfo;
      inf.style.opacity = ".75";
      who.appendChild(inf);
    }
    col.appendChild(who);
  }
  const b = document.createElement("div");
  b.className = "bubble solo";
  // у ответа помощника может не быть текста — тогда пузырь не нужен
  const ocReply = !!(oc && (oc.kind === "reply" || oc.cost != null || oc.ms != null
    || oc.in != null || oc.out != null || oc.reasoning
    || (Array.isArray(oc.tools) && oc.tools.length)));
  const emptyReply = !!(ocReply && m.kind !== "file" && !String(m.text || "").trim());

  // имя файла дублируем в URL: браузеры на ТВ игнорируют Content-Disposition
  // и сохраняют файл как "29.bin", если в адресе нет расширения
  const fileUrl = (id2, name) => {
    const tail = name ? "/" + encodeURIComponent(name) : "";
    const qs = [];
    if (MODE === "cloud" && CLOUD.token) qs.push("atoken=" + encodeURIComponent(CLOUD.token));
    else if (TOKEN) qs.push("token=" + encodeURIComponent(TOKEN));
    // <img>/<a download> не шлют X-Device-Id, поэтому id устройства идёт в URL
    if (MODE !== "cloud" && S.id) qs.push("did=" + encodeURIComponent(S.id));
    return reqBase() + "/files/" + id2 + tail + (qs.length ? "?" + qs.join("&") : "");
  };
  const inlineUrl = (u) => u + (u.indexOf("?") >= 0 ? "&inline=1" : "?inline=1");

  if (m.kind === "file") {
    const f = m.file || {};
    const nm = (f.name || "").toLowerCase();
    const isImg = /^image\//.test(f.mime || "") || /\.(png|jpe?g|gif|webp|avif|bmp|heic)$/i.test(nm);
    const isVid = /^video\//.test(f.mime || "") || /\.(mp4|webm|mkv|mov|3gp)$/i.test(nm);
    const isAud = /^audio\//.test(f.mime || "") || /\.(mp3|ogg|wav|m4a|aac|flac)$/i.test(nm);
    const showMedia = (isImg && f.size < 30 * 1024 * 1024) || isVid;
    if (showMedia) {
      const dlUrl = fileUrl(m.id, f.name);
      const viewUrl = inlineUrl(dlUrl);
      const tw = document.createElement("div");
      tw.className = "thumbwrap" + (isVid ? " vid" : "");
      let media;
      if (isVid) {
        media = document.createElement("img");
        media.className = "thumb"; media.alt = "";
        media.src = videoPosterPlaceholder();
        tw.classList.add("loading");
        const pkey = (f.name || "") + "|" + (f.size || 0);
        // 5.89: серверное превью (1-й кадр, лёгкий JPEG) грузится сразу, без видео
        const thumbUrl = dlUrl + (dlUrl.indexOf("?") >= 0 ? "&" : "?") + "thumb=1";
        let posterDone = false;
        const applyPoster = function(src){
          if (posterDone) return;
          posterDone = true;
          tw.classList.remove("loading");
          if (src && media.isConnected && media.src !== src) media.src = src;
        };
        media.onload = function(){
          try { if (media.naturalWidth > 8) applyPoster(""); } catch(e){}
        };
        media.onerror = function(){
          media.onerror = null;
          getVideoPoster(viewUrl, pkey).then(function(src){ applyPoster(src); });
        };
        media.src = thumbUrl;
        setTimeout(function(){
          if (posterDone) return;
          getVideoPoster(viewUrl, pkey).then(function(src){ if (src) applyPoster(src); });
        }, 2500);
        media.addEventListener("click", function(){
          openVideo(viewUrl, dlUrl, f.name || "video", {
            name: f.name || "video", mime: f.mime || "", size: f.size, ts: m.ts, from: m.from || ""
          });
        });
        const play = document.createElement("span");
        play.className = "vplay";
        play.textContent = "▶";
        tw.appendChild(play);
      } else {
        media = document.createElement("img");
        media.className = "thumb"; media.loading = "lazy"; media.alt = "";
        if (f.size && f.size < 150 * 1024) media.src = viewUrl;
        else media.style.opacity = "0";
        media.addEventListener("click", () => openImage(viewUrl, dlUrl, f.name || "image", {
          name: f.name || "image", mime: f.mime || "", size: f.size, ts: m.ts, from: m.from || ""
        }));
      }
      tw.appendChild(media);
      if (!isVid && (!f.size || f.size >= 150 * 1024)) {
        loadChatImage(media, tw, viewUrl, f.size);
      }
      const size = document.createElement("div");
      size.className = "msize";
      size.textContent = fmtSize(f.size);
      tw.appendChild(size);
      const mdl = document.createElement("a");
      mdl.className = "mdl"; mdl.href = dlUrl; mdl.title = "Скачать";
      mdl.setAttribute("download", f.name || "file");
      mdl.innerHTML = ICONS.down;
      mdl.addEventListener("click", (e) => {
        e.stopPropagation(); e.preventDefault();
        if (NATIVE) Native.download(dlUrl, f.name || "file");
        else {
          const a = document.createElement("a");
          a.href = dlUrl; a.download = f.name || "file";
          document.body.appendChild(a); a.click(); a.remove();
        }
      });
      tw.appendChild(mdl);
      b.appendChild(tw);
    } else if (isAud) {
      b.classList.add("voice");
      const vb = document.createElement("div");
      vb.className = "voicebubble";
      const audio = document.createElement("audio");
      audio.preload = "metadata";
      audio.src = inlineUrl(fileUrl(m.id, f.name));
      audio.style.display = "none";
      const play = document.createElement("button");
      play.type = "button"; play.className = "vplaybtn"; play.setAttribute("aria-label", "Play");
      play.innerHTML = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
      const mid = document.createElement("div"); mid.className = "vmid";
      const wave = document.createElement("div"); wave.className = "vwave";
      let seed = 0;
      const vkey = String(f.name || "") + "|" + String(f.size || 0);
      for (let i = 0; i < vkey.length; i++) seed = (seed * 31 + vkey.charCodeAt(i)) >>> 0;
      const bars = 30;
      const hs = [];
      for (let i = 0; i < bars; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        hs.push(20 + (seed % 72));
      }
      hs.forEach(function(h){ const bar = document.createElement("i"); bar.style.height = h + "%"; wave.appendChild(bar); });
      const dur = document.createElement("span"); dur.className = "vdur"; dur.textContent = "0:00";
      mid.appendChild(wave); mid.appendChild(dur);
      const tbtn = document.createElement("button");
      tbtn.type = "button"; tbtn.className = "vtt"; tbtn.textContent = "T"; tbtn.title = "Расшифровка";
      const spd = document.createElement("button");
      spd.type = "button"; spd.className = "vspeed"; spd.textContent = "1×"; spd.title = "Скорость";
      const rates = [1, 1.5, 2];
      let rate = 1;
      spd.addEventListener("click", function(ev){
        ev.stopPropagation();
        const idx = rates.indexOf(rate);
        rate = rates[(idx + 1) % rates.length];
        spd.textContent = rate === 1 ? "1×" : (rate === 1.5 ? "1.5×" : "2×");
        try { audio.playbackRate = rate; } catch(e){}
      });
      const vbtns = document.createElement("div");
      vbtns.className = "vbtns";
      vbtns.appendChild(tbtn); vbtns.appendChild(spd);
      const vtrans = document.createElement("div"); vtrans.className = "vtrans"; vtrans.hidden = true;
      const known = STT_TEXT.get(String(m.id));
      if (known) vtrans.textContent = known; else tbtn.classList.add("wait");
      tbtn.addEventListener("click", function(ev){
        ev.stopPropagation();
        if (!vtrans.textContent) { try { toast("Расшифровка ещё не готова"); } catch(e){} return; }
        vtrans.hidden = !vtrans.hidden;
        tbtn.classList.toggle("on", !vtrans.hidden);
      });
      vb.appendChild(play); vb.appendChild(mid); vb.appendChild(vbtns);
      vb.appendChild(vtrans); vb.appendChild(audio);
      b.appendChild(vb);
      const fmt = function(sec){
        sec = Math.max(0, Math.round(Number(sec) || 0));
        const mnt = Math.floor(sec / 60), s = sec % 60;
        return mnt + ":" + String(s).padStart(2, "0");
      };
      const setBars = function(ratio){
        const n = wave.children.length;
        const at = Math.round(ratio * n);
        for (let i = 0; i < n; i++) wave.children[i].style.opacity = i < at ? "1" : ".45";
      };
      audio.addEventListener("loadedmetadata", function(){
        if (isFinite(audio.duration) && audio.duration > 0) dur.textContent = fmt(audio.duration);
      });
      audio.addEventListener("timeupdate", function(){
        const d = audio.duration || 0;
        if (d > 0) {
          dur.textContent = fmt(audio.currentTime) + " / " + fmt(d);
          setBars(audio.currentTime / d);
        }
      });
      audio.addEventListener("ended", function(){
        play.innerHTML = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
        play.classList.remove("playing");
        setBars(0);
      });
      play.addEventListener("click", function(ev){
        ev.stopPropagation();
        if (audio.paused) audio.play().catch(function(){});
        else audio.pause();
      });
      audio.addEventListener("play", function(){
        try { audio.playbackRate = rate; } catch(e){}
        play.innerHTML = '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
        play.classList.add("playing");
      });
      audio.addEventListener("pause", function(){
        play.innerHTML = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
        play.classList.remove("playing");
      });
      wave.addEventListener("click", function(ev){
        const d = audio.duration || 0;
        if (!d) return;
        const r = wave.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
        try { audio.currentTime = ratio * d; } catch(e){}
        setBars(ratio);
      });
    } else {
      const card = document.createElement("div");
      card.className = "filecard";
      card.innerHTML =
        '<div class="ficon">' + (isImg ? ICONS.image : ICONS.file) + "</div>" +
        '<div style="min-width:0;flex:1"><div class="fname">' + esc(f.name || "файл") + "</div>" +
        '<div class="fsize">' + fmtSize(f.size) + "</div></div>";
      const dl = document.createElement("a");
      dl.className = "fdl"; dl.href = fileUrl(m.id, f.name); dl.title = "Скачать";
      dl.setAttribute("download", f.name || "file");
      dl.innerHTML = ICONS.down;
      if (NATIVE) dl.addEventListener("click", (e) => { e.preventDefault(); Native.download(fileUrl(m.id, f.name), f.name || "file"); });
      card.appendChild(dl);
      b.appendChild(card);
    }
  } else {
    const t = m.text || "";
    const trimmed = t.trim();
    if (/^https?:\/\/\S+$/i.test(trimmed)) {
      const card = document.createElement("div");
      card.className = "linkcard";
      card.innerHTML =
        '<div class="ico">' + ICONS.link + "</div>" +
        '<div class="lc"><div class="ln">' + esc(domainOf(trimmed)) + "</div>" +
        '<div class="lu">' + esc(trimmed.replace(/^https?:\/\//i, "")) + "</div></div>" +
        '<a class="open" href="' + esc(trimmed) + '" target="_blank" rel="noopener noreferrer">Открыть</a>';
      b.appendChild(card);
    } else {
      b.innerHTML = linkifyHTML(t);
    }
  }
  if (m.reply && m.reply.id != null) {
    const q = document.createElement("button");
    q.type = "button";
    q.className = "replyquote";
    q.innerHTML = '<span class="rq-name">' + esc(m.reply.from || "Сообщение") + '</span>' +
      '<span class="rq-text">' + esc(m.reply.text || (m.reply.kind === "file" ? "📎 файл" : "")) + '</span>';
    q.addEventListener("click", function(ev){ ev.stopPropagation(); scrollToMessage(m.reply.id); });
    b.insertBefore(q, b.firstChild);
  }
  if (m.kind === "file" && String(m.text || "").trim()) {
    const cap = document.createElement("div");
    cap.className = "caption";
    cap.innerHTML = linkifyHTML(m.text);
    b.appendChild(cap);
  }

  const acts = document.createElement("div");
  acts.className = "acts";
  const btnCopy = document.createElement("button");
  btnCopy.textContent = m.kind === "file" ? "Скопировать ссылку" : "Копировать";
  btnCopy.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    const fn = (m.file && m.file.name) ? "/" + encodeURIComponent(m.file.name) : "";
    const val = m.kind === "file" ? origin() + "/files/" + m.id + fn : (m.text || "");
    toast(await copyText(val) ? "Скопировано" : "Не удалось скопировать");
  });
  acts.appendChild(btnCopy);
  const btnDel = document.createElement("button");
  btnDel.className = "del";
  btnDel.textContent = "Удалить";
  btnDel.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    if (!await uiConfirm("Удалить это сообщение" + (m.kind === "file" ? " и файл" : "") + "?" +
        (m.kind === "file" ? " Файл, загруженный в CleanLink, будет удалён; оригинал в галерее телефона останется." : ""), "Удалить")) return;
    try {
      await api("/api/messages/" + m.id, { method: "DELETE" });
      selRemoveLocal(m.id);
      saveHist();
      updateOcBar();
      selAdjustChatCount(1);
      toast("Удалено");
      showEmpty(!feed.querySelector(".msg"));
      if (!feed.querySelector(".msg")) feed.querySelectorAll(".day").forEach(d => d.remove());
    } catch(e){ toast(e.message || "Не удалось удалить"); }
  });
  acts.appendChild(btnDel);

  /* ---- OpenCode: размышление, варианты ответа и метаданные ---- */
  const ocExtra = document.createDocumentFragment();
  if (ocReply && oc.reasoning) {
    const det = document.createElement("details");
    det.className = "ocreason";
    const sum = document.createElement("summary");
    sum.textContent = "Размышление";
    const body = document.createElement("div");
    body.textContent = String(oc.reasoning);
    det.appendChild(sum); det.appendChild(body);
    ocExtra.appendChild(det);
  }
  if (oc && oc.kind === "question" && Array.isArray(oc.options) && oc.options.length) {
    const opts = document.createElement("div");
    opts.className = "ocoptions";
    if (oc.title) {
      const ttl = document.createElement("div");
      ttl.className = "octitle";
      ttl.textContent = String(oc.title);
      opts.appendChild(ttl);
    }
    oc.options.forEach((val) => {
      const opt = document.createElement("button");
      opt.type = "button";
      opt.className = "ocopt";
      opt.textContent = String(val);
      opt.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const all = opts.querySelectorAll("button");
        all.forEach(x => { x.disabled = true; });
        opt.textContent = "Отправляю…";
        const sent = await ocSend(String(val), (e) => {
          all.forEach(x => { x.disabled = false; });
          opt.textContent = String(val);
          toast(e.message || "Не отправлено", 3500);
        });
        if (sent) {
          if (sent.id != null && !S.seen.has(sent.id)) { renderMessage(sent); saveHist(); }
          scrollBottom(true);
          pollNow();
        }
      });
      opts.appendChild(opt);
    });
    ocExtra.appendChild(opts);
  }
  if (ocReply) {
    const metaEl = document.createElement("div");
    metaEl.className = "ocmeta";
    const pill = (txt) => {
      const s = document.createElement("span");
      s.className = "ocpill";
      s.textContent = txt;
      metaEl.appendChild(s);
    };
    if (oc.ms != null && isFinite(Number(oc.ms))) pill("⏱ " + ocDur(oc.ms));
    if (oc.in != null || oc.out != null) {
      const parts = [];
      if (oc.in != null && isFinite(Number(oc.in))) parts.push("↑ " + ocTok(oc.in));
      if (oc.out != null && isFinite(Number(oc.out))) parts.push("↓ " + ocTok(oc.out));
      if (parts.length) pill(parts.join(" · "));
    }
    if (oc.cost != null && isFinite(Number(oc.cost))) pill(ocUsd(oc.cost));
    if (oc.model) pill(String(oc.model).split("/").pop());
    const tools = Array.isArray(oc.tools) ? oc.tools : (oc.tools ? [oc.tools] : []);
    if (tools.length) {
      pill("⚙ " + tools.slice(0, 6).map(t => String(t).split(":")[0]).join(" · "));
    }
    const st = { stopped: "⏹ остановлено", timeout: "⏳ таймаут", error: "⚠ ошибка" }[oc.state];
    if (st) pill(st);
    if (metaEl.childNodes.length) ocExtra.appendChild(metaEl);
  }

  const time = document.createElement("div");
  time.className = "time";
  time.innerHTML = "<span>" + hhmm(m.ts) + "</span>" + (own ? '<span class="st">✓</span>' : "");
  if (!emptyReply) col.appendChild(b);
  if (ocExtra.childNodes.length) col.appendChild(ocExtra);
  col.appendChild(acts); col.appendChild(time);

  wrap.appendChild(col);
  if (PC_WEB) {
    const cp = document.createElement("button");
    cp.type = "button"; cp.className = "msgcopy"; cp.title = "Копировать";
    cp.innerHTML = '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>';
    cp.addEventListener("click", async function(ev){
      ev.stopPropagation();
      const fn = (m.file && m.file.name) ? "/" + encodeURIComponent(m.file.name) : "";
      let val = m.kind === "file" ? (origin() + "/files/" + m.id + fn) : String(m.text || "");
      if (m.kind === "file" && String(m.text || "").trim()) val = String(m.text).trim() + "\n" + val;
      const ok = await copyText(val);
      toast(ok ? "Скопировано" : "Не удалось скопировать");
    });
    col.appendChild(cp);
  }
  b.addEventListener("click", (ev) => {
    if (ev.target.closest("a") || ev.target.tagName === "IMG") return;
    wrap.classList.toggle("open");
  });
  addDay(m.ts);
  feed.appendChild(wrap);
  if (own && m.kind === "file" && captionApplyPending && !String(m.text || "").trim()
      && (!captionApplyAfter || (Number(m.ts) || 0) >= captionApplyAfter - 10000)) {
    const cap = captionApplyPending;
    captionApplyPending = "";
    captionApplyAfter = 0;
    setTimeout(function(){ editMessageSilent(m, cap); }, 0);
  }
  if (SEL.on && selSelectable(wrap)) {
    if (!wrap.querySelector(".selcircle")) {
      const c = document.createElement("span");
      c.className = "selcircle";
      c.setAttribute("aria-hidden", "true");
      wrap.appendChild(c);
    }
    wrap.classList.toggle("sel", SEL.ids.has(String(m.id)));
  }
  updateOcBar();
  return wrap;
}

/* ---------- меню сообщения (долгое нажатие) ---------- */
let msgMenuId = "";
function messageById(id){
  return (S.msgs || []).find(x => String(x.id) === String(id)) || null;
}
function messageFileUrl(m){
  if (!m || m.kind !== "file") return "";
  const fn = (m.file && m.file.name) ? "/" + encodeURIComponent(m.file.name) : "";
  const qs = [];
  if (MODE === "cloud" && CLOUD.token) qs.push("atoken=" + encodeURIComponent(CLOUD.token));
  else if (TOKEN) qs.push("token=" + encodeURIComponent(TOKEN));
  if (MODE !== "cloud" && S.id) qs.push("did=" + encodeURIComponent(S.id));
  return reqBase().replace(/\/+$/, "") + "/files/" + m.id + fn + (qs.length ? "?" + qs.join("&") : "");
}
/* 5.99: информация о чате */
let CI_CHAT = "";
function ciTextBytes(s){
  try { return new TextEncoder().encode(String(s || "")).length; } catch(e){ return String(s || "").length; }
}
function ciThumbUrl(m){
  const u = messageFileUrl(m);
  return u + (u.indexOf("?") >= 0 ? "&" : "?") + "thumb=1";
}
async function openChatInfo(){
  const id = C.id;
  if (!id) return;
  CI_CHAT = id;
  const page = $("#chatInfoScreen");
  if (!page) return;
  $("#ciName").value = C.name || chatName(id) || "";
  $("#ciSize").textContent = "…";
  $("#ciCount").textContent = "…";
  $("#ciMediaCount").textContent = "…";
  $("#ciMedia").innerHTML = "";
  page.hidden = false;
  try {
    const r = await api("/api/messages?chat=" + encodeURIComponent(id) + "&since=0&wait=0");
    if (CI_CHAT !== id) return;
    const msgs = (r && r.messages) || [];
    let bytes = 0;
    const media = [];
    msgs.forEach(function(m){
      if (!m) return;
      if (m.kind === "file") {
        bytes += Number((m.file && m.file.size) || 0);
        const nm = ((m.file && m.file.name) || "").toLowerCase();
        const mm = (m.file && m.file.mime) || "";
        const isImg = /^image\//.test(mm) || /\.(png|jpe?g|gif|webp|avif|bmp|heic)$/i.test(nm);
        const isVid = /^video\//.test(mm) || /\.(mp4|webm|mkv|mov|3gp)$/i.test(nm);
        if (isImg || isVid) media.push({ m: m, vid: isVid });
      } else {
        bytes += ciTextBytes(m.text || "");
      }
    });
    $("#ciSize").textContent = fmtSize(bytes);
    $("#ciCount").textContent = String(msgs.filter(function(m){ return m && !m.hidden; }).length);
    $("#ciMediaCount").textContent = String(media.length);
    const box = $("#ciMedia");
    box.innerHTML = "";
    media.slice(-60).reverse().forEach(function(it){
      const m = it.m, f = m.file || {};
      const cell = document.createElement("div");
      cell.className = "ci-thumb";
      const img = document.createElement("img");
      img.loading = "lazy"; img.alt = "";
      img.src = ciThumbUrl(m);
      cell.appendChild(img);
      if (it.vid) {
        const p = document.createElement("span");
        p.className = "vplay"; p.textContent = "▶";
        cell.appendChild(p);
      }
      const dl = messageFileUrl(m);
      const view = dl + (dl.indexOf("?") >= 0 ? "&" : "?") + "inline=1";
      cell.dataset.mid = String(m.id);
      const more = document.createElement("button");
      more.type = "button";
      more.className = "ci-more";
      more.title = "Действия";
      more.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/></svg>';
      more.addEventListener("click", function(ev){ ev.stopPropagation(); openMediaMenu(m); });
      cell.appendChild(more);
      let lp = 0, longFired = false;
      cell.addEventListener("pointerdown", function(){
        longFired = false;
        lp = setTimeout(function(){ lp = 0; longFired = true; openMediaMenu(m); }, 500);
      });
      ["pointerup", "pointerleave", "pointercancel"].forEach(function(ev){
        cell.addEventListener(ev, function(){ if (lp) { clearTimeout(lp); lp = 0; } });
      });
      cell.addEventListener("click", function(){
        if (longFired) { longFired = false; return; }
        const info = { name: f.name || "", mime: f.mime || "", size: f.size, ts: m.ts, from: m.from || "" };
        if (it.vid) openVideo(view, dl, f.name || "video", info);
        else openImage(view, dl, f.name || "image", info);
      });
      box.appendChild(cell);
    });
  } catch(e) {
    $("#ciSize").textContent = "—";
    $("#ciCount").textContent = "—";
    $("#ciMediaCount").textContent = "—";
  }
}
function closeChatInfo(){
  const page = $("#chatInfoScreen");
  if (page) page.hidden = true;
  CI_CHAT = "";
}
async function ciSaveName(){
  const id = CI_CHAT || C.id;
  const name = String(($("#ciName").value || "")).trim();
  if (!id || !name) { toast("Введи название"); return; }
  try {
    await api("/api/chats/" + encodeURIComponent(id), {
      method: "PUT", headers: jsonHeaders(), body: JSON.stringify({ name: name })
    });
    C.name = name;
    const list = MODE === "cloud" ? (CLOUD.chats || []) : (C.list || []);
    const c = list.find(function(x){ return String(x.id) === String(id); });
    if (c) c.name = name;
    const t = $("#titleText");
    if (t) t.textContent = name;
    try { renderChats(); renderCloudChats(); renderHomeChats(); } catch(e){}
    toast("Название сохранено");
  } catch(e){ toast(e.message || "Не удалось переименовать"); }
}
async function ciClear(){
  const id = CI_CHAT || C.id;
  if (!id) return;
  if (!await uiConfirm("Очистить все сообщения в этом чате? Файлы тоже будут удалены.", "Очистить")) return;
  try {
    await api("/api/clear?chat=" + encodeURIComponent(id), { method: "POST" });
    if (String(C.id) === String(id)) {
      S.msgs = []; S.seen.clear(); S.last = 0; S.epoch = 0; S.lastDay = ""; S.lastAuthor = "";
      feed.querySelectorAll(".msg,.day").forEach(function(n){ n.remove(); });
      showEmpty(true);
    }
    toast("Сообщения очищены");
    openChatInfo();
  } catch(e){ toast(e.message || "Не удалось очистить"); }
}
async function ciDelete(){
  const id = CI_CHAT || C.id;
  if (!id) return;
  if (!await uiConfirm("Удалить чат целиком? Это необратимо.", "Удалить")) return;
  try {
    await api("/api/chats/" + encodeURIComponent(id), { method: "DELETE" });
    C.list = (C.list || []).filter(function(c){ return String(c.id) !== String(id); });
    CLOUD.chats = (CLOUD.chats || []).filter(function(c){ return String(c.id) !== String(id); });
    closeChatInfo();
    try { closeSettings(); } catch(e){}
    try { showHomeTab("chats", false); } catch(e){}
    try { renderChats(); renderCloudChats(); renderHomeChats(); } catch(e){}
    toast("Чат удалён");
  } catch(e){ toast(e.message || "Не удалось удалить"); }
}
/* 5.101: меню действий с медиа */
let MEDIA_MSG = null;
function mediaIsVid(m){
  const f = (m && m.file) || {};
  return /^video\//.test(f.mime || "") || /\.(mp4|webm|mkv|mov|3gp)$/i.test(f.name || "");
}
function closeMediaMenu(){
  const sheet = $("#mediaMenu");
  if (sheet) sheet.hidden = true;
  MEDIA_MSG = null;
}
function openMediaMenu(m){
  if (!m) return;
  MEDIA_MSG = m;
  const list = $("#mediaMenuList");
  const sheet = $("#mediaMenu");
  if (!list || !sheet) return;
  const acts = [
    { id: "open", label: "Открыть", sub: "На весь экран", icon: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>' },
    { id: "forward", label: "Переслать", sub: "В другой чат", icon: '<svg viewBox="0 0 24 24"><path d="M15 5l7 7-7 7"/><path d="M22 12H3"/></svg>' },
    { id: "delete", label: "Удалить", sub: "Убрать из чата и с сервера", icon: '<svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg>' }
  ];
  list.innerHTML = "";
  acts.forEach(function(a){
    const b = document.createElement("button");
    b.type = "button";
    b.className = "newchat-card";
    b.innerHTML = '<div class="ncc-icon">' + a.icon + '</div>' +
      '<div class="ncc-main"><b>' + esc(a.label) + '</b><span>' + esc(a.sub) + '</span></div>' +
      '<div class="setarrow">›</div>';
    b.addEventListener("click", function(){
      const msg = MEDIA_MSG;
      closeMediaMenu();
      if (a.id === "open") mediaOpen(msg);
      else if (a.id === "forward") { closeChatInfo(); openForwardSheet(msg); }
      else if (a.id === "delete") mediaDelete(msg);
    });
    list.appendChild(b);
  });
  sheet.hidden = false;
}
function mediaOpen(m){
  if (!m) return;
  const f = m.file || {};
  const dl = messageFileUrl(m);
  const view = dl + (dl.indexOf("?") >= 0 ? "&" : "?") + "inline=1";
  const info = { name: f.name || "", mime: f.mime || "", size: f.size, ts: m.ts, from: m.from || "" };
  if (mediaIsVid(m)) openVideo(view, dl, f.name || "video", info);
  else openImage(view, dl, f.name || "image", info);
}
async function mediaDelete(m){
  if (!m) return;
  if (!await uiConfirm("Удалить этот файл из чата? Он будет удалён и с сервера.", "Удалить")) return;
  try {
    await api("/api/messages/" + m.id, { method: "DELETE" });
    toast("Удалено");
    openChatInfo();
  } catch(e){ toast(e.message || "Не удалось удалить"); }
}
/* 5.101: временный пузырь голосового до загрузки */
function pendingVoiceBubble(dur){
  showEmpty(false);
  const id = "upv" + (++upSeq);
  const wrap = document.createElement("div");
  wrap.className = "msg own"; wrap.id = id;
  const col = document.createElement("div"); col.className = "col";
  const b = document.createElement("div"); b.className = "bubble solo voice pending";
  b.innerHTML = '<div class="voicebubble">' +
    '<button class="vplaybtn" type="button" aria-label="Голосовое"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button>' +
    '<div class="vmid"><div class="vwave">' + '<i></i>'.repeat(28) + '</div><span class="vdur">' + fmtDur((dur || 0) * 1000) + '</span></div>' +
    '<span class="sp"></span></div>';
  col.appendChild(b); wrap.appendChild(col);
  addDay(now()); feed.appendChild(wrap); scrollBottom(true);
  const item = { id: id, uri: "", wrap: wrap };
  nativePending.push(item);
  return item;
}
async function copyMessage(m){
  if (!m) return;
  const parts = [];
  if (m.reply && (m.reply.text || m.reply.kind === "file")) {
    parts.push("В ответ на: " + (m.reply.text || "📎 файл"));
  }
  if (m.text) parts.push(m.text);
  if (m.kind === "file") {
    parts.push("📎 " + ((m.file && m.file.name) || "файл"));
    parts.push(messageFileUrl(m));
  }
  const ok = await copyText(parts.join("\n"));
  toast(ok ? "Скопировано" : "Не удалось скопировать");
}
async function deleteMessage(m){
  if (!m) return;
  if (!await uiConfirm("Удалить это сообщение" + (m.kind === "file" ? " и файл" : "") + "?" +
      (m.kind === "file" ? " Файл, загруженный в CleanLink, будет удалён; оригинал в галерее телефона останется." : ""), "Удалить")) return;
  try {
    await api("/api/messages/" + m.id, { method: "DELETE" });
    selRemoveLocal(m.id);
    saveHist();
    updateOcBar();
    selAdjustChatCount(1);
    toast("Удалено");
    showEmpty(!feed.querySelector(".msg"));
    if (!feed.querySelector(".msg")) feed.querySelectorAll(".day").forEach(d => d.remove());
  } catch(e){ toast(e.message || "Не удалось удалить"); }
}
async function editMessage(m){
  if (!m) return;
  const text = await uiPrompt("Редактировать сообщение", m.text || "", "текст сообщения");
  if (text == null) return;
  if (!text.trim()) { toast("Пустое сообщение"); return; }
  try {
    await api("/api/messages/" + m.id, {
      method: "PUT",
      headers: jsonHeaders(),
      body: JSON.stringify({ text: text.trim() })
    });
    m.text = text.trim();
    const w = $("#m" + m.id);
    if (w) {
      const b = w.querySelector(".bubble");
      if (b && m.kind !== "file") b.innerHTML = linkifyHTML(m.text);
      if (m.kind === "file" && b) {
        let cap = b.querySelector(".caption");
        if (!cap) { cap = document.createElement("div"); cap.className = "caption"; b.appendChild(cap); }
        cap.innerHTML = linkifyHTML(m.text);
      }
    }
    saveHist();
    toast("Изменено");
  } catch(e){ toast(e.message || "Не удалось изменить"); }
}
async function forwardMessage(m){
  if (!m) return;
  const targets = [];
  (C.list || []).forEach(c => {
    if (MODE === "local" && c.id === C.id) return;
    targets.push({ id: c.id, mode: "local", label: (c.name || "Чат") + (c.type === "lan" ? " · локальный" : " · на телефоне") });
  });
  (CLOUD.chats || []).forEach(c => {
    if (MODE === "cloud" && c.id === C.id) return;
    targets.push({ id: c.id, mode: "cloud", label: (c.name || "Чат") + " · облако" });
  });
  if (!targets.length) { toast("Нет других чатов для пересылки"); return; }
  const pick = await uiChoice("Переслать в чат", targets.map(t => ({ id: t.mode + ":" + t.id, label: t.label })));
  if (!pick) return;
  const target = targets.find(t => (t.mode + ":" + t.id) === pick);
  if (!target) return;
  let text = m.text || "";
  if (m.kind === "file") {
    text = (text ? text + "\n" : "") + "📎 " + ((m.file && m.file.name) || "файл") + "\n" + messageFileUrl(m);
  }
  if (!text.trim()) { toast("Нечего пересылать"); return; }
  try {
    const base = target.mode === "cloud" ? CLOUD.base : API;
    const hdrs = target.mode === "cloud" ? cloudHeaders() : headers();
    hdrs["Content-Type"] = "application/json; charset=utf-8";
    await requestJson(base, hdrs, "/api/messages", {
      method: "POST",
      body: JSON.stringify({ chat: target.id, text: text })
    }, null, target.mode === "cloud");
    toast("Переслано");
  } catch(e){ toast(e.message || "Не удалось переслать"); }
}
function fwdTargets(){
  const targets = [];
  (C.list || []).forEach(c => {
    if (MODE === "local" && c.id === C.id) return;
    targets.push({ id: c.id, mode: "local", label: (c.name || "Чат"), kind: (c.type === "lan" ? "локальный" : "на телефоне") });
  });
  (CLOUD.chats || []).forEach(c => {
    if (MODE === "cloud" && c.id === C.id) return;
    targets.push({ id: c.id, mode: "cloud", label: (c.name || "Чат"), kind: "облако" });
  });
  return targets;
}
let FWD_MSG = null;
function openForwardSheet(m){
  if (!m) return;
  FWD_MSG = m;
  const list = $("#fwdList");
  const sheet = $("#fwdSheet");
  if (!list || !sheet) return;
  const targets = fwdTargets();
  if (!targets.length) { toast("Нет других чатов для пересылки"); return; }
  list.innerHTML = "";
  targets.forEach(function(t){
    const row = document.createElement("label");
    row.className = "fwd-row";
    const key = t.mode + ":" + t.id;
    row.innerHTML = '<input type="checkbox" value="' + esc(key) + '">' +
      '<div class="fwd-name">' + esc(t.label) + '</div>' +
      '<div class="fwd-mode">' + esc(t.kind) + '</div>';
    list.appendChild(row);
  });
  sheet.hidden = false;
}
function closeForwardSheet(){
  const sheet = $("#fwdSheet");
  if (sheet) sheet.hidden = true;
  const list = $("#fwdList");
  if (list) list.innerHTML = "";
  FWD_MSG = null;
}
async function doForward(){
  if (!FWD_MSG) return;
  const sel = Array.prototype.slice.call(document.querySelectorAll('#fwdList input:checked'))
    .map(function(i){ return i.value; });
  if (!sel.length) { toast("Выбери хотя бы один чат"); return; }
  const targets = fwdTargets();
  let first = null;
  let sent = 0;
  for (let k = 0; k < sel.length; k++) {
    const t = targets.find(function(x){ return (x.mode + ":" + x.id) === sel[k]; });
    if (!t) continue;
    if (!first) first = t;
    let text = FWD_MSG.text || "";
    if (FWD_MSG.kind === "file") {
      text = (text ? text + "\n" : "") + "📎 " + ((FWD_MSG.file && FWD_MSG.file.name) || "файл") + "\n" + messageFileUrl(FWD_MSG);
    }
    if (!text.trim()) continue;
    try {
      const base = t.mode === "cloud" ? CLOUD.base : API;
      const hdrs = t.mode === "cloud" ? cloudHeaders() : headers();
      hdrs["Content-Type"] = "application/json; charset=utf-8";
      await requestJson(base, hdrs, "/api/messages", {
        method: "POST",
        body: JSON.stringify({ chat: t.id, text: text })
      }, null, t.mode === "cloud");
      sent++;
    } catch(e){ toast(e.message || "Не удалось переслать"); }
  }
  closeForwardSheet();
  if (sent) toast(sent > 1 ? ("Переслано в " + sent + " чата") : "Переслано");
  if (first) {
    if (first.mode === "cloud") { MODE = "cloud"; document.body.classList.add("cloudmode"); }
    else { MODE = "local"; document.body.classList.remove("cloudmode"); }
    try { await openChat(first.id); } catch(e){}
  }
}
function openMessageMenu(id){
  const m = messageById(id);
  if (!m) return;
  msgMenuId = String(id);
  const edit = document.querySelector('#msgMenu [data-mm="edit"]');
  if (edit) edit.hidden = !editAllowed() || !String(m.text || "").trim();
  $("#msgMenu").hidden = false;
}
function closeMessageMenu(){
  const menu = $("#msgMenu");
  if (menu) menu.hidden = true;
  msgMenuId = "";
}
/* ---------- ответ на сообщение ---------- */
let REPLY = null;
function replySnippet(m){
  if (!m) return "";
  if (m.kind === "file") return "📎 " + ((m.file && m.file.name) || "файл");
  return String(m.text || "").replace(/\s+/g, " ").trim().slice(0, 140);
}
function startReply(m){
  if (!m) return;
  REPLY = m;
  const bar = $("#replyBar");
  if (bar) bar.hidden = false;
  const title = $("#replyTitle"), txt = $("#replyText");
  if (title) title.textContent = "Ответ " + (m.from ? "· " + m.from : "");
  if (txt) txt.textContent = replySnippet(m);
  closeMessageMenu();
  const inp = $("#input");
  if (inp) setTimeout(function(){ try { inp.focus(); } catch(e){} }, 60);
}
function cancelReply(){
  REPLY = null;
  const bar = $("#replyBar");
  if (bar) bar.hidden = true;
}
function scrollToMessage(id){
  const el = $("#m" + id);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("flash");
  setTimeout(function(){ el.classList.remove("flash"); }, 1100);
}

/* ---------- мультивыделение сообщений ---------- */
function selMsgId(el){
  if (!el) return "";
  const mid = (el.dataset && el.dataset.mid) ? String(el.dataset.mid) : "";
  if (mid) return mid;
  const id = String(el.id || "");
  return id.charAt(0) === "m" ? id.slice(1) : "";
}
function selSelectable(el){
  return !!(el && el.classList && el.classList.contains("msg")
    && !el.classList.contains("ocmsg") && !el.classList.contains("pending")
    && selMsgId(el));
}
function selEnsureCircles(){
  feed.querySelectorAll(".msg").forEach((w) => {
    if (!selSelectable(w) || w.querySelector(".selcircle")) return;
    const c = document.createElement("span");
    c.className = "selcircle";
    c.setAttribute("aria-hidden", "true");
    w.appendChild(c);
  });
}
function selMarkAll(){
  feed.querySelectorAll(".msg").forEach((w) => {
    if (!selSelectable(w)) return;
    w.classList.toggle("sel", SEL.ids.has(selMsgId(w)));
  });
}
function selUpdateBar(){
  if (SEL.on) {
    const alive = new Set();
    feed.querySelectorAll(".msg").forEach((w) => { if (selSelectable(w)) alive.add(selMsgId(w)); });
    SEL.ids.forEach((id) => { if (!alive.has(String(id))) SEL.ids.delete(id); });
  }
  const n = SEL.ids.size;
  const count = $("#selcount");
  if (count) count.textContent = "Выбрано: " + n;
  const trash = $("#selTrash");
  if (trash) trash.disabled = !SEL.on || n === 0;
}
function selEnter(id){
  const mid = id == null ? "" : String(id);
  const was = SEL.on;
  SEL.on = true;
  SEL.ids.clear();
  if (mid) SEL.ids.add(mid);
  feed.classList.add("selecting");
  selEnsureCircles();
  selMarkAll();
  const bar = $("#selBar");
  if (bar) bar.hidden = false;
  selUpdateBar();
  if (!was) {
    try { history.pushState({ lcSelection: 1 }, ""); SEL.hist = true; } catch(e){ SEL.hist = false; }
  }
  const close = $("#selClose");
  if (close) { try { close.focus({ preventScroll: true }); } catch(e){ try { close.focus(); } catch(e2){} } }
}
function selExit(fromPop){
  if (!SEL.on) { SEL.ids.clear(); return; }
  selLpCancel();
  SEL.on = false;
  SEL.ids.clear();
  feed.classList.remove("selecting");
  feed.querySelectorAll(".msg.sel").forEach((w) => w.classList.remove("sel"));
  feed.querySelectorAll(".selcircle").forEach((c) => c.remove());
  const bar = $("#selBar");
  if (bar) bar.hidden = true;
  selUpdateBar();
  try {
    const ae = document.activeElement;
    if (ae && ae.closest && ae.closest("#selBar")) ae.blur();
  } catch(e){}
  const goBack = SEL.hist && !fromPop;
  SEL.hist = false;
  if (goBack) { try { history.back(); } catch(e){} }
}
function selToggle(id, force){
  const mid = String(id || "");
  if (!mid) return;
  if (!SEL.on) { selEnter(mid); return; }
  const on = (force === undefined) ? !SEL.ids.has(mid) : !!force;
  if (on) SEL.ids.add(mid); else SEL.ids.delete(mid);
  const el = document.getElementById("m" + mid);
  if (el) el.classList.toggle("sel", on);
  selUpdateBar();
}
function selSuppressClick(){
  SEL.suppress = true;
  clearTimeout(SEL.suppressT);
  SEL.suppressT = 0;
}
function selRemoveLocal(id){
  const key = String(id);
  const el = document.getElementById("m" + key);
  if (el) el.remove();
  S.seen.forEach((v) => { if (String(v) === key) S.seen.delete(v); });
  S.msgs = S.msgs.filter((m) => !m || String(m.id) !== key);
}
function selAdjustChatCount(delta){
  if (!delta) return;
  const arr = MODE === "cloud" ? (CLOUD.chats || []) : (C.list || []);
  const c = arr.find((x) => x && x.id === C.id);
  if (c && c.count != null) c.count = Math.max(0, (Number(c.count) || 0) - delta);
  try { if (MODE === "cloud") renderCloudChats(); else renderChats(); } catch(e){}
}
async function selDeleteSelected(){
  if (!SEL.on || !SEL.ids.size) return;
  const ids = Array.from(SEL.ids);
  const ok = await uiConfirm("Вы точно хотите удалить выбранные сообщения? Файлы, загруженные в CleanLink, будут удалены; оригиналы в галерее телефона останутся.", "Удалить");
  if (!ok || !SEL.on) return;
  const trash = $("#selTrash");
  if (trash) trash.disabled = true;
  let done = 0;
  const errors = [];
  for (const id of ids) {
    try {
      await api("/api/messages/" + encodeURIComponent(id), { method: "DELETE" });
      selRemoveLocal(id);
      done++;
    } catch(e) {
      errors.push((e && e.message) ? e.message : String(e));
    }
  }
  if (done) {
    SEL.ids.clear();
    saveHist();
    selAdjustChatCount(done);
  }
  showEmpty(!feed.querySelector(".msg"));
  if (!feed.querySelector(".msg")) feed.querySelectorAll(".day").forEach(d => d.remove());
  updateOcBar();
  const tb = $("#toBottom");
  if (tb) tb.classList.toggle("on", !!feed.querySelector(".msg") && !nearBottom());
  selExit();
  if (errors.length) {
    toast((done ? ("Удалено: " + done + ". ") : "") +
      "Не удалось удалить: " + errors.length + (errors[0] ? " — " + errors[0] : ""), 4200);
  } else if (done) {
    toast(done === 1 ? "Удалено" : "Удалено: " + done);
  }
  pollNow();
}

/* long-press: touch и мышь, ~450 мс; отмена при движении/отпускании */
let selLp = null;
function selLpCancel(){
  if (!selLp) return;
  clearTimeout(selLp.timer);
  selLp = null;
}
function selBlocked(){
  const c = $("#confirm");
  if (c && c.classList.contains("on")) return true;
  const iv = $("#imgView");
  if (iv && iv.classList.contains("on")) return true;
  const aw = $("#approveWait");
  if (aw && aw.classList.contains("on")) return true;
  return ["#sheet", "#attachSheet", "#shareSheet", "#syncSheet", "#qrModal", "#tvModal",
    "#prompt", "#choice", "#connInfo", "#cloudInfo", "#editor", "#msgMenu", "#mediaSheet"]
    .some((s) => { const x = $(s); return x && !x.hidden; });
}
function selIgnoreTarget(t){
  return !!(t && t.closest && t.closest("button,a,input,textarea,select,audio,video,.acts,[contenteditable='true']"));
}
feed.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  if (e.isPrimary === false) return;
  // новый жест — это уже не «отпускание» после long-press
  if (SEL.suppress) { SEL.suppress = false; clearTimeout(SEL.suppressT); SEL.suppressT = 0; }
  const t = e.target;
  const msg = (t && t.closest) ? t.closest(".msg") : null;
  if (!selSelectable(msg) || selIgnoreTarget(t) || selBlocked()) return;
  selLpCancel();
  selLp = {
    x: e.clientX, y: e.clientY, msg: msg,
    timer: setTimeout(() => {
      const m = selLp ? selLp.msg : null;
      selLp = null;
      if (!m) return;
      selSuppressClick();
      try { window.getSelection().removeAllRanges(); } catch(err){}
      if (SEL.on) { selExit(); return; }
      const id = selMsgId(m);
      if (id) openMessageMenu(id);
      try { if (navigator.vibrate) navigator.vibrate(12); } catch(err){}
    }, 450)
  };
}, { passive: true });
window.addEventListener("pointermove", (e) => {
  if (!selLp) return;
  if (Math.abs(e.clientX - selLp.x) > 10 || Math.abs(e.clientY - selLp.y) > 10) selLpCancel();
}, { passive: true });
window.addEventListener("pointerup", (e) => {
  selLpCancel();
  if (SEL.suppress) {
    clearTimeout(SEL.suppressT);
    SEL.suppressT = setTimeout(() => { SEL.suppress = false; SEL.suppressT = 0; }, 180);
  }
}, true);
window.addEventListener("pointercancel", () => {
  selLpCancel();
  SEL.suppress = false;
  clearTimeout(SEL.suppressT);
  SEL.suppressT = 0;
}, true);
window.addEventListener("blur", () => {
  selLpCancel();
  SEL.suppress = false;
  clearTimeout(SEL.suppressT);
  SEL.suppressT = 0;
});
feed.addEventListener("contextmenu", (e) => {
  if (SEL.on || selLp) e.preventDefault();
});

/* свайп справа налево по сообщению — ответ на него */
let replySwipe = null;
feed.addEventListener("touchstart", (e) => {
  if (SEL.on || !e.touches || e.touches.length !== 1) { replySwipe = null; return; }
  const t = e.target;
  const msg = (t && t.closest) ? t.closest(".msg") : null;
  if (!msg || !selSelectable(msg)) { replySwipe = null; return; }
  replySwipe = { x: e.touches[0].clientX, y: e.touches[0].clientY, id: selMsgId(msg) };
}, { passive: true });
feed.addEventListener("touchend", (e) => {
  if (!replySwipe) return;
  const t = e.changedTouches && e.changedTouches[0];
  const sw = replySwipe;
  replySwipe = null;
  if (!t || !sw.id) return;
  const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
  if (dx < -60 && Math.abs(dx) > Math.abs(dy) * 1.3) {
    const m = messageById(sw.id);
    if (m) startReply(m);
  }
}, { passive: true });
feed.addEventListener("touchcancel", () => { replySwipe = null; }, { passive: true });

/* в режиме выделения тап переключает выбор, а не открывает фото/ссылку/видео */
feed.addEventListener("click", (e) => {
  const t = e.target;
  const msg = (t && t.closest) ? t.closest(".msg") : null;
  if (!msg) return;
  if (SEL.suppress) {
    SEL.suppress = false;
    clearTimeout(SEL.suppressT);
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (!SEL.on || !selSelectable(msg)) return;
  e.preventDefault();
  e.stopPropagation();
  selToggle(selMsgId(msg));
}, true);

$("#selClose").addEventListener("click", (e) => { e.stopPropagation(); selExit(); });
$("#selTrash").addEventListener("click", (e) => { e.stopPropagation(); selDeleteSelected(); });
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !SEL.on) return;
  const c = $("#confirm");
  if (c && c.classList.contains("on")) return;
  e.preventDefault();
  selExit();
});
window.addEventListener("popstate", () => { if (SEL.on) selExit(true); });

function goUrl(url){
  if (NATIVE) Native.open(url); else window.open(url, "_blank");
}

/* просмотр фото на весь экран (скачивание при этом остаётся) */
function imgDimsStr(){
  const im = $("#imgBig");
  const w = im.naturalWidth || 0, h = im.naturalHeight || 0;
  return (w && h) ? w + " × " + h + " px" : "—";
}
function imgInfoRow(label, value, id){
  const v = (value == null || value === "") ? "—" : String(value);
  return '<div class="irow"><div class="il">' + esc(label) + "</div>" +
    '<div class="iv"' + (id ? ' id="' + id + '"' : "") + ">" + esc(v) + "</div></div>";
}
function fmtBytes(n){
  if (n == null || n === "" || !isFinite(Number(n))) return "—";
  const v = Number(n);
  return fmtSize(v) + " (" + v.toLocaleString("ru-RU") + " байт)";
}
function setImgInfo(info){
  const rows = $("#imgInfoRows");
  if (!rows) return;
  info = info || {};
  const name = info.name || "image";
  const dot = name.lastIndexOf(".");
  const ext = (dot > 0 && dot < name.length - 1) ? name.slice(dot + 1).toUpperCase() : "";
  const fmt = [ext, info.mime || ""].filter(Boolean).join(" · ") || "—";
  rows.innerHTML =
    imgInfoRow("Имя", name) +
    imgInfoRow("Формат", fmt) +
    imgInfoRow("Размер", fmtBytes(info.size)) +
    imgInfoRow("Разрешение", imgDimsStr(), "imgInfoRes") +
    imgInfoRow("Дата", info.ts ? new Date(info.ts).toLocaleString("ru-RU") : "—") +
    imgInfoRow("Отправитель", info.from || "—");
}
function closeImgInfo(){
  const p = $("#imgInfoPanel"), btn = $("#imgInfo"), box = $("#imgView");
  if (p) { p.classList.remove("on"); p.setAttribute("aria-hidden", "true"); }
  if (btn) btn.classList.remove("on");
  if (box) box.classList.remove("infoOpen");
}
function openImage(url, dlUrl, name, info){
  const box = $("#imgView");
  const v = $("#vidBig");
  if (v) { try { v.pause(); } catch(e){} v.hidden = true; v.removeAttribute("src"); }
  try { if (typeof REC !== "undefined") REC.viewer = false; } catch(e){}
  const vi = $("#imgInput"); if (vi) { vi.value = ""; vi.style.height = ""; }
  const is = $("#imgSend"); if (is) is.disabled = true;
  $("#imgBig").hidden = false;
  $("#imgBig").src = url;
  const dl = $("#imgDl");
  dl.href = dlUrl || url;
  dl.setAttribute("download", name || "image");
  setImgInfo(info);
  closeImgInfo();
  closePhoneCard();
  document.body.classList.add("imgopen");
  box.classList.add("on");
  box.classList.remove("video");
}
function openVideo(url, dlUrl, name, info){
  const box = $("#imgView");
  const img = $("#imgBig");
  if (img) { img.hidden = true; img.removeAttribute("src"); }
  const v = $("#vidBig");
  if (!v) return;
  v.hidden = false;
  // 5.70: пока видео грузится, показываем первый кадр (или заглушку), а не пустоту.
  const pkey = info ? (String(info.name || "") + "|" + String(info.size || 0)) : "";
  const thumbUrl = url + (url.indexOf("?") >= 0 ? "&" : "?") + "thumb=1";
  let cachedPoster = "";
  try { cachedPoster = videoPosterCache.get(url) || ""; } catch(e){}
  try { v.poster = thumbUrl || cachedPoster || videoPosterPlaceholder(); } catch(e){}
  setTimeout(function(){
    getVideoPoster(url, pkey).then(function(src){
      try {
        if (src && !v.hidden && box.classList.contains("video")) v.poster = src;
      } catch(e){}
    }).catch(function(){});
  }, 2500);
  v.src = url;
  try { v.play().catch(function(){}); } catch(e){}
  const dl = $("#imgDl");
  dl.href = dlUrl || url;
  dl.setAttribute("download", name || "video");
  setImgInfo(info);
  closeImgInfo();
  closePhoneCard();
  document.body.classList.add("imgopen");
  box.classList.add("on", "video");
}
function closeImage(){
  try {
    if (typeof REC !== "undefined" && REC.rec) {
      try { Native.cancelVoiceRecording(); } catch(e){}
      REC.rec = null; REC.native = false; REC.viewer = false;
      if (REC.timer) { clearInterval(REC.timer); REC.timer = 0; }
    }
  } catch(e){}
  const v = $("#vidBig");
  if (v) {
    try { v.pause(); } catch(e){}
    v.hidden = true; v.removeAttribute("src");
    try { v.removeAttribute("poster"); } catch(e){}
    v.style.transform = ""; v.style.opacity = ""; v.style.transition = "";
  }
  const img = $("#imgBig");
  if (img) {
    img.hidden = false; img.src = "";
    img.style.transform = ""; img.style.opacity = ""; img.style.transition = "";
  }
  const box = $("#imgView");
  if (box) { box.classList.remove("on", "video", "barsHidden"); box.style.background = ""; }
  document.body.classList.remove("imgopen");
  closeImgInfo();
  const rows = $("#imgInfoRows"); if (rows) rows.innerHTML = "";
}
$("#imgBig").addEventListener("load", () => {
  const r = $("#imgInfoRes"); if (r) r.textContent = imgDimsStr();
});
$("#imgInfo").addEventListener("click", (e) => {
  e.stopPropagation();
  const p = $("#imgInfoPanel"), btn = $("#imgInfo"), box = $("#imgView");
  const on = !p.classList.contains("on");
  p.classList.toggle("on", on);
  p.setAttribute("aria-hidden", on ? "false" : "true");
  btn.classList.toggle("on", on);
  box.classList.toggle("infoOpen", on);
  const r = $("#imgInfoRes"); if (r) r.textContent = imgDimsStr();
});
$("#imgInfoClose").addEventListener("click", closeImgInfo);
$("#imgClose").addEventListener("click", closeImage);
$("#imgView").addEventListener("click", (e) => {
  if (e.target.closest && e.target.closest("button,a,#imgInfoPanel")) return;
  if (e.target.id === "imgView" || e.target.id === "imgBig") {
    $("#imgView").classList.toggle("barsHidden");
  }
});
/* закрытие просмотра свайпом снизу вверх — тянется за пальцем */
(function(){
  const box = $("#imgView");
  const img = $("#imgBig");
  const vid = $("#vidBig");
  let sy = 0, sx = 0, st = 0, active = false;
  function target(){ return box.classList.contains("video") ? vid : img; }
  function reset(withAnim){
    const el = target();
    if (el) {
      el.style.transition = withAnim ? "transform .22s ease, opacity .22s ease" : "none";
      el.style.transform = "";
      el.style.opacity = "";
      if (withAnim) setTimeout(function(){ try { el.style.transition = ""; } catch(e){} }, 240);
    }
    box.style.background = "";
  }
  box.addEventListener("touchstart", function(e){
    if (!e.touches || e.touches.length !== 1) { active = false; return; }
    active = true;
    sy = e.touches[0].clientY; sx = e.touches[0].clientX; st = Date.now();
    const el = target();
    if (el) el.style.transition = "none";
  }, { passive: true });
  box.addEventListener("touchmove", function(e){
    if (!active || !e.touches || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dy = t.clientY - sy, dx = t.clientX - sx;
    if (dy >= 0 || Math.abs(dy) < Math.abs(dx) * 1.1) return;
    if (e.cancelable) e.preventDefault();
    const p = Math.min(1, -dy / 420);
    const el = target();
    if (el) {
      el.style.transform = "translateY(" + dy + "px) scale(" + (1 - p * 0.14) + ")";
      el.style.opacity = String(1 - p * 0.45);
    }
    box.style.background = "rgba(0,0,0," + (0.94 - p * 0.35) + ")";
  }, { passive: false });
  box.addEventListener("touchend", function(e){
    if (!active) return;
    active = false;
    const t = e.changedTouches && e.changedTouches[0];
    if (!t) { reset(true); return; }
    const dy = t.clientY - sy, dx = t.clientX - sx;
    const dt = Math.max(1, Date.now() - st);
    const fast = (-dy) / dt > 0.6;
    if ((dy < -80 || fast) && Math.abs(dy) > Math.abs(dx) * 1.1) {
      const el = target();
      if (el) {
        el.style.transition = "transform .16s ease, opacity .16s ease";
        el.style.transform = "translateY(" + (dy - 70) + "px) scale(.86)";
        el.style.opacity = "0";
      }
      setTimeout(function(){ try { closeImage(); } catch(e){} reset(false); }, 150);
    } else {
      reset(true);
    }
  }, { passive: true });
})();
$("#imgDl").addEventListener("click", (e) => {
  if (NATIVE) {
    e.preventDefault();
    Native.download($("#imgDl").href, $("#imgDl").getAttribute("download") || "image");
  }
});

/* загрузка файлов */
let upSeq = 0;
function pendingBubble(file){
  showEmpty(false);
  const id = "up" + (++upSeq);
  const wrap = document.createElement("div");
  wrap.className = "msg own"; wrap.id = id;
  const col = document.createElement("div"); col.className = "col";
  const b = document.createElement("div"); b.className = "bubble solo pending";
  const nm = (file.name || "").toLowerCase();
  const isImg = /^image\//.test(file.type || "") || /\.(png|jpe?g|gif|webp|avif|bmp|heic)$/i.test(nm);
  const isVid = /^video\//.test(file.type || "") || /\.(mp4|webm|mkv|mov|3gp)$/i.test(nm);
  const isMedia = isImg || isVid;
  let objUrl = null, prog = null;
  if (isMedia) {
    try { objUrl = URL.createObjectURL(file); } catch(e){ objUrl = null; }
    const tw = document.createElement("div");
    tw.className = "thumbwrap" + (isVid ? " vid" : "");
    let media;
    if (isVid) {
      media = document.createElement("video");
      media.className = "thumb"; media.muted = true; media.playsInline = true;
      media.preload = "metadata"; media.src = objUrl || "";
    } else {
      media = document.createElement("img");
      media.className = "thumb"; media.alt = ""; media.src = objUrl || "";
    }
    tw.appendChild(media);
    prog = document.createElement("div");
    prog.className = "msize mprog";
    prog.innerHTML = '<span class="sp"></span><span class="pt">' + esc(fmtSize(file.size) + " · 0%") + "</span>";
    tw.appendChild(prog);
    b.appendChild(tw);
  } else {
    b.innerHTML =
      '<div class="filecard"><div class="ficon">' + ICONS.file + "</div>" +
      '<div style="min-width:0;flex:1"><div class="fname">' + esc(file.name) + "</div>" +
      '<div class="fsize">' + fmtSize(file.size) + " · отправка…</div></div></div>" +
      '<div class="pbar"><i></i></div>';
  }
  col.appendChild(b); wrap.appendChild(col);
  addDay(now()); feed.appendChild(wrap); scrollBottom(true);
  const revoke = () => { if (objUrl) { try { URL.revokeObjectURL(objUrl); } catch(e){} objUrl = null; } };
  return {
    set(p){
      const q = Math.max(0, Math.min(100, p));
      if (prog) {
        const t = prog.querySelector(".pt");
        if (t) t.textContent = fmtSize(file.size) + " · " + Math.round(q) + "%";
      }
      const i = b.querySelector(".pbar i"); if (i) i.style.width = Math.max(2, q) + "%";
      const s = b.querySelector(".fsize"); if (s) s.textContent = fmtSize(file.size) + " · " + Math.round(q) + "%";
    },
    fail(msg){ revoke(); wrap.remove(); toast("Не удалось отправить «" + file.name + "»: " + msg, 4000); },
    done(){ revoke(); wrap.remove(); }
  };
}
/* временный пузырь для нативной отправки из галереи: локальное превью + спиннер */
function pendingMediaBubble(m, caption){
  if (!m) return null;
  showEmpty(false);
  const id = "upm" + (++upSeq);
  const wrap = document.createElement("div");
  wrap.className = "msg own"; wrap.id = id;
  const col = document.createElement("div"); col.className = "col";
  const b = document.createElement("div"); b.className = "bubble solo pending";
  const isVid = !!(m.video || /^video\//.test(String(m.mime || "")));
  const tw = document.createElement("div");
  tw.className = "thumbwrap" + (isVid ? " vid" : "");
  const img = document.createElement("img");
  img.className = "thumb"; img.alt = "";
  img.src = m.preview || m.thumb || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 9'%3E%3Crect width='16' height='9' fill='%230b0f14'/%3E%3C/svg%3E";
  tw.appendChild(img);
  if (isVid) {
    const play = document.createElement("span");
    play.className = "vplay"; play.textContent = "▶";
    tw.appendChild(play);
  }
  const prog = document.createElement("div");
  prog.className = "msize mprog";
  prog.innerHTML = '<span class="sp"></span><span class="pt">Отправка…</span>';
  tw.appendChild(prog);
  b.appendChild(tw);
  if (caption) {
    const cap = document.createElement("div");
    cap.className = "caption";
    cap.textContent = caption;
    b.appendChild(cap);
  }
  col.appendChild(b); wrap.appendChild(col);
  addDay(now()); feed.appendChild(wrap); scrollBottom(true);
  const item = { id: id, uri: m.uri, wrap: wrap };
  nativePending.push(item);
  return item;
}
async function decodeImageFile(file){
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { src: bmp, w: bmp.width, h: bmp.height, close: function(){ try { bmp.close(); } catch(e){} } };
  } catch(e){}
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise(function(resolve, reject){
      const im = new Image();
      im.onload = function(){ resolve(im); };
      im.onerror = function(){ reject(new Error("decode")); };
      im.src = url;
    });
    return { src: img, w: img.naturalWidth || img.width, h: img.naturalHeight || img.height, close: function(){ try { URL.revokeObjectURL(url); } catch(e){} } };
  } catch(e) {
    try { URL.revokeObjectURL(url); } catch(err){}
    throw e;
  }
}
async function canvasBlob(c, quality){
  const blob = await new Promise(function(res){ c.toBlob(res, "image/jpeg", quality); });
  if (blob) return blob;
  const data = c.toDataURL("image/jpeg", quality);
  const bin = atob(data.split(",")[1] || "");
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: "image/jpeg" });
}
async function maybeCompressImage(file){
  try {
    if (!file || !/^image\//.test(file.type || "")) return file;
    if (/gif|svg/i.test(file.type || "")) return file;
    if (file.size < 200 * 1024) return file;
    const decoded = await decodeImageFile(file);
    const w0 = decoded.w, h0 = decoded.h;
    const mx = Math.max(w0, h0);
    if (!w0 || !h0) { decoded.close(); return file; }
    async function encode(maxSide, quality){
      const scale = Math.min(1, maxSide / mx);
      const w = Math.max(1, Math.round(w0 * scale));
      const h = Math.max(1, Math.round(h0 * scale));
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
      g.drawImage(decoded.src, 0, 0, w, h);
      return await canvasBlob(c, quality);
    }
    let blob = await encode(1600, 0.78);
    if (blob && blob.size > file.size * 0.6) blob = await encode(1280, 0.72);
    decoded.close();
    if (!blob || blob.size >= file.size * 0.9) return file;
    const base = (file.name || "photo").replace(/\.[^.]+$/, "");
    const out = new File([blob], base + ".jpg", { type: "image/jpeg", lastModified: Date.now() });
    try { toast("Фото сжато: " + fmtSize(file.size) + " → " + fmtSize(out.size)); } catch(e){}
    return out;
  } catch(e) {
    try { console.warn("compress", e); } catch(err){}
    try { toast("Не удалось сжать фото — отправляю оригинал"); } catch(err){}
    return file;
  }
}
function upload(file, caption){
  if (/^video\//.test(file.type || "")) {
    try {
      const u = URL.createObjectURL(file);
      makeVideoPoster(u).then(function(p){
        if (p) posterPut((file.name || "") + "|" + (file.size || 0), p);
        try { URL.revokeObjectURL(u); } catch(e){}
      }).catch(function(){ try { URL.revokeObjectURL(u); } catch(e){} });
    } catch(e){}
  }
  return new Promise((resolve, reject) => {
    const pb = pendingBubble(file);
    const xhr = new XMLHttpRequest();
    let url = reqBase() + "/api/upload?chat=" + encodeURIComponent(C.id) + "&name=" + encodeURIComponent(file.name);
    if (caption && String(caption).trim()) url += "&caption=" + encodeURIComponent(String(caption).trim());
    xhr.open("PUT", url);
    const h = reqHeaders();
    Object.keys(h).forEach(k => xhr.setRequestHeader(k, h[k]));
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) pb.set(e.loaded / e.total * 100); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { pb.done(); try { resolve(JSON.parse(xhr.responseText)); } catch(e){ resolve(null); } }
      else {
        let msg = "ошибка " + xhr.status;
        try { const j = JSON.parse(xhr.responseText); if (j.error) msg = j.error; } catch(e){}
        if (xhr.status === 401) { if (MODE === "cloud") cloudNeedLogin(); else askPin(); }
        if (xhr.status === 403 && msg === "approval_required") showApprovalWait();
        pb.fail(msg === "approval_required" ? "ждём подтверждения" : msg);
        reject(new Error(msg));
      }
    };
    xhr.onerror = () => { pb.fail("нет связи с сервером"); reject(new Error("сеть")); };
    xhr.send(file);
  });
}
let uploadQueue = Promise.resolve();
/* облако: не больше 300 МБ на файл; локально/ПК лимита нет */
const CLOUD_MAX_UPLOAD = 300 * 1024 * 1024;
let nativeCaption = "";
let nativeCaptionInline = false;
let nativePending = [];
let captionApplyPending = "";
let captionApplyAfter = 0;
async function editMessageSilent(m, text){
  if (!m || !m.id || !String(text || "").trim()) return;
  try {
    await api("/api/messages/" + m.id, {
      method: "PUT",
      headers: jsonHeaders(),
      body: JSON.stringify({ text: String(text).trim() })
    });
    m.text = String(text).trim();
    const w = $("#m" + m.id);
    if (w) {
      const b = w.querySelector(".bubble");
      if (b) {
        let cap = b.querySelector(".caption");
        if (!cap) { cap = document.createElement("div"); cap.className = "caption"; b.appendChild(cap); }
        cap.innerHTML = linkifyHTML(m.text);
      }
    }
    saveHist();
  } catch(e){}
}
function queueUploads(files, caption){
  const arr = Array.from(files || []);
  if (!arr.length) return;
  if (NATIVE && MODE !== "cloud" && !S.connected) { toast("Сначала подключитесь к ПК"); return; }
  uploadQueue = uploadQueue.then(async () => {
    let first = true;
    for (const f of arr) {
      if (MODE === "cloud" && f && f.size > CLOUD_MAX_UPLOAD) {
        toast("В облако можно отправлять файлы до 300 МБ", 3500);
        continue;
      }
      try {
        const up = await maybeCompressImage(f);
        const m = await upload(up, first ? caption : "");
        if (m && m.id != null && !S.seen.has(m.id)) {
          renderMessage(m);
          if (first && caption && !String(m.text || "").trim()) await editMessageSilent(m, caption);
          if (m.ts) {
            const cc = findChatByKey(currentChatKey());
            if (cc) { cc.last = Math.max(cc.last || 0, Number(m.ts) || 0); cc.unread = 0; }
          }
          markCurrentRead(m.id);
          saveHist();
          scrollBottom(true);
        }
        first = false;
      } catch(e){}
    }
    pollNow();
  });
}
async function askCaptionAndUpload(files){
  const arr = Array.from(files || []);
  if (!arr.length) return;
  const cap = await uiPrompt("Подпись к файлам (необязательно)", "", "подпись, как в Telegram");
  if (cap == null) return;
  queueUploads(arr, String(cap || "").trim());
}

/* 5.90: мгновенная отправка — временный пузырь, затем замена настоящим */
let TMP_SEQ = 0;
function tmpMessage(text, chat, reply){
  return {
    id: "t" + (++TMP_SEQ) + "-" + Date.now(),
    ts: Date.now(), kind: "text", chat: chat,
    from: S.name, fromId: S.id,
    text: text, reply: reply || null, _pending: true
  };
}
function removeLocalMessage(m){
  if (!m) return;
  try { S.seen.delete(m.id); } catch(e){}
  S.msgs = (S.msgs || []).filter(function(x){ return String(x && x.id) !== String(m.id); });
  const el = document.getElementById("m" + m.id);
  if (el) el.remove();
}
function markMessageFailed(m, text, reply){
  const el = document.getElementById("m" + m.id);
  if (!el) return;
  el.classList.add("failed");
  const b = el.querySelector(".bubble");
  if (!b || b.querySelector(".msgretry")) return;
  const btn = document.createElement("button");
  btn.type = "button"; btn.className = "msgretry"; btn.textContent = "Повторить";
  btn.addEventListener("click", function(ev){
    ev.stopPropagation();
    btn.disabled = true; btn.textContent = "Отправляю…";
    deliverText(m, text, reply);
  });
  b.appendChild(btn);
}
async function deliverText(tmp, text, reply){
  const chat = tmp.chat || C.id;
  try {
    const m = await api("/api/messages", {
      method: "POST", headers: jsonHeaders(),
      body: JSON.stringify({ text: text, chat: chat, reply: reply })
    });
    removeLocalMessage(tmp);
    outboxRemove(tmp);
    if (m && !S.seen.has(m.id)) {
      renderMessage(m); scrollBottom(true);
    } else if (m) {
      const el = document.getElementById("m" + m.id);
      if (el) el.classList.remove("pending", "failed");
    }
    saveHist();
    if (m && m.ts) {
      const cc = findChatByKey(currentChatKey());
      if (cc) { cc.last = Math.max(cc.last || 0, Number(m.ts) || 0); cc.unread = 0; }
    }
    markCurrentRead(m && m.id);
    renderHomeChats();
    pollNow();
    return m;
  } catch(e) {
    markMessageFailed(tmp, text, reply);
    outboxSave(tmp, text, reply);
    toast(e.message || "Не отправлено", 3500);
    throw e;
  }
}
/* исходящая очередь: переживает обрыв и перезагрузку */
function outboxKey(){ return "lc.outbox"; }
function outboxList(){
  try { const a = JSON.parse(LS.get(outboxKey(), "[]")); return Array.isArray(a) ? a : []; } catch(e){ return []; }
}
function outboxSave(tmp, text, reply){
  try {
    const a = outboxList();
    if (!a.some(function(x){ return x.tmpId === tmp.id; })) {
      a.push({ tmpId: tmp.id, chat: tmp.chat, text: text, reply: reply || null, ts: Date.now() });
      LS.set(outboxKey(), JSON.stringify(a.slice(-50)));
    }
  } catch(e){}
}
function outboxRemove(tmp){
  try {
    const a = outboxList().filter(function(x){ return x.tmpId !== tmp.id; });
    LS.set(outboxKey(), JSON.stringify(a));
  } catch(e){}
}
let outboxBusy = false;
async function flushOutbox(){
  if (outboxBusy || S.offline) return;
  const a = outboxList();
  if (!a.length) return;
  outboxBusy = true;
  try {
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      try {
        const m = await api("/api/messages", {
          method: "POST", headers: jsonHeaders(),
          body: JSON.stringify({ text: x.text, chat: x.chat, reply: x.reply || null })
        });
        if (m) {
          try { LS.set(outboxKey(), JSON.stringify(outboxList().filter(function(y){ return y.tmpId !== x.tmpId; }))); } catch(e){}
          if (String(C.id) === String(x.chat) && !S.seen.has(m.id)) { renderMessage(m); scrollBottom(true); }
        }
      } catch(e) { break; }
    }
  } finally {
    outboxBusy = false;
  }
}
async function sendText(){
  const ta = $("#input");
  if (typeof sendPasteTray === "function" && $("#pasteTray") && !$("#pasteTray").hidden) {
    sendPasteTray();
    return;
  }
  const text = ta.value.trim();
  if (!text) return;
  if (S.offline && MODE !== "cloud") { toast("Телефон не в сети — локальные сообщения недоступны"); return; }
  if (NATIVE && MODE !== "cloud" && !S.connected) { toast("Сначала подключитесь к ПК"); return; }
  const replyMsg = REPLY;
  const reply = replyMsg ? {
    id: replyMsg.id,
    from: replyMsg.from || "",
    text: replySnippet(replyMsg),
    kind: replyMsg.kind || "text"
  } : null;
  ta.value = ""; autosize(); updateSend(); draftClear();
  const tmp = tmpMessage(text, C.id, reply);
  renderMessage(tmp);
  const tmpEl = document.getElementById("m" + tmp.id);
  if (tmpEl) tmpEl.classList.add("pending");
  scrollBottom(true);
  try {
    const m = await deliverText(tmp, text, reply);
    cancelReply();
    if (m && m.id != null && !document.getElementById("m" + m.id) && !S.seen.has(m.id)) {
      renderMessage(m); scrollBottom(true);
    }
  } catch(e) {
    if (!ta.value) { ta.value = text; autosize(); updateSend(); draftSet(text); }
    if (reply) { REPLY = replyMsg; const bar = $("#replyBar"); if (bar) bar.hidden = false; }
  }
}

async function sendViewerText(){
  const vi = $("#imgInput");
  if (!vi) return;
  const text = String(vi.value || "").trim();
  if (!text) return;
  if (S.offline && MODE !== "cloud") { toast("Телефон не в сети — локальные сообщения недоступны"); return; }
  if (NATIVE && MODE !== "cloud" && !S.connected) { toast("Сначала подключитесь к ПК"); return; }
  try {
    const m = await api("/api/messages", {
      method: "POST", headers: jsonHeaders(),
      body: JSON.stringify({ text: text, chat: C.id, reply: null })
    });
    vi.value = ""; vi.style.height = "";
    const s = $("#imgSend"); if (s) s.disabled = true;
    renderMessage(m); scrollBottom(true); saveHist();
    if (m && m.ts) {
      const cc = findChatByKey(currentChatKey());
      if (cc) { cc.last = Math.max(cc.last || 0, Number(m.ts) || 0); cc.unread = 0; }
    }
    markCurrentRead(m && m.id);
    renderHomeChats();
    pollNow();
    closeImage();
  } catch(e) {
    toast(e.message || "Не отправлено", 3500);
  }
}
const imgInputEl = $("#imgInput");
if (imgInputEl) {
  imgInputEl.addEventListener("input", function(){
    this.style.height = "auto";
    this.style.height = Math.min(this.scrollHeight + 2, 120) + "px";
    const s = $("#imgSend"); if (s) s.disabled = !this.value.trim();
  });
}
const imgSendEl = $("#imgSend");
if (imgSendEl) imgSendEl.addEventListener("click", sendViewerText);
const imgMicEl = $("#imgMic");
if (imgMicEl) imgMicEl.addEventListener("click", function(){
  if (typeof REC !== "undefined" && REC.rec) stopRec(true);
  else { REC.viewer = true; startRec(); }
});
const imgRecCancelEl = $("#imgRecCancel");
if (imgRecCancelEl) imgRecCancelEl.addEventListener("click", function(){ stopRec(false); });
function notifyText(m){
  if (!m) return "";
  if (m.kind === "file") {
    const f = m.file || {};
    const nm = String(f.name || "");
    if (/^image\//.test(f.mime || "") || /\.(png|jpe?g|gif|webp|avif|bmp|heic)$/i.test(nm)) return "фото";
    if (/^video\//.test(f.mime || "") || /\.(mp4|webm|mkv|mov|3gp)$/i.test(nm)) return "видео";
    return nm ? ("файл " + nm) : "файл";
  }
  const t = String(m.text || "").replace(/\s+/g, " ").trim();
  return t.length > 180 ? (t.slice(0, 180) + "…") : (t || "новое сообщение");
}
function chatNameAny(id){
  const all = [].concat(C.list || [], CLOUD.chats || [], LAN.chats || []);
  const c = all.find(function(x){ return x && String(x.id) === String(id); });
  return c ? (c.name || "Чат") : "CleanLink";
}
function openChatById(id){
  const inCloud = (CLOUD.chats || []).some(function(c){ return c && String(c.id) === String(id); });
  if (inCloud) { MODE = "cloud"; document.body.classList.add("cloudmode"); }
  else { MODE = "local"; document.body.classList.remove("cloudmode"); }
  try { openChat(id); } catch(e){}
}
const NOTIFIED = new Set();
function notifyIncoming(m, chatId, chatTitle){
  if (!m || (m.fromId && m.fromId === S.id)) return;
  const chat = chatId || m.chat || C.id;
  if (String(chat) === String(C.id) && document.visibilityState !== "hidden") return;
  const key = String(chat) + ":" + String(m.id);
  if (NOTIFIED.has(key)) return;
  NOTIFIED.add(key);
  if (NOTIFIED.size > 800) { try { NOTIFIED.delete(NOTIFIED.values().next().value); } catch(e){} }
  const title = chatTitle || chatNameAny(chat);
  const body = notifyText(m);
  if (NATIVE && window.Native && typeof Native.notifyMessage === "function") {
    try { Native.notifyMessage(String(chat), title, body); } catch(e){}
    return;
  }
  if (typeof Notification === "undefined") return;
  if (Notification.permission === "granted") {
    try {
      const n = new Notification(title, { body: body, tag: "cl-" + chat });
      n.onclick = function(){
        try { window.focus(); } catch(e){}
        openChatById(chat);
        try { n.close(); } catch(e){}
      };
    } catch(e){}
  } else if (Notification.permission === "default") {
    armNotifyPermission();
  }
}
let notifyPermArmed = false;
function armNotifyPermission(){
  if (notifyPermArmed || typeof Notification === "undefined") return;
  if (Notification.permission !== "default") return;
  notifyPermArmed = true;
  const ask = function(){
    document.removeEventListener("click", ask, true);
    try { Notification.requestPermission(); } catch(e){}
  };
  document.addEventListener("click", ask, true);
}
try { armNotifyPermission(); } catch(e){}

/* 5.95: короткий «пузырь» нового сообщения (Web Audio, без файла) */
let AUDIO_CTX = null;
function audioCtx(){
  if (AUDIO_CTX) return AUDIO_CTX;
  try { AUDIO_CTX = new (window.AudioContext || window.webkitAudioContext)(); } catch(e){ AUDIO_CTX = null; }
  return AUDIO_CTX;
}
function playPop(force){
  if (!force && LS.get("lc.sound", "1") === "0") return;
  const ctx = audioCtx();
  if (!ctx) return;
  try { if (ctx.state === "suspended") ctx.resume(); } catch(e){}
  const t = ctx.currentTime;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.12);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.16, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(t); osc.stop(t + 0.18);
  } catch(e){}
}
try {
  const unlock = function(){
    try { const c = audioCtx(); if (c && c.state === "suspended") c.resume(); } catch(e){}
    document.removeEventListener("pointerdown", unlock, true);
    document.removeEventListener("keydown", unlock, true);
  };
  document.addEventListener("pointerdown", unlock, true);
  document.addEventListener("keydown", unlock, true);
} catch(e){}
/* опрос чата */
let pollTimer = null, pollAbort = null, CHAT_SWITCH = 0, pollStartAt = 0;
let lastHomeSync = 0;
function pollNow(){
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  if (pollAbort) { try { pollAbort.abort(); } catch(e){} pollAbort = null; }
  poll();
}
async function poll(){
  if (!S.running) return;
  if (NATIVE && !API) { setTimeout(poll, 1500); return; }
  const myChat = C.id, mySeq = CHAT_SWITCH;
  const ctrl = new AbortController();
  pollAbort = ctrl;
  pollStartAt = Date.now();
  const pollTimeout = setTimeout(function(){ try { ctrl.abort(); } catch(e){} }, 26000);
  try {
    const hide = document.visibilityState === "hidden";
    const r = await api("/api/messages?chat=" + encodeURIComponent(myChat) + "&since=" + S.last + "&epoch=" + S.epoch + "&wait=" + (hide ? 5 : 20), {}, ctrl.signal);
    if (C.id !== myChat || mySeq !== CHAT_SWITCH) return;
    setOffline(false);
    S.fails = 0;
    if (!S.connected) { S.connected = true; hideConnectPanel(); }
    if (outboxList().length) flushOutbox();
    // удалённые сообщения убираем сразу, без перезапуска
    if (Array.isArray(r.deleted) && r.deleted.length) {
      const del = new Set(r.deleted.map(Number));
      S.msgs = (S.msgs || []).filter(function(m){ return !del.has(Number(m && m.id)); });
      del.forEach(function(id){
        try { S.seen.delete(id); } catch(e){}
        const n = document.getElementById("m" + id);
        if (n) n.remove();
      });
      saveHist();
    }
    if (r.epoch !== S.epoch) {
      if (SEL.on) selExit();
      S.epoch = r.epoch; S.last = 0; S.seen.clear(); S.lastDay = ""; S.lastAuthor = "";
      S.msgs = [];
      feed.querySelectorAll(".msg,.day").forEach(n => n.remove());
      showEmpty(!r.messages.length);
      r.messages.forEach(m => renderMessage(m));
      scrollBottom(true);
    } else {
      if (r.messages && r.messages.length) {
        const wasNear = nearBottom();
        const hadIncoming = r.messages.some(function(m){ return m && !(m.fromId && m.fromId === S.id); });
        r.messages.forEach(m => renderMessage(m));
        if (hadIncoming && document.visibilityState === "visible") playPop();
        if (wasNear) scrollBottom(true); else $("#toBottom").classList.add("on");
        if (document.visibilityState === "hidden") {
          document.title = "• CleanLink";
        }
        // локальное уведомление о последнем чужом сообщении (не спамим)
        const hidden = document.visibilityState === "hidden";
        if (hidden) {
          let lastOther = null;
          r.messages.forEach(function(m){ if (m && !(m.fromId && m.fromId === S.id)) lastOther = m; });
          if (lastOther) notifyIncoming(lastOther, C.id, C.name);
        }
        const lastMsg = r.messages[r.messages.length - 1];
        if (lastMsg && lastMsg.ts) {
          const cc = findChatByKey(currentChatKey());
          if (cc) cc.last = Math.max(cc.last || 0, Number(lastMsg.ts) || 0);
        }
        if (!hidden) markCurrentRead();
      }
      if (typeof r.last === "number" && r.last > S.last) S.last = r.last;
    }
    if (document.visibilityState !== "hidden") markCurrentRead();
    saveHist();
    // периодически подтягиваем состояние/список (бейджи, закрепления), не чаще раза в 10 с
    if (Date.now() - lastHomeSync > 10000) {
      lastHomeSync = Date.now();
      loadChatState();
      if (!document.body.classList.contains("in-chat") && !document.hidden) refreshChatsHome();
    }
  } catch(e) {
    if (C.id !== myChat || mySeq !== CHAT_SWITCH) return;
    if (e && e.name === "AbortError") return;
    if (/PIN/.test(e.message || "")) return;
    setOffline(true);
    S.fails = (S.fails || 0) + 1;
    if (NATIVE && S.fails >= 3) {
      S.connected = false;
      if (!API) showConnectPanel();
    }
    await sleep(Math.min(5000, 1000 + S.fails * 700));
  } finally {
    clearTimeout(pollTimeout);
    if (pollAbort === ctrl) pollAbort = null;
    pollStartAt = 0;
  }
  if (!S.running) return;
  pollTimer = setTimeout(poll, document.visibilityState === "hidden" ? 1500 : 0);
}

/* 5.90: реагируем на возврат сети и вкладки — без ожидания таймера */
try {
  const netResume = function(){ try { pollNow(); syncStart(); flushOutbox(); } catch(e){} };
  window.addEventListener("online", netResume);
  window.addEventListener("focus", netResume);
  window.addEventListener("pageshow", netResume);
  window.addEventListener("offline", function(){ try { setOffline(true); } catch(e){} });
  document.addEventListener("visibilitychange", function(){
    if (!document.hidden) netResume();
  });
} catch(e){}

/* 5.94: сторож — если цикл опроса/синка умер, перезапускаем */
setInterval(function(){
  try {
    if (!S.running) return;
    if (pollAbort && pollStartAt && Date.now() - pollStartAt > 33000) {
      try { pollAbort.abort(); } catch(e){}
      pollNow();
    } else if (!pollTimer && !pollAbort && !(NATIVE && !API)) {
      pollNow();
    }
    if (!SYNC.timer && !SYNC.busy) syncStart();
  } catch(e){}
}, 6000);

/* 5.90: фоновая синхронизация всех чатов (0,5 с активно / 3 с в фоне) */
const SYNC = { last: 0, timer: 0, busy: false, fails: 0, ready: false, at: 0 };
function syncStart(){
  if (SYNC.timer) return;
  if (!SYNC.ready) SYNC.last = Math.max(SYNC.last || 0, S.last || 0);
  syncTick();
}
function syncStop(){
  if (SYNC.timer) { clearTimeout(SYNC.timer); SYNC.timer = 0; }
}
function syncChatSource(key){
  const p = String(key || "").split(":")[0];
  if (p === "cloud") return CLOUD.chats || [];
  if (p === "lan") return LAN.chats || [];
  return C.list || [];
}
function syncApplyChats(list){
  if (!Array.isArray(list) || !list.length) return;
  let changed = false;
  list.forEach(function(s){
    if (!s || !s.id) return;
    const arr = syncChatSource(s.key);
    let c = null;
    for (let i = 0; i < arr.length; i++) { if (String(arr[i] && arr[i].id) === String(s.id)) { c = arr[i]; break; } }
    if (!c) return;
    if (Number(c.last) !== Number(s.last) || Number(c.unread) !== Number(s.unread)
        || String(c.lastText || "") !== String(s.lastText || "")) changed = true;
    c.last = s.last; c.unread = s.unread; c.lastText = s.lastText;
    c.count = s.count; c.key = s.key; c.pinned = s.pinned;
    c.lastId = s.lastId;
  });
  if (changed) { try { renderHomeChats(); } catch(e){} }
}
async function syncTick(){
  SYNC.timer = 0;
  if (SYNC.busy || !S.running) return;
  if (S.offline) {
    SYNC.timer = setTimeout(syncTick, document.visibilityState === "hidden" ? 5000 : 2000);
    return;
  }
  const mySeq = CHAT_SWITCH;
  SYNC.busy = true;
  try {
    const r = await api("/api/sync?since=" + (SYNC.last || 0));
    if (mySeq !== CHAT_SWITCH) return;
    SYNC.fails = 0;
    SYNC.at = Date.now();
    if (!r || typeof r.last !== "number") return;
    if (!SYNC.ready) {
      SYNC.last = r.last;
      SYNC.ready = true;
      syncApplyChats(r.chats);
      return;
    }
    if (Number(r.epoch) !== Number(S.epoch)) {
      S.epoch = r.epoch;
      SYNC.last = r.last;
      syncApplyChats(r.chats);
      return;
    }
    if (r.last < SYNC.last) {
      SYNC.last = r.last;
      syncApplyChats(r.chats);
      return;
    }
    const msgs = Array.isArray(r.messages) ? r.messages : [];
    let changedCurrent = false;
    let syncIncoming = false;
    msgs.forEach(function(m){
      if (!m) return;
      if (String(m.chat) === String(C.id)) {
        if (!S.seen.has(m.id)) { renderMessage(m); changedCurrent = true; }
      } else {
        if (!(m.fromId && m.fromId === S.id)) syncIncoming = true;
        notifyIncoming(m, m.chat, chatNameAny(m.chat));
      }
    });
    if (syncIncoming && document.visibilityState === "visible") playPop();
    if (changedCurrent) {
      if (nearBottom()) scrollBottom(true);
      saveHist();
      if (!document.hidden) markCurrentRead();
    }
    if (Array.isArray(r.deleted) && r.deleted.length) {
      const del = new Set(r.deleted.map(Number));
      S.msgs = (S.msgs || []).filter(function(m){ return !del.has(Number(m && m.id)); });
      del.forEach(function(id){
        const n = document.getElementById("m" + id);
        if (n) n.remove();
      });
    }
    if (r.last > SYNC.last) SYNC.last = r.last;
    syncApplyChats(r.chats);
  } catch(e) {
    SYNC.fails = (SYNC.fails || 0) + 1;
  } finally {
    SYNC.busy = false;
  }
  if (!S.running) return;
  const hidden = document.visibilityState === "hidden";
  let delay = hidden ? 3000 : 500;
  if (SYNC.fails > 0) delay = Math.min(5000, 500 + SYNC.fails * 500);
  SYNC.timer = setTimeout(syncTick, delay);
}
try { window.addEventListener("online", function(){ try { SYNC.fails = 0; syncStart(); } catch(e){} }); } catch(e){}

/* инфо и подключение */
function localPhoneConnected(){
  const info = S.info;
  return !!info && (info.host_os === "android" || info.role === "phone");
}
function localPhoneAddress(){
  const info = S.info || {};
  let u = (info.urls && info.urls[0]) || "";
  if (!u && NATIVE && window.Native && Native.serverUrlIp) {
    try { u = Native.serverUrlIp() || ""; } catch(e){}
  }
  if (!u) u = origin();
  return String(u || "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
}
function updateLocalItem(){
  const row = $("#setLocalRow");
  const hint = $("#setLocalHint");
  if (!row) return;
  row.hidden = false;
  if (!hint) return;
  if (isServerApp()) {
    hint.textContent = "Автоотключение локального сервера";
  } else if (localPhoneConnected()) {
    hint.textContent = ((S.info && S.info.name) || "Телефон") + " · подключено";
  } else {
    hint.textContent = "Телефон не подключён";
  }
}
function renderLocalNet(){
  const on = localPhoneConnected();
  const boxOn = $("#localNetOn");
  const boxEmpty = $("#localNetEmpty");
  if (boxOn) boxOn.hidden = !on;
  if (boxEmpty) boxEmpty.hidden = on;
  if (!on) return;
  const info = S.info || {};
  const nm = $("#lnName");
  const ad = $("#lnAddr");
  if (nm) nm.textContent = info.name || "Телефон";
  if (ad) ad.textContent = localPhoneAddress() || "—";
}
function renderInfo(){
  const info = S.info;
  if (!info) return;
  const isCloud = !!info.cloud;
  if (isCloud) document.body.classList.add("cloud");
  if (info.account) S.account = info.account;
  const ipUrl = (info.urls && info.urls[0]) || origin();
  const extra = [];
  if (isCloud && info.account) extra.push(info.account.name);
  else if (info.user) extra.push(info.user);
  if (info.device && info.device !== info.name) extra.push(info.device);
  $("#sub").textContent = [info.name].concat(extra).filter(Boolean).join(" · ")
    + " · " + ipUrl.replace(/^https?:\/\//, "");
  $("#rowFolder").hidden = !info.can_open_folder;
  if (isCloud) {
    $("#about").textContent = "CleanLink Cloud · " + (info.account ? info.account.login : "");
    $("#dLogout").hidden = false;
    $("#dPass").hidden = false;
    $("#dAdmin").hidden = !(info.account && info.account.role === "admin");
    $("#dFoot").textContent = info.account ? (info.account.name + " · @" + info.account.login) : "";
  } else if (NATIVE) {
    $("#about").textContent = "CleanLink · на телефоне заметок: " + N.meta.length;
  } else {
    $("#about").textContent = "CleanLink " + info.version + " · заметок: " + N.meta.length;
  }
  const urls = $("#urls");
  urls.innerHTML = "";
  (info.urls || [origin()]).forEach(u => {
    const row = document.createElement("div");
    row.className = "urlrow";
    row.innerHTML = "<code>" + esc(u) + "</code>";
    const b = document.createElement("button");
    b.className = "btn"; b.textContent = "копировать";
    b.addEventListener("click", async () => toast(await copyText(u) ? "Адрес скопирован" : "Не удалось"));
    row.appendChild(b); urls.appendChild(row);
  });
  if (info.approved === false) showApprovalWait();
  updateLocalItem();
  updateDevicesBtn();
}
async function loadInfo(){
  if (NATIVE && !API) return;
  try {
    S.info = await api("/api/info");
    if (S.info.account) S.account = S.info.account;
    if (S.info.cloud) document.body.classList.add("cloud");
    else if (API && (S.info.host_os === "android" || S.info.role === "phone")) LS.set("lc.phone.base", String(API).replace(/\/+$/, ""));
    saveChatsCache();
    setOffline(false);
    renderInfo();
    updateSettingsVisibility();
    updatePhoneStatus();
    startClientsPolling();
    startCloudHeartbeat();
    syncStart();
    if (S.info && S.info.role === "guest") enterGuest(S.info);
  } catch(e){
    const msg = String((e && e.message) || "");
    if (/PIN|вход|401|403/i.test(msg)) return;
    // сервер/телефон недоступен: остаёмся в приложении на кэше
    const inf = cacheGet("info");
    if (inf && inf.info && !S.info) S.info = inf.info;
    enterOfflineMode("Сервер не в сети");
    startCloudHeartbeat();
    syncStart();
  }
}

function enterGuest(info){
  document.body.classList.add("guest");
  document.body.classList.remove("docked");
  const aw = $("#approveWait");
  if (aw) aw.classList.remove("on");
  if (window.__approveTimer) { clearInterval(window.__approveTimer); window.__approveTimer = null; }
  if (info.chat) {
    C.id = info.chat.id;
    C.name = info.chat.name;
    LS.set("lc.chat", C.id);
    C.list = [{ id: C.id, name: C.name, count: 0, last: 0 }];
  }
  setView("chat");
}

function showConnectPanel(){
  $("#connectPanel").hidden = false;
  feed.style.display = "none";
  $("#composer").hidden = true;
  $("#titleText").textContent = "Чат";
  $("#srvInput").value = API || "";
}
function hideConnectPanel(){
  $("#connectPanel").hidden = true;
  feed.style.display = "";
  $("#composer").hidden = false;
}
async function connectTo(url){
  url = String(url || "").trim();
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) url = "http://" + url;
  url = url.replace(/\/+$/, "");
  $("#srvStatus").textContent = "проверяю " + url + "…";
  try {
    const r = await fetch(url + "/api/info", { headers: headers() });
    if (!r.ok) throw new Error("HTTP " + r.status);
    API = url; LS.set("lc.server", API);
    if (NATIVE) { try { Native.setServer(API); } catch(e){} }
    S.connected = true; S.last = 0; S.epoch = 0; S.seen.clear();
    feed.querySelectorAll(".msg,.day").forEach(n => n.remove());
    $("#sub").textContent = "подключение…";
    hideConnectPanel();
    await loadInfo(); pollNow(); loadNotes();
    toast("Подключено к " + url.replace(/^https?:\/\//, ""));
  } catch(e) {
    $("#srvStatus").textContent = "Не получилось: " + (e.message || "нет связи");
    S.connected = false;
  }
}

/* разметка */
const ta = $("#input");
function updateComposerSpace(){
  const comp = $("#composer"), feed = $("#feed");
  if (!comp || !feed) return;
  const stick = nearBottom();
  const h = Math.max(64, comp.offsetHeight + 14);
  feed.style.paddingBottom = "calc(" + h + "px + env(safe-area-inset-bottom))";
  const toBottom = function(){
    try { if (stick) feed.scrollTop = feed.scrollHeight; } catch(e){}
  };
  toBottom();
  try { requestAnimationFrame(toBottom); } catch(e){}
}
function autosize(){
  if (!ta) return;
  ta.style.height = "auto";
  const grow = function(){
    const max = Math.max(96, Math.min(240, Math.round((window.innerHeight || 800) * 0.35)));
    ta.style.height = Math.min(ta.scrollHeight + 2, max) + "px";
    ta.style.overflowY = ta.scrollHeight > max ? "auto" : "hidden";
    updateComposerSpace();
  };
  grow();
  try { requestAnimationFrame(grow); } catch(e){}
}
function updateSend(){
  const localOffline = !!S.offline && MODE !== "cloud";
  $("#btnSend").disabled = !ta.value.trim() || localOffline;
  const at = $("#btnAttach");
  if (at) at.classList.toggle("off", localOffline);
}

function openSheet(id){
  $("#sheet").hidden = id !== "sheet";
  $("#qrModal").hidden = id !== "qr";
  $("#tvModal").hidden = id !== "tv";
  if (id === "sheet") { $("#devName").value = S.name; $("#srvEdit").value = API; refreshAppVer(); }
  if (id === "qr") drawQr();
  if (id === "tv") drawTvInstall();
}

/* ---------- полноэкранные настройки ---------- */
let curDeviceView = null;

/* локальная сеть: настройки сервера */
const LOCAL_SRV_SETTINGS = "lc.local.server.settings";
function defaultLocalServerSettings(){
  return { mode: "always", minutes: 10, stopNoClients: false };
}
function normalizeLocalServerSettings(v){
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch(e){ v = null; }
  }
  if (!v || typeof v !== "object") return defaultLocalServerSettings();
  let minutes = parseInt(v.minutes, 10);
  if (!isFinite(minutes)) minutes = 10;
  minutes = Math.min(1440, Math.max(1, minutes));
  const flag = v.stopNoClients;
  return {
    mode: v.mode === "timer" ? "timer" : "always",
    minutes: minutes,
    stopNoClients: flag === true || flag === 1 || flag === "1" || flag === "true"
  };
}
function readLocalServerSettings(){
  if (NATIVE && window.Native && Native.getLocalServerSettings) {
    try {
      const v = Native.getLocalServerSettings();
      if (v !== undefined && v !== null && v !== "") return normalizeLocalServerSettings(v);
    } catch(e){}
  }
  return normalizeLocalServerSettings(LS.get(LOCAL_SRV_SETTINGS, ""));
}
function saveLocalServerSettings(s){
  const json = JSON.stringify(s);
  LS.set(LOCAL_SRV_SETTINGS, json);
  if (NATIVE && window.Native && Native.setLocalServerSettings) {
    try { Native.setLocalServerSettings(json); } catch(e){}
  }
  return s;
}
/* Не дублировать файлы: хранить ссылки на оригиналы. Настройка сервера (Android). */
const LINK_ORIGINALS_KEY = "lc.link_originals";
function readLinkOriginals(){
  if (NATIVE && window.Native && Native.getLinkOriginals) {
    try {
      const v = Native.getLinkOriginals();
      if (v !== undefined && v !== null && v !== "") {
        return !(v === false || v === 0 || v === "0" || v === "false" || v === "off");
      }
    } catch(e){}
  }
  return LS.get(LINK_ORIGINALS_KEY, "1") !== "0";
}
function saveLinkOriginals(on){
  const v = !!on;
  LS.set(LINK_ORIGINALS_KEY, v ? "1" : "0");
  if (NATIVE && window.Native && Native.setLinkOriginals) {
    try { Native.setLinkOriginals(v); } catch(e){}
  }
  return v;
}
function renderLinkOriginalsSettings(){
  const cb = $("#setLinkOriginals");
  if (cb) cb.checked = readLinkOriginals();
}
function syncLocalServerMode(){
  const timer = !!($("#lsTimer") && $("#lsTimer").checked);
  const inp = $("#lsMinutes");
  if (inp) inp.disabled = !timer;
  const row = $("#lsMinutesRow");
  if (row) row.classList.toggle("off", !timer);
}
function renderLocalServerSettings(s){
  s = s || readLocalServerSettings();
  if ($("#lsAlways")) $("#lsAlways").checked = s.mode !== "timer";
  if ($("#lsTimer")) $("#lsTimer").checked = s.mode === "timer";
  if ($("#lsMinutes")) $("#lsMinutes").value = s.minutes;
  if ($("#lsNoClients")) $("#lsNoClients").checked = !!s.stopNoClients;
  syncLocalServerMode();
}
function localServerAddress(){
  let u = "";
  if (NATIVE && window.Native) {
    try {
      u = (Native.serverUrl && Native.serverUrl()) || (Native.serverUrlIp && Native.serverUrlIp()) || "";
    } catch(e){}
  }
  if (!u) u = LOCAL_SRV || origin();
  return String(u || "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
}
let localServerRunning = null;
function renderLocalServerStatus(){
  const running = localServerRunning === null ? !!(S.info && !S.info.error) : localServerRunning;
  const st = $("#lsStatus");
  if (st) {
    st.textContent = running ? "Сервер работает" : "Сервер остановлен";
    st.classList.toggle("off", !running);
  }
  const ad = $("#lsAddr");
  if (ad) ad.textContent = localServerAddress() || "—";
  const start = $("#lsStart");
  const stop = $("#lsStop");
  const canStart = NATIVE && window.Native && typeof Native.startServer === "function";
  const canStop = NATIVE && window.Native && typeof Native.stopServer === "function";
  if (start) start.hidden = !canStart;
  if (stop) stop.hidden = !canStop;
}
function hideLocalPages(){
  const net = $("#localNet");
  const srv = $("#localServer");
  const adm = $("#adminScreen");
  const prof = $("#profileScreen");
  if (net) net.hidden = true;
  if (srv) srv.hidden = true;
  if (adm) adm.hidden = true;
  if (prof) prof.hidden = true;
}
function openLocalNet(){
  const page = $("#localNet");
  if (!page) return;
  const sc = $("#settingsScreen");
  if (sc) sc.hidden = false;
  document.body.classList.add("settings-open");
  hideSettingsPanels("#localNet");
  page.hidden = false;
  renderLocalNet();
}
function openLocalServer(){
  const page = $("#localServer");
  if (!page) return;
  const sc = $("#settingsScreen");
  if (sc) sc.hidden = false;
  document.body.classList.add("settings-open");
  hideSettingsPanels("#localServer");
  page.hidden = false;
  renderLocalServerSettings();
  renderLocalServerStatus();
}
/* фоны чатов: выбор в Админке, сохраняется на устройстве */
const CHAT_BGS = [
  { id: "cleanlink", name: "CleanLink" },
  { id: "wavescleanlink", name: "CleanLink волны" },
  { id: "waves", name: "Волны" },
  { id: "dots", name: "Точки" },
  { id: "grid", name: "Сетка" },
  { id: "clouds", name: "Облака" }
];
function applyChatBg(id){
  const v = CHAT_BGS.some(function(x){ return x.id === id; }) ? id : "wavescleanlink";
  document.body.setAttribute("data-chatbg", v);
  LS.set("lc.chat.bg", v);
  document.querySelectorAll("#bgPicker .bgthumb").forEach(function(el){
    el.classList.toggle("on", el.getAttribute("data-bg") === v);
  });
}
function buildBgPicker(){
  const box = $("#bgPicker");
  if (!box || box.childNodes.length) return;
  CHAT_BGS.forEach(function(b){
    const el = document.createElement("button");
    el.type = "button";
    el.className = "bgthumb";
    el.setAttribute("data-bg", b.id);
    el.title = b.name;
    const lab = document.createElement("span");
    lab.textContent = b.name;
    el.appendChild(lab);
    el.addEventListener("click", function(){ applyChatBg(b.id); });
    box.appendChild(el);
  });
  applyChatBg(LS.get("lc.chat.bg", "wavescleanlink"));
}
function initChatBg(){
  let id = LS.get("lc.chat.bg", "");
  // один раз переводим старый/пустой выбор на новый фон «CleanLink волны»
  if ((!id || id === "cleanlink") && LS.get("lc.chat.bg.migrated", "") !== "1") {
    id = "wavescleanlink";
    LS.set("lc.chat.bg.migrated", "1");
  }
  applyChatBg(id || "wavescleanlink");
}
function openAdmin(){
  const page = $("#adminScreen");
  if (!page) return;
  const acc = (S.info && S.info.account) || CLOUD.account || null;
  if (!acc || acc.role !== "admin") return;
  const sc = $("#settingsScreen");
  if (sc) sc.hidden = false;
  document.body.classList.add("settings-open");
  hideSettingsPanels("#adminScreen");
  page.hidden = false;
  updateSettingsVisibility();
}
function openAdminMessages(){
  const page = $("#adminMsgScreen");
  if (!page) return;
  const sc = $("#settingsScreen");
  if (sc) sc.hidden = false;
  document.body.classList.add("settings-open");
  hideSettingsPanels("#adminMsgScreen");
  page.hidden = false;
  const cb = $("#setEditAll");
  if (cb) cb.checked = editAllowed();
}
function openAdminBackgrounds(){
  const page = $("#adminBgScreen");
  if (!page) return;
  const sc = $("#settingsScreen");
  if (sc) sc.hidden = false;
  document.body.classList.add("settings-open");
  hideSettingsPanels("#adminBgScreen");
  page.hidden = false;
  buildBgPicker();
}

/* ---------- статус сервера ---------- */
function fmtUptime(sec){
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return (d ? d + " д " : "") + h + " ч " + m + " мин";
}
function srvBar(pct){
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  const cls = p > 90 ? " danger" : (p > 75 ? " warn" : "");
  return '<div class="srvbar' + cls + '"><i style="width:' + p.toFixed(1) + '%"></i></div>';
}
function renderServerStatus(d){
  const body = $("#serverBody");
  if (!body) return;
  const disk = d.disk || {}, mem = d.memory || {}, tr = d.traffic || {}, bill = d.billing || {};
  const cpu = d.cpu || {}, tls = d.tls || {};
  const limitGb = Number(bill.traffic_limit_gb) || 0;
  const limitLabel = limitGb >= 1000 ? ((limitGb / 1000) + ' ТБ') : (limitGb + ' ГБ');
  const limit = limitGb * 1024 * 1024 * 1024;
  const trPct = limit > 0 ? (Number(tr.total || 0) * 100 / limit) : 0;
  const memPct = Number(mem.total) > 0 ? (Number(mem.used) * 100 / Number(mem.total)) : 0;
  const diskPct = Number(disk.percent) || 0;
  const pay = bill.paid_until || "не указано";
  const next = bill.next_payment || "не указано";
  const price = bill.price ? (bill.price + " " + (bill.currency || "")) : "не указано";
  body.innerHTML =
    '<div class="srvgrid">' +
      '<div class="srvcard"><div class="srvlabel">Диск</div>' +
        '<div class="srvbig">' + fmtSize(disk.used || 0) + ' / ' + fmtSize(disk.total || 0) + '</div>' +
        '<div class="srvsub">свободно ' + fmtSize(disk.free || 0) + ' · ' + diskPct.toFixed(1) + '%</div>' + srvBar(diskPct) + '</div>' +
      '<div class="srvcard"><div class="srvlabel">Трафик</div>' +
        '<div class="srvbig">' + fmtSize(tr.total || 0) + (limit > 0 ? (' / ' + limitLabel) : '') + '</div>' +
        '<div class="srvsub">RX ' + fmtSize(tr.rx || 0) + ' · TX ' + fmtSize(tr.tx || 0) + ' · ' + esc(tr.month || '') + '</div>' +
        (limit > 0 ? srvBar(trPct) : '') + '</div>' +
      '<button class="srvcard tap" id="srvMemCard" type="button"><div class="srvlabel">Память ›</div>' +
        '<div class="srvbig">' + fmtSize(mem.used || 0) + ' / ' + fmtSize(mem.total || 0) + '</div>' +
        '<div class="srvsub">доступно ' + fmtSize(mem.available || 0) + ' · swap ' + fmtSize(mem.swap_used || 0) + '</div>' + srvBar(memPct) +
        '<div class="srvsub" style="margin-top:6px">нажми — программы по памяти</div></button>' +
      '<div class="srvcard"><div class="srvlabel">CPU и uptime</div>' +
        '<div class="srvbig">' + (cpu.count || 1) + ' ядра</div>' +
        '<div class="srvsub">load ' + (cpu.load || []).join(' / ') + '</div>' +
        '<div class="srvsub">uptime ' + fmtUptime(d.uptime_sec) + '</div></div>' +
    '</div>' +
    '<div class="srvlist">' +
      '<div class="srvrow"><span>Провайдер</span><b>' + esc(bill.provider || 'не указано') + '</b></div>' +
      '<div class="srvrow"><span>Тариф</span><b>' + esc(bill.tariff || 'не указано') + '</b></div>' +
      '<div class="srvrow"><span>Код клиента</span><b>' + esc(bill.client_code || '—') + '</b></div>' +
      '<div class="srvrow"><span>Лицевой счёт</span><b>' + esc(bill.account_code || '—') + '</b></div>' +
      '<div class="srvrow"><span>Дата регистрации</span><b>' + esc(bill.registered || '—') + '</b></div>' +
      '<div class="srvrow"><span>Оборот за год</span><b>' + esc(bill.annual ? (bill.annual + ' ' + (bill.currency || 'RUB')) : '—') + '</b></div>' +
      '<div class="srvrow"><span>Услуга</span><b>' + esc(bill.service || '—') + '</b></div>' +
      '<div class="srvrow"><span>Оплачено до</span><b>' + esc(pay) + '</b></div>' +
      '<div class="srvrow"><span>Следующая оплата</span><b>' + esc(next) + '</b></div>' +
      '<div class="srvrow"><span>Сумма</span><b>' + esc(price) + '</b></div>' +
      '<div class="srvrow"><span>TLS-сертификат</span><b>' + esc(tls.until || 'неизвестно') + '</b></div>' +
      '<div class="srvrow"><span>Версия</span><b>' + esc(d.version || '') + ' · ' + esc(d.host || '') + '</b></div>' +
      '<div class="srvrow"><span>CleanLink на диске</span><b>' + fmtSize(d.cleanlink_size || 0) + '</b></div>' +
      '<div class="srvrow"><span>История</span><b>' + esc((d.history && d.history.retention) || 'бессрочно') + ' · бэкап ' + esc((d.history && d.history.backup) || 'daily') + '</b></div>' +
      '<div class="srvrow"><span>Служба</span><b>' + esc(d.service || '') + '</b></div>' +
    '</div>' +
    '<button class="btn srvlc" id="srvCabinet" type="button">Личный кабинет FirstByte</button>';
  const mc = $("#srvMemCard");
  if (mc) mc.addEventListener("click", openServerMemory);
  const cb = $("#srvCabinet");
  if (cb) cb.addEventListener("click", function(){
    const url = "https://billing.firstbyte.ru/billmgr?startform=dashboard";
    try {
      if (NATIVE && window.Native && Native.open) Native.open(url);
      else window.open(url, "_blank", "noopener");
    } catch(e){}
  });
}
async function loadServerStatus(){
  const body = $("#serverBody");
  if (body) body.innerHTML = '<div class="srvempty">Загрузка…</div>';
  try {
    const d = await api("/api/server-status");
    renderServerStatus(d || {});
  } catch(e) {
    if (body) body.innerHTML = '<div class="srvempty srverr">Не удалось получить статус сервера.<br>Он доступен в облаке/на ПК под администратором.</div>';
  }
}
function openServer(){
  stopServerMemory();
  const mem = $("#serverMemScreen"); if (mem) mem.hidden = true;
  const page = $("#serverScreen");
  if (!page) return;
  const sc = $("#settingsScreen");
  if (sc) sc.hidden = false;
  document.body.classList.add("settings-open");
  hideSettingsPanels("#serverScreen");
  page.hidden = false;
  loadServerStatus();
}
/* 5.93: экран памяти сервера */
let srvMemTimer = 0;
function stopServerMemory(){
  if (srvMemTimer) { clearInterval(srvMemTimer); srvMemTimer = 0; }
}
function openServerMemory(){
  stopServerMemory();
  const page = $("#serverMemScreen");
  if (!page) return;
  const srv = $("#serverScreen");
  if (srv) srv.hidden = true;
  page.hidden = false;
  loadServerMemory(false);
  srvMemTimer = setInterval(function(){
    if (document.visibilityState !== "hidden" && !page.hidden) loadServerMemory(true);
  }, 3000);
}
function closeServerMemory(){
  stopServerMemory();
  const page = $("#serverMemScreen");
  if (page) page.hidden = true;
  const srv = $("#serverScreen");
  if (srv) srv.hidden = false;
}
async function loadServerMemory(quiet){
  const body = $("#srvMemBody");
  if (!body) return;
  if (!quiet) body.innerHTML = '<div class="srvempty">Загрузка…</div>';
  try {
    const d = await api("/api/server/memory");
    renderServerMemory(d || {});
  } catch(e) {
    if (!quiet) body.innerHTML = '<div class="srvempty srverr">Не удалось получить память сервера.</div>';
  }
}
function renderServerMemory(d){
  const body = $("#srvMemBody");
  if (!body) return;
  const pct = Number(d.percent) || 0;
  const groups = Array.isArray(d.groups) ? d.groups : [];
  const maxMb = groups.length ? Math.max(1, Number(groups[0].mb) || 1) : 1;
  let html = '<div class="srvcard memsum">' +
    '<div class="srvlabel">Оперативная память</div>' +
    '<div class="srvbig">' + fmtSize(d.used || 0) + ' / ' + fmtSize(d.total || 0) + '</div>' +
    '<div class="srvsub">свободно ' + fmtSize(d.available || 0) + ' · занято ' + pct.toFixed(1) + '%' +
      (Number(d.swap_total) ? (' · swap ' + fmtSize(d.swap_used || 0)) : '') + '</div>' +
    srvBar(pct) + '</div>' +
    '<div class="hint" style="margin:14px 2px 8px">Программы по памяти</div><div class="memlist">';
  if (!groups.length) {
    html += '<div class="srvempty">Нет данных о процессах.</div>';
  }
  groups.forEach(function(g){
    const mb = Number(g.mb) || 0;
    const w = Math.max(2, Math.min(100, mb * 100 / maxMb));
    html += '<div class="memrow"><div class="memtop">' +
      '<div class="memname">' + esc(g.name || '?') +
        (Number(g.count) > 1 ? (' <span class="memcount">×' + g.count + '</span>') : '') + '</div>' +
      '<div class="memsize">' + fmtSize(Math.round(mb * 1048576)) + ' · ' + (Number(g.pct) || 0) + '%</div>' +
      '</div><div class="membar"><i style="width:' + w.toFixed(1) + '%"></i></div></div>';
  });
  html += '</div>';
  body.innerHTML = html;
}


