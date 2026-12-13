function hideSettingsPanels(except){
  ["#sheet", "#devicesSheet", "#tvModal", "#cloudInfo", "#deviceDetail", "#localNet", "#localServer", "#adminScreen", "#adminMsgScreen", "#adminBgScreen", "#serverScreen", "#serverMemScreen", "#chatInfoScreen", "#uiBuilderScreen"].forEach(function(sel){
    if (sel === except) return;
    const el = $(sel);
    if (!el) return;
    el.hidden = true;
    el.classList.remove("set-full");
  });
}
function openSettings(opts){
  const sc = $("#settingsScreen");
  if (!sc) return;
  const wasOpen = !sc.hidden;
  const restore = !!(opts && opts.restore === true);
  if (!wasOpen) {
    SETTINGS_PREV = isHomeTab(VIEW) ? VIEW : (VIEW === "chat" ? "chat" : "chats");
    if (!restore && isHomeTab(VIEW)) navPush({ type: "tab", tab: VIEW });
  }
  const prof = $("#profileScreen");
  if (prof) prof.hidden = true;
  hideSettingsPanels();
  curDeviceView = null;
  sc.hidden = false;
  document.body.classList.add("settings-open");
  updateSettingsVisibility();
  positionPhoneStatus();
  syncTabBar();
  pcPaneMode("settings");
}
function closeSettings(keepView){
  const sc = $("#settingsScreen");
  if (sc) sc.hidden = true;
  document.body.classList.remove("settings-open");
  hideLocalPages();
  $("#sheet").hidden = true;
  $("#sheet").classList.remove("set-full");
  $("#devicesSheet").hidden = true;
  $("#devicesSheet").classList.remove("set-full");
  $("#tvModal").hidden = true;
  $("#tvModal").classList.remove("set-full");
  $("#deviceDetail").hidden = true;
  curDeviceView = null;
  syncTabBar();
  if (keepView === false) return;
  // крестик: возвращаемся во вкладку, откуда открыли настройки
  if (VIEW === "chat") return;
  showHomeTab(isHomeTab(SETTINGS_PREV) ? SETTINGS_PREV : "chats", false);
}
/* ---------- профиль ---------- */
let PROFILE_PREV = "chats";
function profileRoleText(){
  const acc = (S.info && S.info.account) || CLOUD.account || null;
  if (acc && acc.role === "admin") return "Администратор облака";
  if (acc) return "Пользователь облака";
  if (isServerApp()) return "Сервер телефона";
  return "Локальный пользователь";
}
function renderProfile(){
  const acc = (S.info && S.info.account) || CLOUD.account || null;
  const name = S.name || (acc && acc.name) || "Пользователь";
  if ($("#profAvatar")) $("#profAvatar").textContent = initials(name);
  if ($("#profName")) $("#profName").textContent = name;
  if ($("#profSub")) $("#profSub").textContent = acc ? ("@" + (acc.login || acc.name || "")) : "локальный профиль";
  if ($("#profNameHint")) $("#profNameHint").textContent = "Сейчас: " + name;
  if ($("#profRole")) $("#profRole").textContent = profileRoleText();
  if ($("#profDevice")) $("#profDevice").textContent = [DEVINFO, S.id].filter(Boolean).join(" · ");
  let srv = "Не подключено";
  if (isCloudView() || isCloudHost()) {
    srv = "Облако · " + (CLOUD.base || "").replace(/^https?:\/\//, "");
  } else if (S.info) {
    srv = (S.info.name || "Сервер") + " · " + localPhoneAddress();
  }
  if ($("#profServer")) $("#profServer").textContent = srv;
  const verText = "5.101 (альфа)" + (S.info && S.info.version ? " · сервер " + S.info.version : "");
  if ($("#profVersion")) $("#profVersion").textContent = verText;
  const pcSet = {
    pcProfAvatar: initials(name),
    pcProfName: name,
    pcProfSub: acc ? ("@" + (acc.login || acc.name || "")) : "локальный профиль",
    pcProfNameVal: name,
    pcProfRole: profileRoleText(),
    pcProfDevice: [DEVINFO, S.id].filter(Boolean).join(" · "),
    pcProfServer: srv,
    pcProfVersion: verText
  };
  Object.keys(pcSet).forEach(function(id){
    const el = $("#" + id);
    if (el) el.textContent = pcSet[id];
  });
}
function openProfile(){
  const sc = $("#profileScreen");
  if (!sc) return;
  const wasOpen = !sc.hidden;
  if (!wasOpen) {
    PROFILE_PREV = isHomeTab(VIEW) ? VIEW : "chats";
    if (isHomeTab(VIEW)) navPush({ type: "tab", tab: VIEW });
  }
  $("#settingsScreen").hidden = true;
  hideLocalPages();
  sc.hidden = false;
  document.body.classList.add("settings-open");
  renderProfile();
  positionPhoneStatus();
  syncTabBar();
  pcPaneMode("profile");
}
function closeProfile(){
  const sc = $("#profileScreen");
  if (sc) sc.hidden = true;
  document.body.classList.remove("settings-open");
  syncTabBar();
  if (VIEW === "chat") return;
  showHomeTab(isHomeTab(PROFILE_PREV) ? PROFILE_PREV : "chats", false);
}
async function renameProfile(){
  const acc = (S.info && S.info.account) || CLOUD.account || null;
  const name = await uiPrompt("Имя в чатах", S.name || (acc && acc.name) || "", "как вас видят другие");
  if (name == null || !name.trim()) return;
  S.name = name.trim().slice(0, 40);
  LS.set("lc.name", S.name);
  try { if (NATIVE && window.Native && Native.setName) Native.setName(S.name); } catch(e){}
  renderProfile();
  updateHeader();
  toast("Имя сохранено");
}
function openSettingsSystem(mode){
  const m = mode || "access";
  const title = m === "name" ? "Имя устройства" : (m === "updates" ? "Обновление" : "Доступ с устройства");
  const st = $("#sysTitle"); if (st) st.textContent = title;
  const nb = $("#sysNameBlock"), ab = $("#sysAccessBlock"), ub = $("#sysUpdateBlock");
  if (nb) nb.hidden = m !== "name";
  if (ab) ab.hidden = m !== "access";
  if (ub) ub.hidden = m !== "updates";
  $("#settingsScreen").hidden = false;
  document.body.classList.add("settings-open");
  hideSettingsPanels("#sheet");
  $("#sheet").classList.add("set-full");
  openSheet("sheet");
  curDeviceView = null;
  updateLocalItem();
  const linkOriginalsRow = $("#rowLinkOriginals");
  if (linkOriginalsRow) linkOriginalsRow.hidden = !isServerApp();
  renderLinkOriginalsSettings();
  updateSettingsVisibility();
}
function openSettingsDevices(){
  if (!isServerApp()) return;
  $("#settingsScreen").hidden = false;
  document.body.classList.add("settings-open");
  hideSettingsPanels("#devicesSheet");
  $("#deviceDetail").hidden = true;
  curDeviceView = null;
  const err = $("#devErr");
  if (err) err.textContent = "";
  $("#devicesSheet").classList.add("set-full");
  $("#devicesSheet").hidden = false;
  loadDevices();
  updateSettingsVisibility();
}
function openSettingsApps(){
  if (isServerApp()) return;
  $("#settingsScreen").hidden = false;
  document.body.classList.add("settings-open");
  hideSettingsPanels("#tvModal");
  $("#deviceDetail").hidden = true;
  curDeviceView = null;
  $("#tvModal").classList.add("set-full");
  openSheet("tv");
  updateSettingsVisibility();
}
function openDeviceDetail(d, isCur){
  if (!d) return;
  curDeviceView = { d: d, isCur: !!isCur };
  $("#deviceTitle").textContent = d.name || "Устройство";
  $("#devFName").textContent = d.name || "—";
  $("#devFInfo").textContent = d.info || "—";
  $("#devFCreated").textContent = fmtDevDate(d.created);
  $("#devFLast").textContent = fmtDevDate(d.last);
  $("#devFCur").textContent = isCur ? "да" : "нет";
  const btn = $("#deviceRevoke");
  if (btn) {
    btn.disabled = false;
    btn.textContent = isCur ? "Отключить это устройство" : "Отключить устройство";
  }
  $("#devicesSheet").hidden = false;
  $("#deviceDetail").hidden = false;
}
function closeDeviceDetail(){
  $("#deviceDetail").hidden = true;
  curDeviceView = null;
}
function closeSheets(){
  // облачные оверлеи
  if (!$("#cloudMenu").hidden) { closeCloudMenu(); return; }
  if (!$("#cloudInfo").hidden) { closeCloudInfo(); return; }
  // полноэкранная навигация настроек: устройство → список → меню
  if (!$("#localServer").hidden) { openSettings(); return; }
  if (!$("#serverScreen").hidden) { openAdmin(); return; }
  if (!$("#adminMsgScreen").hidden) { openAdmin(); return; }
  if (!$("#adminBgScreen").hidden) { openAdmin(); return; }
  if (!$("#uiBuilderScreen").hidden) { openAdmin(); return; }
  if (!$("#adminScreen").hidden) { openSettings(); return; }
  if (!$("#localNet").hidden) { openSettings(); return; }
  if (!$("#deviceDetail").hidden) { closeDeviceDetail(); return; }
  if (!$("#devicesSheet").hidden && $("#devicesSheet").classList.contains("set-full")) { openSettings(); return; }
  if (!$("#sheet").hidden && $("#sheet").classList.contains("set-full")) { openSettings(); return; }
  if (!$("#tvModal").hidden && $("#tvModal").classList.contains("set-full")) { openSettings(); return; }
  $("#sheet").hidden = true;
  $("#sheet").classList.remove("set-full");
  $("#qrModal").hidden = true;
  $("#tvModal").hidden = true;
  $("#tvModal").classList.remove("set-full");
  $("#syncSheet").hidden = true;
  $("#shareSheet").hidden = true;
  $("#attachSheet").hidden = true;
  closeCloudSheet();
  $("#devicesSheet").hidden = true;
  $("#devicesSheet").classList.remove("set-full");
  $("#deviceDetail").hidden = true;
  curDeviceView = null;
  if (!$("#settingsScreen").hidden) closeSettings();
}

/* адрес, по которому телефон (или ПК) виден в локальной сети */
function lanBase(){
  const urls = (S.info && S.info.urls) || [];
  for (const u of urls) if (!/\/\/(127\.|localhost)/i.test(u)) return u.replace(/\/+$/, "");
  return (location.origin || "").replace(/\/+$/, "");
}
/* ссылки на установку приложений (только в клиентах) */
function setAppLink(id, url){
  const a = $(id);
  if (a) a.href = url;
}
async function loadAppLinks(){
  const base = "https://github.com/I-Lednev/local-chat/releases";
  setAppLink("#dlServer", base + "/latest/download/CleanLink-Server.apk");
  setAppLink("#dlPc", base + "/latest/download/local-chat-pc.zip");
  const note = $("#appsNote");
  if (note) note.textContent = "Проверяю актуальные версии…";
  try {
    const r = await fetch("https://api.github.com/repos/I-Lednev/local-chat/releases?per_page=20", {
      headers: { "Accept": "application/vnd.github+json" }
    });
    if (r.ok) {
      const arr = await r.json();
      let found = false;
      for (const rel of arr) {
        if (rel.draft || rel.prerelease) continue;
        const tag = String(rel.tag_name || "");
        if (tag.indexOf("client-v") === 0) {
          const a = (rel.assets || []).find(x => x.name === "CleanLink-Client-TV.apk");
          if (a && a.browser_download_url) setAppLink("#dlTv", a.browser_download_url);
          found = true;
          break;
        }
      }
      if (note) note.textContent = found
        ? "ТВ обновляется автоматически, Server — кнопкой «Проверить обновления», ПК-версию обновляйте вручную."
        : "Скачайте на устройство и установите.";
    } else if (note) {
      note.textContent = "Скачайте на устройство и установите.";
    }
  } catch(e) {
    if (note) note.textContent = "Скачайте на устройство и установите.";
  }
}
function drawTvInstall(){ loadAppLinks(); }

let currentQrUrl = "";
function drawQrTo(cv, text){
  try {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const px = Math.floor(cv.width / (n + 8));
    const off = Math.floor((cv.width - px * n) / 2);
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "#000";
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (qr.isDark(r, c)) ctx.fillRect(off + c * px, off + r * px, px, px);
    return true;
  } catch(e) { return false; }
}

function drawQr(){
  const urls = (S.info && S.info.urls) || [location.origin];
  const url = urls[0];
  currentQrUrl = url;
  $("#qurl").textContent = url;
  if (!drawQrTo($("#qrcanvas"), url)) $("#qurl").textContent = "Введите адрес вручную: " + url;
}

/* доступ к одному чату по ссылке/QR */
let currentShareUrl = "";
let currentToken = "";
/* гости чата */
async function loadGuests(){
  if (MODE === "cloud" || TOKEN || document.body.classList.contains("guest")) {
    renderGuests([]);
    return [];
  }
  const cid = C.id;
  if (!cid || !(C.list || []).some(function(c){ return c && c.id === cid; })) {
    renderGuests([]);
    return [];
  }
  try {
    const r = await api("/api/chats/" + encodeURIComponent(cid) + "/guests");
    renderGuests(r.guests || []);
    return r.guests || [];
  } catch(e) { return []; }
}

function renderGuests(gs){
  const online = gs.filter(g => g.online).length;
  const chip = $("#guestCount");
  if (chip) {
    chip.hidden = !gs.length;
    chip.textContent = "👥 " + online;
    chip.title = "Гостей: " + gs.length + ", онлайн: " + online;
  }
  const box = $("#shareGuests");
  if (!box) return;
  const cnt = $("#shareGuestCount");
  if (cnt) cnt.textContent = gs.length ? (online + " онлайн из " + gs.length) : "";
  box.innerHTML = "";
  if (!gs.length) {
    box.innerHTML = '<div class="hint">Пока никто не подключён. Ссылка ниже — одноразовая.</div>';
    return;
  }
  gs.forEach(g => {
    const row = document.createElement("div");
    row.className = "guestrow";
    const dot = document.createElement("span");
    dot.className = "dot" + (g.online ? "" : " off");
    dot.style.cssText = "width:8px;height:8px;flex:0 0 auto";
    const nm = document.createElement("div");
    nm.className = "gn";
    nm.textContent = g.name || "Гость";
    const gd = document.createElement("div");
    gd.className = "gd";
    const bits = [];
    if (g.info) bits.push(g.info);
    bits.push(g.online ? "онлайн" : (g.last ? new Date(g.last).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : ""));
    gd.textContent = bits.filter(Boolean).join(" · ");
    const gt = document.createElement("div");
    gt.className = "gtext";
    gt.appendChild(nm);
    gt.appendChild(gd);
    const x = document.createElement("button");
    x.className = "gx";
    x.textContent = "Убрать";
    x.onclick = async () => {
      if (!await uiConfirm("Отключить «" + (g.name || "Гость") + "» от этого чата?", "Отключить")) return;
      try {
        await api("/api/chats/" + encodeURIComponent(C.id) + "/guests/" + encodeURIComponent(g.deviceId), { method: "DELETE" });
        toast("Гость отключён");
        loadGuests();
      } catch(e) { toast(e.message || "Не получилось"); }
    };
    row.appendChild(dot);
    row.appendChild(gt);
    row.appendChild(x);
    box.appendChild(row);
  });
}

async function openShare(){
  try {
    if (MODE !== "cloud") await loadInfo();
    const r = await api("/api/chats/" + encodeURIComponent(C.id) + "/share", { method: "POST" });
    currentToken = r.token;
    const urls = MODE === "cloud" ? [CLOUD.base] : ((S.info && S.info.urls) || []);
    let base = urls.find(u => !/\.local/i.test(u)) || urls[0] || "";
    if (!base || /\.local/i.test(base)) base = origin();
    base = base.replace(/\/+$/, "");
    const url = base + "/?token=" + encodeURIComponent(r.token);
    currentShareUrl = url;
    $("#shareChatName").textContent = chatName(C.id) || C.name || "чат";
    $("#shareHint").textContent = MODE === "cloud"
      ? "Ссылка одноразовая: гость откроет её в браузере и увидит только этот облачный чат — без аккаунта и без телефона."
      : (NATIVE
        ? "Ссылка одноразовая: откройте её у гостя (или отсканируйте QR). Он увидит только этот чат. После подключения ссылка перестаёт работать."
        : "Ссылка одноразовая: откройте её у гостя. Он увидит только этот чат, и после подключения ссылка перестаёт работать.");
    $("#shareUrl").textContent = url.replace(/^https?:\/\//, "");
    drawQrTo($("#shareQr"), url);
    $("#shareRowHotspot").hidden = MODE !== "local" || !NATIVE;
    $("#hotspotBox").hidden = true;
    $("#shareSheet").hidden = false;
    loadGuests();
  } catch(e) { toast(e.message || "Не получилось"); }
}

/* ---------- вид, вкладки, чаты ---------- */
const HOME_TABS = ["news", "notes", "chats", "cloud", "assist"];
const TAB_INDEX = { news: 0, notes: 1, chats: 2, cloud: 3, assist: 4 };
let VIEW = "chats";
let CHAT_ORIGIN = "chats";
let SETTINGS_PREV = "chats";
/* ---------- история экранов для «назад» ---------- */
const NAV_LIMIT = 30;
let navHist = [];
function navPush(st){
  if (!st) return;
  const last = navHist[navHist.length - 1];
  if (last && last.type === st.type && (st.type === "settings" || last.tab === st.tab)) return;
  navHist.push(st);
  while (navHist.length > NAV_LIMIT) navHist.shift();
}
function navPop(){ return navHist.length ? navHist.pop() : null; }
const C = { id: LS.get("lc.chat", "main"), name: "", list: [] };
function isCloudHost(){
  try { return /(^|\.)chat\.l-chat\.ru$/i.test(location.hostname); } catch(e){ return false; }
}
let MODE = isCloudHost() ? "cloud" : "local";
if (MODE === "cloud") document.body.classList.add("cloudmode");
let CHAT_FILTER = LS.get("lc.chat.filter", "all") || "all";
const LAN = { chats: [], loading: false, lastOk: 0 };
const CLOUD = {
  base: LS.get("lc.cloud.url", "https://chat.l-chat.ru"),
  token: LS.get("lc.cloud.token", "") || SS.get("lc.cloud.token", "") || AUTH_TOKEN || "",
  account: (function(){ try { return JSON.parse(LS.get("lc.cloud.account", "null")); } catch(e){ return null; } })(),
  info: null,
  chats: (function(){ try { return JSON.parse(LS.get("lc.cloud.chats", "[]")); } catch(e){ return []; } })(),
  lastChat: LS.get("lc.cloud.chat", "")
};
/* если облако уже авторизовано на этом ПК — сообщаем об этом l-chat.ru */
try {
  const onCloudHost = /(^|\.)chat\.l-chat\.ru$/i.test(location.hostname || "");
  const remembered = onCloudHost ? rememberAuth() : rememberCloud();
  shareCloudMarker(!!(CLOUD.token && remembered));
} catch(e){}
// нижнее меню и вкладки заменили шторку: док-режим больше не включается
const DOCKED = false;

// адрес новостей (уточняется)
const NEWS_URL = "https://i-lednev.github.io/mbnp/";
let newsLoaded = false;

function isHomeTab(v){ return HOME_TABS.indexOf(v) >= 0; }
function chatName(id){
  const list = MODE === "cloud" ? CLOUD.chats : C.list;
  const c = list.find(x => x.id === id);
  return c ? c.name : "";
}
function openDrawer(){ /* шторка заменена нижним меню */ }
function closeDrawer(){
  const d = $("#drawer");
  if (d) d.classList.remove("on");
}

function updateDrawerActive(){
  const n = $("#dNotes"), w = $("#dNews");
  if (n) n.classList.toggle("on", VIEW === "notes");
  if (w) w.classList.toggle("on", VIEW === "news");
}

function updateHeader(){
  updateDrawerActive();
  if (document.body.classList.contains("guest")) {
    $("#titleText").textContent = C.name || "Чат";
    $("#dot").style.display = "";
    $("#sub").textContent = "CleanLink · гостевой доступ";
    return;
  }
  if (MODE === "cloud") {
    $("#dot").style.display = "";
    $("#titleText").textContent = C.name || "Облако";
    const who = CLOUD.account ? (CLOUD.account.name + " · ") : "";
    $("#sub").textContent = who + "CleanLink Cloud · " + CLOUD.base.replace(/^https?:\/\//, "");
    return;
  }
  if (VIEW === "notes") {
    $("#titleText").textContent = "Заметки";
    $("#dot").style.display = "none";
    $("#sub").textContent = N.meta.length ? ("на этом устройстве: " + N.meta.length) : "пока пусто";
    return;
  }
  if (VIEW === "news") {
    $("#titleText").textContent = "Новости";
    $("#dot").style.display = "none";
    $("#sub").textContent = "MBNP";
    return;
  }
  $("#dot").style.display = "";
  $("#titleText").textContent = chatName(C.id) || C.name || "Чат";
  const info = S.info;
  if (info) {
    const ipUrl = (info.urls && info.urls[0]) || origin();
    const extra = [];
    if (info.cloud && info.account) extra.push(info.account.name);
    else if (info.user) extra.push(info.user);
    if (info.device && info.device !== info.name) extra.push(info.device);
    $("#sub").textContent = [info.name].concat(extra).filter(Boolean).join(" · ")
      + " · " + ipUrl.replace(/^https?:\/\//, "");
  } else if (!S.connected) {
    $("#sub").textContent = "не подключён";
  }
}

/* ---------- навигация: главная и чат ---------- */
function syncTabBar(){
  const sc = $("#settingsScreen");
  const prof = $("#profileScreen");
  const settingsOpen = !!(sc && !sc.hidden);
  const profileOpen = !!(prof && !prof.hidden);
  const active = settingsOpen ? "settings" : (profileOpen ? "profile" : (VIEW === "chat" ? "chats" : VIEW));
  document.querySelectorAll("#tabBar .tabitem").forEach((b) => {
    const on = b.dataset.tab === active;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
}

function homePageEl(tab){ return $("#" + tab + "View"); }

function pcPaneMode(mode){
  const pcOn = document.documentElement.classList.contains("pc-web") && window.innerWidth >= 900;
  const news = $("#pcNews"), frame = $("#newsFrame");
  if (!pcOn){
    if (news && frame && frame.parentNode === news){
      const view = $("#newsView"), btn = $("#newsOpenExt");
      if (view){ if (btn) view.insertBefore(frame, btn); else view.appendChild(frame); }
    }
    return;
  }
  const empty = $("#pcEmpty"), prof = $("#pcProfile");
  if (!empty || !prof) return;
  if (news && frame){
    if (mode === "news"){
      if (frame.parentNode !== news) news.appendChild(frame);
      news.classList.add("on");
    } else {
      news.classList.remove("on");
      if (frame.parentNode === news){
        const view = $("#newsView"), btn = $("#newsOpenExt");
        if (view){ if (btn) view.insertBefore(frame, btn); else view.appendChild(frame); }
      }
    }
  }
  if (mode === "profile"){
    prof.hidden = false; empty.hidden = true;
    renderProfile();
    return;
  }
  prof.hidden = true;
  if (mode === "news"){ empty.hidden = true; return; }
  empty.hidden = false;
  const map = {
    chats: ["Выберите чат", "Слева список чатов — справа откроется переписка."],
    notes: ["Выберите заметку", "Слева список заметок — справа текст заметки."],
    settings: ["Выберите раздел", "Слева разделы настроек — справа содержимое."],
    cloud: ["Выберите чат", "Слева облачные чаты — справа переписка."],
    assist: ["Выберите помощника", "Слева помощники — справа чат."]
  };
  const t = map[mode] || ["CleanLink", "Выберите раздел слева."];
  const title = $("#pcEmptyTitle"), text = $("#pcEmptyText");
  if (title) title.textContent = t[0];
  if (text) text.textContent = t[1];
}

function ensureNews(){
  if (newsLoaded) return;
  newsLoaded = true;
  const f = $("#newsFrame");
  if (f) f.src = NEWS_URL;
}

function selectHomePage(tab, animate){
  const idx = TAB_INDEX[tab];
  if (idx == null) return;
  const track = $("#homeTrack");
  if (!track) return;
  if (animate === false){
    track.classList.add("noanim");
    track.style.transform = "translateX(" + (-idx * 100) + "%)";
    void track.offsetWidth;
    track.classList.remove("noanim");
  } else {
    track.style.transform = "translateX(" + (-idx * 100) + "%)";
  }
  HOME_TABS.forEach((t) => {
    const p = homePageEl(t);
    if (p) p.classList.toggle("active", t === tab);
  });
  pcPaneMode(tab);
  if (tab === "news") ensureNews();
  else if (tab === "notes") loadNotes();
  else if (tab === "chats") refreshChatsHome();
  else if (tab === "cloud") { if (CLOUD.token) loadCloudChats(); else renderHomeCloud(); }
  else if (tab === "assist") renderHomeAssist();
}

/* открытие чата: без анимации */
let chatAnimSeq = 0;
function showChatView(animate){
  const wasHome = isHomeTab(VIEW);
  if (wasHome) CHAT_ORIGIN = VIEW;
  VIEW = "chat";
  document.body.classList.add("in-chat");
  document.body.classList.remove("home-transition");
  const cs = $("#chatScreen"), hv = $("#homeView");
  if (!cs) return;
  chatAnimSeq++;
  cs.classList.remove("anim", "in", "out");
  cs.style.transform = "";
  cs.style.opacity = "";
  if (hv) hv.hidden = window.innerWidth < 900;
  cs.hidden = false;
  $("#chatBtns").hidden = false;
  $("#notesBtns").hidden = true;
  $("#composer").hidden = false;
  if (NATIVE && !S.connected) showConnectPanel(); else hideConnectPanel();
  scrollBottom(true);
  setTimeout(() => scrollBottom(true), 30);
  updateHeader();
  positionPhoneStatus();
  syncTabBar();
}

/* возврат к списку: чат слайдом уезжает вправо */
function showHomeTab(tab, animate){
  if (tab === "cloud" || tab === "assist") { setChatFilter(tab); tab = "chats"; }
  chatAnimSeq++;
  if (!isHomeTab(tab)) tab = "chats";
  if (SEL.on) selExit();
  const wasChat = VIEW === "chat";
  VIEW = tab;
  nativeSetCurrentChat("");
  document.body.classList.remove("in-chat");
  const hv = $("#homeView"), cs = $("#chatScreen");
  if (hv) hv.hidden = false;
  if (wasChat && cs){
    cs.hidden = true;
    cs.classList.remove("anim", "in", "out");
    document.body.classList.remove("home-transition");
  } else if (cs) {
    cs.hidden = true;
  }
  selectHomePage(tab, false);
  $("#chatBtns").hidden = true;
  $("#notesBtns").hidden = true;
  updateHomeHead();
  renderHomeLists();
  syncTabBar();
  $("#toBottom").classList.remove("on");
}

function setView(v){
  if (v === "chat") { showChatView(true); return; }
  if (v === "cloud" || v === "assist") { setChatFilter(v); v = "chats"; }
  if (isHomeTab(v)) { showHomeTab(v, true); return; }
}

function switchTab(tab){
  const prof = $("#profileScreen");
  if (prof && !prof.hidden) {
    prof.hidden = true;
    document.body.classList.remove("settings-open");
  }
  if (tab === "profile") {
    if (!prof || prof.hidden) openProfile();
    return;
  }
  if (tab === "cloud" || tab === "assist") {
    setChatFilter(tab);
    showHomeTab("chats", true);
    return;
  }
  if (tab === "settings") {
    openSettings();
    return;
  }
  if (!$("#settingsScreen").hidden) {
    // из настроек в другую вкладку: настройки остаются в истории
    navPush({ type: "settings" });
    closeSettings(false);
    showHomeTab(tab, true);
    return;
  }
  if (VIEW === "chat") { showHomeTab(tab, true); return; }
  if (VIEW === tab) { selectHomePage(tab, false); updateHomeHead(); syncTabBar(); return; }
  navPush({ type: "tab", tab: VIEW });
  showHomeTab(tab, true);
}

/* ---------- главная: карточки и заголовок ---------- */
function plural(n, one, few, many){
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
function homeTime(ts){
  if (!ts) return "";
  let d;
  try { d = new Date(ts); } catch(e){ return ""; }
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()){
    try { return d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }); } catch(e){ return ""; }
  }
  const yest = new Date(now.getTime() - 86400000);
  if (d.toDateString() === yest.toDateString()) return "вчера";
  try { return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" }); } catch(e){ return ""; }
}
function initials(name){
  const s = String(name || "").trim();
  if (!s) return "?";
  return s.split(/\s+/).slice(0, 2).map(p => p.charAt(0)).join("").toUpperCase();
}
function avatarColor(name){
  const colors = ["#7fb8ff", "#8ee0b0", "#ffcf7a", "#c3a6ff", "#ff9db1", "#8fd8ea", "#b8d47a"];
  const s = String(name || "");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return colors[h % colors.length];
}
function homeCard(o){
  const b = document.createElement("button");
  b.type = "button";
  b.className = "homecard" + (o.on ? " on" : "") + (o.pinned ? " pinned" : "");
  const av = document.createElement("div");
  av.className = "homeavatar" + (o.oc ? " oc" : "");
  if (o.oc){
    av.innerHTML = '<svg class="ocmark" viewBox="0 0 24 24"><rect x="5" y="7" width="14" height="12" rx="3"/><path d="M9 3v4M15 3v4M9.5 12h.01M14.5 12h.01M9.5 16h5"/></svg>';
  } else {
    av.textContent = initials(o.name);
    av.style.background = avatarColor(o.name);
  }
  const info = document.createElement("div");
  info.className = "homeinfo";
  const row = document.createElement("div");
  row.className = "homerow";
  const nm = document.createElement("div");
  nm.className = "homename";
  nm.textContent = o.name || "Чат";
  const tm = document.createElement("div");
  tm.className = "hometime";
  tm.textContent = o.time || "";
  row.appendChild(nm);
  if (o.tag) {
    const tg = document.createElement("span");
    tg.className = "ctag";
    tg.innerHTML = o.tag;
    row.appendChild(tg);
  }
  row.appendChild(tm);
  const sub = document.createElement("div");
  sub.className = "homesub2";
  sub.textContent = o.sub || "";
  info.appendChild(row); info.appendChild(sub);
  b.appendChild(av); b.appendChild(info);
  // булавка закреплённого чата
  if (o.pinned){
    const pin = document.createElement("span");
    pin.className = "homepin";
    pin.title = "Закреплён";
    pin.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 3h6l-1 6 4 4v2h-5v6l-1 1-1-1v-6H6v-2l4-4z"/></svg>';
    b.appendChild(pin);
  }
  // синий кружок — непрочитанные (c.unread), не общее число сообщений
  if (o.unread){
    const c = document.createElement("div");
    c.className = "homecount";
    c.textContent = o.unread > 99 ? "99+" : String(o.unread);
    b.appendChild(c);
  }
  if (o.onMenu){
    let lp = 0, sx = 0, sy = 0, fired = false;
    const cancel = function(){ if (lp) { clearTimeout(lp); lp = 0; } };
    b.addEventListener("pointerdown", function(e){
      if (e.button != null && e.button !== 0) return;
      fired = false; sx = e.clientX || 0; sy = e.clientY || 0;
      cancel();
      lp = setTimeout(function(){ lp = 0; fired = true; try { o.onMenu(); } catch(err){} }, 520);
    });
    b.addEventListener("pointermove", function(e){
      if (!lp) return;
      const dx = Math.abs((e.clientX || 0) - sx), dy = Math.abs((e.clientY || 0) - sy);
      if (dx > 10 || dy > 10) cancel();
    });
    b.addEventListener("pointerup", cancel);
    b.addEventListener("pointercancel", cancel);
    b.addEventListener("pointerleave", cancel);
    b.addEventListener("click", function(e){
      if (fired){ fired = false; e.preventDefault(); e.stopPropagation(); return; }
      o.onClick(e);
    });
  } else {
    b.addEventListener("click", o.onClick);
  }
  return b;
}
function homeEmpty(title, text, btnText, onClick){
  const box = document.createElement("div");
  box.className = "homeempty";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.4");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.innerHTML = '<path d="M21 12a8 8 0 0 1-8 8H4l2-3.2A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/>';
  const t = document.createElement("b"); t.textContent = title;
  const d = document.createElement("div"); d.textContent = text || "";
  box.appendChild(svg); box.appendChild(t); box.appendChild(d);
  if (btnText){
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn pri";
    btn.textContent = btnText;
    btn.addEventListener("click", onClick || function(){});
    box.appendChild(btn);
  }
  return box;
}

/* Единый список чатов: телефон, облако, помощники, локальная сеть. */
/* иконки типов чатов для списка */
const CHAT_TYPE_META = {
  phone: { label: "На телефоне", icon: '<svg viewBox="0 0 24 24"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18.5h2"/></svg>' },
  cloud: { label: "Облако", icon: '<svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7z"/></svg>' },
  assist: { label: "Помощник", icon: '<svg viewBox="0 0 24 24"><rect x="5" y="7" width="14" height="12" rx="3"/><path d="M9 3v4M15 3v4M9.5 12h.01M14.5 12h.01"/></svg>' },
  lan: { label: "Локальный", icon: '<svg viewBox="0 0 24 24"><path d="M12 20v-5"/><path d="M8 15a5 5 0 0 1 8 0"/><path d="M4.5 11a10 10 0 0 1 15 0"/><circle cx="12" cy="20" r="1"/></svg>' }
};
function allChatItems(){
  const items = [];
  function add(src, c, mode, remote){ if (c) items.push({ src: src, c: c, mode: mode, remote: !!remote }); }
  (C.list || []).forEach(c => {
    if (isOpenCodeChat(c)) add("assist", c, "local");
    else if (c.type === "lan") add("lan", c, "local");
    else add("phone", c, "local");
  });
  (CLOUD.chats || []).forEach(c => add(isOpenCodeChat(c) ? "assist" : "cloud", c, "cloud"));
  (LAN.chats || []).forEach(c => add("lan", c, "lan", true));
  const seen = {};
  return items.filter(x => {
    const k = x.src + ":" + x.c.id;
    if (seen[k]) return false;
    seen[k] = 1;
    return true;
  });
}
function chatFilterLabel(f){
  return f === "cloud" ? "Облако" : f === "assist" ? "Помощники" :
    f === "phone" ? "На телефоне" : f === "lan" ? "Локальный чат" : "Все";
}
function setChatFilter(f){
  CHAT_FILTER = f || "all";
  LS.set("lc.chat.filter", CHAT_FILTER);
  document.querySelectorAll("#chatFilters .chatfilter").forEach(b => {
    const on = b.dataset.filter === CHAT_FILTER;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  renderHomeChats();
  updateHomeHead();
}
async function refreshChatsHome(){
  if (isCloudView() || isCloudHost()) {
    await loadCloudChats();
  } else {
    await loadChats();
    await loadLanChats();
    if (CLOUD.token) await loadCloudChats();
  }
  renderHomeChats();
  updateHomeHead();
}
/* Автоподключение ПК к телефону: адрес из памяти или поиск в сети, затем чаты. */
let phoneEnsureBusy = false;
async function ensurePhoneLink(){
  if (isCloudView() || isCloudHost() || isServerApp() || phoneEnsureBusy) return;
  phoneEnsureBusy = true;
  try {
    let base = String(API || "").replace(/\/+$/, "");
    // страница уже открыта с телефона-сервера — не ищем другой телефон
    if (!base && isLocalPage() && S.info
        && (S.info.host_os === "android" || S.info.role === "phone" || S.info.role === "host")) {
      base = location.origin.replace(/\/+$/, "");
    }
    if (!base) base = String(LS.get("lc.phone.base", "")).replace(/\/+$/, "");
    if (!base) {
      const found = await discoverPhoneBase();
      if (found) {
        base = found.replace(/\/+$/, "");
        API = base;
        LS.set("lc.server", base);
        LS.set("lc.phone.base", base);
      }
    }
    if (!base) return;
    const r = await fetchWithTimeout(base + "/api/info", { headers: headers(), cache: "no-store" }, 4000);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    if (!j || j.cloud || !(j.host_os === "android" || j.role === "phone" || j.role === "host")) {
      throw new Error("это не телефон");
    }
    S.info = j;
    S.connected = true;
    S.fails = 0;
    await loadChats();
    await loadLanChats();
    renderHomeChats();
    updateHomeHead();
    updatePhoneStatus();
  } catch(e) {
    if (!S.offline) setOffline(true);
  } finally {
    phoneEnsureBusy = false;
  }
}
/* «Обновить сеть» по нажатию на логотип/надпись CleanLink: без перезагрузки страницы */
let netRefreshBusy = false;
async function refreshNetworkNow(){
  if (netRefreshBusy) return;
  netRefreshBusy = true;
  const brand = $("#homeBrand");
  if (brand) brand.classList.add("busy");
  toast("Обновляю сеть…", 1400);
  S.offline = false;
  HB.fails = 0;
  HB.redirecting = false;
  prefetchAt.phone = 0;
  prefetchAt.cloud = 0;
  try { setOffline(false); } catch(e){}
  try { await loadInfo(); } catch(e){}
  try { await loadChats(); } catch(e){}
  try { await loadLanChats(); } catch(e){}
  if (CLOUD.token) {
    try { await loadCloudInfo(); } catch(e){}
    try { await loadCloudChats(); } catch(e){}
  }
  try { await loadChatState(); } catch(e){}
  try { await ensurePhoneLink(); } catch(e){}
  try { pollNow(); } catch(e){}
  try { loadNotes(); } catch(e){}
  try { loadGuests(); } catch(e){}
  if (brand) brand.classList.remove("busy");
  netRefreshBusy = false;
  toast(S.offline ? "Телефон не в сети — работаю из кэша" : "Сеть обновлена");
}
/* Вход в локальный чат по сети: пароль проверяется на телефоне-сервере. */
async function joinLanChat(c){
  if (!c) return;
  let password = "";
  if (c.locked) {
    password = await uiPrompt("Пароль чата «" + (c.name || "Локальный чат") + "»", "", "пароль");
    if (password == null) return;
  }
  try {
    const r = await fetchWithTimeout(API + "/api/lan/join", {
      method: "POST",
      headers: headers({ "Content-Type": "application/json; charset=utf-8" }),
      body: JSON.stringify({ id: c.id, password: password })
    }, 5000);
    let j = {};
    try { j = await r.json(); } catch(e){}
    if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
    if (isServerApp() || (S.info && S.info.approved === true)) {
      await loadChats();
      MODE = "local";
      document.body.classList.remove("cloudmode");
      openChat(c.id);
      return;
    }
    if (j.token) {
      const url = API.replace(/\/+$/, "") + "/?token=" + encodeURIComponent(j.token) +
        "&chat=" + encodeURIComponent(c.id);
      location.href = url;
      return;
    }
    throw new Error("нет доступа");
  } catch(e) { toast(e.message || "Не удалось войти в чат"); }
}
/* Из экрана ожидания подтверждения тоже можно войти в открытый локальный чат. */
async function openLanFromApproval(){
  await loadLanChats();
  if (!LAN.chats.length) { toast("В этой сети нет локальных чатов"); return; }
  const opts = LAN.chats.map(c => ({
    id: c.id,
    label: (c.name || "Локальный чат") + (c.locked ? " · пароль" : "")
  }));
  const id = await uiChoice("Локальные чаты в сети", opts);
  if (!id) return;
  const c = LAN.chats.find(x => x.id === id);
  if (c) joinLanChat(c);
}
function renderHomeChats(){
  const box = $("#homeChatList");
  if (!box) return;
  const all = allChatItems();
  const items = all.filter(x => CHAT_FILTER === "all" || x.src === CHAT_FILTER);
  items.sort((a, b) => {
    const pa = chatPinned(a.src, a.c) ? 1 : 0;
    const pb = chatPinned(b.src, b.c) ? 1 : 0;
    if (pa !== pb) return pb - pa; // закреплённые выше
    const x = Math.max(a.c.last || 0, a.c.created || 0);
    const y = Math.max(b.c.last || 0, b.c.created || 0);
    return y - x;
  });
  box.innerHTML = "";
  if (!items.length){
    const cloudSide = isCloudView() || isCloudHost();
    if (cloudSide && (CHAT_FILTER === "phone" || CHAT_FILTER === "lan")) {
      box.appendChild(homeEmpty(
        CHAT_FILTER === "lan" ? "Локальные чаты — в сети" : "Чаты на телефоне",
        "Они доступны, когда открыта страница телефона в этой сети. Нажмите «Подключиться» — откроется телефон.",
        "Подключиться к телефону",
        function(){ connectPhoneInline(); }
      ));
      return;
    }
    if (CHAT_FILTER === "cloud") {
      box.appendChild(homeEmpty("Облачных чатов нет", "Создайте чат в облаке — он будет доступен на всех устройствах.", "Создать облачный", function(){ newChat("cloud"); }));
    } else if (CHAT_FILTER === "assist") {
      box.appendChild(homeEmpty("Помощников нет", "OpenCode и Система появятся, когда облако их отдаст. Создавать помощников нельзя.", "Войти в облако", function(){ openCloudSheet(); }));
    } else if (CHAT_FILTER === "phone") {
      box.appendChild(homeEmpty("На телефоне пусто", "Создайте чат на телефоне — его увидят ваши доверенные устройства.", "Создать на телефоне", function(){ newChat("phone"); }));
    } else if (CHAT_FILTER === "lan") {
      box.appendChild(homeEmpty("Локальных чатов нет", "Создайте чат для всех в этой сети — с паролем или без.", "Создать локальный", function(){ newChat("lan"); }));
    } else {
      box.appendChild(homeEmpty("Пока нет чатов", "Все чаты — телефон, облако, помощники и локальная сеть — будут здесь.", "Создать чат", function(){ newChat(); }));
    }
    return;
  }
  let pinnedGroup = null;
  items.forEach((x) => {
    const c = x.c, src = x.src;
    const meta = CHAT_TYPE_META[src] || CHAT_TYPE_META.phone;
    const countText = c.count ? (c.count + " " + plural(c.count, "сообщение", "сообщения", "сообщений")) : "пусто";
    const sub = (c.lastText ? String(c.lastText) : countText) +
      ((src === "lan" && c.locked) ? " · пароль" : "");
    const on = (x.mode === "local" && MODE === "local" && c.id === C.id) ||
      (x.mode === "cloud" && MODE === "cloud" && c.id === C.id);
    const card = homeCard({
      name: c.name || "Чат",
      sub: sub,
      tag: meta.icon + " " + meta.label,
      time: homeTime(c.last),
      on: on,
      unread: chatUnread(src, c),
      pinned: chatPinned(src, c),
      onMenu: function(){ chatMenu(c, src, !!x.remote); },
      onClick: function(){
        if (src === "lan") { joinLanChat(c); return; }
        if (x.mode === "cloud") { openCloudChat(c.id); return; }
        MODE = "local";
        document.body.classList.remove("cloudmode");
        openChat(c.id);
      }
    });
    if (chatPinned(src, c)) {
      if (!pinnedGroup) {
        pinnedGroup = document.createElement("div");
        pinnedGroup.className = "pinned-group";
        box.appendChild(pinnedGroup);
      }
      pinnedGroup.appendChild(card);
    } else {
      pinnedGroup = null;
      box.appendChild(card);
    }
  });
}

function renderHomeCloud(){
  const box = $("#homeCloudList");
  if (!box) return;
  box.innerHTML = "";
  if (!CLOUD.token){
    box.appendChild(homeEmpty("Облако не подключено", "Войдите, чтобы видеть облачные чаты и помощников на всех устройствах", "Войти в облако", function(){ openCloudSheet(); }));
    return;
  }
  const items = (CLOUD.chats || []).filter(c => !isOpenCodeChat(c));
  items.sort(function(a, b){
    const pa = chatPinned("cloud", a) ? 1 : 0, pb = chatPinned("cloud", b) ? 1 : 0;
    if (pa !== pb) return pb - pa;
    return Math.max(b.last || 0, b.created || 0) - Math.max(a.last || 0, a.created || 0);
  });
  if (!items.length){
    box.appendChild(homeEmpty("Облачных чатов нет", "Нажмите «+», чтобы создать первый", "Новый чат", function(){ newCloudChat(); }));
    return;
  }
  items.forEach((c) => {
    const on = MODE === "cloud" && c.id === C.id;
    box.appendChild(homeCard({
      name: c.name || "Чат",
      sub: (c.lastText ? String(c.lastText) : (c.count ? (c.count + " " + plural(c.count, "сообщение", "сообщения", "сообщений")) : "пусто")) + " · облако",
      time: homeTime(c.last),
      unread: chatUnread("cloud", c),
      pinned: chatPinned("cloud", c),
      on: on,
      onMenu: function(){ chatMenu(c, "cloud"); },
      onClick: function(){ openCloudChat(c.id); }
    }));
  });
}

function renderHomeAssist(){
  const box = $("#homeAssistList");
  if (!box) return;
  box.innerHTML = "";
  const rows = [];
  (OC_CLOUD || []).forEach(c => rows.push({ c: c, mode: "cloud" }));
  (OC_LOCAL || []).forEach(c => rows.push({ c: c, mode: "local" }));
  if (!rows.length){
    const logged = !!CLOUD.token;
    box.appendChild(homeEmpty(
      "Помощники",
      logged ? "OpenCode и Система появятся, когда облако их отдаст" : "Войдите в облако, чтобы открыть OpenCode и Систему",
      logged ? "Обновить" : "Войти в облако",
      logged ? function(){ loadCloudChats(); } : function(){ openCloudSheet(); }
    ));
    return;
  }
  rows.forEach(function(item){
    const c = item.c, mode = item.mode;
    const on = c.id === C.id && ((mode === "cloud") === (MODE === "cloud"));
    box.appendChild(homeCard({
      name: c.name || "Помощник",
      sub: mode === "cloud" ? "облако · помощник" : "локально · помощник",
      time: "",
      unread: chatUnread(mode === "cloud" ? "cloud" : "phone", c),
      pinned: chatPinned(mode === "cloud" ? "cloud" : "phone", c),
      oc: true,
      on: on,
      onClick: function(){
        if (mode === "cloud"){
          MODE = "cloud";
          document.body.classList.add("cloudmode");
          openCloudChat(c.id);
        } else {
          MODE = "local";
          document.body.classList.remove("cloudmode");
          openChat(c.id);
        }
      }
    }));
  });
}

function updateFilterCounts(){
  const counts = { cloud: 0, assist: 0, phone: 0, lan: 0 };
  allChatItems().forEach(function(x){
    const n = chatUnread(x.src, x.c);
    if (n > 0 && counts[x.src] != null) counts[x.src] += n;
  });
  document.querySelectorAll("#chatFilters .fcount").forEach(function(el){
    const n = counts[el.getAttribute("data-fc")] || 0;
    el.textContent = n > 99 ? "99+" : String(n);
    el.hidden = n <= 0;
  });
}
function renderHomeLists(){
  renderHomeChats();
  renderHomeCloud();
  renderHomeAssist();
  updateFilterCounts();
  updateHomeHead();
}

const ICON_PLUS = '<path d="M12 5v14M5 12h14"/>';
const ICON_SYNC = '<path d="M4 9a8 8 0 0 1 13.5-3.5L20 8"/><path d="M20 15A8 8 0 0 1 6.5 19L4 16"/><path d="M20 4v4h-4M4 20v-4h4"/>';
const ICON_EXT = '<path d="M14 4h6v6"/><path d="M20 4l-8 8"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>';
const ICON_DOTS = '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>';

function homeHeadBtn(id, label, title, svg, onClick, primary){
  const b = document.createElement("button");
  b.type = "button";
  b.className = "ibtn" + (primary ? " primary" : "");
  b.id = id;
  b.title = title || label;
  b.setAttribute("aria-label", label);
  b.innerHTML = '<svg viewBox="0 0 24 24">' + svg + "</svg>";
  b.addEventListener("click", onClick);
  return b;
}

function updateHomeHead(){
  const titleEl = $("#homeTitle"), subEl = $("#homeSub"), acts = $("#homeActs");
  if (!titleEl || !acts) return;
  const tab = VIEW === "chat" ? CHAT_ORIGIN : VIEW;
  document.body.setAttribute("data-home-tab", tab);
  const titles = { news: "Новости", notes: "Заметки", chats: "Чаты", cloud: "Облако", assist: "Помощники" };
  const items = allChatItems();
  const visible = items.filter(x => CHAT_FILTER === "all" || x.src === CHAT_FILTER);
  const cloudName = CLOUD.account ? (CLOUD.account.name || ("@" + CLOUD.account.login)) : "облако";
  const subs = {
    news: "MBNP",
    notes: N.meta.length ? ("на устройстве: " + N.meta.length) : "пока пусто",
    chats: (items.length ? (items.length + " " + plural(items.length, "чат", "чата", "чатов")) : "пока нет чатов"),
    cloud: CLOUD.token ? (cloudName + " · подключено") : "не выполнен вход",
    assist: "OpenCode и Система"
  };
  titleEl.textContent = titles[tab] || "Чаты";
  if (subEl) subEl.textContent = subs[tab] || "";
  acts.innerHTML = "";
  if (tab === "chats"){
    acts.appendChild(homeHeadBtn("hNewChat", "Новый чат", "Новый чат", ICON_PLUS, function(){ newChat(); }, true));
    acts.appendChild(homeHeadBtn("hChatSettings", "Настройки", "Настройки", ICON_DOTS, function(){ openSettings(); }));
  } else if (tab === "cloud"){
    acts.appendChild(homeHeadBtn("hNewCloud", "Новый облачный чат", "Новый облачный чат", ICON_PLUS, function(){ newCloudChat(); }, true));
    if (CLOUD.token){
      acts.appendChild(homeHeadBtn("hCloudMenu", "Меню облака", "Меню облака", ICON_DOTS, function(ev){ openCloudMenu(ev.currentTarget); }));
    }
  } else if (tab === "assist"){
    acts.appendChild(homeHeadBtn("hAssistSettings", "Настройки", "Настройки", ICON_DOTS, function(){ openSettings(); }));
  } else if (tab === "notes"){
    acts.appendChild(homeHeadBtn("hNotesSync", "Синхронизация", "Синхронизация", ICON_SYNC, function(){ openSync(); }));
    acts.appendChild(homeHeadBtn("hNewNote", "Новая заметка", "Новая заметка", ICON_PLUS, function(){ newNote(); }, true));
  } else if (tab === "news"){
    acts.appendChild(homeHeadBtn("hNewsExt", "Открыть в браузере", "Открыть в браузере", ICON_EXT, function(){ goUrl(NEWS_URL); }));
  }
  positionPhoneStatus();
}

function openNews(){
  setView("news");
}

async function loadChats(){
  try {
    if (isCloudView() || isCloudHost()) {
      await loadCloudChats();
      renderHomeCloud();
      updateHomeHead();
      return;
    }
    const r = await localApi("/api/chats");
    C.list = r.chats || [];
    saveChatsCache();
    prefetchHistories("phone");
    ensureUnreadBaseline("phone");
    renderChats();
    renderHomeLists();
    updateHeader();
  } catch(e) { /* нет связи — оставляем прежний список */ }
}
/* Локальные чаты, открытые для всех в этой сети. Без подтверждения устройства. */
async function loadLanChats(){
  if (isCloudView() || isCloudHost() || !API) { LAN.chats = []; return; }
  if (LAN.loading) return;
  LAN.loading = true;
  try {
    const r = await fetchWithTimeout(API + "/api/lan/chats", { cache: "no-store" }, 4000);
    if (!r.ok) throw new Error("lan " + r.status);
    const j = await r.json();
    LAN.chats = Array.isArray(j.chats) ? j.chats : [];
    LAN.lastOk = Date.now();
    saveChatsCache();
  } catch(e) {
    if (!LAN.lastOk) LAN.chats = [];
  } finally {
    LAN.loading = false;
  }
}

/* ---------- OpenCode/Система: отдельный блок в шторке ---------- */
let OC_LOCAL = [];
let OC_CLOUD = [];
function isOpenCodeChat(c){
  return !!c && (c.kind === "opencode" || c.kind === "system"
    || c.name === "OpenCode" || c.name === "Система");
}
function ocDrawerRow(c, mode){
  const row = document.createElement("div");
  row.className = "chatrow ocrow" + (MODE === mode && c.id === C.id ? " on" : "");
  const cn = document.createElement("div");
  cn.className = "cn";
  const ct = document.createElement("div");
  ct.className = "ct";
  ct.textContent = c.name || "Помощник";
  const cs = document.createElement("div");
  cs.className = "cs";
  cs.textContent = (c.count ? (c.count + " сообщ.") : "чат с помощником") + (mode === "cloud" ? " · облако" : "");
  cn.appendChild(ct); cn.appendChild(cs);
  row.appendChild(cn);
  row.addEventListener("click", () => {
    if (mode === "cloud") {
      MODE = "cloud";
      document.body.classList.add("cloudmode");
      openCloudChat(c.id);
    } else {
      MODE = "local";
      document.body.classList.remove("cloudmode");
      openChat(c.id);
    }
    closeDrawer();
  });
  return row;
}
function renderOpenCodeRows(){
  const box = $("#dOpenCode"), wrap = $("#dOpenCodeBox");
  if (!box || !wrap) return;
  box.innerHTML = "";
  (OC_CLOUD || []).forEach(c => box.appendChild(ocDrawerRow(c, "cloud")));
  (OC_LOCAL || []).forEach(c => box.appendChild(ocDrawerRow(c, "local")));
  if (!box.children.length && !CLOUD.token) {
    const row = document.createElement("div");
    row.className = "chatrow ocrow";
    const cn = document.createElement("div");
    cn.className = "cn";
    const ct = document.createElement("div");
    ct.className = "ct";
    ct.textContent = "Помощник";
    const cs = document.createElement("div");
    cs.className = "cs";
    cs.textContent = "Войти в облако, чтобы открыть OpenCode и Систему";
    cn.appendChild(ct); cn.appendChild(cs);
    row.appendChild(cn);
    row.addEventListener("click", openCloudSheet);
    box.appendChild(row);
  }
  wrap.hidden = !box.children.length;
  renderHomeAssist();
}
function renderOpenCodeBlock(list, mode){
  const rows = (list || []).filter(isOpenCodeChat);
  if (mode === "cloud") OC_CLOUD = rows;
  else OC_LOCAL = rows;
  renderOpenCodeRows();
}

function renderChats(){
  const box = $("#dChats");
  if (!box) return;
  box.innerHTML = "";
  (C.list || []).filter(c => !isOpenCodeChat(c)).forEach(c => {
    const row = document.createElement("div");
    row.className = "chatrow" + (MODE === "local" && c.id === C.id ? " on" : "");
    const cn = document.createElement("div");
    cn.className = "cn";
    const ct = document.createElement("div");
    ct.className = "ct";
    ct.textContent = c.name || "Чат";
    const cs = document.createElement("div");
    cs.className = "cs";
    cs.textContent = c.count ? (c.count + " сообщ.") : "пусто";
    cn.appendChild(ct);
    cn.appendChild(cs);
    const more = document.createElement("button");
    more.className = "cm";
    more.textContent = "⋯";
    more.title = "Переименовать или удалить";
    more.addEventListener("click", (ev) => { ev.stopPropagation(); MODE = "local"; document.body.classList.remove("cloudmode"); chatMenu(c); });
    row.appendChild(cn);
    row.appendChild(more);
    row.addEventListener("click", () => { MODE = "local"; document.body.classList.remove("cloudmode"); openChat(c.id); closeDrawer(); });
    box.appendChild(row);
  });
  renderOpenCodeBlock(C.list, "local");
  $("#dNotesCount").textContent = N.meta.length ? String(N.meta.length) : "";
  $("#dFoot").textContent = (S.info && S.info.cloud && S.info.account)
    ? (S.info.account.name + " · @" + S.info.account.login + " · " + C.list.length + " чат(ов)")
    : (C.list.length + " чат(ов) · заметок " + N.meta.length);
  renderHomeChats();
  renderHomeAssist();
  updateHomeHead();
}

async function openChat(id){
  if (!id) return;
  CHAT_SWITCH++;
  cancelReply();
  if (SEL.on) selExit();
  C.id = id;
  nativeSetCurrentChat(id);
  if (MODE === "cloud") { CLOUD.lastChat = id; LS.set("lc.cloud.chat", id); }
  else { LS.set("lc.chat", id); }
  // при открытии чата сразу снимаем его непрочитанные
  zeroUnreadByKey(chatKeyOf(MODE === "cloud" ? "cloud" : srcOfChat((C.list || []).find(function(x){ return x && x.id === id; }), "phone"), id));
  C.name = chatName(id) || "Чат";
  S.last = 0; S.epoch = 0; S.seen.clear(); S.lastDay = ""; S.lastAuthor = ""; S.msgs = [];
  feed.querySelectorAll(".msg,.day").forEach(n => n.remove());
  showEmpty(true);
  const draftText = draftGet();
  if (ta) { ta.value = draftText || ""; try { autosize(); updateSend(); } catch(e){} }
  restoreHist();
  setView("chat");
  scrollBottom(true);
  stickToBottom(2000);
  updateComposerSpace();
  setTimeout(loadFullHistory, 0);
  pollNow();
  loadGuests();
  renderChats();
  if (!(S.info && S.info.cloud)) renderCloudChats();
  loadChatState();
  markCurrentRead();
  if (!BOOT.done) { BOOT.firstChat = true; bootMaybeDone(); }
}

const NC_ICONS = {
  phone: '<svg viewBox="0 0 24 24"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18.5h2"/></svg>',
  lan: '<svg viewBox="0 0 24 24"><path d="M5 12a10 10 0 0 1 14 0"/><path d="M8 15a6 6 0 0 1 8 0"/><circle cx="12" cy="18" r="1"/></svg>',
  cloud: '<svg viewBox="0 0 24 24"><path d="M7 18a5 5 0 1 1 1-9 6 6 0 0 1 11 2 4 4 0 0 1-1 7z"/></svg>'
};
let NC_PICK = null;
function closeNewChatSheet(){
  const sheet = $("#newChatSheet");
  if (sheet) sheet.hidden = true;
  NC_PICK = null;
}
function openNewChatSheet(options, onPick){
  const list = $("#newChatList");
  const sheet = $("#newChatSheet");
  if (!list || !sheet) return;
  NC_PICK = onPick || null;
  list.innerHTML = "";
  (options || []).forEach(function(o){
    const b = document.createElement("button");
    b.type = "button";
    b.className = "newchat-card";
    b.innerHTML = '<div class="ncc-icon">' + (o.icon || "") + '</div>' +
      '<div class="ncc-main"><b>' + esc(o.label || "") + '</b><span>' + esc(o.sub || "") + '</span></div>' +
      '<div class="setarrow">›</div>';
    b.addEventListener("click", function(){
      const pick = NC_PICK;
      closeNewChatSheet();
      try { if (pick) pick(o.id); } catch(e){}
    });
    list.appendChild(b);
  });
  sheet.hidden = false;
}
async function newChat(preset){
  const localOk = !!(API || isServerApp() || NATIVE);
  if (!localOk) {
    openNewChatSheet([
      { id: "cloud", label: "Облако", sub: "Чат в облаке CleanLink", icon: NC_ICONS.cloud }
    ], function(){ newCloudChat(); });
    return;
  }
  let type = preset;
  if (!type) {
    openNewChatSheet([
      { id: "phone", label: "На телефоне", sub: "Личный чат на этом телефоне", icon: NC_ICONS.phone },
      { id: "lan", label: "Локальный (LAN)", sub: "Чат для этой сети", icon: NC_ICONS.lan },
      { id: "cloud", label: "Облако", sub: "Облачный чат CleanLink", icon: NC_ICONS.cloud }
    ], function(t){ newChat(t); });
    return;
  }
  if (type === "cloud") { newCloudChat(); return; }
  const isLan = type === "lan";
  const name = await uiPrompt(isLan ? "Новый локальный чат" : "Новый чат на телефоне", "", "например: Работа");
  if (name == null) return;
  const password = await uiPrompt("Пароль (необязательно)", "", "оставьте пустым — без пароля");
  if (password == null) return;
  MODE = "local";
  document.body.classList.remove("cloudmode");
  try {
    const c = await localApi("/api/chats", {
      method: "POST",
      headers: headers({ "Content-Type": "application/json; charset=utf-8" }),
      body: JSON.stringify({
        name: (name || "").trim() || (isLan ? "Локальный чат" : "Новый чат"),
        type: isLan ? "lan" : "local",
        password: (password || "").trim()
      })
    });
    await loadChats();
    if (isLan) await loadLanChats();
    setChatFilter(isLan ? "lan" : "phone");
    renderHomeChats();
    await openChat(c.id);
    closeDrawer();
    toast(isLan ? "Локальный чат создан" : "Чат создан");
  } catch(e) { toast(e.message || "Не получилось"); }
}

async function chatMenu(c, src, remote){
  if (!c) return;
  src = src || (MODE === "cloud" ? "cloud" : srcOfChat(c, "phone"));
  const cloud = src === "cloud";
  const call = cloud ? cloudApi : api;
  const writeHeaders = cloud
    ? Object.assign({ "Content-Type": "application/json; charset=utf-8" }, cloudHeaders())
    : jsonHeaders();
  const pinned = chatPinned(src, c);
  const opts = [{ id: "pin", label: pinned ? "Открепить" : "Закрепить" }];
  if (!remote) {
    opts.push({ id: "rename", label: "Переименовать" });
    opts.push({ id: "delete", label: "Удалить чат", danger: true });
  }
  const act = await uiChoice(c.name || "Чат", opts);
  if (act === "pin") {
    await toggleChatPin(src, c, c.name || "Чат");
  } else if (act === "rename") {
    const name = await uiPrompt("Название чата", c.name);
    if (name == null || !name.trim()) return;
    try {
      await call("/api/chats/" + encodeURIComponent(c.id), {
        method: "PUT",
        headers: writeHeaders,
        body: JSON.stringify({ name: name.trim() })
      });
      if (cloud) { await loadCloudChats(); } else { await loadChats(); }
      if (C.id === c.id) { C.name = name.trim(); updateHeader(); }
      toast("Переименовано");
    } catch(e) { toast(e.message || "Не получилось"); }
  } else if (act === "delete") {
    if (!await uiConfirm("Удалить чат «" + (c.name || "Чат") + "» со всей перепиской?", "Удалить")) return;
    try {
      await call("/api/chats/" + encodeURIComponent(c.id), { method: "DELETE" });
      if (cloud) {
        CLOUD.chats = CLOUD.chats.filter(x => x.id !== c.id);
        if (C.id === c.id) { await openCloudChat(CLOUD.chats.length ? CLOUD.chats[0].id : ""); }
        else renderCloudChats();
      } else {
        C.list = C.list.filter(x => x.id !== c.id);
        if (C.id === c.id) { await openChat(C.list.length ? C.list[0].id : "main"); }
        else renderChats();
      }
      toast("Чат удалён");
    } catch(e) { toast(e.message || "Не получилось"); }
  }
}

/* ============================ облако ============================ */
function openCloudSheet(){
  $("#cloudSheet").hidden = false;
  $("#cloudErr").textContent = "";
  $("#cloudUrl").value = CLOUD.base;
  $("#cloudLogin").value = LS.get("lc.cloud.login", "");
  ensureCloudPass();
  $("#cloudRemember").checked = LS.get("lc.remember.cloud", "1") !== "0";
  $("#cloudStay").checked = stayOn();
  setTimeout(() => { try { $("#cloudLogin").focus(); } catch(e){} }, 60);
}
function closeCloudSheet(){
  $("#cloudSheet").hidden = true;
  clearCloudPass();
}
function cloudNeedLogin(){
  if (S.info && S.info.cloud) return;
  S.running = false;
  CLOUD.token = ""; CLOUD.account = null; CLOUD.info = null; CLOUD.chats = [];
  LS.del("lc.cloud.token");
  SS.del("lc.cloud.token");
  LS.del("lc.cloud.account");
  LS.del("lc.cloud.chats");
  shareCloudMarker(false);
  nativeClearCloudSession();
  $("#devicesSheet").hidden = true;
  renderCloudChats();
  openCloudSheet();
  toast("Войдите в облако заново");
}
async function cloudLoginSubmit(){
  const base = ($("#cloudUrl").value || "").trim().replace(/\/+$/, "");
  const login = ($("#cloudLogin").value || "").trim();
  const passEl = $("#cloudPass");
  const pass = passEl ? (passEl.value || "") : "";
  if (!base || !login || !pass) { $("#cloudErr").textContent = "Заполните адрес, логин и пароль"; return; }
  $("#cloudErr").textContent = "";
  try {
    const r = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login, password: pass })
    });
    let j = {};
    try { j = await r.json(); } catch(e){}
    if (!r.ok) { $("#cloudErr").textContent = j.error || "Не удалось войти"; return; }
    CLOUD.base = base;
    CLOUD.token = j.token || "";
    CLOUD.account = j.account || null;
    LS.set("lc.cloud.url", CLOUD.base);
    saveCloudToken(CLOUD.token, !!($("#cloudRemember") && $("#cloudRemember").checked));
    LS.set("lc.cloud.account", JSON.stringify(CLOUD.account || null));
    LS.set("lc.cloud.login", login);
    nativeSetCloudSession(CLOUD.token, CLOUD.account);
    if ($("#cloudStay") && $("#cloudStay").checked) {
      try { await enrollCloudDevice(CLOUD.token, "cloud"); } catch(e){}
    }
    updateDevicesBtn();
    closeCloudSheet();
    await loadCloudInfo();
    await loadCloudChats();
    S.running = true;
    toast("Облако подключено");
    if (CLOUD.lastChat && CLOUD.chats.some(c => c.id === CLOUD.lastChat)) await openCloudChat(CLOUD.lastChat);
  } catch(e) {
    $("#cloudErr").textContent = "Нет связи с облаком";
  }
}
async function loadCloudInfo(){
  try {
    CLOUD.info = await cloudApi("/api/info");
    if (CLOUD.info.account) {
      CLOUD.account = CLOUD.info.account;
      LS.set("lc.cloud.account", JSON.stringify(CLOUD.account));
    }
    nativeSetCloudSession(CLOUD.token, CLOUD.account);
    updateDevicesBtn();
  } catch(e){}
}
async function loadCloudChats(){
  if (!CLOUD.token && !isCloudHost()) { renderCloudChats(); return; }
  try {
    const r = await cloudApi("/api/chats");
    CLOUD.chats = r.chats || [];
    LS.set("lc.cloud.chats", JSON.stringify(CLOUD.chats.slice(0, 100)));
    saveChatsCache();
    prefetchHistories("cloud");
    ensureUnreadBaseline("cloud");
  } catch(e) { /* оставляем кэш */ }
  renderCloudChats();
}
function renderCloudChats(){
  if (S.info && S.info.cloud) { renderHomeCloud(); updateHomeHead(); return; }
  const box = $("#dCloudChats");
  if (!box) return;
  const logged = !!CLOUD.token;
  $("#dCloudLogin").textContent = logged ? "+ Новый" : "Войти";
  $("#dCloudLogin").onclick = logged ? newCloudChat : openCloudSheet;
  $("#dCloudName").textContent = logged
    ? (CLOUD.account ? (CLOUD.account.name + " · @" + CLOUD.account.login) : "облако")
    : "вход по логину";
  const cloudMenuBtn = $("#dCloudMenu");
  if (cloudMenuBtn) cloudMenuBtn.hidden = !logged;
  if (!logged) closeCloudMenu();
  updateDevicesBtn();
  box.innerHTML = "";
  renderOpenCodeBlock(logged ? (CLOUD.chats || []) : [], "cloud");
  if (!logged) {
    box.innerHTML = '<div class="hint" style="padding:2px 4px 8px">Облачный чат работает без телефона и ПК.</div>';
    renderHomeCloud(); updateHomeHead();
    return;
  }
  const regular = (CLOUD.chats || []).filter(c => !isOpenCodeChat(c));
  if (!regular.length) {
    box.innerHTML = '<div class="hint" style="padding:2px 4px 8px">Чатов пока нет — нажмите «+ Новый».</div>';
    renderHomeCloud(); updateHomeHead();
    return;
  }
  regular.forEach(c => {
    const row = document.createElement("div");
    row.className = "chatrow" + (MODE === "cloud" && c.id === C.id ? " on" : "");
    const cn = document.createElement("div");
    cn.className = "cn";
    const ct = document.createElement("div");
    ct.className = "ct";
    ct.textContent = c.name || "Чат";
    const cs = document.createElement("div");
    cs.className = "cs";
    cs.textContent = (c.count ? (c.count + " сообщ.") : "пусто") + " · облако";
    cn.appendChild(ct); cn.appendChild(cs);
    const more = document.createElement("button");
    more.className = "cm";
    more.textContent = "⋯";
    more.title = "Переименовать или удалить";
    more.addEventListener("click", (ev) => { ev.stopPropagation(); MODE = "cloud"; document.body.classList.add("cloudmode"); chatMenu(c); });
    row.appendChild(cn); row.appendChild(more);
    row.addEventListener("click", () => { openCloudChat(c.id); closeDrawer(); });
    box.appendChild(row);
  });
  renderHomeCloud();
  updateHomeHead();
}
async function openCloudChat(id){
  if (!id) {
    MODE = "local";
    nativeSetCurrentChat("");
    document.body.classList.remove("cloudmode");
    updateHeader();
    return;
  }
  MODE = "cloud";
  document.body.classList.add("cloudmode");
  await openChat(id);
}
async function newCloudChat(){
  if (!CLOUD.token) { openCloudSheet(); return; }
  const name = await uiPrompt("Новый облачный чат", "", "например: Работа");
  if (name == null) return;
  try {
    const c = await cloudApi("/api/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ name: (name || "").trim() || "Новый чат" })
    });
    await loadCloudChats();
    await openCloudChat(c.id);
    closeDrawer();
    toast("Облачный чат создан");
  } catch(e) { toast(e.message || "Не получилось"); }
}
function closeCloudMenu(){
  const m = $("#cloudMenu");
  if (m) m.hidden = true;
}
function openCloudMenu(anchor){
  const btn = anchor || $("#dCloudMenu");
  const menu = $("#cloudMenu");
  if (!btn || !menu) return;
  if (!CLOUD.token) { menu.hidden = true; return; }
  menu.hidden = false;
  const r = btn.getBoundingClientRect();
  const w = menu.offsetWidth || 212;
  const h = menu.offsetHeight || 92;
  let left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
  menu.style.left = left + "px";
  menu.style.top = top + "px";
}
function openCloudInfo(){
  const logged = !!CLOUD.token;
  const acc = CLOUD.account || {};
  const put = (sel, v) => { const el = $(sel); if (el) el.textContent = v || "—"; };
  put("#cinfoServer", CLOUD.base);
  put("#cinfoLogin", acc.login ? "@" + acc.login : "");
  put("#cinfoName", acc.name);
  put("#cinfoRole", acc.role);
  put("#cinfoId", acc.id);
  put("#cinfoStatus", logged ? "подключено" : "не подключено");
  const hint = $("#cinfoHint");
  if (hint) hint.hidden = logged;
  const loginBtn = $("#cloudInfoLogin");
  if (loginBtn) loginBtn.hidden = logged;
  const outBtn = $("#cloudInfoLogout");
  if (outBtn) outBtn.hidden = !logged;
  const devBtn = $("#cloudInfoDevices");
  if (devBtn) devBtn.hidden = !isServerApp();
  closeCloudMenu();
  const prof = $("#profileScreen");
  if (prof) prof.hidden = true;
  $("#settingsScreen").hidden = false;
  document.body.classList.add("settings-open");
  hideSettingsPanels("#cloudInfo");
  const page = $("#cloudInfo");
  if (page) page.hidden = false;
  updateSettingsVisibility();
  syncTabBar();
}
function closeCloudInfo(){
  const page = $("#cloudInfo");
  if (page) page.hidden = true;
}
function cloudLogout(){
  CLOUD.token = ""; CLOUD.account = null; CLOUD.info = null; CLOUD.chats = [];
  LS.del("lc.cloud.token");
  SS.del("lc.cloud.token");
  LS.del("lc.cloud.account");
  LS.del("lc.cloud.chats");
  shareCloudMarker(false);
  setCloudDevice(null);
  nativeClearCloudSession();
  closeCloudMenu();
  closeCloudInfo();
  $("#devicesSheet").hidden = true;
  MODE = "local";
  document.body.classList.remove("cloudmode");
  renderCloudChats();
  renderHomeLists();
  loadChats();
  toast("Вы вышли из облака");
}
$("#cloudDoLogin").addEventListener("click", cloudLoginSubmit);
$("#cloudPass") && $("#cloudPass").addEventListener("keydown", (e) => { if (e.key === "Enter") cloudLoginSubmit(); });
$("#dCloudMenu").addEventListener("click", (e) => {
  e.stopPropagation();
  const m = $("#cloudMenu");
  if (m && !m.hidden) { closeCloudMenu(); return; }
  openCloudMenu();
});
$("#cloudInfoBtn").addEventListener("click", () => { closeCloudMenu(); closeDrawer(); openCloudInfo(); });
$("#cloudLogoutBtn").addEventListener("click", () => { closeCloudMenu(); closeDrawer(); cloudLogout(); });
$("#cloudInfoBack").addEventListener("click", closeCloudInfo);
$("#cloudInfoLogin").addEventListener("click", () => { closeCloudInfo(); openCloudSheet(); });
$("#cloudInfoDevices").addEventListener("click", () => { closeCloudInfo(); openSettingsDevices(); });
$("#cloudInfoLogout").addEventListener("click", () => { cloudLogout(); closeCloudInfo(); });
document.addEventListener("click", (e) => {
  const menu = $("#cloudMenu");
  if (!menu || menu.hidden) return;
  if (menu.contains(e.target)) return;
  if (e.target.closest && e.target.closest("#dCloudMenu, #hCloudMenu")) return;
  closeCloudMenu();
});
window.addEventListener("resize", closeCloudMenu);

/* ======================= устройства в облаке ======================= */
function isServerApp(){
  if (TV || !NATIVE) return false;
  try { if (Native.isServerRole && Native.isServerRole()) return true; } catch(e) {}
  if (LOCAL_SRV) return true; // нативное приложение на телефоне держит локальный сервер
  let h = "";
  try { h = new URL(API || location.origin).hostname.toLowerCase(); } catch(e) { h = String(location.hostname || "").toLowerCase(); }
  if (h === "127.0.0.1" || h === "localhost" || h === "::1" || /^127\./.test(h)) return true;
  try {
    const local = String((Native.localServerUrl && Native.localServerUrl()) || "").replace(/\/+$/, "");
    if (local && String(API || "").replace(/\/+$/, "") === local) return true;
  } catch(e) {}
  try {
    const dn = Native.deviceName ? String(Native.deviceName() || "") : "";
    if (S.info && dn && String(S.info.name || "") === dn) return true;
  } catch(e) {}
  return !!(S.info && S.info.role === "phone");
}
/* индикатор клиентов: на телефоне-сервере показываем клиентов даже в облачном
   режиме того же приложения (сервер продолжает работать) */
function isServerIndicator(){
  return isServerApp();
}
function updateSettingsVisibility(){
  const el = $("#setDevices");
  if (el) el.hidden = !isServerApp();
  const apps = $("#setApps");
  if (apps) apps.hidden = isServerApp();
  const linkOriginals = $("#rowLinkOriginals");
  if (linkOriginals) linkOriginals.hidden = !isServerApp();
  const back = $("#dSettings");
  if (back) back.hidden = false;

  // аккаунт: строки, перенесённые из старой шторки
  const cloudInfo = S.info && S.info.cloud;
  const acc = (cloudInfo && S.info.account) || CLOUD.account || null;
  const logged = !!acc || !!CLOUD.token;
  const group = $("#setAccountGroup");
  if (group) group.hidden = !logged && !(S.info && S.info.account);
  const accRow = $("#setAccount");
  if (accRow){
    accRow.hidden = !logged;
    const sub = $("#setAccountSub");
    if (sub) sub.textContent = acc ? ((acc.name || "") + (acc.login ? " · @" + acc.login : "")).trim() || "Облачный аккаунт" : "Облачный аккаунт и устройства";
  }
  const invite = $("#setInvite");
  if (invite) invite.hidden = !(acc && acc.role === "admin");
  const pass = $("#setPass");
  if (pass) pass.hidden = !logged;
  const out = $("#setLogout");
  if (out) out.hidden = !logged;
  const adminGroup = $("#setAdminGroup");
  if (adminGroup) adminGroup.hidden = !(acc && acc.role === "admin");
  const updRow = $("#setUpdates");
  if (updRow) updRow.hidden = !NATIVE;
  const editAll = $("#setEditAll");
  if (editAll) editAll.checked = editAllowed();

  updateLocalItem();
  if (!isServerApp()) {
    $("#devicesSheet").hidden = true;
    $("#devicesSheet").classList.remove("set-full");
    $("#deviceDetail").hidden = true;
    curDeviceView = null;
  }
  try {
    const about = $("#about");
    if (about) {
      const ping = (typeof PHONE !== "undefined" && PHONE.ping != null) ? (PHONE.ping + " мс") : "—";
      const ago = (typeof SYNC !== "undefined" && SYNC.at)
        ? (Math.max(0, Math.round((Date.now() - SYNC.at) / 1000)) + " с назад") : "—";
      const q = (typeof outboxList === "function") ? outboxList().length : 0;
      about.textContent = "CleanLink · пинг " + ping + " · синхронизация " + ago + (q ? " · в очереди " + q : "");
    }
  } catch(e){}
  try { refreshBatteryRow(); } catch(e){}
  try { refreshNotifyRow(); } catch(e){}
}
function updateDevicesBtn(){
  updateSettingsVisibility();
}
function devicesRequest(path, opts){
  // в облачном приложении основная сессия — AUTH_TOKEN (localApi), иначе — CLOUD.token
  return isCloudApp() ? localApi(path, opts) : cloudApi(path, opts);
}
function fmtDevDate(v){
  if (!v) return "—";
  try {
    let d;
    if (typeof v === "number") d = new Date(v < 1e12 ? v * 1000 : v);
    else d = new Date(v);
    if (isNaN(d.getTime())) return String(v);
    return d.toLocaleString("ru-RU");
  } catch(e){ return String(v); }
}
function openDevicesSheet(){
  openSettingsDevices();
}
function renderDevicesNoCloud(){
  const box = $("#devList");
  if (!box) return;
  box.innerHTML = "";
  const hint = document.createElement("div");
  hint.className = "hint";
  hint.style.cssText = "padding:6px 0 12px";
  hint.textContent = "Войдите в облако, чтобы видеть устройства";
  box.appendChild(hint);
  const b = document.createElement("button");
  b.className = "btn pri";
  b.textContent = "Войти в облако";
  b.style.cssText = "width:100%;margin-bottom:10px";
  b.addEventListener("click", () => openCloudSheet());
  box.appendChild(b);
}
function renderDevices(list){
  const box = $("#devList");
  if (!box) return;
  box.innerHTML = "";
  const cur = getCloudDevice();
  if (!list.length) {
    box.innerHTML = '<div class="hint" style="padding:4px 0 8px">Доверенных устройств пока нет.</div>';
    return;
  }
  list.forEach(d => {
    const isCur = !!d.current || !!(cur && d.id === cur.id);
    const row = document.createElement("div");
    row.className = "devrow";
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    const main = document.createElement("div");
    main.className = "devmain";
    const nm = document.createElement("div");
    nm.className = "devname";
    const title = document.createElement("span");
    title.textContent = d.name || "Устройство";
    nm.appendChild(title);
    if (isCur) {
      const b = document.createElement("span");
      b.className = "devcur";
      b.textContent = "это устройство";
      nm.appendChild(b);
    }
    const meta = document.createElement("div");
    meta.className = "devmeta";
    meta.textContent = [d.info || "", d.last ? ("вход: " + fmtDevDate(d.last)) : ""]
      .filter(Boolean).join(" · ") || "—";
    main.appendChild(nm);
    main.appendChild(meta);
    const arrow = document.createElement("div");
    arrow.className = "devarrow";
    arrow.textContent = "›";
    row.appendChild(main);
    row.appendChild(arrow);
    const open = () => openDeviceDetail(d, isCur);
    row.addEventListener("click", open);
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
    });
    box.appendChild(row);
  });
}
async function loadDevices(){
  if (!isServerApp()) return;
  const box = $("#devList");
  const err = $("#devErr");
  if (!box) return;
  if (err) err.textContent = "";
  if (!CLOUD.token && !isCloudApp()) { renderDevicesNoCloud(); return; }
  box.innerHTML = '<div class="hint" style="padding:4px 0 8px">Загружаю…</div>';
  let j;
  try {
    j = await devicesRequest("/api/devices");
  } catch(e) {
    const msg = e && e.message ? e.message : "Не удалось загрузить устройства";
    if (/нужен вход/i.test(msg)) {
      // 401: сессия истекла — requestJson уже показал вход
      $("#devicesSheet").hidden = true;
      $("#devicesSheet").classList.remove("set-full");
      box.innerHTML = "";
      return;
    }
    box.innerHTML = "";
    if (err) err.textContent = msg;
    return;
  }
  renderDevices((j && j.devices) || []);
}
function clearCloudSessionLocal(){
  CLOUD.token = ""; CLOUD.account = null; CLOUD.info = null; CLOUD.chats = [];
  AUTH_TOKEN = "";
  LS.del("lc.cloud.token"); SS.del("lc.cloud.token");
  LS.del("lc.auth.token"); SS.del("lc.auth.token");
  LS.del("lc.cloud.account"); LS.del("lc.cloud.chats");
  shareCloudMarker(false);
  nativeClearCloudSession();
  if (isCloudApp()) S.running = false;
  MODE = "local";
  document.body.classList.remove("cloudmode");
  renderCloudChats();
}
async function revokeDevice(id, isCurrent){
  if (!id) return;
  if (!await uiConfirm("Отключить это устройство? Оно больше не сможет входить в облако без пароля.", "Отключить")) return;
  try {
    await devicesRequest("/api/devices/" + encodeURIComponent(id), { method: "DELETE" });
  } catch(e) {
    const msg = e && e.message ? e.message : "Не удалось";
    if (/нужен вход/i.test(msg)) {
      $("#devicesSheet").hidden = true;
      $("#devicesSheet").classList.remove("set-full");
      closeDeviceDetail();
      return;
    }
    if (!$("#deviceDetail").hidden) toast(msg);
    const err = $("#devErr");
    if (err) err.textContent = msg;
    return;
  }
  const cur = getCloudDevice();
  if (isCurrent || (cur && cur.id === id)) {
    setCloudDevice(null);
    clearCloudSessionLocal();
    closeDeviceDetail();
    $("#devicesSheet").hidden = true;
    $("#devicesSheet").classList.remove("set-full");
    closeSettings();
    toast("Устройство отключено");
    if (isCloudApp()) showAuth("login");
    else openCloudSheet();
  } else {
    toast("Устройство отключено");
    closeDeviceDetail();
    await loadDevices();
  }
}
async function revokeAll(){
  if (!CLOUD.token && !AUTH_TOKEN) { openCloudSheet(); return; }
  if (!await uiConfirm("Отключить все устройства, кроме этого?", "Отключить")) return;
  const keep = (getCloudDevice() || {}).id || "";
  try {
    await devicesRequest("/api/devices?keep=" + encodeURIComponent(keep), { method: "DELETE" });
  } catch(e) {
    const msg = e && e.message ? e.message : "Не удалось";
    if (/нужен вход/i.test(msg)) { $("#devicesSheet").hidden = true; return; }
    const err = $("#devErr");
    if (err) err.textContent = msg;
    return;
  }
  toast("Остальные устройства отключены");
  await loadDevices();
}
$("#dSettings").addEventListener("click", () => { closeDrawer(); openSettings(); });
$("#setClose").addEventListener("click", () => closeSettings());
$("#setEditAll").addEventListener("change", (e) => {
  LS.set(EDIT_ALL_KEY, e.target.checked ? "1" : "0");
  toast(e.target.checked ? "Редактирование разрешено" : "Редактирование выключено");
});
$("#setName").addEventListener("click", function(){ openSettingsSystem("name"); });
const sndOn = $("#setSoundOn");
if (sndOn) {
  sndOn.checked = LS.get("lc.sound", "1") !== "0";
  sndOn.addEventListener("change", function(){
    LS.set("lc.sound", this.checked ? "1" : "0");
    toast(this.checked ? "Звук сообщений включён" : "Звук сообщений выключен");
  });
}
const sndTest = $("#setSoundTest");
if (sndTest) sndTest.addEventListener("click", function(){ playPop(true); });
function refreshBatteryRow(){
  const bat = $("#setBattery");
  if (!bat) return;
  if (!NATIVE) { bat.hidden = true; return; }
  bat.hidden = false;
  let st = "unknown";
  try { st = (window.Native && Native.batteryStatus) ? Native.batteryStatus() : "unknown"; } catch(e){}
  const sub = $("#setBatterySub");
  if (sub) sub.textContent = st === "unrestricted"
    ? "Разрешено — приложение не ограничивается"
    : (st === "optimized" ? "ОГРАНИЧЕНО — нажми и разреши" : "Проверить настройки");
}
const batRow = $("#setBattery");
if (batRow) {
  refreshBatteryRow();
  batRow.addEventListener("click", function(){
    try {
      if (NATIVE && window.Native && Native.openBatterySettings) Native.openBatterySettings();
      else toast("Настройки → Батарея → Не ограничивать CleanLink");
    } catch(e){}
    setTimeout(refreshBatteryRow, 900);
  });
}
const autoRow = $("#setAutoStart");
if (autoRow) {
  if (NATIVE) autoRow.hidden = false;
  autoRow.addEventListener("click", function(){
    try {
      if (NATIVE && window.Native && Native.openAutoStart) Native.openAutoStart();
      else toast("Настройки → Приложения → CleanLink → Автозапуск");
    } catch(e){}
  });
}
function refreshNotifyRow(){
  const row = $("#setNotify");
  const test = $("#setNotifyTest");
  if (!row) return;
  if (!NATIVE) { row.hidden = true; if (test) test.hidden = true; return; }
  row.hidden = false;
  if (test) test.hidden = false;
  let st = "unknown";
  try { st = (window.Native && Native.notificationStatus) ? Native.notificationStatus() : "unknown"; } catch(e){}
  const parts = String(st).split(":");
  const perm = parts[0] || "unknown";
  const imp = Number(parts[1] || -2);
  const sub = $("#setNotifySub");
  if (sub) sub.textContent = perm === "denied"
    ? "ЗАПРЕЩЕНЫ — нажми и разреши"
    : (imp === 0 ? "Канал выключен — нажми и включи"
      : (perm === "granted" ? "Разрешены" : "Проверить настройки"));
}
const notifyRow = $("#setNotify");
if (notifyRow) {
  refreshNotifyRow();
  notifyRow.addEventListener("click", function(){
    try { if (NATIVE && window.Native && Native.openNotificationSettings) Native.openNotificationSettings(); } catch(e){}
    setTimeout(refreshNotifyRow, 900);
  });
}
const notifyTest = $("#setNotifyTest");
if (notifyTest) {
  if (NATIVE) notifyTest.hidden = false;
  notifyTest.addEventListener("click", function(){
    try {
      if (NATIVE && window.Native && Native.testNotification) { Native.testNotification(); toast("Отправил тестовое уведомление"); }
      else toast("Доступно только в приложении на телефоне");
    } catch(e){}
  });
}
/* 5.96: пасхалка — 3 нажатия на версию */
let eggTaps = 0, eggAt = 0;
function eggTap(){
  const now = Date.now();
  if (now - eggAt > 1500) eggTaps = 0;
  eggAt = now;
  eggTaps++;
  if (eggTaps < 3) return;
  eggTaps = 0;
  const el = $("#eggLogo");
  if (!el) return;
  el.hidden = false;
  requestAnimationFrame(function(){ el.classList.add("on"); });
  clearTimeout(window.__eggTimer);
  window.__eggTimer = setTimeout(function(){
    el.classList.remove("on");
    setTimeout(function(){ el.hidden = true; }, 380);
  }, 5000);
}
const eggA = $("#appVer"); if (eggA) eggA.addEventListener("click", eggTap);
const eggP = $("#profVersionRow"); if (eggP) eggP.addEventListener("click", eggTap);$("#setAccess").addEventListener("click", function(){ openSettingsSystem("access"); });
$("#setUpdates").addEventListener("click", () => {
  openSettingsSystem("updates");
  setTimeout(function(){
    const b = $("#btnCheckUpdate");
    if (b && !b.hidden) b.click();
  }, 60);
});
$("#setAdminPanel").addEventListener("click", openAdmin);
$("#adminBack").addEventListener("click", openSettings);
$("#admMsg").addEventListener("click", openAdminMessages);
$("#admBg").addEventListener("click", openAdminBackgrounds);
$("#admSrv").addEventListener("click", openServer);
$("#admUI").addEventListener("click", openUiBuilder);
$("#uiBack").addEventListener("click", openAdmin);
$("#uiSave").addEventListener("click", function(){ uiSaveTemplate(true); });
$("#uiApply").addEventListener("click", uiApplySelected);
$("#uiSync").addEventListener("click", function(){ uiSyncNow(); });
$("#uiReset").addEventListener("click", uiResetTemplate);
$("#uiExport").addEventListener("click", async function(){
  try {
    const s = JSON.stringify({ scope: uiScope, values: uiValues }, null, 2);
    if (await copyText(s)) toast("Шаблон скопирован");
    else toast("Не удалось скопировать");
  } catch(e){ toast("Ошибка экспорта"); }
});
$("#uiImport").addEventListener("click", async function(){
  const s = await uiPrompt("Импорт шаблона", "", "вставь JSON");
  if (!s) return;
  try {
    const o = JSON.parse(s);
    const v = o && o.values ? o.values : o;
    if (!v || typeof v !== "object") throw new Error("нет values");
    uiValues = uiMerge(v);
    uiApply(uiValues);
    renderUiControls();
    if ($("#uiHint")) $("#uiHint").textContent = "Импортировано — проверь и сохрани.";
  } catch(e){ toast("Плохой JSON"); }
});
$("#uiScope").addEventListener("change", function(){
  uiScope = this.value;
  const local = uiLocalGet(uiScope);
  uiValues = uiMerge(local);
  uiApply(uiValues);
  renderUiControls();
  uiLoadTemplates();
});
$("#uiTemplate").addEventListener("change", function(){
  const id = Number(this.value) || 0;
  uiSelectedId = id;
  const t = uiTemplates.find(function(x){ return Number(x.id) === id; });
  if (!t) return;
  uiValues = uiMerge(t.values);
  uiApply(uiValues);
  renderUiControls();
  if ($("#uiName")) $("#uiName").value = t.name || "";
});
$("#uiControls").addEventListener("input", uiRefreshValues);
$("#uiControls").addEventListener("change", uiRefreshValues);
$("#adminMsgBack").addEventListener("click", openAdmin);
$("#adminBgBack").addEventListener("click", openAdmin);
$("#serverBack").addEventListener("click", openAdmin);
$("#serverRefresh").addEventListener("click", loadServerStatus);
$("#srvMemBack").addEventListener("click", closeServerMemory);
$("#srvMemRefresh").addEventListener("click", function(){ loadServerMemory(false); });
$("#setDevices").addEventListener("click", openSettingsDevices);
$("#sheetBack").addEventListener("click", openSettings);
$("#devicesBack").addEventListener("click", openSettings);
$("#deviceBack").addEventListener("click", closeDeviceDetail);
$("#deviceRevoke").addEventListener("click", async () => {
  if (!curDeviceView) return;
  const btn = $("#deviceRevoke");
  const view = curDeviceView;
  if (btn) btn.disabled = true;
  await revokeDevice(view.d.id, view.isCur);
  if (btn) btn.disabled = false;
});
$("#devAll").addEventListener("click", revokeAll);
function syncStayBoxes(from){
  const v = !!from.checked;
  setStay(v);
  const other = $(from.id === "cloudStay" ? "#authStay" : "#cloudStay");
  if (other) other.checked = v;
}
["#cloudStay", "#authStay"].forEach((sel) => {
  const el = $(sel);
  if (el) el.addEventListener("change", () => syncStayBoxes(el));
});

