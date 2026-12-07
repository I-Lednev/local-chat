/* ---------- конструктор UI ---------- */
const UI_FONTS = {
  system: 'system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif',
  segoe: '"Segoe UI",system-ui,Arial,sans-serif',
  arial: 'Arial,Helvetica,sans-serif',
  georgia: 'Georgia,"Times New Roman",serif',
  mono: 'ui-monospace,Consolas,"Courier New",monospace',
  verdana: 'Verdana,Geneva,sans-serif'
};
const UI_DEFAULTS = {
  font: "system", fontSize: 15, fontWeight: 400, italic: false, lineHeight: 1.45,
  text: "#e7edf4", muted: "#8b98a8", bgApp: "#0f1620", bg: "#0b0f14",
  panel: "#141c26", line: "#1e2836", accent: "#4c9aff", accent2: "#2f7cf6",
  bubble: "#1a232f", own: "#1f5dbb", radius: 16, bubblePadX: 12, bubblePadY: 8,
  feedPad: 22, elements: {}, pcSide: 384, scale: 1, brandLogo: "", texts: {}
};
const UI_WIDTH_ONLY = {
  "#feed .msg:not(.own) .bubble": 1,
  "#feed .msg.own .bubble": 1
};
/* Поля ввода растут по содержимому: размеры из шаблона им не применяем. */
const UI_AUTO_HEIGHT = { "#input": 1, "#msCaption": 1 };
const UI_BUBBLE_SELS = ["#feed .msg:not(.own) .bubble", "#feed .msg.own .bubble"];
const UI_TEXT_DEFAULTS = {
  "#authTitle": "CleanLink Cloud",
  "#authSub": "Облачный чат — вход по аккаунту",
  "#homeBrandName": "CleanLink"
};
const UI_CAPTION_SELS = ["#feed .time","#feed .who","#feed .bubble .fname","#feed .bubble .fsize","#feed .bubble .linkcard .ln","#feed .bubble .linkcard .lu","#feed .bubble .octext","#feed .bubble .rq-text","#feed .bubble .msize"];
const UI_CHAT_TEXT = [
  "#feed .msg:not(.own) .bubble",
  "#feed .msg.own .bubble",
  "#input",
  "#feed .time",
  "#feed .who",
  "#feed .bubble a",
  "#feed .bubble .fname",
  "#feed .bubble .fsize",
  "#feed .bubble .linkcard .ln",
  "#feed .bubble .linkcard .lu",
  "#feed .bubble .linkcard a.open",
  "#feed .bubble .ocstatus .octext",
  "#feed .bubble .replyquote .rq-name",
  "#feed .bubble .replyquote .rq-text",
  "#feed .bubble .msize"
];
function uiBubblePeer(sel){
  if (sel === UI_BUBBLE_SELS[0]) return UI_BUBBLE_SELS[1];
  if (sel === UI_BUBBLE_SELS[1]) return UI_BUBBLE_SELS[0];
  return "";
}
function uiPxNum(v){
  const s = String(v == null ? "" : v);
  if (s.indexOf("%") >= 0) return 0;
  const n = parseFloat(s);
  return isFinite(n) ? n : 0;
}
function uiNoDrag(sel){ return String(sel || "").indexOf("#feed") === 0; }
let uiValues = uiMerge(null);
let uiTemplates = [];
let uiSelectedId = 0;
let uiScope = "web";
function uiDeviceScope(){
  // 5.68: телефон использует веб-шаблон (отдельного профиля «Телефон» больше нет).
  return TV ? "tv" : "web";
}
function uiCacheKey(scope){ return "lc.ui.template." + scope; }
function uiLocalGet(scope){
  try { const raw = LS.get(uiCacheKey(scope), ""); return raw ? JSON.parse(raw) : null; } catch(e){ return null; }
}
function uiLocalSet(scope, values){
  try { LS.set(uiCacheKey(scope), JSON.stringify(values || {})); } catch(e){}
}
/* 5.89: единый шаблон — сервер главный, локальные правки ждут отправки */
function uiPendingKey(scope){ return "lc.ui.pending." + scope; }
function uiPendingGet(scope){
  try { const raw = LS.get(uiPendingKey(scope), ""); return raw ? JSON.parse(raw) : null; } catch(e){ return null; }
}
function uiPendingSet(scope, values){
  try { LS.set(uiPendingKey(scope), JSON.stringify(values || {})); } catch(e){}
}
function uiPendingClear(scope){
  try { LS.del(uiPendingKey(scope)); } catch(e){}
}
function uiCloudDiffers(){
  try {
    return !!(typeof CLOUD !== "undefined" && CLOUD && CLOUD.token && CLOUD.base)
      && String(CLOUD.base).replace(/\/+$/, "") !== String(reqBase()).replace(/\/+$/, "");
  } catch(e){ return false; }
}
async function uiTplGet(scope){
  const path = "/api/ui-templates?scope=" + encodeURIComponent(scope);
  if (uiCloudDiffers()) {
    try {
      const r = await cloudApi(path);
      if (r && Array.isArray(r.templates) && r.templates.length) return r;
    } catch(e){}
  }
  return await api(path);
}
function uiSettle(promises){
  return Promise.all(promises.map(function(p){
    return p.then(
      function(v){ return { status: "fulfilled", value: v }; },
      function(e){ return { status: "rejected", reason: e }; }
    );
  }));
}
function uiJsonHeaders(cloud){
  const ctype = { "Content-Type": "application/json; charset=utf-8" };
  return cloud ? Object.assign(ctype, cloudHeaders()) : Object.assign(ctype, headers());
}
async function uiTplPost(payload){
  const body = JSON.stringify(payload);
  const jobs = [api("/api/ui-templates", { method: "POST", headers: uiJsonHeaders(false), body: body })];
  if (uiCloudDiffers()) jobs.push(cloudApi("/api/ui-templates", { method: "POST", headers: uiJsonHeaders(true), body: body }));
  const res = await uiSettle(jobs);
  const ok = res.filter(function(r){ return r.status === "fulfilled"; });
  if (!ok.length) {
    const bad = res.find(function(r){ return r.status === "rejected"; });
    throw (bad && bad.reason) || new Error("save failed");
  }
  return ok[0].value || null;
}
async function uiTplActivate(scope, id){
  const body = JSON.stringify({ scope: scope, id: id });
  const jobs = [api("/api/ui-templates/activate", { method: "POST", headers: uiJsonHeaders(false), body: body })];
  if (uiCloudDiffers()) jobs.push(cloudApi("/api/ui-templates/activate", { method: "POST", headers: uiJsonHeaders(true), body: body }));
  try { await uiSettle(jobs); } catch(e){}
}
function uiSetStatus(text){
  const h = $("#uiHint");
  if (h) h.textContent = text;
}
function uiSanitizeValues(v){
  const o = Object.assign({}, UI_DEFAULTS, v || {});
  o.elements = {};
  o.brandLogo = "";
  o.texts = {};
  const maxW = Math.max(120, (window.innerWidth || 1200) - 8);
  const maxH = Math.max(80, (window.innerHeight || 800) - 8);
  let allowed = null;
  try { allowed = new Set(UI_ELEMENTS.map(function(x){ return x.sel; }).concat(UI_CHAT_TEXT)); } catch(e){ allowed = new Set(UI_CHAT_TEXT); }
  const src = (v && v.elements) || {};
  Object.keys(src).forEach(function(sel){
    if (allowed && !allowed.has(sel)) return;
    const st = src[sel];
    if (!st || typeof st !== "object") return;
    const out = {};
    Object.keys(st).forEach(function(k){
      if (/^(position|top|left|right|bottom|z-index|display|visibility|float|clear)$/.test(k)) return;
      if (UI_AUTO_HEIGHT[sel] && /^(width|height|min-width|min-height|max-width|max-height)$/.test(k)) return;
      let val = st[k];
      if (val == null || val === "") return;
      if (k === "max-width" || k === "max-height") {
        if (val === "none") { out[k] = "none"; return; }
      }
      if (/^(width|height|min-width|min-height|max-width|max-height)$/.test(k)) {
        if (UI_WIDTH_ONLY[sel] && /height/.test(k)) return;
        const n = parseFloat(val);
        if (!isFinite(n)) return;
        const lim = /width/.test(k) ? maxW : maxH;
        if (n > lim * 1.5) return;
        if (String(val).indexOf("%") >= 0) val = Math.max(1, Math.min(100, n)) + "%";
        else val = Math.max(8, Math.min(lim, Math.round(n))) + "px";
      } else if (k === "font-size") {
        const n = parseFloat(val);
        if (!isFinite(n) || n > 48) return;
        val = Math.max(6, Math.min(48, Math.round(n))) + "px";
      } else if (k === "transform") {
        if (uiNoDrag(sel)) return;
        const m = String(val).match(/translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px/);
        if (!m) return;
        const tx = Number(m[1]), ty = Number(m[2]);
        if (Math.abs(tx) > maxW * 0.75 || Math.abs(ty) > maxH * 0.75) return;
        val = "translate(" + Math.round(tx) + "px," + Math.round(ty) + "px)";
      } else if (/^(padding|margin|border-radius)$/.test(k)) {
        const m = String(val).match(/^(-?\d+(?:\.\d+)?)px$/);
        if (m) val = Math.max(0, Math.min(200, Math.round(Number(m[1])))) + "px";
      } else if (typeof val === "string" && val.length > 200) {
        return;
      }
      out[k] = val;
    });
    if (UI_WIDTH_ONLY[sel] && out.width) { out["max-width"] = out.width; delete out.width; }
    if (Object.keys(out).length) o.elements[sel] = out;
  });
  const ba = o.elements[UI_BUBBLE_SELS[0]] || null;
  const bb = o.elements[UI_BUBBLE_SELS[1]] || null;
  if (ba || bb) {
    const fs = Math.max(uiPxNum(ba && ba["font-size"]), uiPxNum(bb && bb["font-size"]));
    if (fs) {
      const a = ba || (o.elements[UI_BUBBLE_SELS[0]] = {});
      const b = bb || (o.elements[UI_BUBBLE_SELS[1]] = {});
      a["font-size"] = Math.max(6, Math.min(48, Math.round(fs))) + "px";
      b["font-size"] = a["font-size"];
    }
    const w = Math.max(uiPxNum(ba && ba.width), uiPxNum(bb && bb.width));
    if (w) {
      const a = ba || (o.elements[UI_BUBBLE_SELS[0]] = {});
      const b = bb || (o.elements[UI_BUBBLE_SELS[1]] = {});
      const wv = Math.max(8, Math.min(maxW, Math.round(w))) + "px";
      [a, b].forEach(function(st){
        st.width = wv;
        st["max-width"] = "none";
        delete st.height;
        delete st["min-height"];
        delete st["max-height"];
      });
    }
  }
  const bl = String((v && v.brandLogo) || "");
  if ((bl.indexOf("data:image/") === 0 && bl.length < 400000) || /^https?:\/\//i.test(bl)) o.brandLogo = bl;
  const tx = (v && v.texts) || {};
  Object.keys(UI_TEXT_DEFAULTS).forEach(function(sel){
    const t = tx[sel];
    if (typeof t === "string" && t.trim()) o.texts[sel] = t.slice(0, 80);
  });
  let gFam = "", gWeight = "", gStyle = "";
  UI_CHAT_TEXT.forEach(function(sel){
    const st = o.elements[sel];
    if (!st) return;
    if (!gFam && st["font-family"]) gFam = st["font-family"];
    if (!gWeight && st["font-weight"]) gWeight = st["font-weight"];
    if (!gStyle && st["font-style"]) gStyle = st["font-style"];
  });
  if (gFam || gWeight || gStyle) {
    UI_CHAT_TEXT.forEach(function(sel){
      const st = o.elements[sel] || (o.elements[sel] = {});
      if (gFam) st["font-family"] = gFam;
      if (gWeight) st["font-weight"] = gWeight;
      if (gStyle) st["font-style"] = gStyle;
    });
  }
  o.pcSide = Math.max(280, Math.min(520, Number(o.pcSide) || 384));
  o.scale = Math.max(0.8, Math.min(1.5, Number(o.scale) || 1));
  return o;
}
function uiMerge(v){ return uiSanitizeValues(v); }
const UI_ELEMENTS = [
  { sel: "#chatHeader", name: "Шапка чата" },
  { sel: "#chatHeader .titles", name: "Плашка названия" },
  { sel: "#chatHeader h1", name: "Название чата" },
  { sel: "#chatHeader .sub", name: "Статус чата" },
  { sel: "#btnChatBack", name: "Кнопка «Назад»" },
  { sel: "#chatHeader .ibtn", name: "Кнопка в шапке" },
  { sel: "#btnShare", name: "Кнопка «Поделиться»" },
  { sel: "#btnQr", name: "Кнопка QR" },
  { sel: "#chatHeader .hbtns", name: "Кнопки справа" },
  { sel: "#feed .msg:not(.own) .bubble", name: "Входящий пузырь" },
  { sel: "#feed .msg.own .bubble", name: "Исходящий пузырь" },
  { sel: "#feed .msg", name: "Сообщение" },
  { sel: "#feed .msg .col", name: "Колонка сообщения" },
  { sel: "#feed .bubble a", name: "Ссылка" },
  { sel: "#feed .bubble .thumb", name: "Картинка" },
  { sel: "#feed .bubble .filecard", name: "Файл" },
  { sel: "#feed .bubble .linkcard", name: "Карточка ссылки" },
  { sel: "#feed .bubble .ocstatus", name: "Статус" },
  { sel: "#feed .bubble .ocmeta", name: "Метаданные" },
  { sel: "#feed .time", name: "Время сообщения" },
  { sel: "#feed .who", name: "Имя отправителя" },
  { sel: "#feed .msg .ava", name: "Кружок отправителя" },
  { sel: "#feed .bubble .msize", name: "Размер вложения" },
  { sel: "#feed .bubble .caption", name: "Подпись к фото" },
  { sel: "#composer", name: "Панель ввода" },
  { sel: "#input", name: "Поле ввода" },
  { sel: "#btnSend", name: "Кнопка отправки" },
  { sel: "#btnAttach", name: "Кнопка вложения" },
  { sel: "#tabBar", name: "Нижнее меню" },
  { sel: "#tabBar .tabitem", name: "Кнопка меню" },
  { sel: ".homehead", name: "Шапка главной" },
  { sel: ".homecard", name: "Карточка чата" },
  { sel: ".homeavatar", name: "Аватар" },
  { sel: ".homename", name: "Название в списке" },
  { sel: ".homesub2", name: "Превью сообщения" },
  { sel: ".sethead", name: "Шапка настроек" },
  { sel: ".setrow", name: "Строка настроек" },
  { sel: ".settitle", name: "Заголовок экрана" },
  { sel: "#authLogo", name: "Логотип входа" },
  { sel: "#authTitle", name: "Заголовок входа" },
  { sel: "#authSub", name: "Подзаголовок входа" },
  { sel: "#homeBrand", name: "Логотип на главной" },
  { sel: "#homeBrandName", name: "Текст CleanLink" },
  { sel: "#feed .bubble .fname", name: "Имя файла" },
  { sel: "#feed .bubble .fsize", name: "Размер файла" },
  { sel: "#feed .bubble .linkcard .ln", name: "Название ссылки" },
  { sel: "#feed .bubble .linkcard .lu", name: "Адрес ссылки" },
  { sel: "#feed .bubble .ocstatus .octext", name: "Текст статуса" },
  { sel: "#feed .bubble .replyquote .rq-text", name: "Текст цитаты" }
];
function uiApplyElementStyles(elements){
  const tag = $("#uiElements");
  if (!tag) return;
  const allowed = new Set(UI_ELEMENTS.map(function(x){ return x.sel; }).concat(UI_CHAT_TEXT));
  let css = "";
  Object.keys(elements || {}).forEach(function(sel){
    if (!allowed.has(sel)) return;
    const st = elements[sel] || {};
    const wonly = !!UI_WIDTH_ONLY[sel];
    let props = "";
    Object.keys(st).forEach(function(k){
      if (wonly && /height/.test(k)) return;
      if (UI_AUTO_HEIGHT[sel] && /^(width|height|min-width|min-height|max-width|max-height)$/.test(k)) return;
      if (uiNoDrag(sel) && k === "transform") return;
      props += k + ":" + String(st[k]) + "!important;";
      if (wonly && k === "width" && !st["max-width"]) props += "max-width:none!important;";
    });
    if (wonly) props += "height:auto!important;max-height:none!important;width:fit-content!important;";
    if (props) css += sel + "{" + props + "}";
  });
  tag.textContent = css;
}
function uiApply(values){
  const v = uiMerge(values);
  const r = document.documentElement.style;
  r.setProperty("--ui-font", UI_FONTS[v.font] || UI_FONTS.system);
  r.setProperty("--ui-font-size", Number(v.fontSize) + "px");
  r.setProperty("--ui-font-style", v.italic ? "italic" : "normal");
  r.setProperty("--ui-font-weight", String(v.fontWeight));
  r.setProperty("--ui-line-height", String(v.lineHeight));
  r.setProperty("--ui-radius", Number(v.radius) + "px");
  r.setProperty("--ui-bubble-px", Number(v.bubblePadX) + "px");
  r.setProperty("--ui-bubble-py", Number(v.bubblePadY) + "px");
  r.setProperty("--ui-feed-pad", Number(v.feedPad) + "px");
  r.setProperty("--txt", v.text);
  r.setProperty("--mute", v.muted);
  r.setProperty("--bg", v.bg);
  r.setProperty("--bg2", v.bg);
  r.setProperty("--panel", v.panel);
  r.setProperty("--line", v.line);
  r.setProperty("--accent", v.accent);
  r.setProperty("--accent2", v.accent2);
  r.setProperty("--bubble", v.bubble);
  r.setProperty("--ui-own", v.own);
  r.setProperty("--ui-bg-app", v.bgApp);
  r.setProperty("--pc-side", Number(v.pcSide || 384) + "px");
  r.setProperty("--ui-scale", String(v.scale || 1));
  uiApplyElementStyles(v.elements || {});
  uiApplyBrand(v.brandLogo);
  uiApplyTexts(v.texts || {});
}
function uiApplyBrand(logo){
  ["#authLogo", "#homeBrand"].forEach(function(sel){
    const box = $(sel);
    if (!box) return;
    let img = box.querySelector("img.ui-brand-img");
    const svg = box.querySelector("svg");
    if (logo) {
      if (!img) {
        img = document.createElement("img");
        img.className = "ui-brand-img";
        img.alt = "";
        box.insertBefore(img, box.firstChild);
      }
      img.src = logo;
      img.style.display = "block";
      if (svg) svg.style.display = "none";
    } else {
      if (img) img.remove();
      if (svg) svg.style.display = "";
    }
  });
}
function uiApplyTexts(texts){
  Object.keys(UI_TEXT_DEFAULTS).forEach(function(sel){
    const el = $(sel);
    if (!el) return;
    const v = texts && texts[sel];
    el.textContent = (v && String(v).trim()) ? String(v) : UI_TEXT_DEFAULTS[sel];
  });
}
function uiLogoFromFile(file){
  if (!file || !/^image\//.test(file.type || "")) return;
  if (file.size > 4 * 1024 * 1024) { try { toast("Картинка больше 4 МБ"); } catch(e){} return; }
  const rd = new FileReader();
  rd.onload = function(){
    const img = new Image();
    img.onload = function(){
      const S = 192;
      const c = document.createElement("canvas");
      c.width = S; c.height = S;
      const g = c.getContext("2d");
      const k = Math.min(S / img.width, S / img.height);
      const w = Math.max(1, Math.round(img.width * k));
      const h = Math.max(1, Math.round(img.height * k));
      g.drawImage(img, Math.round((S - w) / 2), Math.round((S - h) / 2), w, h);
      let data = "";
      try { data = c.toDataURL("image/png"); } catch(e){}
      if (!data || data.length >= 380000) {
        try { data = c.toDataURL("image/jpeg", 0.9); } catch(e){}
      }
      if (data && data.length < 390000) {
        uiValues.brandLogo = data;
        uiApplyBrand(data);
        try { toast("Логотип обновлён"); } catch(e){}
      } else {
        try { toast("Не удалось подготовить картинку"); } catch(e){}
      }
    };
    img.onerror = function(){ try { toast("Не удалось прочитать картинку"); } catch(e){} };
    img.src = rd.result;
  };
  rd.readAsDataURL(file);
}
function uiControlRows(){
  return [
    { key: "font", label: "Шрифт", type: "select", options: [
      ["system", "Системный"], ["segoe", "Segoe UI"], ["arial", "Arial"],
      ["georgia", "Georgia"], ["mono", "Моно"], ["verdana", "Verdana"]
    ]},
    { key: "scale", label: "Масштаб интерфейса", type: "range", min: 0.8, max: 1.5, step: 0.05 },
    { key: "fontSize", label: "Размер текста", type: "range", min: 11, max: 26, step: 1 },
    { key: "fontWeight", label: "Жирность", type: "select", options: [
      ["300", "Тонкий"], ["400", "Обычный"], ["500", "Средний"], ["600", "Полужирный"], ["700", "Жирный"]
    ]},
    { key: "italic", label: "Наклон", type: "checkbox" },
    { key: "lineHeight", label: "Межстрочный", type: "range", min: 1.1, max: 1.9, step: 0.05 },
    { key: "radius", label: "Радиус пузырей", type: "range", min: 0, max: 28, step: 1 },
    { key: "bubblePadX", label: "Отступ пузыря X", type: "range", min: 4, max: 22, step: 1 },
    { key: "bubblePadY", label: "Отступ пузыря Y", type: "range", min: 2, max: 18, step: 1 },
    { key: "feedPad", label: "Отступ ленты", type: "range", min: 6, max: 50, step: 1 },
    { key: "text", label: "Цвет текста", type: "color" },
    { key: "muted", label: "Вторичный текст", type: "color" },
    { key: "bgApp", label: "Фон приложения", type: "color" },
    { key: "bg", label: "Фон", type: "color" },
    { key: "panel", label: "Панели", type: "color" },
    { key: "line", label: "Линии", type: "color" },
    { key: "accent", label: "Акцент", type: "color" },
    { key: "accent2", label: "Акцент 2", type: "color" },
    { key: "bubble", label: "Пузырь входящий", type: "color" },
    { key: "own", label: "Пузырь исходящий", type: "color" }
  ];
}
function renderUiControls(){
  const box = $("#uiControls");
  if (!box) return;
  box.innerHTML = uiControlRows().map(function(c){
    const val = uiValues[c.key] != null ? uiValues[c.key] : UI_DEFAULTS[c.key];
    if (c.type === "select") {
      return '<div class="uib-row"><label>' + c.label + '</label><select data-ui-key="' + c.key + '">' +
        c.options.map(function(o){ return '<option value="' + o[0] + '"' + (String(val) === o[0] ? " selected" : "") + '>' + o[1] + '</option>'; }).join("") +
        '</select></div>';
    }
    if (c.type === "checkbox") {
      return '<div class="uib-row"><label>' + c.label + '</label><input type="checkbox" data-ui-key="' + c.key + '"' + (val ? " checked" : "") + '></div>';
    }
    if (c.type === "color") {
      return '<div class="uib-row"><label>' + c.label + '</label><input type="color" data-ui-key="' + c.key + '" value="' + String(val) + '"></div>';
    }
    return '<div class="uib-row"><label>' + c.label + '</label><input type="range" data-ui-key="' + c.key + '" min="' + c.min + '" max="' + c.max + '" step="' + c.step + '" value="' + String(val) + '"><span class="srvsub" data-ui-val="' + c.key + '">' + String(val) + '</span></div>';
  }).join("");
}
function uiReadValue(el){
  if (el.type === "checkbox") return !!el.checked;
  if (el.type === "range" || el.type === "number") return Number(el.value);
  return el.value;
}
function uiRefreshValues(){
  document.querySelectorAll("#uiControls [data-ui-key]").forEach(function(el){
    uiValues[el.getAttribute("data-ui-key")] = uiReadValue(el);
  });
  const out = {};
  Object.keys(UI_DEFAULTS).forEach(function(k){ out[k] = uiValues[k] != null ? uiValues[k] : UI_DEFAULTS[k]; });
  uiValues = out;
  uiApply(uiValues);
  document.querySelectorAll("#uiControls [data-ui-val]").forEach(function(el){
    const k = el.getAttribute("data-ui-val");
    el.textContent = String(uiValues[k]);
  });
}
async function uiLoadTemplates(){
  uiTemplates = [];
  uiSelectedId = 0;
  const sel = $("#uiTemplate");
  try {
    const r = await uiTplGet(uiScope);
    uiTemplates = (r && r.templates) || [];
    uiSelectedId = Number(r && r.active) || 0;
    if (sel) {
      sel.innerHTML = '<option value="0">— новый шаблон —</option>' +
        uiTemplates.map(function(t){ return '<option value="' + t.id + '">' + esc(t.name || ("Шаблон " + t.id)) + '</option>'; }).join("");
      sel.value = String(uiSelectedId || 0);
    }
    const active = uiTemplates.find(function(t){ return Number(t.id) === Number(uiSelectedId); });
    if (active && active.values) {
      uiValues = uiMerge(active.values);
      uiApply(uiValues);
      renderUiControls();
      if ($("#uiName")) $("#uiName").value = active.name || "";
      uiSetStatus("Общий шаблон на сервере: " + (active.name || active.id));
    } else {
      const local = uiLocalGet(uiScope);
      if (local) { uiValues = uiMerge(local); uiApply(uiValues); renderUiControls(); }
      uiSetStatus("Шаблонов на сервере нет — настрой и сохрани.");
    }
  } catch(e) {
    const local = uiLocalGet(uiScope);
    if (local) { uiValues = uiMerge(local); uiApply(uiValues); renderUiControls(); }
    uiSetStatus("Сервер недоступен — шаблон только на этом устройстве.");
  }
}
function openUiBuilder(){
  const page = $("#uiBuilderScreen");
  if (!page) return;
  const sc = $("#settingsScreen");
  if (sc) sc.hidden = false;
  document.body.classList.add("settings-open");
  hideSettingsPanels("#uiBuilderScreen");
  page.hidden = false;
  uiScope = uiDeviceScope();
  if ($("#uiScope")) $("#uiScope").value = uiScope;
  const local = uiLocalGet(uiScope);
  uiValues = uiMerge(local);
  uiApply(uiValues);
  renderUiControls();
  uiLoadTemplates();
}
async function uiSaveTemplate(activate){
  const name = ($("#uiName") && $("#uiName").value.trim()) || "Без названия";
  uiRefreshValues();
  uiValues = uiSanitizeValues(uiValues);
  uiApply(uiValues);
  try {
    const t = await uiTplPost({ id: uiSelectedId || 0, name: name, scope: uiScope, values: uiValues, activate: !!activate });
    uiLocalSet(uiScope, uiValues);
    uiPendingClear(uiScope);
    uiSelectedId = t && t.id ? Number(t.id) : uiSelectedId;
    uiSetStatus("Сохранено на сервере и общее для всех устройств: " + name);
    toast(activate ? "Шаблон применён" : "Шаблон сохранён");
    uiLoadTemplates();
  } catch(e) {
    uiLocalSet(uiScope, uiValues);
    uiPendingSet(uiScope, uiValues);
    uiSetStatus("Только на этом устройстве — нажми «На сервер», чтобы отправить.");
    toast("Сохранено только здесь");
  }
}
async function uiSyncNow(){
  const name = ($("#uiName") && $("#uiName").value.trim()) || "Без названия";
  uiRefreshValues();
  uiValues = uiSanitizeValues(uiValues);
  uiApply(uiValues);
  uiSetStatus("Отправляю на сервер…");
  try {
    const t = await uiTplPost({ id: uiSelectedId || 0, name: name, scope: uiScope, values: uiValues, activate: true });
    uiLocalSet(uiScope, uiValues);
    uiPendingClear(uiScope);
    uiSelectedId = t && t.id ? Number(t.id) : uiSelectedId;
    uiSetStatus("Синхронизировано: " + name + " — теперь на ПК и телефоне.");
    toast("Отправлено на сервер");
    uiLoadTemplates();
  } catch(e) {
    uiPendingSet(uiScope, uiValues);
    uiSetStatus("Сервер недоступен — правки сохранены здесь и уйдут позже.");
    toast("Сервер недоступен");
  }
}
function uiApplySelected(){
  const id = Number($("#uiTemplate") && $("#uiTemplate").value) || 0;
  const t = uiTemplates.find(function(x){ return Number(x.id) === id; });
  if (!t) { toast("Выбери шаблон"); return; }
  uiValues = uiMerge(t.values);
  uiApply(uiValues);
  uiLocalSet(uiScope, uiValues);
  renderUiControls();
  if ($("#uiName")) $("#uiName").value = t.name || "";
  uiTplActivate(uiScope, id);
  uiSetStatus("Применён общий шаблон: " + (t.name || id));
}
async function uiResetTemplate(){
  uiValues = uiMerge(null);
  uiApply(uiValues);
  renderUiControls();
  if ($("#uiName")) $("#uiName").value = "Заводской";
  uiLocalSet(uiScope, uiValues);
  await uiSaveTemplate(true);
}
async function uiEmergencyReset(all){
  const scopes = all ? ["phone", "web", "tv"] : [uiDeviceScope(), uiScope];
  const uniq = [];
  scopes.forEach(function(sc){ if (sc && uniq.indexOf(sc) < 0) uniq.push(sc); });
  uniq.forEach(function(sc){
    try { LS.del(uiCacheKey(sc)); } catch(e){}
  });
  for (let i = 0; i < uniq.length; i++) {
    try {
      await api("/api/ui-templates/activate", {
        method: "POST", headers: jsonHeaders(),
        body: JSON.stringify({ scope: uniq[i], id: 0 })
      });
    } catch(e){}
  }
  uiValues = uiMerge(null);
  uiApply(uiValues);
  try { toast("UI сброшен к заводскому"); } catch(e){}
}
function uiInitBoot(){
  let uiReset = "";
  try { uiReset = new URLSearchParams(location.search).get("ui-reset") || ""; } catch(e){}
  if (uiReset) {
    uiEmergencyReset(uiReset === "all");
    try { history.replaceState(null, "", location.pathname + location.hash); } catch(e){}
    return;
  }
  const scope = uiDeviceScope();
  // 5.68: разовая миграция старых правок телефонного профиля в веб.
  if (NATIVE && !TV && !uiLocalGet("web")) {
    const phoneLocal = uiLocalGet("phone");
    if (phoneLocal) uiLocalSet("web", phoneLocal);
  }
  const local = uiLocalGet(scope);
  if (local) uiApply(local);
  // 5.89: сервер — источник правды; локальный кэш только до ответа сервера
  setTimeout(async function(){
    let r = null;
    try { r = await uiTplGet(scope); } catch(e){ r = null; }
    const pend = uiPendingGet(scope);
    if (r && Array.isArray(r.templates)) {
      const active = r.templates.find(function(t){ return Number(t.id) === Number(r.active); });
      if (pend) {
        // несохранённые локальные правки важнее серверных — применяем и отправляем
        uiValues = uiMerge(pend);
        uiApply(uiValues);
        try {
          await uiTplPost({ id: 0, name: "Синхронизация", scope: scope, values: uiValues, activate: true });
          uiPendingClear(scope);
          uiLocalSet(scope, uiValues);
        } catch(e){}
        return;
      }
      if (active && active.values) {
        uiValues = uiMerge(active.values);
        uiApply(uiValues);
        uiLocalSet(scope, active.values);
      }
    }
  }, 700);
}

const UI_EDIT = { on: false, editing: false, sel: "", name: "", hover: null, el: null,
  drag: null, resize: null, split: null, pinch: null, suppressClick: false, pointers: new Set(), chain: [],
  barMin: false, fabDrag: null };
function uiStylesOf(sel){
  if (!uiValues.elements) uiValues.elements = {};
  if (!uiValues.elements[sel]) uiValues.elements[sel] = {};
  return uiValues.elements[sel];
}
function uiSetElStyle(sel, key, val, nosync){
  const st = uiStylesOf(sel);
  const wonly = !!UI_WIDTH_ONLY[sel];
  if (wonly && /height/.test(key)) {
    delete st[key];
    return;
  }
  if (uiNoDrag(sel) && key === "transform") {
    delete st["transform"];
    return;
  }
  if (/^(width|height|min-width|min-height|max-width|max-height)$/.test(key)) {
    const n = parseFloat(val);
    if (isFinite(n) && val !== "none") {
      const maxW = Math.max(120, (window.innerWidth || 1200) - 8);
      const maxH = Math.max(80, (window.innerHeight || 800) - 8);
      const cap = (UI_EDIT.el && UI_EDIT.sel === sel && /width/.test(key)) ? uiSizeCap(UI_EDIT.el) : null;
      const limW = cap ? Math.min(maxW, cap.w) : maxW;
      if (String(val).indexOf("%") >= 0) val = Math.max(1, Math.min(100, n)) + "%";
      else val = Math.max(8, Math.min(/width/.test(key) ? limW : maxH, Math.round(n))) + "px";
    }
  }
  if (key === "font-size") {
    const n = parseFloat(val);
    if (isFinite(n)) val = Math.max(6, Math.min(48, Math.round(n))) + "px";
  }
  if (key === "transform") {
    const m = String(val).match(/translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px/);
    if (m) {
      const maxW = Math.max(120, (window.innerWidth || 1200) - 8);
      const maxH = Math.max(80, (window.innerHeight || 800) - 8);
      val = "translate(" + Math.round(Math.max(-maxW * 0.75, Math.min(maxW * 0.75, Number(m[1])))) + "px," +
        Math.round(Math.max(-maxH * 0.75, Math.min(maxH * 0.75, Number(m[2])))) + "px)";
    }
  }
  if (val === null || val === "") delete st[key]; else st[key] = val;
  if (key === "width") {
    if (val) st["max-width"] = "none";
    if (wonly) {
      delete st["height"];
      delete st["min-height"];
      delete st["max-height"];
    }
  }
  if (key === "height" && val) st["max-height"] = "none";
  if (!nosync) {
    if (key === "width" || key === "font-size") {
      const peer = uiBubblePeer(sel);
      if (peer) uiSetElStyle(peer, key, val, true);
      if (key === "font-size" && val && UI_BUBBLE_SELS.indexOf(sel) >= 0) { UI_CAPTION_SELS.forEach(function(cs){ uiSetElStyle(cs, key, val, true); }); }
    }
    if (/^(font-family|font-weight|font-style)$/.test(key) && UI_CHAT_TEXT.indexOf(sel) >= 0) {
      UI_CHAT_TEXT.forEach(function(s){
        if (s !== sel) uiSetElStyle(s, key, val, true);
      });
    }
  }
}
function uiSyncElements(){
  uiApplyElementStyles(uiValues.elements || {});
  uiUpdateResize();
}
function uiDepth(el){ let d = 0; while (el && el !== document.body){ d++; el = el.parentElement; } return d; }
function uiLevelChain(el){
  const chain = [];
  UI_ELEMENTS.forEach(function(item){
    let m = null;
    try { m = el && el.closest ? el.closest(item.sel) : null; } catch(e){}
    if (!m) return;
    if (chain.some(function(x){ return x.el === m; })) return;
    chain.push({ sel: item.sel, name: item.name, el: m, depth: uiDepth(m) });
  });
  chain.sort(function(a, b){ return a.depth - b.depth; });
  return chain;
}
function uiRenderLevels(el){
  const box = $("#uiLevels");
  if (!box) return;
  const chain = el ? uiLevelChain(el) : [];
  UI_EDIT.chain = chain;
  if (!UI_EDIT.on || !UI_EDIT.editing || !chain.length) {
    box.classList.remove("on");
    box.innerHTML = "";
    return;
  }
  box.innerHTML = chain.map(function(item, i){
    return '<button type="button" class="uib-chip' + (item.el === UI_EDIT.el ? " on" : "") +
      '" data-ui-level="' + i + '">' + esc(item.name) + '</button>';
  }).join('<span class="uib-arrow">›</span>');
  box.classList.add("on");
}
function uiFindElement(target){
  if (!target || !target.closest) return null;
  if (target.closest("#uiEditBar,#uiInspector,#uiResize,#pcSplitter")) return null;
  let best = null;
  UI_ELEMENTS.forEach(function(item){
    let el = null;
    try { el = target.closest(item.sel); } catch(e){}
    if (!el) return;
    if (!best || uiDepth(el) > best.depth) best = { sel: item.sel, name: item.name, el: el, depth: uiDepth(el) };
  });
  return best;
}
function uiStartVisual(){
  const sc = $("#settingsScreen");
  if (sc) sc.hidden = true;
  const ub = $("#uiBuilderScreen");
  if (ub) ub.hidden = true;
  document.body.classList.remove("settings-open");
  if (!(VIEW === "chat" && C.id)) {
    try { showHomeTab("chats", false); } catch(e){}
  }
  UI_EDIT.on = true;
  UI_EDIT.sel = ""; UI_EDIT.name = ""; UI_EDIT.el = null;
  UI_EDIT.hover = null;
  uiedCancel();
  document.body.classList.add("ui-edit");
  const bar = $("#uiEditBar");
  if (bar) { bar.hidden = false; bar.classList.add("on"); }
  if ($("#uiEditSel")) $("#uiEditSel").textContent = "Редактор";
  const insp = $("#uiInspector");
  if (insp) { insp.hidden = true; insp.classList.remove("on"); }
  uiSetEditing(false);
  uiSetBarMin(false);
  if ($("#uiHint")) $("#uiHint").textContent = "Редактор открыт. Нажми «Редактировать», чтобы менять интерфейс.";
}
function uiStopVisual(){
  UI_EDIT.on = false;
  uiSetEditing(false);
  uiSetBarMin(false);
  document.body.classList.remove("ui-edit");
  document.querySelectorAll(".ui-hover,.ui-sel").forEach(function(el){ el.classList.remove("ui-hover", "ui-sel"); });
  const bar = $("#uiEditBar");
  if (bar) { bar.hidden = true; bar.classList.remove("on"); }
  const insp = $("#uiInspector");
  if (insp) { insp.hidden = true; insp.classList.remove("on"); }
  uiedCancel();
  UI_EDIT.el = null; UI_EDIT.sel = "";
}
function uiSetEditing(on){
  UI_EDIT.editing = !!on;
  document.body.classList.toggle("ui-editing", UI_EDIT.editing);
  const fab = $("#uiEditFab");
  if (fab) fab.classList.toggle("editing", UI_EDIT.editing);
  const btn = $("#uiEditToggle");
  if (btn){
    btn.classList.toggle("on", UI_EDIT.editing);
    btn.textContent = "Редактировать";
  }
  if (!UI_EDIT.editing){
    uiedCancel();
    document.querySelectorAll(".ui-hover").forEach(function(el){ el.classList.remove("ui-hover"); });
    const insp = $("#uiInspector");
    if (insp) { insp.hidden = true; insp.classList.remove("on"); }
    const rh = $("#uiResize");
    if (rh) rh.classList.remove("on");
    const lv = $("#uiLevels");
    if (lv) { lv.classList.remove("on"); lv.innerHTML = ""; }
    if ($("#uiEditSel")) $("#uiEditSel").textContent = UI_EDIT.sel ? UI_EDIT.name : "Редактор";
    if ($("#uiHint")) $("#uiHint").textContent = "Редактирование выключено. Интерфейс работает как обычно.";
  } else {
    if ($("#uiHint")) $("#uiHint").textContent = "Редактирование: тащи элемент мышью/пальцем, тяни угол для размера, два пальца — масштаб.";
    uiUpdateResize();
    if (UI_EDIT.el) uiRenderLevels(UI_EDIT.el);
  }
}
function uiedCancel(){
  UI_EDIT.drag = null;
  UI_EDIT.resize = null;
  UI_EDIT.split = null;
  UI_EDIT.pinch = null;
}
function uiPlaceFab(){
  const fab = $("#uiEditFab");
  if (!fab) return;
  let x = window.innerWidth - 56, y = 60;
  try {
    const p = JSON.parse(LS.get("lc.ui.fab", ""));
    if (p && isFinite(p.x) && isFinite(p.y)) { x = Number(p.x); y = Number(p.y); }
  } catch(e){}
  x = Math.max(4, Math.min(window.innerWidth - 48, x));
  y = Math.max(4, Math.min(window.innerHeight - 48, y));
  fab.style.left = Math.round(x) + "px";
  fab.style.top = Math.round(y) + "px";
}
function uiSetBarMin(min){
  UI_EDIT.barMin = !!min;
  const bar = $("#uiEditBar");
  const fab = $("#uiEditFab");
  if (bar) bar.classList.toggle("on", UI_EDIT.on && !UI_EDIT.barMin);
  if (fab) {
    fab.classList.toggle("on", UI_EDIT.on && UI_EDIT.barMin);
    fab.classList.toggle("editing", UI_EDIT.editing);
  }
  if (UI_EDIT.barMin) {
    const lv = $("#uiLevels");
    if (lv) lv.classList.remove("on");
    uiPlaceFab();
  } else if (UI_EDIT.el && UI_EDIT.editing) {
    uiRenderLevels(UI_EDIT.el);
  }
}
function uiUpdateResize(){
  const h = $("#uiResize");
  if (!h) return;
  if (!UI_EDIT.on || !UI_EDIT.editing || !UI_EDIT.el || !document.body.contains(UI_EDIT.el)) {
    h.classList.remove("on");
    return;
  }
  const r = UI_EDIT.el.getBoundingClientRect();
  const wonly = !!UI_WIDTH_ONLY[UI_EDIT.sel];
  h.classList.toggle("wonly", wonly);
  if (wonly) {
    h.style.left = Math.round(r.right - 11) + "px";
    h.style.top = Math.round(r.top + r.height / 2 - 6) + "px";
  } else {
    h.style.left = Math.round(r.right - 7) + "px";
    h.style.top = Math.round(r.bottom - 7) + "px";
  }
  h.classList.add("on");
}
function uiTouchDist(t){
  if (!t || t.length < 2) return 0;
  return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
}
function uiSizeCap(el){
  let w = window.innerWidth - 8;
  try {
    const row = el && el.closest ? el.closest(".msg") : null;
    if (row) {
      const ava = row.querySelector(".ava");
      const gap = parseFloat(getComputedStyle(row).gap) || 8;
      const pad = (ava ? ava.offsetWidth : 0) + gap + 8;
      w = Math.min(w, row.getBoundingClientRect().width - pad);
    }
  } catch(e){}
  return {
    w: Math.max(120, Math.round(w)),
    h: Math.max(80, window.innerHeight - 8)
  };
}
function uiRgbHex(v){
  if (!v) return "#000000";
  if (v[0] === "#") return v.slice(0, 7);
  const m = String(v).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return "#000000";
  function h(x){ return ("0" + Number(x).toString(16)).slice(-2); }
  return "#" + h(m[1]) + h(m[2]) + h(m[3]);
}
function uiInspectorRow(label, key, type, value, opts){
  if (type === "select"){
    return '<div class="uib-row"><label>' + label + '</label><select data-insp="' + key + '">' +
      opts.map(function(o){ return '<option value="' + o[0] + '"' + (String(value) === o[0] ? " selected" : "") + '>' + o[1] + '</option>'; }).join("") +
      '</select></div>';
  }
  if (type === "checkbox"){
    return '<div class="uib-row"><label>' + label + '</label><input type="checkbox" data-insp="' + key + '"' + (value ? " checked" : "") + '></div>';
  }
  if (type === "color"){
    return '<div class="uib-row"><label>' + label + '</label><input type="color" data-insp="' + key + '" value="' + uiRgbHex(value) + '"></div>';
  }
  return '<div class="uib-row"><label>' + label + '</label><input type="text" data-insp="' + key + '" value="' + String(value || "").replace(/"/g, "&quot;") + '"></div>';
}
function uiSelectElement(info){
  if (!info) return;
  document.querySelectorAll(".ui-sel").forEach(function(el){ el.classList.remove("ui-sel"); });
  UI_EDIT.sel = info.sel; UI_EDIT.name = info.name; UI_EDIT.el = info.el;
  try { info.el.classList.add("ui-sel"); } catch(e){}
  if ($("#uiEditSel")) $("#uiEditSel").textContent = info.name;
  const cs = getComputedStyle(info.el);
  const cur = (uiValues.elements && uiValues.elements[info.sel]) || {};
  const weight = cur["font-weight"] || cs.fontWeight;
  const style = cur["font-style"] || cs.fontStyle;
  const align = cur["text-align"] || cs.textAlign;
  const wonly = !!UI_WIDTH_ONLY[info.sel];
  let fontKey = "system";
  try {
    Object.keys(UI_FONTS).forEach(function(k){
      const head = UI_FONTS[k].split(",")[0];
      if ((cur["font-family"] || cs.fontFamily).indexOf(head) >= 0) fontKey = k;
    });
  } catch(e){}
  const noteHtml = UI_CHAT_TEXT.indexOf(info.sel) >= 0
    ? "Применяется ко всему чату"
    : (UI_BUBBLE_SELS.indexOf(info.sel) >= 0 ? "Применяется к входящим и исходящим" : "");
  const logoHtml = (info.sel === "#authLogo" || info.sel === "#homeBrand")
    ? ('<div class="uib-row"><label>Картинка логотипа</label><input type="file" id="uiLogoFile" accept="image/*"></div>' +
       '<div class="uib-row"><label>Ссылка</label><input type="text" id="uiLogoUrl" placeholder="https://…" value="' +
       esc((uiValues.brandLogo && uiValues.brandLogo.indexOf("http") === 0) ? uiValues.brandLogo : "") + '"></div>' +
       '<div class="uib-row"><button class="btn" id="uiLogoReset" type="button">Вернуть заводской пузырёк</button></div>')
    : "";
  const textHtml = UI_TEXT_DEFAULTS[info.sel]
    ? ('<div class="uib-row"><label>Текст</label><input type="text" data-uitext="' + info.sel + '" value="' +
       esc(uiValues.texts[info.sel] || UI_TEXT_DEFAULTS[info.sel]) + '"></div>')
    : "";
  const html =
    (noteHtml ? '<div class="uib-hint" style="margin:0 0 6px">' + noteHtml + '</div>' : '') +
    textHtml + logoHtml +
    uiInspectorRow("Шрифт", "font-family", "select", fontKey, [
      ["system", "Системный"], ["segoe", "Segoe UI"], ["arial", "Arial"],
      ["georgia", "Georgia"], ["mono", "Моно"], ["verdana", "Verdana"]
    ]) +
    uiInspectorRow("Размер", "font-size", "text", cur["font-size"] || cs.fontSize) +
    uiInspectorRow("Жирность", "font-weight", "select", String(weight), [
      ["300", "Тонкий"], ["400", "Обычный"], ["500", "Средний"], ["600", "Полужирный"], ["700", "Жирный"]
    ]) +
    uiInspectorRow("Наклон", "font-style", "select", style, [["normal", "Нет"], ["italic", "Наклон"]]) +
    uiInspectorRow("Цвет текста", "color", "color", cur.color || cs.color) +
    uiInspectorRow("Фон", "background-color", "color", cur["background-color"] || cs.backgroundColor) +
    uiInspectorRow("Радиус", "border-radius", "text", cur["border-radius"] || cs.borderRadius) +
    uiInspectorRow("Отступ", "padding", "text", cur.padding || cs.padding) +
    uiInspectorRow("Внешний отступ", "margin", "text", cur.margin || cs.margin) +
    uiInspectorRow("Ширина", "width", "text", cur["max-width"] || cur.width || cs.width) +
    (wonly
      ? '<div class="uib-row"><label>Высота</label><span class="uib-auto">по содержимому</span></div>'
      : uiInspectorRow("Высота", "height", "text", cur.height || cs.height)) +
    uiInspectorRow("Выравнивание", "text-align", "select", align, [
      ["left", "Слева"], ["center", "Центр"], ["right", "Справа"]
    ]);
  const body = $("#uiInspectorBody");
  if (body) body.innerHTML = html;
  if ($("#uiInspTitle")) $("#uiInspTitle").textContent = info.name;
  const insp = $("#uiInspector");
  if (insp) { insp.hidden = false; insp.classList.add("on"); }
  uiUpdateResize();
  uiRenderLevels(info.el);
}
function uiInspectorRead(e){
  if (!UI_EDIT.sel) return;
  const el = e && e.target;
  if (!el || !el.getAttribute) return;
  if (el.id === "uiLogoFile") {
    const f = el.files && el.files[0];
    if (f) uiLogoFromFile(f);
    return;
  }
  if (el.id === "uiLogoUrl") {
    const v = String(el.value || "").trim();
    if (!v) uiValues.brandLogo = "";
    else if (!/^https?:\/\//i.test(v)) { try { toast("Нужна ссылка http(s)"); } catch(err){} return; }
    else uiValues.brandLogo = v;
    uiApplyBrand(uiValues.brandLogo);
    return;
  }
  const tk = el.getAttribute("data-uitext");
  if (tk) {
    uiValues.texts[tk] = String(el.value || "").slice(0, 80);
    uiApplyTexts(uiValues.texts);
    return;
  }
  const key = el.getAttribute("data-insp");
  if (!key) return;
  let v = el.type === "checkbox" ? (el.checked ? "italic" : "normal") : el.value;
  if (key === "font-family") v = UI_FONTS[v] || v;
  if (!v || v === "none") {
    const st = uiValues.elements && uiValues.elements[UI_EDIT.sel];
    if (st) delete st[key];
  } else {
    uiSetElStyle(UI_EDIT.sel, key, v);
  }
  uiSyncElements();
}
document.addEventListener("mousemove", function(e){
  if (!UI_EDIT.on || !UI_EDIT.editing || UI_EDIT.drag || UI_EDIT.pinch) return;
  const info = uiFindElement(e.target);
  if (UI_EDIT.hover && UI_EDIT.hover !== (info && info.el)) {
    UI_EDIT.hover.classList.remove("ui-hover");
    UI_EDIT.hover = null;
  }
  if (info && info.el !== UI_EDIT.el) {
    info.el.classList.add("ui-hover");
    UI_EDIT.hover = info.el;
  }
}, true);
document.addEventListener("pointerdown", function(e){
  if (!UI_EDIT.on || !UI_EDIT.editing) return;
  if (e.target.closest && e.target.closest("#uiEditBar,#uiInspector,#uiResize,#pcSplitter")) return;
  if (e.button !== undefined && e.button !== 0) return;
  UI_EDIT.pointers.add(e.pointerId);
  if (e.pointerType === "touch" && UI_EDIT.pointers.size > 1) {
    UI_EDIT.drag = null;
    return;
  }
  const info = uiFindElement(e.target);
  if (!info) return;
  const st = (uiValues.elements && uiValues.elements[info.sel]) || {};
  const tr = String(st.transform || "");
  const m = tr.match(/translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px/);
  uiSelectElement(info);
  if (uiNoDrag(info.sel)) {
    UI_EDIT.suppressClick = true;
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  UI_EDIT.drag = {
    el: info.el, sel: info.sel, pointerId: e.pointerId,
    sx: e.clientX, sy: e.clientY,
    tx: m ? Number(m[1]) : 0, ty: m ? Number(m[2]) : 0,
    moved: false
  };
  UI_EDIT.suppressClick = true;
  e.preventDefault();
  e.stopPropagation();
}, true);
document.addEventListener("pointermove", function(e){
  const fd = UI_EDIT.fabDrag;
  if (fd && e.pointerId === fd.id) {
    const dx = e.clientX - fd.sx;
    const dy = e.clientY - fd.sy;
    if (!fd.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    fd.moved = true;
    const fab = $("#uiEditFab");
    if (fab) {
      fab.style.left = Math.round(Math.max(4, Math.min(window.innerWidth - 48, fd.x + dx))) + "px";
      fab.style.top = Math.round(Math.max(4, Math.min(window.innerHeight - 48, fd.y + dy))) + "px";
    }
    e.preventDefault();
    return;
  }
  if (!UI_EDIT.on || !UI_EDIT.editing) return;
  const rz = UI_EDIT.resize;
  if (rz && e.pointerId === rz.pointerId) {
    const cap = uiSizeCap(UI_EDIT.el);
    const w = Math.max(24, Math.min(cap.w, Math.round(rz.w + e.clientX - rz.sx)));
    const wonly = !!UI_WIDTH_ONLY[rz.sel];
    uiSetElStyle(rz.sel, "width", w + "px");
    if (!wonly) {
      const h = Math.max(16, Math.min(cap.h, Math.round(rz.h + e.clientY - rz.sy)));
      uiSetElStyle(rz.sel, "height", h + "px");
    }
    uiSyncElements();
    e.preventDefault();
    return;
  }
  const sp = UI_EDIT.split;
  if (sp && e.pointerId === sp.pointerId) {
    const w = Math.min(520, Math.max(280, Math.round(sp.w + e.clientX - sp.sx)));
    uiValues.pcSide = w;
    document.documentElement.style.setProperty("--pc-side", w + "px");
    uiUpdateResize();
    e.preventDefault();
    return;
  }
  const d = UI_EDIT.drag;
  if (!d || e.pointerId !== d.pointerId) return;
  const dx = e.clientX - d.sx;
  const dy = e.clientY - d.sy;
  if (!d.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
  d.moved = true;
  uiSetElStyle(d.sel, "transform", "translate(" + Math.round(d.tx + dx) + "px," + Math.round(d.ty + dy) + "px)");
  uiSyncElements();
  e.preventDefault();
}, true);
function uiEndPointer(e){
  UI_EDIT.pointers.delete(e.pointerId);
  const fd = UI_EDIT.fabDrag;
  if (fd && e.pointerId === fd.id) {
    UI_EDIT.fabDrag = null;
    const fab = $("#uiEditFab");
    if (fd.moved && fab) {
      try {
        LS.set("lc.ui.fab", JSON.stringify({
          x: parseFloat(fab.style.left) || 0,
          y: parseFloat(fab.style.top) || 0
        }));
      } catch(err){}
    } else {
      uiSetBarMin(false);
    }
  }
  const d = UI_EDIT.drag;
  if (d && e.pointerId === d.pointerId) {
    UI_EDIT.drag = null;
    if (d.moved) {
      UI_EDIT.suppressClick = true;
      try { toast("Сдвиг сохранён в шаблон"); } catch(err){}
    }
  }
  const rz = UI_EDIT.resize;
  if (rz && e.pointerId === rz.pointerId) UI_EDIT.resize = null;
  const sp = UI_EDIT.split;
  if (sp && e.pointerId === sp.pointerId) UI_EDIT.split = null;
}
document.addEventListener("pointerup", uiEndPointer, true);
document.addEventListener("pointercancel", function(e){ UI_EDIT.drag = null; UI_EDIT.resize = null; UI_EDIT.split = null; UI_EDIT.pointers.delete(e.pointerId); }, true);
document.addEventListener("touchstart", function(e){
  if (!UI_EDIT.on || !UI_EDIT.editing || !UI_EDIT.sel || !UI_EDIT.el) return;
  if (e.target.closest && e.target.closest("#uiEditBar,#uiInspector,#uiResize,#pcSplitter")) return;
  if (e.touches.length !== 2) return;
  e.preventDefault();
  UI_EDIT.drag = null;
  UI_EDIT.suppressClick = true;
  const cs = getComputedStyle(UI_EDIT.el);
  const cur = (uiValues.elements && uiValues.elements[UI_EDIT.sel]) || {};
  const cw = parseFloat(cur.width);
  const ch = parseFloat(cur.height);
  const cf = parseFloat(cur["font-size"]);
  UI_EDIT.pinch = {
    dist: Math.max(1, uiTouchDist(e.touches)),
    w: (String(cur.width || "").indexOf("px") >= 0 && cw) ? cw : UI_EDIT.el.offsetWidth,
    h: (String(cur.height || "").indexOf("px") >= 0 && ch) ? ch : UI_EDIT.el.offsetHeight,
    fs: (String(cur["font-size"] || "").indexOf("px") >= 0 && cf) ? cf : (parseFloat(cs.fontSize) || 15)
  };
}, {capture: true, passive: false});
document.addEventListener("touchmove", function(e){
  const p = UI_EDIT.pinch;
  if (!p || e.touches.length !== 2) return;
  e.preventDefault();
  const ratio = Math.max(0.3, Math.min(8, uiTouchDist(e.touches) / p.dist));
  const cap = uiSizeCap(UI_EDIT.el);
  const wonly = !!UI_WIDTH_ONLY[UI_EDIT.sel];
  uiSetElStyle(UI_EDIT.sel, "width", Math.min(cap.w, Math.max(24, Math.round(p.w * ratio))) + "px");
  if (!wonly) {
    uiSetElStyle(UI_EDIT.sel, "height", Math.min(cap.h, Math.max(16, Math.round(p.h * ratio))) + "px");
  }
  if ($("#uiPinchText") && $("#uiPinchText").checked) {
    uiSetElStyle(UI_EDIT.sel, "font-size", Math.max(6, Math.round(p.fs * ratio)) + "px");
  }
  uiSyncElements();
}, {capture: true, passive: false});
document.addEventListener("touchend", function(e){
  if (UI_EDIT.pinch && e.touches.length < 2) UI_EDIT.pinch = null;
}, true);
document.addEventListener("click", function(e){
  if (!UI_EDIT.on) return;
  if (e.target.closest && e.target.closest("#uiEditBar,#uiInspector,#uiResize,#pcSplitter")) return;
  if (UI_EDIT.suppressClick) { UI_EDIT.suppressClick = false; e.preventDefault(); e.stopPropagation(); return; }
  if (!UI_EDIT.editing) return;
  const info = uiFindElement(e.target);
  if (!info) return;
  e.preventDefault();
  e.stopPropagation();
  uiSelectElement(info);
}, true);
window.addEventListener("scroll", function(){ if (UI_EDIT.editing) uiUpdateResize(); }, true);
window.addEventListener("resize", function(){ if (UI_EDIT.barMin) uiPlaceFab(); if (UI_EDIT.editing) uiUpdateResize(); });
$("#uiResize").addEventListener("pointerdown", function(e){
  if (!UI_EDIT.on || !UI_EDIT.editing || !UI_EDIT.sel || !UI_EDIT.el) return;
  e.preventDefault();
  e.stopPropagation();
  const r = UI_EDIT.el.getBoundingClientRect();
  UI_EDIT.resize = {
    sel: UI_EDIT.sel, pointerId: e.pointerId,
    sx: e.clientX, sy: e.clientY, w: r.width, h: r.height
  };
  try { this.setPointerCapture(e.pointerId); } catch(err){}
});
$("#pcSplitter").addEventListener("pointerdown", function(e){
  if (!UI_EDIT.on || !UI_EDIT.editing) return;
  e.preventDefault();
  e.stopPropagation();
  UI_EDIT.split = {
    pointerId: e.pointerId, sx: e.clientX,
    w: Number(uiValues.pcSide || 384)
  };
  try { this.setPointerCapture(e.pointerId); } catch(err){}
});
$("#uiInspectorBody").addEventListener("input", uiInspectorRead);
$("#uiInspectorBody").addEventListener("change", uiInspectorRead);
$("#uiInspectorBody").addEventListener("click", function(e){
  if (e.target.closest && e.target.closest("#uiLogoReset")) {
    uiValues.brandLogo = "";
    uiApplyBrand("");
    try { toast("Заводской логотип"); } catch(err){}
  }
});
$("#uiInspReset").addEventListener("click", function(){
  if (!UI_EDIT.sel) return;
  if (uiValues.elements) delete uiValues.elements[UI_EDIT.sel];
  uiSyncElements();
  uiSelectElement({ sel: UI_EDIT.sel, name: UI_EDIT.name, el: UI_EDIT.el });
});
$("#uiInspResetSize").addEventListener("click", function(){
  if (!UI_EDIT.sel) return;
  const st = uiValues.elements && uiValues.elements[UI_EDIT.sel];
  if (st) {
    ["width", "height", "min-width", "min-height", "max-width", "max-height", "transform", "align-self", "flex"].forEach(function(k){
      delete st[k];
    });
  }
  uiSyncElements();
  uiSelectElement({ sel: UI_EDIT.sel, name: UI_EDIT.name, el: UI_EDIT.el });
});
$("#uiInspClose").addEventListener("click", function(){
  const insp = $("#uiInspector");
  if (insp) { insp.hidden = true; insp.classList.remove("on"); }
});
function uiInspSetMin(min){
  const insp = $("#uiInspector");
  if (!insp) return;
  insp.classList.toggle("min", !!min);
  const b = $("#uiInspMin");
  if (b) b.textContent = min ? "▴" : "−";
}
$("#uiInspMin").addEventListener("click", function(e){
  e.preventDefault();
  e.stopPropagation();
  uiInspSetMin(!$("#uiInspector").classList.contains("min"));
});
$("#uiInspector h3").addEventListener("click", function(e){
  if (e.target.closest && e.target.closest("#uiInspMin")) return;
  if ($("#uiInspector").classList.contains("min")) uiInspSetMin(false);
});
$("#uiEditToggle").addEventListener("click", function(){
  if (!UI_EDIT.on) return;
  uiSetEditing(!UI_EDIT.editing);
});
$("#uiEditExit").addEventListener("click", uiStopVisual);
$("#uiEditReset").addEventListener("click", async function(){
  if (!confirm("Сбросить UI по умолчанию для этого устройства? Все правки будут удалены.")) return;
  await uiEmergencyReset(false);
  uiStopVisual();
});
$("#uiResetAll").addEventListener("click", async function(){
  if (!confirm("Сбросить UI по умолчанию? Все правки на всех профилях будут удалены.")) return;
  await uiEmergencyReset(true);
});
$("#uiEditSave").addEventListener("click", async function(){
  await uiSaveTemplate(true);
  try { toast("Сохранено в шаблон"); } catch(e){}
});
$("#uiEditMin").addEventListener("click", function(e){
  e.preventDefault();
  e.stopPropagation();
  uiSetBarMin(true);
});
$("#uiEditFab").addEventListener("pointerdown", function(e){
  if (!UI_EDIT.on) return;
  e.preventDefault();
  e.stopPropagation();
  const r = this.getBoundingClientRect();
  UI_EDIT.fabDrag = {
    id: e.pointerId, sx: e.clientX, sy: e.clientY,
    x: r.left, y: r.top, moved: false
  };
  try { this.setPointerCapture(e.pointerId); } catch(err){}
});
$("#uiVisual").addEventListener("click", uiStartVisual);
$("#uiLevels").addEventListener("click", function(e){
  const b = e.target.closest && e.target.closest("[data-ui-level]");
  if (!b || !UI_EDIT.chain) return;
  const item = UI_EDIT.chain[Number(b.getAttribute("data-ui-level"))];
  if (item) uiSelectElement(item);
});
let uiVerTaps = 0, uiVerTimer = 0;
document.addEventListener("click", function(e){
  const t = e.target.closest && e.target.closest("#profVersion,#pcProfVersion");
  if (!t) return;
  uiVerTaps++;
  clearTimeout(uiVerTimer);
  uiVerTimer = setTimeout(function(){ uiVerTaps = 0; }, 2500);
  if (uiVerTaps >= 7) {
    uiVerTaps = 0;
    uiEmergencyReset(false);
  }
}, true);