/* Облачная сессия, выданная телефоном: GET {API}/api/cloud-session */
let cloudPullTried = false;
async function pullCloudFromPhone(){
  if (cloudPullTried) return;
  cloudPullTried = true;
  const info = S.info;
  if (!info || info.cloud) return;
  if (!(info.host_os === "android" || info.role === "phone")) return;
  if (CLOUD.token) return;
  try {
    const r = await fetch(API + "/api/cloud-session", { headers: headers(), cache: "no-store" });
    if (!r.ok) return; // 403/404 — старый APK или доступ не одобрен
    let j = {};
    try { j = await r.json(); } catch(e){ return; }
    if (!j || !j.token) return;
    CLOUD.token = j.token;
    CLOUD.account = j.account || CLOUD.account || null;
    saveCloudToken(j.token, rememberCloud());
    if (CLOUD.account) LS.set("lc.cloud.account", JSON.stringify(CLOUD.account));
    nativeSetCloudSession(j.token, CLOUD.account);
    if (stayOn() && !getCloudDevice()) {
      try { await enrollCloudDevice(j.token, "cloud"); } catch(e){}
    }
  } catch(e){}
}

/* ============================ события ============================ */
$("#btnSend").addEventListener("click", sendText);
ta.addEventListener("input", () => { autosize(); updateSend(); draftSet(ta.value); });
ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && isFine) { e.preventDefault(); sendText(); } });

/* 5.79: голосовые сообщения через MediaRecorder */
const REC = { rec: null, stream: null, chunks: [], timer: 0, started: 0, discard: false, busy: false, native: false };
function recTimeText(sec){
  const m = Math.floor(sec / 60), s = sec % 60;
  return m + ":" + String(s).padStart(2, "0");
}
function setRecUi(on){
  const viewer = !!(typeof REC !== "undefined" && REC && REC.viewer);
  const b = viewer ? $("#imgMic") : $("#btnMic");
  const bar = viewer ? $("#imgRecInline") : $("#recInline");
  if (b) {
    b.classList.toggle("rec", on);
    b.title = on ? "Остановить и отправить" : "Голосовое сообщение";
  }
  if (bar) bar.hidden = !on;
  const inp = viewer ? $("#imgInput") : $("#input");
  const att = viewer ? null : $("#btnAttach");
  const snd = viewer ? $("#imgSend") : $("#btnSend");
  if (inp) inp.hidden = !!on;
  if (att) att.hidden = !!on;
  if (snd) snd.hidden = !!on;
  if (!viewer) { try { updateComposerSpace(); } catch(e){} }
}
function recTimerStart(t0){
  const q = (typeof REC !== "undefined" && REC.viewer) ? "#imgRecTime" : "#recTime";
  const el = $(q); if (el) el.textContent = "0:00";
  REC.timer = setInterval(function(){
    const sec = Math.floor((Date.now() - t0) / 1000);
    const t = $(q); if (t) t.textContent = recTimeText(sec);
    if (sec >= 300) stopRec(true);
  }, 250);
}
function stopRec(send){
  if (!REC.rec) return;
  if (REC.native) {
    const wasViewer = !!REC.viewer;
    REC.native = false;
    REC.rec = null;
    if (REC.timer) { clearInterval(REC.timer); REC.timer = 0; }
    setRecUi(false);
    if (!send) {
      try { Native.cancelVoiceRecording(); } catch(e){}
      if (wasViewer) { REC.viewer = false; try { closeImage(); } catch(e){} }
      return;
    }
    const cap = ta ? String(ta.value || "").trim() : "";
    if (cap && ta) { ta.value = ""; try { autosize(); updateSend(); draftClear(); } catch(e){} }
    const { base, auth } = mediaBaseAuth();
    try { Native.stopVoiceRecording(C.id, S.id, S.name, base, auth, cap); }
    catch(e){ toast("Не удалось отправить голосовое"); }
    if (wasViewer) { REC.viewer = false; try { closeImage(); } catch(e){} }
    return;
  }
  REC.discard = !send;
  try { REC.rec.stop(); } catch(e){}
  if (REC.timer) { clearInterval(REC.timer); REC.timer = 0; }
  setRecUi(false);
}
async function startRec(){
  if (REC.busy || REC.rec) return;
  if (NATIVE && Native && typeof Native.startVoiceRecording === "function") {
    let ok = false;
    try { ok = !!Native.startVoiceRecording(); } catch(e){ ok = false; }
    if (!ok) return;
    REC.native = true; REC.rec = { native: true }; REC.started = Date.now();
    setRecUi(true);
    recTimerStart(Date.now());
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
    toast("Запись голоса недоступна"); return;
  }
  REC.busy = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    let mime = "";
    for (let i = 0; i < types.length; i++) {
      try { if (MediaRecorder.isTypeSupported(types[i])) { mime = types[i]; break; } } catch(e){}
    }
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    REC.stream = stream; REC.rec = rec; REC.chunks = []; REC.discard = false; REC.started = Date.now();
    REC.native = false;
    rec.ondataavailable = function(e){ if (e.data && e.data.size) REC.chunks.push(e.data); };
    rec.onstop = function(){
      const chunks = REC.chunks.slice();
      const elapsed = Math.round((Date.now() - REC.started) / 1000);
      const discard = REC.discard;
      try { REC.stream.getTracks().forEach(function(t){ t.stop(); }); } catch(e){}
      REC.rec = null; REC.stream = null; REC.chunks = []; REC.busy = false;
      if (discard || !chunks.length || elapsed < 1) {
        if (!discard) toast("Слишком коротко");
        return;
      }
      const type = (mime || "audio/webm").split(";")[0];
      const ext = type.indexOf("mp4") >= 0 ? "m4a" : type.indexOf("ogg") >= 0 ? "ogg" : "webm";
      const blob = new Blob(chunks, { type: type });
      const file = new File([blob], "voice-" + Date.now() + "." + ext, { type: type, lastModified: Date.now() });
      const cap = ta ? String(ta.value || "").trim() : "";
      if (cap && ta) { ta.value = ""; try { autosize(); updateSend(); draftClear(); } catch(e){} }
      try { upload(file, cap); } catch(e){ toast("Не удалось отправить голосовое"); }
    };
    rec.start(250);
    setRecUi(true);
    recTimerStart(Date.now());
  } catch(e) {
    REC.busy = false;
    try { if (REC.stream) REC.stream.getTracks().forEach(function(t){ t.stop(); }); } catch(err){}
    REC.stream = null; REC.rec = null;
    const nm = (e && e.name) || "";
    toast((nm === "NotAllowedError" || nm === "PermissionDeniedError")
      ? "Нет доступа к микрофону"
      : ("Запись: " + (nm || "ошибка") + (e && e.message ? " · " + e.message : "")));
  }
}
window.onVoiceStopped = function(ok){
  const wasViewer = !!REC.viewer;
  REC.native = false;
  REC.rec = null;
  if (REC.timer) { clearInterval(REC.timer); REC.timer = 0; }
  setRecUi(false);
  if (wasViewer) { REC.viewer = false; try { closeImage(); } catch(e){} }
  if (ok) { try { toast("Голосовое отправлено"); } catch(e){} }
};
$("#btnMic").addEventListener("click", function(){ if (REC.rec) stopRec(true); else startRec(); });
$("#recCancel").addEventListener("click", function(){ stopRec(false); });
const PASTE_ATTACH = { files: [], urls: [] };
function hidePasteTray(){
  PASTE_ATTACH.urls.forEach(function(u){ try { URL.revokeObjectURL(u); } catch(e){} });
  PASTE_ATTACH.files = []; PASTE_ATTACH.urls = [];
  const tray = $("#pasteTray");
  if (tray) tray.hidden = true;
  try { updateSend(); } catch(e){}
}
function showPasteTray(files){
  const arr = Array.from(files || []);
  if (!arr.length) return;
  hidePasteTray();
  PASTE_ATTACH.files = arr;
  const first = arr[0];
  const thumb = $("#pasteThumb");
  const name = $("#pasteName");
  const count = $("#pasteCount");
  if (thumb) {
    if (/^image\//.test(first.type || "")) {
      const url = URL.createObjectURL(first);
      PASTE_ATTACH.urls.push(url);
      thumb.src = url; thumb.hidden = false;
    } else { thumb.removeAttribute("src"); thumb.hidden = true; }
  }
  if (name) name.textContent = first.name || "Файл";
  if (count) count.textContent = arr.length > 1 ? (arr.length + " файла") : "Готово к отправке";
  const tray = $("#pasteTray");
  if (tray) tray.hidden = false;
  try { updateSend(); } catch(e){}
  ta.focus();
}
function sendPasteTray(){
  if (!PASTE_ATTACH.files.length) return;
  const files = PASTE_ATTACH.files.slice();
  const caption = ta.value.trim();
  hidePasteTray();
  ta.value = "";
  autosize(); updateSend(); draftClear();
  queueUploads(files, caption);
}
ta.addEventListener("paste", (e) => {
  const files = e.clipboardData && e.clipboardData.files;
  if (files && files.length) { e.preventDefault(); showPasteTray(files); }
});
$("#pasteCancel").addEventListener("click", hidePasteTray);
function openAttach(){
  if (S.offline && MODE !== "cloud") {
    toast("Телефон не в сети — вложения в локальные чаты недоступны");
    return;
  }
  if (!NATIVE) { $("#filePicker").click(); return; }
  if (window.Native && (typeof Native.mediaRecentMeta === "function" || typeof Native.mediaRecent === "function")) { openMediaSheet(); return; }
  $("#attachSheet").hidden = false;
}
/* ---------- своя сетка медиа (Android) ---------- */
const MEDIA = { items: [], selected: new Set(), permission: true, images: true, videos: true, imagesFull: true, videosFull: true, loading: false, originalText: "", sent: false, metaMode: false, thumbsDone: false, loadedAt: 0, filter: "all", shown: 60, previewUri: "", voiceUri: "", voiceDur: 0 };
/* черновик подписи на чат: не теряем текст, если закрыли/отменили/ошибка */
function mediaDraftKey(){ return "lc.caption." + (C.id || "main"); }
function mediaDraftGet(){ try { return LS.get(mediaDraftKey(), ""); } catch(e){ return ""; } }
function mediaDraftSet(v){ try { LS.set(mediaDraftKey(), v || ""); } catch(e){} }
function mediaDraftClear(){ try { LS.del(mediaDraftKey()); } catch(e){} }
/* черновик обычного сообщения на чат */
function draftKey(){ return "lc.draft." + (MODE === "cloud" ? "cloud:" : "local:") + (C.id || "main"); }
function draftGet(){ try { return LS.get(draftKey(), ""); } catch(e){ return ""; } }
function draftSet(v){ try { LS.set(draftKey(), v || ""); } catch(e){} }
function draftClear(){ try { LS.del(draftKey()); } catch(e){} }
function mediaBaseAuth(){
  return MODE === "cloud"
    ? { base: CLOUD.base, auth: CLOUD.token || "" }
    : { base: "", auth: "" };
}
function closeMediaSheet(restoreText){
  if (typeof MSREC !== "undefined" && MSREC.on) msStopRec(false);
  if (!MEDIA.sent && MEDIA.voiceUri) msClearVoice();
  const el = $("#mediaSheet");
  if (el) { el.hidden = true; el.classList.remove("preview", "expanded"); }
  MEDIA.msNoExpandUntil = 0;
  MEDIA.lastScrollTop = 0;
  const pv = $("#msPreview");
  if (pv) pv.classList.remove("on");
  const cap = $("#msCaption");
  const inp = $("#input");
  const capText = cap ? String(cap.value || "") : "";
  if (restoreText !== false && !MEDIA.sent && inp) {
    const back = capText.trim() ? capText : (MEDIA.originalText || mediaDraftGet());
    if (back) { inp.value = back; try { autosize(); updateSend(); } catch(e){} }
    mediaDraftClear();
  } else if (!MEDIA.sent) {
    // закрыли без возврата в чат — сохраняем черновик подписи
    mediaDraftSet(capText);
  }
  if (cap) cap.value = "";
  MEDIA.selected.clear();
  MEDIA.previewUri = "";
  MEDIA.originalText = "";
  MEDIA.sent = false;
}
function mediaFiltered(){
  const f = MEDIA.filter || "all";
  return (MEDIA.items || []).filter(function(m){
    const isV = !!(m && ((String(m.mime || "").indexOf("video/") === 0) || m.video));
    if (f === "video") return isV;
    if (f === "image") return !isV;
    return true;
  });
}
/* 5.87: запись голосового прямо в окне выбора фото */
const MSREC = { on: false, timer: 0, started: 0 };
function msRecUi(on){
  const rec = $("#msRecInline"), cap = $("#msCaption"), files = $("#msFiles"),
        send = $("#msSend"), mic = $("#msMic");
  if (rec) rec.hidden = !on;
  if (cap) cap.hidden = !!on;
  if (files) files.hidden = !!on;
  if (send) send.hidden = !!on;
  if (mic) mic.classList.toggle("rec", on);
  if (on) { const chip = $("#msVoiceChip"); if (chip) chip.hidden = true; }
}
function msUpdateSend(){
  const send = $("#msSend");
  if (send) send.disabled = MEDIA.selected.size === 0 && !MEDIA.voiceUri;
}
function msStartRec(){
  if (!NATIVE || typeof Native.startVoiceRecording !== "function") { toast("Запись недоступна"); return; }
  if (MSREC.on) return;
  let ok = false;
  try { ok = !!Native.startVoiceRecording(); } catch(e){}
  if (!ok) return;
  MSREC.on = true; MSREC.started = Date.now();
  msRecUi(true);
  const t0 = Date.now();
  const el = $("#msRecTime"); if (el) el.textContent = "0:00";
  MSREC.timer = setInterval(function(){
    const sec = Math.floor((Date.now() - t0) / 1000);
    const t = $("#msRecTime"); if (t) t.textContent = fmtDur(sec * 1000);
    if (sec >= 300) msStopRec(true);
  }, 250);
}
function msStopRec(send){
  if (!MSREC.on) return;
  MSREC.on = false;
  if (MSREC.timer) { clearInterval(MSREC.timer); MSREC.timer = 0; }
  msRecUi(false);
  if (!send) { try { Native.cancelVoiceRecording(); } catch(e){} return; }
  let uri = "";
  try { uri = Native.stopVoiceRecordingFile(); } catch(e){}
  if (!uri) { toast("Не удалось записать"); return; }
  if (MEDIA.voiceUri && typeof Native.deleteVoiceFile === "function") {
    try { Native.deleteVoiceFile(MEDIA.voiceUri); } catch(e){}
  }
  MEDIA.voiceUri = uri;
  MEDIA.voiceDur = Math.round((Date.now() - MSREC.started) / 1000);
  const chip = $("#msVoiceChip"); if (chip) chip.hidden = false;
  const d = $("#msVoiceDur"); if (d) d.textContent = fmtDur(MEDIA.voiceDur * 1000);
  msUpdateSend();
  toast("Голосовое добавлено");
}
function msClearVoice(){
  if (MEDIA.voiceUri && typeof Native.deleteVoiceFile === "function") {
    try { Native.deleteVoiceFile(MEDIA.voiceUri); } catch(e){}
  }
  MEDIA.voiceUri = ""; MEDIA.voiceDur = 0;
  const chip = $("#msVoiceChip"); if (chip) chip.hidden = true;
  msUpdateSend();
}
/* 5.74: длительность видео — 1:23 или 1:02:03 */
function fmtDur(ms){
  const total = Math.max(0, Math.round(Number(ms || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return h + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  return m + ":" + String(s).padStart(2, "0");
}
function mediaLoadMore(){
  const all = mediaFiltered();
  const from = MEDIA.shown || 60;
  if (from >= all.length) return;
  MEDIA.shown = Math.min(all.length, from + 60);
  renderMediaSheet();
  if (typeof Native.mediaThumbForUri !== "function") mediaThumbsStartRange(from, 60);
}
function renderMediaSheet(){
  const grid = $("#msGrid"), empty = $("#msEmpty"), title = $("#msTitle"), send = $("#msSend");
  if (!grid) return;
  grid.innerHTML = "";
  if (!MEDIA.permission) {
    const sheet0 = $("#mediaSheet");
    if (sheet0) sheet0.classList.remove("preview");
    const pv0 = $("#msPreview");
    if (pv0) pv0.classList.remove("on");
    if (empty) {
      empty.hidden = false;
      empty.innerHTML = '<b>Нет доступа к галерее</b><div>Разрешите доступ к фото и видео — или выберите файлы.</div>' +
        '<button class="btn pri" id="msPerm" type="button">Разрешить доступ</button>' +
        '<button class="btn" id="msFiles2" type="button">Выбрать файлы</button>';
      const p = $("#msPerm"); if (p) p.onclick = function(){ try { Native.requestMediaPermission(); } catch(e){} };
      const f = $("#msFiles2"); if (f) f.onclick = function(){ pickMediaFiles(); };
    }
    return;
  }
  if (empty) empty.hidden = true;
  if (title) title.textContent = MEDIA.selected.size ? ("Выбрано: " + MEDIA.selected.size) : "Выберите фото и видео";
  if (send) send.disabled = MEDIA.selected.size === 0 && !MEDIA.voiceUri;
  const previewItem = MEDIA.previewUri
    ? (MEDIA.items || []).find(function(x){ return x && x.uri === MEDIA.previewUri; })
    : null;
  const pv = $("#msPreview"), pvImg = $("#msPreviewImg"), sheet = $("#mediaSheet");
  if (sheet && previewItem) sheet.classList.remove("expanded");
  if (sheet) sheet.classList.toggle("preview", !!previewItem);
  if (pv) pv.classList.toggle("on", !!previewItem);
  const pvDur = $("#msPreviewDur");
  if (pvDur) {
    const isV = !!(previewItem && (previewItem.video || String(previewItem.mime || "").indexOf("video/") === 0));
    const dv = isV ? Number(previewItem.duration || 0) : 0;
    pvDur.hidden = !dv;
    pvDur.textContent = dv ? fmtDur(dv) : "";
  }
  if (pvImg && previewItem) {
    pvImg.src = previewItem.preview || previewItem.thumb || "";
    if (!previewItem.preview && typeof Native.mediaThumbForUri === "function") {
      try {
        Native.mediaThumbForUri(JSON.stringify({
          uri: previewItem.uri, name: previewItem.name, mime: previewItem.mime, id: previewItem.id, date: previewItem.date,
          video: !!(previewItem.video || (previewItem.mime && previewItem.mime.indexOf("video/") === 0))
        }), 1080);
      } catch(e){}
    }
  }
  const cam = document.createElement("button");
  cam.type = "button";
  cam.className = "ms-cell ms-camcell";
  cam.title = "Камера";
  cam.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 7h3l2-3h6l2 3h3v13H4z"/><circle cx="12" cy="13" r="4"/></svg>';
  cam.addEventListener("click", captureFromMediaSheet);
  grid.appendChild(cam);
  const visible = mediaFiltered().slice(0, MEDIA.shown || 60);
  if (MEDIA.filter === "video" && visible.length === 0) {
    const hint = document.createElement("div");
    hint.className = "ms-video-hint";
    const totalVids = (MEDIA.items || []).filter(function(m){
      return m && (m.video || String(m.mime || "").indexOf("video/") === 0);
    }).length;
    if (!MEDIA.videosFull || !MEDIA.videos) {
      hint.innerHTML = '<b>Доступ только к выбранным фото</b><div>Нажми «Разрешить доступ» и выбери «Фото и видео → Все».</div>' +
        '<button class="btn pri" id="msPermVid" type="button">Разрешить доступ</button>' +
        '<button class="btn" id="msRefreshVid" type="button">Обновить</button>' +
        '<button class="btn" id="msPickVideo" type="button">Выбрать видео</button>';
    } else {
      hint.innerHTML = '<b>Видео не найдено</b><div>Найдено видео: ' + totalVids +
        ' · всего медиа: ' + ((MEDIA.items || []).length) + '</div>' +
        '<button class="btn" id="msRefreshVid" type="button">Обновить</button>' +
        '<button class="btn" id="msPickVideo" type="button">Выбрать видео</button>';
    }
    grid.appendChild(hint);
    const pvBtn = $("#msPermVid");
    if (pvBtn) pvBtn.onclick = function(){ try { Native.requestMediaPermission(); } catch(e){} };
    const rfBtn = $("#msRefreshVid");
    if (rfBtn) rfBtn.onclick = function(){ loadMediaRecent(true); };
    const pickVid = $("#msPickVideo");
    if (pickVid) pickVid.onclick = function(){ pickVideoFiles(); };
  }
  visible.forEach(function(m){
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ms-cell" + (MEDIA.selected.has(m.uri) ? " sel" : "");
    b.setAttribute("data-uri", m.uri);
    if (m.thumb) {
      const im = document.createElement("img");
      im.className = "ms-thumb";
      im.src = m.thumb; im.alt = "";
      b.appendChild(im);
    } else {
      const ph = document.createElement("div");
      ph.className = "ms-ph";
      ph.textContent = m.video ? "▶" : "…";
      b.appendChild(ph);
    }
    if (m.mime && m.mime.indexOf("video/") === 0) {
      const k = document.createElement("span"); k.className = "ms-kind"; k.textContent = "▶"; b.appendChild(k);
    }
    const isVideo = !!(m && (m.video || String(m.mime || "").indexOf("video/") === 0));
    if (isVideo && Number(m.duration) > 0) {
      const d = document.createElement("span");
      d.className = "ms-dur";
      d.textContent = fmtDur(m.duration);
      b.appendChild(d);
    }
    const chk = document.createElement("span");
    chk.className = "ms-check";
    if (MEDIA.selected.has(m.uri)) chk.textContent = String(Array.from(MEDIA.selected).indexOf(m.uri) + 1);
    b.appendChild(chk);
    b.addEventListener("click", function(ev){
      if (ev.target && ev.target.closest && ev.target.closest(".ms-check")) {
        if (MEDIA.selected.has(m.uri)) MEDIA.selected.delete(m.uri);
        else MEDIA.selected.add(m.uri);
        renderMediaSheet();
        return;
      }
      if (!MEDIA.selected.has(m.uri)) MEDIA.selected.add(m.uri);
      MEDIA.previewUri = m.uri;
      renderMediaSheet();
    });
    grid.appendChild(b);
    if (!m.thumb && typeof Native.mediaThumbForUri === "function") {
      try {
        Native.mediaThumbForUri(JSON.stringify({
          uri: m.uri, name: m.name, mime: m.mime, id: m.id, date: m.date,
          video: !!(m.video || (m.mime && m.mime.indexOf("video/") === 0))
        }), 384);
      } catch(e){}
    }
  });
}
function mediaThumbsStartRange(offset, limit){
  if (typeof Native.mediaThumbsStartRange === "function") {
    try { Native.mediaThumbsStartRange(offset, limit); return; } catch(e){}
  }
  if (typeof Native.mediaThumbsStart === "function") {
    try { Native.mediaThumbsStart(offset + limit); } catch(e){}
  }
}
function mediaThumbsStart(){ mediaThumbsStartRange(0, 60); }
function loadMediaRecent(force){
  if (!window.Native) { MEDIA.permission = false; renderMediaSheet(); return; }
  const hasMeta = typeof Native.mediaRecentMeta === "function";
  if (!hasMeta && typeof Native.mediaRecent !== "function") {
    MEDIA.permission = false; renderMediaSheet(); return;
  }
  const now = Date.now();
  // не сканируем галерею при каждом открытии: список живёт 10 секунд
  if (!force && MEDIA.items.length && (now - (MEDIA.loadedAt || 0)) < 10000) {
    renderMediaSheet();
    if (!MEDIA.thumbsDone && typeof Native.mediaThumbForUri !== "function") mediaThumbsStart();
    return;
  }
  MEDIA.loading = true;
  MEDIA.thumbsDone = false;
  try {
    const raw = hasMeta ? Native.mediaRecentMeta(600) : Native.mediaRecent(60);
    const j = JSON.parse(raw || "{}");
    MEDIA.permission = !!j.permission;
    MEDIA.videos = j.videos !== false;
    MEDIA.images = j.images !== false;
    MEDIA.videosFull = j.videosFull !== false;
    MEDIA.imagesFull = j.imagesFull !== false;
    MEDIA.items = Array.isArray(j.media) ? j.media : [];
    MEDIA.metaMode = hasMeta;
    MEDIA.shown = 60;
    MEDIA.loadedAt = Date.now();
  } catch(e) {
    MEDIA.permission = false;
    MEDIA.items = [];
  } finally {
    MEDIA.loading = false;
    renderMediaSheet();
    if (MEDIA.metaMode && typeof Native.mediaThumbForUri !== "function") mediaThumbsStart();
  }
}
/* Java отдаёт превью по одному — обновляем только нужную ячейку */
window.onMediaThumb = function(uri, dataUrl, size){
  if (!uri || !dataUrl) return;
  const it = MEDIA.items.find(function(x){ return x && x.uri === uri; });
  if (it) {
    if (size && size > 600) it.preview = dataUrl;
    else it.thumb = dataUrl;
  }
  if (size && size > 600) {
    const pvImg = $("#msPreviewImg");
    if (pvImg && MEDIA.selected.has(uri)) pvImg.src = dataUrl;
    return;
  }
  const grid = $("#msGrid");
  if (!grid) return;
  const cells = grid.querySelectorAll(".ms-cell[data-uri]");
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].getAttribute("data-uri") !== uri) continue;
    const cell = cells[i];
    let im = cell.querySelector("img.ms-thumb");
    if (!im) {
      im = document.createElement("img");
      im.className = "ms-thumb";
      im.alt = "";
      const ph = cell.querySelector(".ms-ph");
      if (ph) ph.remove();
      cell.insertBefore(im, cell.firstChild);
    }
    if (im.getAttribute("src") !== dataUrl) im.src = dataUrl;
    break;
  }
};
window.onMediaThumbsDone = function(){ MEDIA.thumbsDone = true; };
function openMediaSheet(){
  const el = $("#mediaSheet");
  if (!el) return;
  MEDIA.selected.clear();
  MEDIA.previewUri = "";
  MEDIA.sent = false;
  MEDIA.voiceUri = "";
  MEDIA.voiceDur = 0;
  MSREC.on = false;
  if (MSREC.timer) { clearInterval(MSREC.timer); MSREC.timer = 0; }
  msRecUi(false);
  const chip0 = $("#msVoiceChip"); if (chip0) chip0.hidden = true;
  msUpdateSend();
  const inp = $("#input");
  MEDIA.originalText = inp ? String(inp.value || "") : "";
  const cap = $("#msCaption");
  if (cap) {
    cap.value = MEDIA.originalText || mediaDraftGet();
    cap.style.height = "44px";
    if (cap.value) cap.style.height = Math.min(110, cap.scrollHeight) + "px";
  }
  if (inp && MEDIA.originalText) {
    inp.value = "";
    try { autosize(); updateSend(); } catch(e){}
  }
  el.hidden = false;
  el.classList.remove("preview", "expanded");
  MEDIA.msNoExpandUntil = 0;
  MEDIA.lastScrollTop = 0;
  const grid0 = $("#msGrid");
  if (grid0) grid0.scrollTop = 0;
  loadMediaRecent();
}
function pickMediaFiles(){
  closeMediaSheet();
  const { base, auth } = mediaBaseAuth();
  try {
    if (NATIVE && base && Native.pickFileTo) Native.pickFileTo(C.id, S.id, S.name, base, auth);
    else if (NATIVE && Native.pickFile) Native.pickFile(C.id, S.id, S.name);
    else $("#filePicker").click();
  } catch(e){ toast("Файлы недоступны"); }
}
/* 5.73: выбор именно видео из системного списка */
function pickVideoFiles(){
  closeMediaSheet();
  const { base, auth } = mediaBaseAuth();
  try {
    if (NATIVE && base && Native.pickVideoTo) Native.pickVideoTo(C.id, S.id, S.name, base, auth);
    else if (NATIVE && Native.pickVideo) Native.pickVideo(C.id, S.id, S.name);
    else if (NATIVE) Native.pickFile(C.id, S.id, S.name);
    else $("#filePicker").click();
  } catch(e){ toast("Видео недоступны"); }
}
function captureFromMediaSheet(){
  const capEl = $("#msCaption");
  const caption = capEl ? capEl.value.trim() : "";
  const { base, auth } = mediaBaseAuth();
  nativeCaption = caption;
  MEDIA.sent = true;
  closeMediaSheet();
  try {
    if (base && Native.pickCameraTo) Native.pickCameraTo(C.id, S.id, S.name, base, auth);
    else Native.pickCamera(C.id, S.id, S.name);
  } catch(e){ toast("Камера недоступна"); }
}
function sendMediaSelection(){
  if (!MEDIA.selected.size && !MEDIA.voiceUri) return;
  const capEl = $("#msCaption");
  const caption = capEl ? capEl.value.trim() : "";
  const uris = Array.from(MEDIA.selected);
  if (MEDIA.voiceUri) uris.push(MEDIA.voiceUri);
  const { base, auth } = mediaBaseAuth();
  if (typeof Native.uploadMediaTo !== "function") { toast("Обновите приложение CleanLink", 3500); return; }
  nativeCaption = caption;
  nativeCaptionInline = true;
  nativePending = [];
  uris.forEach(function(u, idx){
    if (u === MEDIA.voiceUri) { pendingVoiceBubble(MEDIA.voiceDur); return; }
    const it = (MEDIA.items || []).find(function(x){ return x && x.uri === u; });
    if (it) pendingMediaBubble(it, idx === 0 ? caption : "");
  });
  MEDIA.sent = true;
  let sent = false;
  try {
    Native.uploadMediaTo(JSON.stringify(uris), C.id, S.id, S.name, base, auth, caption);
    sent = true;
  } catch(e7) {
    // старый APK: метод без подписи — подпись применим после загрузки
    try {
      Native.uploadMediaTo(JSON.stringify(uris), C.id, S.id, S.name, base, auth);
      nativeCaptionInline = false;
      sent = true;
    } catch(e6) {}
  }
  if (!sent) {
    nativePending.forEach(function(p){ try { p.wrap.remove(); } catch(err){} });
    nativePending = [];
    nativeCaption = ""; nativeCaptionInline = false;
    toast("Не удалось отправить");
    return;
  }
  MEDIA.voiceUri = ""; MEDIA.voiceDur = 0;
  const vchip = $("#msVoiceChip"); if (vchip) vchip.hidden = true;
  closeMediaSheet();
  toast("Отправляю…", 1600);
}
window.onMediaPermission = function(ok){
  MEDIA.permission = !!ok;
  if (ok) loadMediaRecent(true); else renderMediaSheet();
};
$("#btnAttach").addEventListener("click", openAttach);
/* сетка медиа */
const msCloseBtn = $("#msClose");
if (msCloseBtn) msCloseBtn.addEventListener("click", closeMediaSheet);
const msPreviewBackBtn = $("#msPreviewBack");
if (msPreviewBackBtn) msPreviewBackBtn.addEventListener("click", function(){
  MEDIA.previewUri = "";
  renderMediaSheet();
});
const msCameraBtn = $("#msCamera");
if (msCameraBtn) msCameraBtn.addEventListener("click", captureFromMediaSheet);
const msFilesBtn = $("#msFiles");
if (msFilesBtn) msFilesBtn.addEventListener("click", pickMediaFiles);
const msSendBtn = $("#msSend");
if (msSendBtn) msSendBtn.addEventListener("click", sendMediaSelection);
const msMicBtn = $("#msMic");
if (msMicBtn) msMicBtn.addEventListener("click", function(){ if (MSREC.on) msStopRec(true); else msStartRec(); });
const msRecCancelBtn = $("#msRecCancel");
if (msRecCancelBtn) msRecCancelBtn.addEventListener("click", function(){ msStopRec(false); });
const msVoiceDelBtn = $("#msVoiceDel");
if (msVoiceDelBtn) msVoiceDelBtn.addEventListener("click", msClearVoice);
const msCaptionEl = $("#msCaption");
if (msCaptionEl) msCaptionEl.addEventListener("input", function(){
  this.style.height = "44px";
  this.style.height = Math.min(110, this.scrollHeight) + "px";
  mediaDraftSet(this.value);
});
/* 5.69: панель медиа — разворот при прокрутке вниз и сворачивание в конце */
function msSetExpanded(on){
  const el = $("#mediaSheet");
  if (!el) return;
  if (on && el.classList.contains("preview")) return;
  el.classList.toggle("expanded", !!on);
  if (on) {
    const g = $("#msGrid");
    MEDIA.lastScrollTop = g ? g.scrollTop : 0;
    MEDIA.msNoExpandUntil = 0;
  }
}
/* бесконечная сетка: 60 + 60 при прокрутке */
const msGridEl = $("#msGrid");
if (msGridEl) {
  msGridEl.addEventListener("scroll", function(){
    const st = this.scrollTop;
    if (st + this.clientHeight > this.scrollHeight - 120) mediaLoadMore();
    const el = $("#mediaSheet");
    if (!el || el.classList.contains("preview")) return;
    const atBottom = st + this.clientHeight >= this.scrollHeight - 2;
    if (!el.classList.contains("expanded") && st > 10 && !atBottom
        && Date.now() > (MEDIA.msNoExpandUntil || 0)) {
      msSetExpanded(true);
    }
    MEDIA.lastScrollTop = st;
  });
  // палец: докрутили до конца и продолжаем тянуть вверх — сворачиваем
  let msLastY = 0, msOver = 0;
  msGridEl.addEventListener("touchstart", function(e){
    const t = e.touches && e.touches[0]; if (!t) return;
    msLastY = t.clientY;
    msOver = 0;
  }, { passive: true });
  msGridEl.addEventListener("touchmove", function(e){
    const t = e.touches && e.touches[0]; if (!t) return;
    const el = $("#mediaSheet");
    if (!el || el.classList.contains("preview")) return;
    const step = t.clientY - msLastY;
    msLastY = t.clientY;
    const atBottom = this.scrollTop + this.clientHeight >= this.scrollHeight - 4;
    if (atBottom && step < 0) msOver += -step; else msOver = 0;
    if (el.classList.contains("expanded") && atBottom && msOver > 40) {
      MEDIA.msNoExpandUntil = Date.now() + 700;
      msSetExpanded(false);
      msOver = 0;
    }
  }, { passive: true });
  // колесо: на дне ещё вниз — сворачиваем
  msGridEl.addEventListener("wheel", function(e){
    const el = $("#mediaSheet");
    if (!el || el.classList.contains("preview")) return;
    if (el.classList.contains("expanded") && e.deltaY > 0
        && this.scrollTop + this.clientHeight >= this.scrollHeight - 2) {
      MEDIA.msNoExpandUntil = Date.now() + 700;
      msSetExpanded(false);
      e.preventDefault();
    }
  }, { passive: false });
}
// ручка сверху: вверх — развернуть, вниз — свернуть/закрыть
const msGrabEl = $("#msGrab");
if (msGrabEl) {
  let grabY = 0, grabOn = false;
  msGrabEl.addEventListener("pointerdown", function(e){
    grabOn = true; grabY = e.clientY;
    try { msGrabEl.setPointerCapture(e.pointerId); } catch(err){}
  });
  msGrabEl.addEventListener("pointermove", function(e){
    if (!grabOn) return;
    const dy = e.clientY - grabY;
    const el = $("#mediaSheet");
    if (!el) return;
    if (dy < -18) { grabOn = false; msSetExpanded(true); }
    else if (dy > 18) {
      grabOn = false;
      if (el.classList.contains("expanded")) msSetExpanded(false);
      else closeMediaSheet();
    }
  });
  const msGrabEnd = function(){ grabOn = false; };
  msGrabEl.addEventListener("pointerup", msGrabEnd);
  msGrabEl.addEventListener("pointercancel", msGrabEnd);
}
document.querySelectorAll("#msFilters .ms-filter").forEach(function(b){
  b.addEventListener("click", function(){
    MEDIA.filter = b.getAttribute("data-msf") || "all";
    MEDIA.shown = 60;
    document.querySelectorAll("#msFilters .ms-filter").forEach(function(x){
      x.classList.toggle("on", x === b);
    });
    renderMediaSheet();
    mediaThumbsStartRange(0, 60);
  });
});
/* Облачный чат: фото выбираем через системный chooser и грузим из JS,
   иначе Native.pickGallery/pickCamera всегда отправляют на локальный сервер
   телефона (127.0.0.1) — и фото оказывается в локальном чате. */
function pickCloudImage(camera){
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = "image/*";
  if (camera) inp.setAttribute("capture", "environment");
  else inp.multiple = true;
  inp.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0";
  inp.addEventListener("change", () => {
    const files = inp.files;
    inp.remove();
    if (files && files.length) askCaptionAndUpload(files);
  });
  document.body.appendChild(inp);
  inp.click();
}
$("#atCamera").addEventListener("click", async () => {
  $("#attachSheet").hidden = true;
  if (NATIVE) {
    const cap = await uiPrompt("Подпись к фото (необязательно)", "", "подпись");
    if (cap == null) return;
    nativeCaption = String(cap || "").trim();
    try {
      if (MODE === "cloud" && Native.pickCameraTo) Native.pickCameraTo(C.id, S.id, S.name, CLOUD.base, CLOUD.token || "");
      else Native.pickCamera(C.id, S.id, S.name);
    } catch(e){ toast("Камера недоступна"); }
    return;
  }
  if (MODE === "cloud") { pickCloudImage(true); return; }
  $("#filePicker").click();
});
$("#atGallery").addEventListener("click", async () => {
  $("#attachSheet").hidden = true;
  if (NATIVE) {
    const cap = await uiPrompt("Подпись к фото/видео (необязательно)", "", "подпись");
    if (cap == null) return;
    nativeCaption = String(cap || "").trim();
    try {
      if (MODE === "cloud" && Native.pickGalleryTo) Native.pickGalleryTo(C.id, S.id, S.name, CLOUD.base, CLOUD.token || "");
      else Native.pickGallery(C.id, S.id, S.name);
    } catch(e){ toast("Альбом недоступен"); }
    return;
  }
  if (MODE === "cloud") { pickCloudImage(false); return; }
  $("#filePicker").click();
});
/* Локальный чат: файл берём через нативный chooser со ссылкой на оригинал
   (без копии). В облаке/на ПК/в браузере — обычный WebView upload. */
$("#atFiles").addEventListener("click", async () => {
  $("#attachSheet").hidden = true;
  if (NATIVE) {
    const cap = await uiPrompt("Подпись к файлам (необязательно)", "", "подпись");
    if (cap == null) return;
    nativeCaption = String(cap || "").trim();
    try {
      if (MODE === "cloud" && Native.pickFileTo) Native.pickFileTo(C.id, S.id, S.name, CLOUD.base, CLOUD.token || "");
      else if (typeof Native.pickFile === "function") Native.pickFile(C.id, S.id, S.name);
      else $("#filePicker").click();
    } catch(e){ toast("Файлы недоступны"); }
    return;
  }
  $("#filePicker").click();
});
document.querySelectorAll("[data-aclose]").forEach(el => el.addEventListener("click", () => { $("#attachSheet").hidden = true; }));
window.onNativeUploaded = function(ok){
  if (!ok) {
    nativePending.forEach(function(p){ try { if (p && p.wrap) p.wrap.remove(); } catch(e){} });
    nativePending = [];
    if (nativeCaption) {
      const inp0 = $("#input");
      if (inp0) { inp0.value = nativeCaption; try { autosize(); updateSend(); } catch(e){} }
      mediaDraftSet(nativeCaption);
      nativeCaption = "";
    }
    nativeCaptionInline = false;
    toast("Не удалось отправить");
    return;
  }
  if (nativePending.length) {
    const p = nativePending.shift();
    try { if (p && p.wrap) p.wrap.remove(); } catch(e){}
  }
  if (nativeCaption && !nativeCaptionInline) {
    captionApplyPending = nativeCaption;
    captionApplyAfter = Date.now();
  }
  nativeCaption = "";
  nativeCaptionInline = false;
  mediaDraftClear();
  toast("Отправлено");
  pollNow();
  scrollBottom(true);
  // если сообщение пришло раньше onNativeUploaded — применим подпись повторно
  setTimeout(function(){
    if (!captionApplyPending) return;
    const cap = captionApplyPending;
    for (let i = (S.msgs || []).length - 1; i >= 0; i--) {
      const m = S.msgs[i];
      if (!m || m.kind !== "file") continue;
      const own = (m.fromId && m.fromId === S.id) || (m.from && m.from === S.name);
      if (own && !String(m.text || "").trim()) {
        captionApplyPending = "";
        captionApplyAfter = 0;
        editMessageSilent(m, cap);
        return;
      }
    }
  }, 1500);
};
$("#filePicker").addEventListener("change", (e) => { askCaptionAndUpload(e.target.files); e.target.value = ""; });
window.addEventListener("online", function(){ setOffline(false); pollNow(); loadInfo(); ensurePhoneLink(); });
window.addEventListener("offline", function(){ setOffline(true); });
window.onNetworkChanged = function(){ pollNow(); loadInfo(); ensurePhoneLink(); };
document.addEventListener("visibilitychange", function(){ if (document.visibilityState === "visible") pollNow(); });
const offlineEl = $("#offline");
if (offlineEl) offlineEl.addEventListener("click", function(){ toast("Повторяю подключение…"); pollNow(); loadInfo(); });
const homeBrandEl = $("#homeBrand");
if (homeBrandEl) {
  homeBrandEl.addEventListener("click", function(){ refreshNetworkNow(); });
  homeBrandEl.addEventListener("keydown", function(e){
    if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
      e.preventDefault();
      refreshNetworkNow();
    }
  });
}
$("#btnMenu") && $("#btnMenu").addEventListener("click", openSettings);
$("#btnQr").addEventListener("click", () => openSheet("qr"));
$("#btnQr2").addEventListener("click", () => openSheet("qr"));
$("#copyUrl").addEventListener("click", async () => toast(await copyText(currentQrUrl) ? "Адрес скопирован" : "Не удалось"));
$("#setApps").addEventListener("click", openSettingsApps);
/* строки аккаунта в настройках (перенос из шторки) */
const setAccountEl = $("#setAccount");
if (setAccountEl) setAccountEl.addEventListener("click", () => {
  if (CLOUD.token) openCloudInfo();
  else { closeSettings(); openCloudSheet(); }
});
const setInviteEl = $("#setInvite");
if (setInviteEl) setInviteEl.addEventListener("click", doInvite);
const setPassEl = $("#setPass");
if (setPassEl) setPassEl.addEventListener("click", doChangePassword);
const setLogoutEl = $("#setLogout");
if (setLogoutEl) setLogoutEl.addEventListener("click", doLogout);
$("#tvBack").addEventListener("click", openSettings);
$("#setLocalRow").addEventListener("click", () => {
  if (isServerApp()) openLocalServer();
  else openLocalNet();
});
$("#localNetBack").addEventListener("click", openSettings);
$("#localServerBack").addEventListener("click", openSettings);
$("#localNetOff").addEventListener("click", () => {
  S.running = false;
  location.href = "https://l-chat.ru";
});
$("#localNetConnect").addEventListener("click", () => {
  location.href = "https://l-chat.ru";
});
$("#lsAlways").addEventListener("change", syncLocalServerMode);
$("#lsTimer").addEventListener("change", syncLocalServerMode);
const linkOriginalsCb = $("#setLinkOriginals");
if (linkOriginalsCb) linkOriginalsCb.addEventListener("change", () => {
  saveLinkOriginals(linkOriginalsCb.checked);
});
$("#lsSave").addEventListener("click", () => {
  let minutes = parseInt($("#lsMinutes").value, 10);
  if (!isFinite(minutes)) minutes = 10;
  minutes = Math.min(1440, Math.max(1, minutes));
  $("#lsMinutes").value = minutes;
  saveLocalServerSettings({
    mode: $("#lsTimer").checked ? "timer" : "always",
    minutes: minutes,
    stopNoClients: !!$("#lsNoClients").checked
  });
  toast("Настройки сохранены");
});
$("#lsStart").addEventListener("click", () => {
  try {
    if (!(NATIVE && window.Native && Native.startServer)) throw new Error("unavailable");
    Native.startServer();
    toast("Сервер запускается");
    setTimeout(() => { localServerRunning = true; renderLocalServerStatus(); loadInfo(); }, 1500);
  } catch(e){ toast("Не удалось запустить сервер"); }
});
$("#lsStop").addEventListener("click", () => {
  try {
    if (!(NATIVE && window.Native && Native.stopServer)) throw new Error("unavailable");
    Native.stopServer();
    localServerRunning = false;
    renderLocalServerStatus();
    toast("Сервер остановлен");
    setTimeout(renderLocalServerStatus, 800);
  } catch(e){ toast("Не удалось остановить сервер"); }
});
const sheetXBtn = document.querySelector("#sheet .sheet > h3 > .x");
if (sheetXBtn) sheetXBtn.addEventListener("click", () => {
  if ($("#sheet").classList.contains("set-full")) closeSettings();
});
const tvXBtn = document.querySelector("#tvModal .sheet > h3 > .x");
if (tvXBtn) tvXBtn.addEventListener("click", () => {
  if ($("#tvModal").classList.contains("set-full")) closeSettings();
});
document.querySelectorAll("[data-close]").forEach(el => el.addEventListener("click", closeSheets));
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  const t = e.target;
  if (t && t.closest && t.closest("input,textarea,select,[contenteditable='true']")) return;
  appBack();
});

$("#saveName").addEventListener("click", () => {
  const v = $("#devName").value.trim().slice(0, 24);
  if (!v) return;
  S.name = v; LS.set("lc.name", v);
  toast("Имя сохранено");
});
$("#btnFolder").addEventListener("click", async () => {
  try { await api("/api/open-folder", { method: "POST" }); toast("Папка открыта"); }
  catch(e){ toast(e.message || "Не получилось"); }
});
/* версия и обновления */
let updInfo = null;
let updBusy = false;

function refreshAppVer(){
  const cloudInfo = !!(S.info && S.info.cloud);
  let nativeVer = "";
  if (NATIVE) { try { nativeVer = String(Native.versionName() || ""); } catch(e){} }
  const serverVer = (S.info && S.info.version) ? String(S.info.version) : "";
  if (NATIVE) {
    // версия приложения — из Native, версия облака — отдельно
    $("#appVer").textContent = nativeVer || "—";
    $("#btnCheckUpdate").hidden = false;
    $("#updStatus").textContent = cloudInfo
      ? ("Облако: " + (serverVer || "—") + " · обновления ставятся на это устройство")
      : "";
    const sub = $("#setUpdatesSub");
    if (sub) sub.textContent = "Версия " + (nativeVer || "—") + (cloudInfo ? (" · облако " + (serverVer || "—")) : "");
    try {
      const u = Native.serverUrl ? Native.serverUrl() : "";
      const uip = Native.serverUrlIp ? Native.serverUrlIp() : "";
      if (u) {
        $("#phoneUrl").textContent = u.replace(/^https?:\/\//, "");
        $("#phoneIpUrl").textContent = uip ? ("или " + uip.replace(/^https?:\/\//, "")) : "";
        $("#rowPhoneUrl").hidden = false;
        $("#btnCopyPhoneUrl").onclick = async () => toast(await copyText(u) ? "Адрес скопирован" : "Не удалось");
      } else if (uip) {
        $("#phoneUrl").textContent = uip.replace(/^https?:\/\//, "");
        $("#rowPhoneUrl").hidden = false;
        $("#btnCopyPhoneUrl").onclick = async () => toast(await copyText(uip) ? "Адрес скопирован" : "Не удалось");
      }
    } catch(e){}
  } else {
    $("#appVer").textContent = cloudInfo ? ("облако" + (serverVer ? (" · " + serverVer) : "")) : (serverVer || "—");
    $("#btnCheckUpdate").hidden = true;
    $("#updStatus").textContent = "Новые версии выкладываются в релизы на GitHub.";
    const sub = $("#setUpdatesSub");
    if (sub) sub.textContent = "Версия " + (serverVer || "—");
  }
}

function updSetBar(kind, pct){
  const wrap = $("#updBarWrap");
  wrap.classList.toggle("indet", kind === "indet");
  $("#updBar").style.width = (kind === "indet") ? "35%" : ((pct >= 0 ? pct : 0) + "%");
}

let updSpinTimer = 0;
function setUpdChecking(on){
  const b = $("#btnCheckUpdate");
  if (!b) return;
  b.classList.toggle("spin", !!on);
  b.disabled = !!on;
  b.textContent = on ? "Проверяем…" : "Проверить обновления";
  if (on) {
    clearTimeout(updSpinTimer);
    updSpinTimer = setTimeout(function(){ setUpdChecking(false); }, 20000);
  } else {
    clearTimeout(updSpinTimer);
  }
}
$("#btnCheckUpdate").addEventListener("click", () => {
  if (!NATIVE || updBusy) return;
  updInfo = null;
  $("#updBox").hidden = true;
  $("#updStatus").textContent = "проверяю…";
  setUpdChecking(true);
  try { Native.checkUpdate(); } catch(e){ $("#updStatus").textContent = "недоступно"; setUpdChecking(false); }
});

$("#btnDoUpdate").addEventListener("click", () => {
  if (!updInfo || !updInfo.url || updBusy) return;
  updBusy = true;
  $("#btnDoUpdate").disabled = true;
  $("#btnCancelUpdate").hidden = false;
  $("#updState").classList.remove("err");
  $("#updStatus").textContent = "";
  updSetBar("indet", -1);
  $("#updState").textContent = "Подключение к GitHub…";
  try { Native.installUpdate(updInfo.url); }
  catch(e){ updBusy = false; $("#updState").textContent = "Не удалось начать загрузку"; }
});

$("#btnCancelUpdate").addEventListener("click", () => {
  try { Native.cancelUpdate(); } catch(e){}
  $("#updState").textContent = "Отменяю…";
});

window.onUpdateInfo = function(json){
  setUpdChecking(false);
  let d = null;
  try { d = typeof json === "string" ? JSON.parse(json) : json; } catch(e){}
  if (!d) { $("#updStatus").textContent = "не удалось проверить обновления"; return; }
  if (d.error) { $("#updStatus").textContent = "ошибка: " + d.error; return; }
  if (!d.newer) {
    $("#updStatus").textContent = "у вас последняя версия (" + (d.versionName || "") + ")";
    return;
  }
  updInfo = d;
  updBusy = false;
  $("#updStatus").textContent = "";
  $("#updVerName").textContent = d.versionName;
  $("#updNotes").textContent = d.notes || "";
  $("#btnDoUpdate").textContent = "Скачать " + d.versionName + " и установить";
  $("#btnDoUpdate").disabled = false;
  $("#btnCancelUpdate").hidden = true;
  $("#updBox").hidden = false;
  updSetBar("pct", 0);
  $("#updState").classList.remove("err");
  $("#updState").textContent = "Готово к загрузке";
};

window.onUpdateProgress = function(json){
  let d = null;
  try { d = (typeof json === "string") ? JSON.parse(json) : json; } catch(e){ d = { stage: "download", pct: Number(json) }; }
  const stage = d.stage || "download";
  const st = $("#updState");
  st.classList.remove("err");
  if (stage === "preparing") {
    updSetBar("indet", -1);
    st.textContent = "Подключение к GitHub…";
  } else if (stage === "download") {
    const pct = (typeof d.pct === "number") ? d.pct : -1;
    updSetBar(pct >= 0 ? "pct" : "indet", pct);
    st.textContent = "Скачивание · " + fmtSize(d.done || 0) +
      (d.total ? " из " + fmtSize(d.total) : "") +
      (pct >= 0 ? " · " + pct + "%" : "");
  } else if (stage === "verify") {
    updSetBar("indet", -1);
    st.textContent = "Проверяю скачанный файл…";
  } else if (stage === "install") {
    updSetBar("pct", 100);
    st.textContent = "Открываю установщик. Подтвердите установку в системном окне — приложение перезапустится. Если Play Защита предупредит, выберите «Всё равно установить».";
    $("#btnCancelUpdate").hidden = true;
  } else if (stage === "cancelled") {
    updBusy = false;
    updSetBar("pct", 0);
    st.textContent = "Загрузка отменена";
    $("#btnCancelUpdate").hidden = true;
    $("#btnDoUpdate").disabled = false;
  } else if (stage === "done") {
    updBusy = false;
    updSetBar("pct", 100);
    st.textContent = "Готово";
  }
};

window.onUpdateError = function(m){
  setUpdChecking(false);
  updBusy = false;
  const st = $("#updState");
  st.classList.add("err");
  st.textContent = "Ошибка: " + m;
  updSetBar("pct", 0);
  $("#btnCancelUpdate").hidden = true;
  $("#btnDoUpdate").disabled = false;
};

window.onUpdateNeedPermission = function(){
  updBusy = false;
  $("#updState").textContent = "Разрешите установку из «CleanLink», вернитесь назад и нажмите «Скачать и установить» ещё раз.";
  $("#btnCancelUpdate").hidden = true;
  $("#btnDoUpdate").disabled = false;
};

$("#btnClear").addEventListener("click", async () => {
  if (!await uiConfirm("Очистить историю чата «" + (C.name || chatName(C.id) || "Чат") + "» и удалить его файлы?", "Очистить")) return;
  try {
    await api("/api/clear", {
      method: "POST",
      headers: headers({ "Content-Type": "application/json; charset=utf-8" }),
      body: JSON.stringify({ chat: C.id })
    });
    S.last = 0; S.seen.clear(); S.lastDay = ""; S.lastAuthor = "";
    feed.querySelectorAll(".msg,.day").forEach(n => n.remove());
    resetHist();
    showEmpty(true); closeSheets(); toast("История очищена"); pollNow();
  } catch(e){ toast(e.message || "Не получилось"); }
});
$("#toBottom").addEventListener("click", () => { scrollBottom(true); $("#toBottom").classList.remove("on"); });
feed.addEventListener("scroll", () => { if (nearBottom()) $("#toBottom").classList.remove("on"); });

/* заметки: события */
document.querySelectorAll("#tabs button").forEach(b => b.removeEventListener("click", () => {}));
$("#btnDrawer").addEventListener("click", openDrawer);
$("#btnChatBack").addEventListener("click", () => { appBack(); });
document.querySelectorAll("[data-dclose]").forEach(el => el.addEventListener("click", closeDrawer));
$("#dNew").addEventListener("click", newChat);
$("#dNotes").addEventListener("click", () => { setView("notes"); closeDrawer(); });
$("#dNews").addEventListener("click", () => { openNews(); closeDrawer(); });
$("#newsOpenExt").addEventListener("click", () => goUrl(NEWS_URL));

/* фильтры чатов */
document.querySelectorAll("#chatFilters .chatfilter").forEach((b) => {
  b.addEventListener("click", () => setChatFilter(b.dataset.filter));
});
setChatFilter(CHAT_FILTER);

/* локальные чаты в сети обновляем, пока открыт список чатов */
setInterval(function(){
  if (VIEW !== "chats" || isCloudView() || LAN.loading) return;
  loadLanChats().then(function(){
    if (VIEW === "chats") { renderHomeChats(); updateHomeHead(); }
  });
}, 20000);
setInterval(function(){
  if (document.visibilityState === "visible") ensurePhoneLink();
}, 30000);

/* профиль */
$("#profClose").addEventListener("click", () => closeProfile());
$("#profRename").addEventListener("click", renameProfile);
const awLanBtn = $("#awLan");
if (awLanBtn) awLanBtn.addEventListener("click", openLanFromApproval);
$("#replyCancel").addEventListener("click", cancelReply);

/* меню сообщения */
$("#msgMenu").addEventListener("click", async (e) => {
  if (e.target.closest && e.target.closest("[data-mmclose]")) { closeMessageMenu(); return; }
  const b = e.target.closest ? e.target.closest("[data-mm]") : null;
  if (!b) return;
  const m = messageById(msgMenuId);
  const act = b.dataset.mm;
  closeMessageMenu();
  if (!m) return;
  if (act === "copy") copyMessage(m);
  else if (act === "reply") startReply(m);
  else if (act === "delete") deleteMessage(m);
  else if (act === "edit") editMessage(m);
  else if (act === "forward") openForwardSheet(m);
  else if (act === "select") selEnter(m.id);
});

/* нижнее меню: клики и навигация с пульта/клавиатуры */
document.querySelectorAll("#tabBar .tabitem").forEach((b) => {
  b.addEventListener("click", () => switchTab(b.dataset.tab));
});
document.addEventListener("keydown", (e) => {
  const items = Array.prototype.slice.call(document.querySelectorAll("#tabBar .tabitem"));
  const i = items.indexOf(document.activeElement);
  if (i >= 0){
    if (e.key === "ArrowRight"){ e.preventDefault(); items[Math.min(items.length - 1, i + 1)].focus(); return; }
    if (e.key === "ArrowLeft"){ e.preventDefault(); items[Math.max(0, i - 1)].focus(); return; }
  }
  if (e.altKey && e.key === "ArrowLeft"){
    if (appBack()) e.preventDefault();
    return;
  }
});
window.addEventListener("resize", () => {
  if (isHomeTab(VIEW)) selectHomePage(VIEW, false);
  updateComposerSpace();
});

$("#btnShare").addEventListener("click", openShare);
document.querySelectorAll("[data-sclose]").forEach(el => el.addEventListener("click", () => { $("#shareSheet").hidden = true; }));
document.querySelectorAll("[data-fclose]").forEach(el => el.addEventListener("click", () => { closeForwardSheet(); }));
document.querySelectorAll("[data-nclose]").forEach(el => el.addEventListener("click", () => { closeNewChatSheet(); }));
document.querySelectorAll("[data-mclose]").forEach(el => el.addEventListener("click", () => { closeMediaMenu(); }));
const fwdGoBtn = $("#fwdGo");
if (fwdGoBtn) fwdGoBtn.addEventListener("click", function(){ doForward(); });
const titleEl = $("#titleText");
if (titleEl) titleEl.addEventListener("click", function(){ openChatInfo(); });
const ciBackBtn = $("#ciBack");
if (ciBackBtn) ciBackBtn.addEventListener("click", closeChatInfo);
const ciSaveBtn = $("#ciSaveName");
if (ciSaveBtn) ciSaveBtn.addEventListener("click", function(){ ciSaveName(); });
const ciClearBtn = $("#ciClear");
if (ciClearBtn) ciClearBtn.addEventListener("click", function(){ ciClear(); });
const ciDelBtn = $("#ciDelete");
if (ciDelBtn) ciDelBtn.addEventListener("click", function(){ ciDelete(); });
$("#shareCopy").addEventListener("click", async () => {
  if (!currentShareUrl) return;
  toast(await copyText(currentShareUrl) ? "Ссылка скопирована" : "Не удалось");
});
$("#shareHotspot").addEventListener("click", () => {
  $("#hotspotText").textContent = "Включаю точку доступа…";
  try { Native.startHotspot(); }
  catch(e) { $("#hotspotText").textContent = "На этом устройстве недоступно — подключите гостя к этой же Wi-Fi."; }
});
window.onHotspot = function(json){
  let d = null;
  try { d = JSON.parse(json); } catch(e){}
  if (!d || !d.ssid) {
    $("#hotspotText").textContent = "Не удалось включить точку доступа. Подключите гостя к этой же Wi-Fi.";
    return;
  }
  drawQrTo($("#wifiQr"), "WIFI:T:WPA;S:" + d.ssid + ";P:" + d.pass + ";;");
  $("#hotspotBox").hidden = false;
  $("#hotspotText").textContent = "Сеть: " + d.ssid + " · пароль: " + d.pass;
  if (d.ip) {
    const base = "http://" + d.ip + (d.port == 80 ? "" : ":" + d.port);
    currentShareUrl = base + "/?token=" + encodeURIComponent(currentToken);
    $("#shareUrl").textContent = currentShareUrl.replace(/^https?:\/\//, "");
    drawQrTo($("#shareQr"), currentShareUrl);
  }
};

/* свайп слева направо = «назад» (из чата/настроек к списку).
   На главной жест намеренно ничего не делает и не закрывает приложение.
   Стартовая зона шире края: у самого края системный жест Android перехватывает
   событие, поэтому свайп из левой части экрана срабатывает надёжнее. */
let swipe = null;
function swipeBackAvailable(){
  if (document.body.classList.contains("in-chat")) return true;
  const sc = $("#settingsScreen");
  if (sc && !sc.hidden) return true;
  return ["#cloudInfo", "#localNet", "#localServer", "#deviceDetail", "#connInfo", "#editor"]
    .some((s) => { const x = $(s); return x && !x.hidden; });
}
document.addEventListener("touchstart", (e) => {
  if (e.touches.length !== 1) return;
  if (!swipeBackAvailable()) return;
  const t = e.touches[0];
  const el = e.target;
  if (el && el.closest && el.closest("input,textarea,select,video,audio,[contenteditable='true']")) return;
  if (t.clientX <= Math.max(90, window.innerWidth * 0.4)) {
    swipe = { x: t.clientX, y: t.clientY };
  }
}, { passive: true });
document.addEventListener("touchend", (e) => {
  if (!swipe) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - swipe.x;
  const dy = Math.abs(t.clientY - swipe.y);
  swipe = null;
  if (dx > 64 && dy < 80 && dx > dy * 1.5) appBack();
}, { passive: true });
$("#btnNewNote").addEventListener("click", newNote);
$("#noteSearch").addEventListener("input", (e) => { N.filter = e.target.value; renderNotes(); });
$("#edTitle").addEventListener("input", scheduleSave);
$("#edBody").addEventListener("input", scheduleSave);
$("#edBack").addEventListener("click", closeEditor);
$("#edDel").addEventListener("click", async () => {
  const n = N.editing;
  if (!n) return;
  if (!await uiConfirm("Удалить заметку «" + noteTitle(n) + "»?", "Удалить")) return;
  clearTimeout(N.saveTimer);
  N.dirty = false; N.editing = null;
  $("#editor").hidden = true;
  try { await Notes.remove(n.id); } catch(e){}
  N.meta = N.meta.filter(m => m.id !== n.id);
  renderNotes(); loadNotes(); toast("Удалено");
});
$("#edPush").addEventListener("click", async () => {
  await flushNote();
  const n = N.editing;
  if (!n) return;
  try {
    const res = await api("/api/notes/import", {
      method: "POST", headers: headers({ "Content-Type": "application/json; charset=utf-8" }),
      body: JSON.stringify({ notes: [{ id: n.id, title: n.title || "", body: n.body || "", updated: n.updated }] })
    });
    toast(res.added ? "Отправлено на ПК" : "На ПК уже есть эта версия");
  } catch(e){ toast("Не получилось: " + (e.message || "нет связи")); }
});

/* синхронизация: события */
$("#btnSync").addEventListener("click", openSync);
$("#syncSeg").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-dir]");
  if (!b) return;
  document.querySelectorAll("#syncSeg button").forEach(x => x.classList.toggle("on", x === b));
  SY.dir = b.dataset.dir;
  SY.picked = new Set();
  await buildSyncList();
});
$("#syncAll").addEventListener("change", (e) => {
  const on = e.target.checked;
  document.querySelectorAll("#syncList input").forEach(inp => {
    inp.checked = on;
    if (on) SY.picked.add(inp.value); else SY.picked.delete(inp.value);
  });
  updateSyncButton();
});
$("#syncGo").addEventListener("click", doSync);
$("#btnAskPhone").addEventListener("click", async () => {
  try { await api("/api/sync/ask", { method: "POST" }); toast("Запрос отправлен. Откройте приложение на телефоне", 4000); }
  catch(e){ toast("Не получилось: " + (e.message || "нет связи")); }
});

/* подключение */
$("#btnDiscover").addEventListener("click", () => {
  if (!NATIVE) return;
  $("#srvStatus").textContent = "ищу ПК в сети…";
  Native.discover();
});
$("#btnDiscover2").addEventListener("click", () => { $("#srvStatus").textContent = "ищу ПК…"; Native.discover(); });
$("#btnConnect").addEventListener("click", () => connectTo($("#srvInput").value));
$("#srvInput").addEventListener("keydown", (e) => { if (e.key === "Enter") connectTo($("#srvInput").value); });
$("#btnReconnect").addEventListener("click", () => {
  const v = $("#srvEdit").value.trim();
  closeSheets();
  if (!v) {
    try { Native.setServer(""); } catch(e){}
    LS.del("lc.server");
    location.reload();
    return;
  }
  connectTo(v);
});

/* --- подтверждение новых устройств на телефоне: карточка на главной --- */
const PENDING = { device: null, busy: false, notified: "" };
function updateApproveFull(){
  const el = $("#approveFull");
  if (!el) return;
  const d = PENDING.device;
  if (!d) { el.hidden = true; el.classList.remove("on"); return; }
  el.hidden = false;
  el.classList.add("on");
  const name = d.name || "Устройство";
  if ($("#afText")) $("#afText").textContent = "«" + name + "» просит доступ к чатам";
  if ($("#afDev")) {
    const when = d.ts ? new Date(Number(d.ts)).toLocaleString() : "";
    $("#afDev").textContent = [d.id ? ("ID: " + d.id) : "", when].filter(Boolean).join(" · ");
  }
  const ok = $("#afAllow"), no = $("#afDeny");
  if (ok) ok.onclick = function(){ approvePending(d.id, true); };
  if (no) no.onclick = function(){ approvePending(d.id, false); };
}
function renderPendingCard(){
  const box = $("#pendingCard");
  if (!box) return;
  updateApproveFull();
  const d = PENDING.device;
  if (!d) { box.hidden = true; box.innerHTML = ""; return; }
  const name = d.name || "Устройство";
  box.hidden = false;
  box.innerHTML = "";
  const t = document.createElement("div"); t.className = "pt"; t.textContent = "Запрос на подключение";
  const n = document.createElement("div"); n.className = "pn";
  n.textContent = "«" + name + "» просит доступ к чатам. Это вы?";
  const act = document.createElement("div"); act.className = "pact";
  const ok = document.createElement("button"); ok.type = "button"; ok.className = "ok"; ok.textContent = "Подтвердить";
  const no = document.createElement("button"); no.type = "button"; no.className = "no"; no.textContent = "Отклонить";
  ok.addEventListener("click", function(){ approvePending(d.id, true); });
  no.addEventListener("click", function(){ approvePending(d.id, false); });
  act.appendChild(ok); act.appendChild(no);
  box.appendChild(t); box.appendChild(n); box.appendChild(act);
}
async function approvePending(id, allow){
  if (PENDING.busy) return;
  PENDING.busy = true;
  try {
    await api("/api/approve", {
      method: "POST",
      headers: headers({ "Content-Type": "application/json; charset=utf-8" }),
      body: JSON.stringify({ id: id, allow: !!allow })
    });
  } catch(e){}
  PENDING.busy = false;
  PENDING.device = null;
  renderPendingCard();
  toast(allow ? "Устройство подключено" : "Запрос отклонён");
  setTimeout(checkPendingDevices, 500);
}
async function checkPendingDevices(){
  if (!NATIVE || !isServerApp()) return;
  try {
    const r = await api("/api/pending");
    const list = (r && r.devices) || [];
    const d = list[0] || null;
    const was = PENDING.device ? PENDING.device.id : "";
    PENDING.device = d;
    renderPendingCard();
    if (d && d.id !== was && PENDING.notified !== d.id) {
      PENDING.notified = d.id;
      if (window.Native && typeof Native.notifyApproval === "function") {
        try { Native.notifyApproval(d.name || "Устройство", d.id || ""); } catch(e){}
      }
      toast("Устройство «" + (d.name || "Устройство") + "» просит доступ", 4200);
    }
    if (!d) PENDING.notified = "";
  } catch(e){}
}
setInterval(checkPendingDevices, 3000);

window.onPublish = function(ok){
  const el = $("#pubStatus");
  if (el) el.textContent = ok ? "адрес для входа опубликован" : "не удалось опубликовать адрес";
};
let tvDiscoverTries = 0;
window.onDiscovered = function (json) {
  try {
    const d = typeof json === "string" ? JSON.parse(json) : json;
    if (!d || !d.url) {
      // телевизор ищет телефон сам, несколько попыток подряд
      if (TV && tvDiscoverTries < 6) {
        tvDiscoverTries++;
        setTimeout(() => { try { Native.discover(); } catch(e){} }, 3000);
      }
      if ($("#srvStatus")) $("#srvStatus").textContent = "Телефон не найден. Проверьте, что он в той же Wi-Fi.";
      return;
    }
    tvDiscoverTries = 99;
    if ($("#srvInput")) $("#srvInput").value = d.url;
    if ($("#srvStatus")) $("#srvStatus").textContent = "найден: " + d.name + " — " + d.url;
    connectTo(d.url);
  } catch(e){}
};

/* drag & drop */
let dragDepth = 0;
window.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; $("#drop").classList.add("on"); });
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $("#drop").classList.remove("on"); });
window.addEventListener("drop", (e) => {
  e.preventDefault(); dragDepth = 0; $("#drop").classList.remove("on");
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) askCaptionAndUpload(e.dataTransfer.files);
});
document.addEventListener("paste", (e) => {
  if (e.target === ta) return;
  const files = e.clipboardData && e.clipboardData.files;
  if (files && files.length) { e.preventDefault(); showPasteTray(files); return; }
  const text = e.clipboardData && e.clipboardData.getData("text");
  if (text && VIEW === "chat") { e.preventDefault(); ta.value += text; autosize(); updateSend(); ta.focus(); }
});
document.addEventListener("visibilitychange", () => {
  if (NATIVE && window.Native && typeof Native.setAppForeground === "function") {
    try { Native.setAppForeground(document.visibilityState !== "hidden"); } catch(e){}
  }
  if (document.visibilityState === "visible") {
    document.title = "CleanLink";
    pollNow();
    loadChatState();
    if (!document.body.classList.contains("in-chat")) refreshChatsHome();
  }
});
window.addEventListener("online", () => pollNow());
/* тап по локальному уведомлению: Activity вызывает этот обработчик после загрузки */
function openNativeChatById(chatId){
  const id = String(chatId);
  const local = (C.list || []).find(function(x){ return x && String(x.id) === id; });
  if (local) {
    MODE = "local";
    document.body.classList.remove("cloudmode");
    openChat(local.id);
    return true;
  }
  const cloud = (CLOUD.chats || []).find(function(x){ return x && String(x.id) === id; });
  if (cloud) {
    MODE = "cloud";
    document.body.classList.add("cloudmode");
    openCloudChat(cloud.id);
    return true;
  }
  return false;
}
window.onNativeOpenChat = function(chatId){
  try {
    if (chatId == null) return;
    if (openNativeChatById(chatId)) return;
    let tries = 0;
    const t = setInterval(function(){
      tries++;
      let ok = false;
      try { ok = openNativeChatById(chatId); } catch(e){}
      if (ok || tries >= 10) clearInterval(t);
    }, 500);
  } catch(e){}
};
window.onNativeRoute = function(route){
  try {
    route = String(route == null ? "" : route);
    if (route.indexOf("chat:") === 0) { window.onNativeOpenChat(route.slice(5)); return; }
    if (route === "approval") { checkPendingDevices(); return; }
  } catch(e){}
};

/* ============================ экран подключения ============================ */
function drawConnQr(url){
  const box = $("#ciQrBox");
  if (!url || typeof qrcode === "undefined") { box.classList.remove("on"); return; }
  try {
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    const n = qr.getModuleCount();
    const cv = $("#ciQr");
    const px = Math.floor(cv.width / (n + 8));
    const off = Math.floor((cv.width - px * n) / 2);
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "#000";
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (qr.isDark(r, c)) ctx.fillRect(off + c * px, off + r * px, px, px);
    box.classList.add("on");
  } catch(e) { box.classList.remove("on"); }
}

function openConnInfo(){
  if (!NATIVE) return;
  const u = (Native.serverUrl ? Native.serverUrl() : "") || "";
  const uip = (Native.serverUrlIp ? Native.serverUrlIp() : "") || "";
  $("#ciLocal").textContent = u ? u.replace(/^https?:\/\//, "") : "—";
  $("#ciIp").textContent = uip ? uip.replace(/^https?:\/\//, "") : "—";
  $("#ciCopyLocal").onclick = async () => toast(await copyText(u) ? "Адрес скопирован" : "Не удалось");
  $("#ciCopyIp").onclick = async () => toast(await copyText(uip) ? "Адрес скопирован" : "Не удалось");
  $("#connInfo").hidden = false;
  drawConnQr(uip || u);
}

$("#btnConn").addEventListener("click", openConnInfo);
$("#ciBack").addEventListener("click", () => { $("#connInfo").hidden = true; });

/* ============================ старт ============================ */
if (NATIVE) { $("#btnQr").hidden = true; $("#pcAddr").hidden = true; $("#srvRow").hidden = false; $("#pinRow").hidden = false; }
else {
  const link = document.createElement("link");
  link.rel = "manifest"; link.href = "./manifest.webmanifest";
  document.head.appendChild(link);
  // офлайн-оболочка: service worker только на HTTPS и localhost
  try {
    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("./sw.js").catch(function(){});
    }
  } catch(e){}
  $("#srvRow").hidden = false;
  $("#srvLabel").textContent = "Сервер (пусто — этот компьютер):";
  $("#emptyText").textContent = "Скидывайте сюда ссылки и файлы — они появятся на всех устройствах в этой сети.";
}
if (NATIVE) {
  $("#emptyText").textContent = "Сообщения и файлы сохраняются на телефоне — их увидят подключённые компьютеры.";
  try { $("#srvShow").textContent = (API || "").indexOf("127.0.0.1") >= 0 ? "на телефоне" : (API || "этот компьютер"); } catch(e){}
}

let appStarted = false;
/* 5.91: прогрев первых страниц всех чатов под логотипом */
async function bootPrefetch(){
  const items = [];
  const seen = new Set();
  function add(list, src){
    (list || []).forEach(function(c){
      if (!c || !c.id) return;
      const k = src + ":" + c.id;
      if (seen.has(k)) return;
      seen.add(k);
      items.push({ c: c, src: src });
    });
  }
  const phoneOk = !!API || (typeof isServerApp === "function" && isServerApp())
    || (typeof isLocalPage === "function" && isLocalPage());
  if (phoneOk) add(C.list, "phone");
  if (CLOUD.token) add(CLOUD.chats, "cloud");
  const cur = LS.get("lc.chat", "");
  items.sort(function(a, b){
    const ac = (a.c.id === cur) ? 1 : 0, bc = (b.c.id === cur) ? 1 : 0;
    if (ac !== bc) return bc - ac;
    return Number(b.c.last || 0) - Number(a.c.last || 0);
  });
  const list = items.slice(0, 40);
  BOOT.total = list.length;
  BOOT.n = 0;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    bootText("Загружаю чаты… " + (i + 1) + "/" + list.length);
    try {
      const call = it.src === "cloud" ? cloudApi : localApi;
      const baseKey = it.src === "cloud"
        ? ("lc.hist:cloud:" + CLOUD.base + ":")
        : ("lc.hist:" + (API || "local") + ":");
      const r = await call("/api/messages?chat=" + encodeURIComponent(it.c.id) + "&since=0&wait=0");
      const msgs = Array.isArray(r && r.messages) ? r.messages : [];
      if (msgs.length) {
        LS.set(baseKey + it.c.id, JSON.stringify({
          epoch: r.epoch || 0, last: r.last || 0,
          msgs: msgs.slice(-Math.min(MAX_CACHE, 60))
        }));
      }
      BOOT.n = i + 1;
    } catch(e) {
      if (S.offline) break;
    }
    await new Promise(function(res){ setTimeout(res, 25); });
  }
  BOOT.prefetch = true;
  bootText("Открываю чат…");
  bootMaybeDone();
}

async function startApp(){
  if (appStarted) return;
  appStarted = true;
  S.running = true;
  if (NATIVE && window.Native && typeof Native.setAppForeground === "function") {
    try { Native.setAppForeground(document.visibilityState !== "hidden"); } catch(e){}
  }
  hideAuth();
  updateLocalItem();
  showEmpty(true);
  autosize(); updateSend();
  try { initChatBg(); } catch(e){}
  setView("chats");
  // сначала показываем кэш, потом обновляем с сервера
  restoreChatsCache();
  restoreStateCache();
  try { renderChats(); renderHomeLists(); } catch(e){}
  await loadInfo();
  BOOT.info = true; bootMaybeDone();
  await loadChats();
  BOOT.chats = true; bootMaybeDone();
  await loadChatState();
  ensurePhoneLink();
  if (!(S.info && S.info.cloud)) {
    if (CLOUD.token) nativeSetCloudSession(CLOUD.token, CLOUD.account);
    await pullCloudFromPhone();
    renderCloudChats();
    if (CLOUD.token) { await loadCloudInfo(); await loadCloudChats(); }
  }
  await bootPrefetch();
  if (AUTH_TOKEN && stayOn() && !getCloudDevice()
      && (AUTH_FROM_URL || LS.get("lc.device.enrollPending") === "1")) {
    try { await enrollCloudDevice(AUTH_TOKEN, "auth"); } catch(e){}
    LS.del("lc.device.enrollPending");
  }
  loadNotes();
  refreshAppVer();
  loadGuests();
  if (PC_WEB) {
    let chatsBusy = false;
    setInterval(async function(){
      if (document.visibilityState === "hidden" || chatsBusy || !S.running) return;
      chatsBusy = true;
      try { await refreshChatsHome(); try { renderChats(); } catch(e){} } catch(e){}
      chatsBusy = false;
    }, 5000);
  }

  /* веб: открыть чат с самым свежим сообщением по времени */
  if (PC_WEB) {
    const savedLocal = LS.get("lc.chat", "");
    const savedCloud = CLOUD.lastChat || LS.get("lc.cloud.chat", "");
    const all = [];
    (C.list || []).forEach(function(c){ if (c && c.id) all.push({ c: c, src: "local" }); });
    (CLOUD.chats || []).forEach(function(c){ if (c && c.id) all.push({ c: c, src: "cloud" }); });
    all.sort(function(a, b){ return (Number(b.c.last || b.c.updated || b.c.ts || 0) - Number(a.c.last || a.c.updated || a.c.ts || 0)); });
    const top = all.find(function(x){ return Number(x.c.last || x.c.updated || x.c.ts || 0) > 0; });
    try {
      if (top) {
        if (top.src === "cloud") { MODE = "cloud"; document.body.classList.add("cloudmode"); }
        else { MODE = "local"; document.body.classList.remove("cloudmode"); }
        await openChat(top.c.id);
      } else if (savedLocal && (C.list || []).some(function(c){ return c && c.id === savedLocal; })) {
        await openChat(savedLocal);
      } else if (savedCloud && (CLOUD.chats || []).some(function(c){ return c && c.id === savedCloud; })) {
        MODE = "cloud"; document.body.classList.add("cloudmode");
        await openChat(savedCloud);
      }
    } catch(e){}
  }
  if (PC_WEB && !BOOT.done) {
    const hasAny = (C.list || []).length || (CLOUD.chats || []).length;
    if (!hasAny) { BOOT.firstChat = true; bootMaybeDone(); }
    else setTimeout(function(){ if (!BOOT.firstChat) { BOOT.firstChat = true; bootMaybeDone(); } }, 2500);
  }
  if (TV && !LS.get("lc.server", "")) {
    setTimeout(() => { try { Native.discover(); } catch(e){} }, 800);
  }
  setInterval(() => { if (!document.body.classList.contains("guest")) loadGuests(); }, 20000);

  /* запрос от ПК «пришли заметки» */
  let askSeen = 0;
  setInterval(async () => {
    if (!NATIVE || !S.connected || !API) return;
    if (S.info && S.info.cloud) return;
    if (MODE === "cloud") return;
    try {
      const r = await api("/api/sync/ask");
      if (r && r.pending && r.askedAt !== askSeen) {
        askSeen = r.askedAt;
        const b = $("#syncBanner");
        if (b) { b.classList.add("on"); b.dataset.ts = String(r.askedAt); }
      }
    } catch(e){}
  }, 6000);
}
async function boot(){
  if (TOKEN) { startApp(); return; }
  if (!AUTH_TOKEN && !CLOUD.token) {
    const ok = await tryDeviceLogin();
    if (ok) { startApp(); return; }
  }
  try {
    const r = await fetch(API + "/api/auth/me", { headers: headers(), cache: "no-store" });
    if (r.ok) {
      const j = await r.json();
      S.account = j.account || null;
      startApp();
      return;
    }
    if (r.status === 401) {
      showAuth(INVITE_CODE ? "register" : "login");
      return;
    }
  } catch(e){}
  startApp();
}

/* одноразовая подсказка */
(function hint(){
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (!mobile || LS.get("lc.hint2", "")) return;
  LS.set("lc.hint2", "1");
  setTimeout(() => { if (!NATIVE) toast("Ярлык: меню браузера → «Добавить на главный экран»", 6500); }, 2500);
})();

/* баннер «ПК просит заметки» */
const bannerEl = document.createElement("div");
bannerEl.className = "banner";
bannerEl.id = "syncBanner";
bannerEl.innerHTML = '<span>ПК просит заметки</span><button id="syncBannerGo">Открыть</button>';
document.body.appendChild(bannerEl);
bannerEl.querySelector("#syncBannerGo").addEventListener("click", () => {
  bannerEl.classList.remove("on");
  openSync();
});

/* «назад»: оверлеи → подстраницы настроек → история экранов.
   На главной всегда true, чтобы Android не закрывал приложение. */
function appBack(){
  if (SEL.on) { try { selExit(); } catch(e){} return true; }
  if ($("#approveFull") && !$("#approveFull").hidden) return true;
  if (!$("#msgMenu").hidden) { closeMessageMenu(); return true; }
  if (!$("#mediaSheet").hidden) { closeMediaSheet(); return true; }
  if (PHONE.cardOpen) { closePhoneCard(); return true; }
  if (!$("#authScreen").hidden) return true;
  if ($("#cloudFallback") && !$("#cloudFallback").hidden) return true;
  if (!$("#cloudMenu").hidden) { closeCloudMenu(); return true; }
  if (!$("#cloudInfo").hidden) { closeCloudInfo(); return true; }
  if (!$("#localServer").hidden) { openSettings(); return true; }
  if ($("#serverMemScreen") && !$("#serverMemScreen").hidden) { closeServerMemory(); return true; }
  if ($("#chatInfoScreen") && !$("#chatInfoScreen").hidden) { closeChatInfo(); return true; }
  if (!$("#serverScreen").hidden) { openAdmin(); return true; }
  if (!$("#adminMsgScreen").hidden) { openAdmin(); return true; }
  if (!$("#adminBgScreen").hidden) { openAdmin(); return true; }
  if (!$("#uiBuilderScreen").hidden) { openAdmin(); return true; }
  if (!$("#adminScreen").hidden) { openSettings(); return true; }
  if (!$("#localNet").hidden) { openSettings(); return true; }
  if (!$("#deviceDetail").hidden) { closeDeviceDetail(); return true; }
  if ($("#imgView").classList.contains("on")) { closeImage(); return true; }
  if (!$("#mediaMenu").hidden) { closeMediaMenu(); return true; }
  if (!$("#newChatSheet").hidden) { closeNewChatSheet(); return true; }
  if (!$("#fwdSheet").hidden) { closeForwardSheet(); return true; }
  if (!$("#shareSheet").hidden) { $("#shareSheet").hidden = true; return true; }
  if (!$("#attachSheet").hidden) { $("#attachSheet").hidden = true; return true; }
  if ($("#drawer").classList.contains("on")) { closeDrawer(); return true; }
  if (!$("#connInfo").hidden) { $("#connInfo").hidden = true; return true; }
  if (!$("#editor").hidden) { closeEditor(); return true; }
  if (($("#cloudSheet") && !$("#cloudSheet").hidden) || ($("#devicesSheet") && !$("#devicesSheet").hidden)) { closeSheets(); return true; }
  if (($("#syncSheet") && !$("#syncSheet").hidden) || !$("#sheet").hidden || !$("#qrModal").hidden
      || !$("#tvModal").hidden || !$("#prompt").hidden || !$("#choice").hidden) {
    closeSheets(); $("#prompt").hidden = true; $("#choice").hidden = true; return true;
  }
  if (!$("#settingsScreen").hidden) {
    const st = navPop();
    if (st && st.type === "settings") openSettings({ restore: true });
    else if (st && st.type === "tab") { closeSettings(false); showHomeTab(st.tab, false); }
    else closeSettings();
    return true;
  }
  if ($("#profileScreen") && !$("#profileScreen").hidden) { closeProfile(); return true; }
  if (VIEW === "chat") { showHomeTab(CHAT_ORIGIN || "chats", true); return true; }
  if (isHomeTab(VIEW)) {
    const st = navPop();
    if (st && st.type === "settings") openSettings({ restore: true });
    else if (st && st.type === "tab") showHomeTab(st.tab, true);
    return true;
  }
  return true;
}

window.onAndroidBack = function(){
  return appBack();
};

/* полноэкранные настройки доступны клиентам (ТВ вызывает по кнопке MENU) */
window.openSettings = openSettings;
updateSettingsVisibility();

initPhoneStatus();
startCloudHeartbeat();

boot();
uiInitBoot();

})();
