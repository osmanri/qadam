/* Qadam · Mini App
   Работает внутри Telegram (общий прогресс с ботом через API)
   или в обычном браузере в демо-режиме (прогресс в localStorage). */
(() => {
"use strict";

const C = window.CONTENT;
let LANG = window.LANG || "ru";
const tr = window.tr || (x => x);
/* казахский: подмешиваем перевод курса (то, чего нет в переводе, остаётся по-русски) */
const C0 = window.CONTENT_KK ? structuredClone(C) : null;   // русский оригинал: к нему возвращаемся при смене языка на лету
function restoreContent(t, src) {
  for (const k of Object.keys(src)) {
    const v = src[k];
    if (v && typeof v === "object") { if (t[k] && typeof t[k] === "object") restoreContent(t[k], v); else t[k] = structuredClone(v); }
    else t[k] = v;
  }
}
function applyContentLang() {
  if (C0) restoreContent(C, C0);
  const K = window.CONTENT_KK; if (LANG !== "kk" || !K) return;
  C.tracks.forEach(t => {
    const kt = (K.tracks || {})[t.id];
    if (kt) { t.title = kt.title || t.title; t.subtitle = kt.subtitle || t.subtitle;
      (t.sections || []).forEach((sec, i) => { if (kt.sections && kt.sections[i]) sec.title = kt.sections[i]; }); }
    t.lessons.forEach(l => {
      const kl = (K.lessons || {})[l.id]; if (!kl) return;
      l.title = kl.title; l.theory = kl.theory; l.tip = kl.tip; if (kl.code) l.code = kl.code;
      l.quiz.forEach((q, i) => { const kq = kl.quiz[i]; if (!kq) return;
        q.q = kq.q; if (kq.code) q.code = kq.code; if (kq.ctx) q.ctx = kq.ctx; if (kq.explain) q.explain = kq.explain; if (kq.options && q.options) q.options = kq.options;
        if (kq.hint) q.hint = kq.hint; if (kq.answers) q.answers = kq.answers; });
    });
  });
  (K.glossary || []).forEach((g, i) => { if (C.glossary[i]) { C.glossary[i].term = g.term || C.glossary[i].term; C.glossary[i].desc = g.text || C.glossary[i].desc; } });
  Object.entries(K.achievements || {}).forEach(([code, v]) => { const a = C.achievements.find(x => x.code === code); if (a) { a.title = v.title; a.desc = v.desc; } });
  (K.ranks || []).forEach((n, i) => { if (C.ranks[i]) C.ranks[i].name = n; });
}
applyContentLang();
const tg = window.Telegram && window.Telegram.WebApp;
let ONLINE = !!(tg && tg.initData);
const API_BASE = ((window.KK_CONFIG || {}).api || "").replace(/\/$/, "");   // адрес сервера бота; пусто — тот же адрес
const $app = document.getElementById("app");

// ─────────────── индексы контента ───────────────
const TRACK = {}, LESSON = {}, LTRACK = {};
C.tracks.forEach(t => { TRACK[t.id] = t; t.lessons.forEach(l => { LESSON[l.id] = l; LTRACK[l.id] = t; }); });
const ACH = Object.fromEntries(C.achievements.map(a => [a.code, a]));
const trackForGrade = g => C.tracks.find(t => t.grades.includes(g)) || C.tracks[0];
const UBT_G = 12;                                         // «класс» ҰБТ — подготовка к тесту
const gradeText = g => g === UBT_G ? "ҰБТ" : `${g} класс`;
const gradesLabel = t => t.grades.length === 1 ? gradeText(t.grades[0]) : `${t.grades[0]}–${t.grades.at(-1)} класс`;

// ─────────────── утилиты ───────────────
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const haptic = (type) => {
  try {
    if (!tg || !tg.HapticFeedback) return;
    if (type === "ok" || type === "error" || type === "warning")
      tg.HapticFeedback.notificationOccurred(type === "ok" ? "success" : type);
    else tg.HapticFeedback.impactOccurred(type || "light");
  } catch (e) {}
};
let timers = [];
const every = (fn, ms) => timers.push(setInterval(fn, ms));
const afterRender = [];
const after = fn => afterRender.push(fn);

// ─────────────── данные: сервер или демо ───────────────
let S = null; // состояние ученика

const api = {
  async call(path, body) {
    const r = await fetch(API_BASE + path, {
      method: body ? "POST" : "GET",
      headers: { "X-Init-Data": tg.initData, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw new Error("API " + r.status);
    return r.json();
  },
  async me() { return ONLINE ? api.call("/api/me") : demo.state(); },
  async grade(grade) { return ONLINE ? api.call("/api/grade", { grade }) : demo.grade(grade); },
  async result(p) { return ONLINE ? api.call("/api/result", p) : demo.result(p); },
  async review(p) { return ONLINE ? api.call("/api/review", p) : demo.review(p); },
  async goal(n) { return demo.goal(n); },
  async blitz(p) { return demo.blitz(p); },
  async bug(p) { return demo.bug(p); },
  async askStream(p, onDelta) {
    if (!(tg && tg.initData)) return "🤖 Пикс живёт в приложении внутри Telegram. Открой Mini App из бота — и я помогу подсказкой!";
    const fail = st => st.includes("404") ? "🤖 Пикс ещё не подключён на сервере. Скажи учителю!"
      : st.includes("500") ? "🤖 Пикс ещё не настроен: учителю нужно добавить ключи в Vercel (BOT_TOKEN, GEMINI_API_KEY)."
      : st.includes("401") ? "🤖 Пикс работает только в приложении внутри Telegram. Открой его из бота!" : "📡 Нет связи с Пиксом. Попробуй чуть позже.";
    try {
      const r = await fetch(API_BASE + "/api/ask", { method: "POST", headers: { "X-Init-Data": tg.initData, "Content-Type": "application/json" },
        body: JSON.stringify({ ...p, stream: true, lang: LANG, grade: S && S.user ? S.user.grade : null }) });
      if (!r.ok) return fail("API " + r.status);
      if (!r.body || !(r.headers.get("content-type") || "").startsWith("text/plain")) return (await r.json()).answer;   // сервер бота: обычный JSON
      const rd = r.body.getReader(), dec = new TextDecoder(); let acc = "";
      for (;;) { const { done, value } = await rd.read(); if (done) break; acc += dec.decode(value, { stream: true }); onDelta(acc); }
      return acc.trim() || "Давай попробуем иначе — переформулируй вопрос 🙂";
    } catch (e) { return "📡 Нет связи с Пиксом. Попробуй чуть позже."; }
  },
  async similar(lid, qi) {
    if (!(tg && tg.initData)) return { error: "🤖 Задания от ИИ работают в приложении внутри Telegram." };
    try {
      const r = await fetch(API_BASE + "/api/ask", { method: "POST", headers: { "X-Init-Data": tg.initData, "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "similar", lid, qi, lang: LANG, grade: S && S.user ? S.user.grade : null }) });
      if (!r.ok) return { error: "📡 Нет связи. Попробуй позже." };
      const d = await r.json();
      return d.task || d.error ? d : { error: "📡 Нет связи. Попробуй позже." };
    } catch (e) { return { error: "📡 Нет связи. Попробуй позже." }; }
  },
  async ask(p) {
    // из Telegram всегда идём на /api/ask: это либо сервер бота, либо функция на Vercel (api/ask.js)
    if (!(tg && tg.initData)) return { answer: "🤖 Пикс живёт в приложении внутри Telegram. Открой Mini App из бота — и я помогу подсказкой!" };
    try { return await api.call("/api/ask", { ...p, lang: LANG, grade: S && S.user ? S.user.grade : null }); }
    catch (e) {
      const st = String(e.message || "");
      if (st.includes("404")) return { answer: "🤖 Пикс ещё не подключён на сервере. Скажи учителю!" };
      if (st.includes("500")) return { answer: "🤖 Пикс ещё не настроен: учителю нужно добавить ключи в Vercel (BOT_TOKEN, GEMINI_API_KEY)." };
      if (st.includes("401")) return { answer: "🤖 Пикс работает только в приложении внутри Telegram. Открой его из бота!" };
      return { answer: "📡 Нет связи с Пиксом. Попробуй чуть позже." };
    }
  },
};

const petEnergy = d => { const p = d.pet || { e: 60, t: Date.now() }; return Math.max(0, Math.min(100, p.e - (Date.now() - p.t) / 36e5 * 1.5)); };

const demo = {
  load() {
    try { return JSON.parse(localStorage.getItem("kk_demo")) || this.mem || null; } catch (e) { return this.mem || null; }
  },
  save(d) {
    d.ts = Date.now(); this.mem = d;
    try { localStorage.setItem("kk_demo", JSON.stringify(d)); } catch (e) {}
    this.cloud(d);
  },
  // Прогресс хранится ещё и в Telegram Cloud Storage: он привязан к аккаунту и доступен с любого устройства (лимит 4096 символов на ключ)
  cloud(d) {
    const cs = tg && tg.CloudStorage; if (!cs) return;
    try {
      const c = { ...d, log: (d.log || []).slice(-20) };
      let j = JSON.stringify(c);
      if (j.length > 4000) { c.log = []; c.mistakes = (c.mistakes || []).slice(-60); j = JSON.stringify(c); }
      cs.setItem("kk_demo", j);
    } catch (e) {}
  },
  pull() {   // при запуске: если в облаке данные новее, чем на этом устройстве — берём их
    const cs = tg && tg.CloudStorage; if (!cs) return Promise.resolve();
    return new Promise(res => {
      const t = setTimeout(res, 2500);
      try {
        cs.getItem("kk_demo", (err, v) => {
          clearTimeout(t);
          try {
            const c = v ? JSON.parse(v) : null, l = this.load();
            if (c && (!l || (c.ts || 0) > (l.ts || 0))) { this.mem = c; try { localStorage.setItem("kk_demo", JSON.stringify(c)); } catch (e) {} }
            else if (l && (!c || (l.ts || 0) > (c.ts || 0))) this.cloud(l);
          } catch (e) {}
          res();
        });
      } catch (e) { clearTimeout(t); res(); }
    });
  },
  get() {
    return this.load() || { name: (tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.first_name) || "Гость",
      grade: null, stars: 0, streak: 0, lastDay: null, results: {}, mistakes: [], achievements: [], log: [] };
  },
  touch(d, feed = 20) {
    const t = today(), y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    d.pet = { e: Math.min(100, petEnergy(d) + feed), t: Date.now() };   // любое занятие подкармливает Пикса
    d.act = d.act || {}; d.act[t] = (d.act[t] || 0) + 1;          // активность по дням (для цели недели)
    d.act = Object.fromEntries(Object.keys(d.act).sort().slice(-35).map(k => [k, d.act[k]]));
    if (d.lastDay === t) return;
    d.streak = d.lastDay === y ? d.streak + 1 : 1; d.lastDay = t;
  },
  check(d, extra = []) {
    const passedN = Object.entries(d.results).filter(([, [b, t]]) => b >= t * C.passRatio);
    const passedSet = new Set(passedN.map(([lid]) => lid));
    const cond = {
      first_lesson: passedN.length >= 1, five_lessons: passedN.length >= 5, ten_lessons: passedN.length >= 10,
      perfect: Object.values(d.results).some(([b, t]) => b === t),
      track_done: C.tracks.some(t => t.lessons.every(l => passedSet.has(l.id))),
      streak3: d.streak >= 3, streak7: d.streak >= 7, stars25: d.stars >= 25, stars50: d.stars >= 50,
    };
    extra.forEach(c => cond[c] = true);
    const fresh = Object.keys(cond).filter(c => cond[c] && !d.achievements.includes(c));
    d.achievements.push(...fresh);
    return fresh;
  },
  state() {
    const d = this.get();
    const streak = d.lastDay && (d.lastDay === today() || d.lastDay === new Date(Date.now() - 864e5).toISOString().slice(0, 10)) ? d.streak : 0;
    const [rank, toNext] = rankFor(d.stars);
    const bots = [["Аня", 42], ["Тимур", 35], ["Маша", 27], ["Глеб", 19], ["Соня", 12], ["Артём", 7]];
    const top = [...bots.map(([name, stars], i) => ({ id: -i - 1, name, grade: d.grade || 5, stars })),
      { id: 0, name: d.name, grade: d.grade, stars: d.stars }].sort((a, b) => b.stars - a.stars);
    return { user: { id: 0, name: d.name, grade: d.grade, stars: d.stars, streak, rank, toNext },
      results: d.results, mistakes: d.mistakes, achievements: d.achievements, exams: {}, className: null,
      act: d.act || {}, goal: d.goal || 4, blitz: d.blitz || 0, pet: Math.round(petEnergy(d)), bugs: d.bugs || [],
      top, topWeek: top.map(r => ({ ...r, stars: Math.round(r.stars / 3) })) };
  },
  grade(g) { const d = this.get(); d.grade = g; this.save(d); return this.state(); },
  goal(n) { const d = this.get(); d.goal = n; this.save(d); return this.state(); },
  blitz({ score }) { const d = this.get(); d.blitz = Math.max(d.blitz || 0, score); this.touch(d, 15); this.save(d); return { state: this.state() }; },
  bug({ id }) { const d = this.get(); d.bugs = d.bugs || []; let gained = 0;
    if (!d.bugs.includes(id)) { d.bugs.push(id); d.stars += 1; gained = 1; }
    this.touch(d, 15); this.save(d); return { gained, state: this.state() }; },
  result({ lid, correct, total, wrong, right }) {
    const d = this.get();
    const prev = d.results[lid] ? d.results[lid][0] : 0;
    const gained = Math.max(0, correct - prev);
    d.results[lid] = [Math.max(prev, correct), total];
    d.stars += gained;
    wrong.forEach(qi => { if (!d.mistakes.some(([l, q]) => l === lid && q === qi)) d.mistakes.push([lid, qi]); });
    d.mistakes = d.mistakes.filter(([l, q]) => !(l === lid && right.includes(q)));
    this.touch(d);
    const fresh = this.check(d);
    this.save(d);
    return { gained, newAchievements: fresh, state: this.state() };
  },
  review({ right, wrong }) {
    const d = this.get();
    const key = ([l, q]) => l + ":" + q;
    const rightSet = new Set(right.map(key));
    d.mistakes = d.mistakes.filter(m => !rightSet.has(key(m)));
    wrong.forEach(m => { if (!d.mistakes.some(x => key(x) === key(m))) d.mistakes.push(m); });
    this.touch(d);
    const fresh = this.check(d, d.mistakes.length ? [] : ["review_clean"]);
    this.save(d);
    return { newAchievements: fresh, state: this.state() };
  },
};

function rankFor(stars) {
  let cur = C.ranks[0].name, next = null;
  for (const r of C.ranks) { if (stars >= r.need) cur = r.name; else { next = r.need - stars; break; } }
  return [cur, next];
}
const isPassed = lid => { const r = S.results[lid]; return !!r && r[0] >= r[1] * C.passRatio; };
const passedCount = t => t.lessons.filter(l => isPassed(l.id)).length;
const isUnlocked = lid => { const t = LTRACK[lid]; if (t.grades.includes(UBT_G)) return true;   // в ҰБТ темы открыты сразу
   const i = t.lessons.findIndex(l => l.id === lid); return i === 0 || isPassed(t.lessons[i - 1].id); };
const myTrack = () => trackForGrade(S.user.grade || 1);


/* Цвет курса + читаемый цвет текста на нём */
const BRAND = "#8b7bff";   // единый акцент приложения (индиго)
function setAccent() {
  const color = BRAND, r = document.documentElement.style;
  r.setProperty("--c", color);
  const n = parseInt(color.slice(1), 16), R = n >> 16, G = (n >> 8) & 255, B = n & 255;
  r.setProperty("--on-c", (R * 299 + G * 587 + B * 114) / 1000 > 150 ? "#141413" : "#ffffff");
}

// ─────────────── роутер ───────────────
let INSTANT = false;   // смена языка: перерисовать на месте без анимаций и мигания
const stack = [];
const NAV = [["home", "house", "Главная", "home-1", "brand"], ["tracks", "folders", "Курсы", "class-lesson", "blue"], ["progress", "trophy", "Прогресс"]];
function go(name, params = {}, replace = false) {
  if (replace) stack.pop();
  stack.push({ name, params });
  render(false);
}
function back() { if (stack.length > 1) { stack.pop(); render(true); } }
/* кнопки «✕» и «Назад» в Telegram: посреди блица или дуэли сначала спрашиваем, точно ли выйти */
function userBack() {
  const live = BL && BL.live, ph = BL && BL.phase;
  if (stack.at(-1).name === "blitz" && ["wait", "count", "play"].includes(ph) && (live || ph === "play")) {
    const [title, text] = live ? (ph === "wait" ? ["Отменить ожидание?", "Дуэль будет отменена, ссылка перестанет работать."] : ["Выйти из дуэли?", "Если выйдешь сейчас, победа достанется другу."])
      : ["Выйти из блица?", "Результат этой игры не сохранится."];
    return askExit(title, text, () => { exitLive(); back(); });
  }
  back();
}
let EXIT_CB = null;
function askExit(title, text, cb) {
  closeExit(); EXIT_CB = cb; haptic("warning");
  const w = document.createElement("div"); w.className = "modal-wrap"; w.id = "xmodal";
  w.innerHTML = `<div class="modal panel"><h3>${title}</h3><p class="muted">${text}</p>
    <button class="btn shine" data-act="xStay">Остаться</button><button class="btn ghost danger" style="margin-top:8px" data-act="xLeave">Выйти</button></div>`;
  document.body.appendChild(w); enhance(w);
}
const closeExit = () => { const m = document.getElementById("xmodal"); if (m) m.remove(); };
function exitLive() {
  const L = BL && BL.live; if (!L) return;
  if (L.role === "host" && !L.room.guest) soc("room_cancel", { code: L.code }).catch(() => {});
  else if (BL.phase !== "over") soc("room_leave", { code: L.code }).catch(() => {});
  clearInterval(liveT); clearInterval(cdI); BL = null;
}
function navTo(name) {
  if (stack.at(-1).name === name) return;
  stack.length = 0; stack.push({ name: "home", params: {} });
  if (name !== "home") stack.push({ name, params: {} });
  render(false);
}
function render(isBack) {
  timers.forEach(clearInterval); timers = [];
  const { name, params } = stack.at(-1);
  const html = SCREENS[name](params);
  $app.innerHTML = `<div class="page ${isBack ? "back" : ""}">${html}</div>`;
  $app.classList.toggle("no-anim", INSTANT);
  if (!INSTANT) window.scrollTo({ top: 0 });
  if (tg && tg.BackButton) stack.length > 1 ? tg.BackButton.show() : tg.BackButton.hide();
  renderNav(name);
  afterRender.splice(0).forEach(fn => fn());
  enhance($app);
}

/* Animata · navigation — нижнее меню со скользящей «таблеткой» */
function renderNav(name) {
  let nav = document.querySelector(".nav");
  const idx = NAV.findIndex(n => n[0] === name);
  const show = idx >= 0 && S && S.user.grade;
  $app.classList.toggle("no-nav", !show);
  if (!show) { if (nav) nav.remove(); return; }
  if (!nav) {
    nav = document.createElement("nav"); nav.className = "nav";
    nav.innerHTML = `<span class="pill-ind"></span>` + NAV.map(([id, ic, label, pi, hue]) =>
      `<button data-nav="${id}" aria-label="${label}"><span>${picon(pi, 26, hue) || `<i class="li" data-i="${ic}"></i>`}</span>${label}</button>`).join("");
    document.body.appendChild(nav);
  }
  nav.querySelectorAll("button").forEach((b, i) => b.classList.toggle("on", i === idx));
  nav.querySelector(".pill-ind").style.transform = `translateX(${idx * 100}%)`;
}

// ─────────────── компоненты (по мотивам Animata) ───────────────

/* text/per-character-rise */
const rise = (text) => `<span class="rise">${[...tr(text)].map((ch, i) =>
  `<span style="--i:${i}">${ch === " " ? "&nbsp;" : esc(ch)}</span>`).join("")}</span>`;

/* text/soft-blur-in — по словам */
const blurIn = (text) => `<span class="blur-in">${tr(text).split(" ").map((w, i) =>
  `<span style="--i:${i}">${esc(w)}</span>`).join(" ")}</span>`;

/* text/metis-text — ссылка с «убегающим» подчёркиванием */
const metis = (text, attrs) => `<button class="metis" ${attrs}>${esc(text)}</button>`;

/* Карточка-«папка» с вкладкой и стрелкой (витрина Animata) */
const folder = (tab, body, attrs = "", cls = "") => `
  <button class="folder ${cls}" ${attrs}>
    <span class="folder-tab"><span class="dot"></span>${tab}</span>
    <span class="folder-arrow">${ARROW}</span>
    <span class="folder-body ${cls.includes("spot") ? "spot" : ""}">${body}</span>
  </button>`;
const ARROW = `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 11 11 3M5 3h6v6"/></svg>`;

/* card/github-card-skew — карточка-статистика */
const skew = (num, lbl, foot = "") => `<div class="skew"><span class="num">${num}</span><span class="lbl">${lbl}</span>${foot ? `<span class="foot">${foot}</span>` : ""}</div>`;

/* widget/progress — сегментный прогресс */
function seg(pct, label = "Прогресс") {
  return `<div class="seg-wrap"><div class="seg-head"><small>${esc(label)}</small><b>${Math.round(pct)}%</b></div>
    <div class="seg" data-pct="${Math.min(100, pct)}"></div></div>`;
}
/* Сегменты строим по реальной ширине: одинаковая толщина и шаг, без «дрожания» */
function buildSeg(el) {
  const n = Math.max(8, Math.floor((el.clientWidth + 4) / 9)); // 5px сегмент + 4px шаг
  const on = Math.round(n * el.dataset.pct / 100);
  el.innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < on ? "on" : ""}" style="--i:${i}"></i>`).join("");
}

/* card/code — скелет кода */
const codeCard = () => `<div class="code-card"><div class="ic">&lt;/&gt;</div><div class="ln"></div><div class="ln"></div><div class="ln"></div></div>`;

/* graphs/ring-chart */
function ring(pct, { size = 96, stroke = 10, label = "", sub = "", color = "var(--c)" } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return `<div class="ring" style="width:${size}px;height:${size}px">
    <svg width="${size}" height="${size}">
      <circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
      <circle class="value" data-pct="${pct}" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none"
        stroke="${color}" stroke-width="${stroke}" stroke-dasharray="${c}" stroke-dashoffset="${c}"/>
    </svg>
    <div class="label"><b>${label}</b><small>${sub}</small></div></div>`;
}

const counter = (n) => `<span data-count="${n}">0</span>`;

/* минимализм: без сетки, метеоров и свечения */
const heroBg = () => "";

const CHECK = `<svg class="check-draw" viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="13" r="12"/><path d="m8 13.5 3.5 3.5L18.5 9.5"/></svg>`;

/* Подсветка Python-кода */
const PY_RE = /(#.*$)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\b(def|return|if|elif|else|for|while|in|import|from|and|or|not|True|False|None|break|continue)\b|\b(print|range|len|int|input|sum|max|min|sorted|round|str|list|dict)\b|\b(\d+(?:\.\d+)?)\b/gm;
const isPy = lid => LESSON[lid].lang === "python";
function highlight(code, lid) {
  if (!isPy(lid)) return esc(code);
  let out = "", last = 0;
  code.replace(PY_RE, (m, com, str, kw, fn, num, off) => {
    out += esc(code.slice(last, off));
    out += `<span class="tok-${com ? "c" : str ? "s" : kw ? "k" : fn ? "f" : "n"}">${esc(m)}</span>`;
    last = off + m.length;
    return m;
  });
  return out + esc(code.slice(last));
}
const codeWindow = (code, lid, typing = false) => `
  <div class="code-window">
    <div class="bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i>
      <span>${isPy(lid) ? "main.py" : "программа"}</span></div>
    <pre ${typing ? `data-type-code="${lid}"` : ""}>${typing ? "" : highlight(code, lid)}</pre>
  </div>`;

/* Видео-объяснение играет прямо в приложении и запускается само (youtube-nocookie) */
const ytSearch = l => "https://www.youtube.com/results?search_query=" + encodeURIComponent(l.title + " урок для школьников");
const VKK = window.VIDEOS_KK || {};
const vidLang = () => (store.get("kk_vlang") === "kk" || store.get("kk_vlang") === "ru") ? store.get("kk_vlang") : LANG;
const ytSearchKK = l => "https://www.youtube.com/results?search_query=" + encodeURIComponent(l.title + " қазақша видеосабақ");
const vidSwitch = l => `<div class="vid-lang" role="group" aria-label="Язык видео">
    <button class="${vidLang() === "ru" ? "on" : ""}" data-act="vidlang" data-v="ru" data-id="${l.id}">РУС</button>
    <button class="${vidLang() === "kk" ? "on" : ""}" data-act="vidlang" data-v="kk" data-id="${l.id}">ҚАЗ</button></div>`;
const videoCard = l => {
  const kk = vidLang() === "kk", vid = kk ? VKK[l.id] : l.video;
  const sw = vidSwitch(l);
  if (vid) return sw + `
  <div class="video-frame reveal"><iframe src="https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&rel=0&playsinline=1&modestbranding=1"
    title="Видео-объяснение" referrerpolicy="strict-origin-when-cross-origin"
    allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
  <a class="video-link" href="https://www.youtube.com/watch?v=${vid}" target="_blank" rel="noopener">Не открывается? Смотреть на YouTube ↗</a>`;
  return sw + `
  <a class="video-card reveal empty" href="${kk ? ytSearchKK(l) : ytSearch(l)}" target="_blank" rel="noopener">
    <div class="video-poster"><span class="play"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor"/></svg></span>
      <b>${kk ? "Найти видео на казахском" : "Найти видео на YouTube"}</b><small>по теме «${esc(l.title)}»</small></div></a>`;
};

/* Оживление компонентов после рендера */
function enhance(root) {
  const rings = () => root.querySelectorAll(".ring .value").forEach(el => {
    const c = parseFloat(el.getAttribute("stroke-dasharray"));
    el.style.strokeDashoffset = c * (1 - Math.min(1, el.dataset.pct / 100));
  });
  if (INSTANT) rings(); else requestAnimationFrame(rings);
  root.querySelectorAll(".seg[data-pct]").forEach(buildSeg);
  root.querySelectorAll("[data-count]").forEach(el => countUp(el, +el.dataset.count));
  root.querySelectorAll("[data-ticker]").forEach(el => ticker(el, el.dataset.ticker));
  root.querySelectorAll("[data-typing]").forEach(el => typeText(el, el.dataset.typing));
  root.querySelectorAll("[data-type-code]").forEach(el => typeCode(el));
  root.querySelectorAll("[data-cycle]").forEach(el => cycleText(el, JSON.parse(el.dataset.cycle)));
  root.querySelectorAll("[data-igrid]").forEach(igrid);
  root.querySelectorAll(".spot").forEach(spotlight);
  root.querySelectorAll(".stagger > *").forEach((el, i) => el.style.setProperty("--i", i));
  root.querySelectorAll(".reveal > *").forEach((el, i) => el.style.setProperty("--i", i));
}

/* text/counter */
function countUp(el, target, dur = 1100) {
  if (INSTANT) { el.textContent = target; return; }
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    el.textContent = Math.round(target * (1 - Math.pow(1 - p, 4)));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* text/ticker — барабаны цифр */
function ticker(el, value) {
  el.classList.add("ticker");
  el.innerHTML = [...String(value)].map((ch, i) => /\d/.test(ch)
    ? `<span class="reel" data-d="${ch}" style="transition-delay:${i * 0.16}s">${Array.from({ length: 20 }, (_, k) => `<span>${k % 10}</span>`).join("")}</span>`
    : `<span>${esc(ch)}</span>`).join("");
  const go = () => el.querySelectorAll(".reel").forEach(r => r.style.transform = `translateY(-${(10 + +r.dataset.d) * 1.15}em)`);
  if (INSTANT) { el.querySelectorAll(".reel").forEach(r => r.style.transition = "none"); go(); return; }
  requestAnimationFrame(() => requestAnimationFrame(go));
}

/* text/typing-text */
async function typeText(el, text) {
  text = tr(text);
  if (INSTANT) { el.classList.add("typing", "done"); el.textContent = text; return; }
  el.classList.add("typing"); el.textContent = "";
  for (const ch of text) { if (!el.isConnected) return; el.textContent += ch; await sleep(50); }
  await sleep(700); el.classList.add("done");
}

/* Код печатается, затем подсвечивается */
async function typeCode(el) {
  const lid = el.dataset.typeCode, code = LESSON[lid].code;
  const delay = Math.max(6, Math.min(26, 1300 / code.length));
  if (INSTANT) { el.classList.add("typing", "done"); el.innerHTML = highlight(code, lid); return; }
  el.classList.add("typing");
  for (let i = 0; i < code.length; i++) {
    if (!el.isConnected) return;
    el.textContent = code.slice(0, i + 1);
    await sleep(code[i] === "\n" ? delay * 3 : delay);
  }
  el.classList.add("done"); el.innerHTML = highlight(code, lid);
}

/* text/swap-text */
function cycleText(el, words) {
  words = words.map(tr);
  let i = 0;
  el.classList.add("cycle");
  el.innerHTML = `<span>${esc(words[0])}</span>`;
  if (words.length < 2) return;
  every(() => {
    const old = el.lastElementChild; old.classList.add("out");
    i = (i + 1) % words.length;
    el.insertAdjacentHTML("beforeend", `<span>${esc(words[i])}</span>`);
    setTimeout(() => old.remove(), 460);
  }, 2400);
}

/* background/interactive-grid */
function igrid(el) {
  const host = el.parentElement, size = 30;
  const cols = Math.ceil(host.clientWidth / size), rows = Math.ceil(host.clientHeight / size);
  el.style.gridTemplateColumns = `repeat(${cols}, ${size}px)`;
  el.style.gridAutoRows = `${size}px`;
  el.innerHTML = "<i></i>".repeat(cols * rows);
  const cells = el.children;
  const light = (i) => { const c = cells[i]; if (!c) return; c.classList.add("lit"); setTimeout(() => c.classList.remove("lit"), 90); };
  host.addEventListener("pointermove", (e) => {
    const r = host.getBoundingClientRect();
    light(Math.floor((e.clientY - r.top) / size) * cols + Math.floor((e.clientX - r.left) / size));
  });
  every(() => light((Math.random() * cells.length) | 0), 380); // «дыхание» сетки без касаний
}

/* card/spotlight */
function spotlight(el) {
  const target = el.closest(".folder") || el;
  const move = (e) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", e.clientX - r.left + "px");
    el.style.setProperty("--my", e.clientY - r.top + "px");
    el.classList.add("lit");
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerdown", move);
  target.addEventListener("pointerleave", () => el.classList.remove("lit"));
}

/* button/ripple */
document.addEventListener("pointerdown", (e) => {
  const b = e.target.closest(".btn, .option");
  if (!b) return;
  const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height);
  const dot = document.createElement("span");
  dot.className = "ripple-dot";
  dot.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  b.appendChild(dot);
  setTimeout(() => dot.remove(), 650);
});

/* overlay/toast */
let TOAST_T = 0;
function toast(text, ms = 2200) {   // одно сообщение за раз: новое заменяет старое, а не копится стопкой
  let wrap = document.querySelector(".toast-wrap");
  if (!wrap) { wrap = document.createElement("div"); wrap.className = "toast-wrap"; document.body.appendChild(wrap); }
  clearTimeout(TOAST_T); wrap.innerHTML = "";
  const t = document.createElement("div");
  t.className = "toast"; t.innerHTML = text;
  wrap.appendChild(t);
  TOAST_T = setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 400); }, ms);
}

/* Конфетти */
function confetti(n = 150) {
  return;   // конфетти убрано (минимализм)
  const cv = document.getElementById("confetti"), ctx = cv.getContext("2d");
  cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  const colors = ["#8b7bff", "#c7f464", "#5fe0a8", "#5ad1ff", "#f1f2ff", getComputedStyle(document.documentElement).getPropertyValue("--c").trim()];
  const ps = Array.from({ length: n }, () => ({
    x: innerWidth / 2 + (Math.random() - .5) * 80, y: innerHeight * .35,
    vx: (Math.random() - .5) * 13, vy: -Math.random() * 13 - 4, s: Math.random() * 7 + 4,
    r: Math.random() * 6, vr: (Math.random() - .5) * .3, c: colors[(Math.random() * colors.length) | 0],
  }));
  const t0 = performance.now();
  (function frame(now) {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ps.forEach(p => {
      p.vy += .32; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    });
    if (now - t0 < 3200) requestAnimationFrame(frame); else ctx.clearRect(0, 0, innerWidth, innerHeight);
  })(t0);
}

/* overlay/modal — шторка с достижением */
async function showAchievements(codes) {
  for (const code of codes) {
    const a = ACH[code]; if (!a) continue;
    haptic("ok"); confetti(90);
    await new Promise(resolve => {
      const bd = document.createElement("div"); bd.className = "sheet-backdrop";
      const sh = document.createElement("div"); sh.className = "sheet";
      sh.innerHTML = `<div class="big-emoji">${em(a.emoji)}</div>
        <div class="muted" style="margin-top:6px;font-weight:700">Новое достижение</div>
        <h2 class="grad-text">${esc(a.title)}</h2>
        <p class="muted" style="margin:0 0 20px">${esc(a.desc)}</p>
        <button class="btn shine">Класс!</button>`;
      const close = () => { bd.remove(); sh.remove(); resolve(); };
      bd.onclick = close; sh.querySelector("button").onclick = close;
      document.body.append(bd, sh);
    });
  }
}

/* Иконки: линейный набор Lucide (MIT), рисуется маской и берёт цвет текста — одинаково на iOS, Android и ПК.
   Эмодзи в тексте автоматически заменяются на линейные иконки. */
const ICON = { fire: "flame", "medal-1": "medal", "medal-2": "medal", "medal-3": "medal", "sports-medal": "medal", "military-medal": "award", bulb: "lightbulb", glow: "sun", "pc-robot": "monitor", "check-mark": "check", "cross-mark": "x", check: "circle-check", chat: "bot", lock: "lock", moon: "moon", sun: "sun" };
const COLORED = {};   // все иконки линейные (цветные не используются)   // цветные акценты: огонь, звезда, кубок, ракета, галочка…
const cSrc = n => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(COLORED[n] || "");
(() => { const st = document.createElement("style");
  st.textContent = Object.entries(window.ICONS || {}).map(([n, v]) =>
    `.li[data-i="${n}"]{--m:url("data:image/svg+xml,${encodeURIComponent(v)}")}`).join("\n");
  document.head.append(st); })();
/* Цветные «пухлые» иконки (Streamline Plump, CC BY 4.0): у каждой свой цвет, как наклейки */
const PAL = { orange: ["#ff9f1c", "#c25f00"], gold: ["#ffcf3a", "#c48a00"], blue: ["#5cb8ff", "#1466c7"],
  purple: ["#c49bff", "#7340d1"], green: ["#7bd34f", "#2f8a12"], brand: ["#b8abff", "#5a3df0"] };
const FLAME = (size = 34) => `<svg class="picon flame" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true"><path fill="#ff8a1f" d="M24 4c1 5 3 7 6 10 1-2 1-4 1-6 6 4 11 10 11 19 0 10-8 17-18 17S6 37 6 27c0-5 2-8 5-11 0 3 1 5 3 6 0-8 4-14 10-18z"/><path fill="#ffb347" d="M24 24c4 3 8 6 8 11 0 4-3 7-8 7s-8-3-8-7c0-5 4-8 8-11z"/></svg>`;
const picon = (name, size = 34, hue = "brand") => {
  const b = (window.PLUMP || {})[name]; if (!b) return "";
  const [l, d] = PAL[hue] || PAL.brand;
  return `<svg class="picon" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true">${b.replaceAll("#8fbffa", l).replaceAll("#2859c5", d)}</svg>`;
};
/* Системных эмодзи (Microsoft/Apple/Google) на сайте нет: каждое заменяется цветной иконкой Plump
   (как в Duolingo), цветным квадратиком, значком клавиши или обычной стрелкой. Чего нет в наборе — убирается. */
const EM_KEEP = new Set("↗↘↖↙↔↕↩↪™©®‼⁉".split(""));            // обычные текстовые символы, не эмодзи
const EM_ARROW = { "➡": "→", "⬆": "↑", "⬇": "↓", "⬅": "←", "↗": "↗", "↘": "↘", "↖": "↖", "↙": "↙", "↔": "↔", "↕": "↕", "⤴": "↗", "⤵": "↘" };
const EM_SW = { "🟩": "#4cc15a", "🟦": "#3b82f6", "🟥": "#ef4444", "🟨": "#f5c518", "🟧": "#f59e0b", "🟪": "#a855f7", "🟫": "#92400e", "⬛": "#111", "⬜": "#fff", "⚫": "#111", "⚪": "#fff", "🔴": "#ef4444", "🔵": "#3b82f6", "🟢": "#4cc15a", "🟡": "#f5c518", "🟠": "#f59e0b", "🟣": "#a855f7", "⭕": "ring" };
const EM_X = new Set(["❌", "✖", "❎", "✘"]);
const EM_RE = /\p{Extended_Pictographic}(?:\ufe0f|\ufe0e|[\u{1F3FB}-\u{1F3FF}]|\u200d\p{Extended_Pictographic}\ufe0f?)*|[0-9#*]\ufe0f?\u20e3|[\u{1F1E6}-\u{1F1FF}]{2}/gu;
const emKey = e => e.replace(/[\ufe0f\ufe0e\u{1F3FB}-\u{1F3FF}]/gu, "");
const emPlump = k => { const m = (window.PLUMP_EM || {})[k]; if (!m || !(window.PLUMP || {})[m[0]]) return "";
  const [l, d] = PAL[m[1]] || PAL.brand;
  return `<svg class="picon pem" viewBox="0 0 48 48" aria-hidden="true">${window.PLUMP[m[0]].replaceAll("#8fbffa", l).replaceAll("#2859c5", d)}</svg>`; };
const SVG_X = `<svg class="picon pem" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="#ff8a8a" stroke="#c0392b" stroke-width="4"/><path d="m16.5 16.5 15 15m0-15-15 15" stroke="#c0392b" stroke-width="5" stroke-linecap="round"/></svg>`;
/* html для одного эмодзи; inline=true — внутри текста (цветные квадраты вместо «иконки-урока») */
function emHtml(e, inline) {
  const k = emKey(e);
  if (k === "🔥") return FLAME(34).replace('class="picon flame"', 'class="picon pem flame"');
  if (/^[0-9#*]\u20e3$/.test(k)) return `<span class="kc">${k[0]}</span>`;
  if (EM_X.has(k)) return SVG_X;
  if (inline && EM_SW[k]) return EM_SW[k] === "ring" ? `<i class="sw ring"></i>` : `<i class="sw" style="--sw:${EM_SW[k]}"></i>`;
  const p = emPlump(k); if (p) return p;
  if (EM_SW[k]) return EM_SW[k] === "ring" ? `<i class="sw ring"></i>` : `<i class="sw" style="--sw:${EM_SW[k]}"></i>`;
  if (EM_ARROW[k]) return EM_ARROW[k];
  return "";                                                  // нет иконки — не показываем системный смайл
}
const em = e => emHtml(e, false);
const ico = (name, size = 40, cls = "") => (window.PLUMP_UI || {})[name] ? picon(window.PLUMP_UI[name][0], size, window.PLUMP_UI[name][1]) : COLORED[name]
  ? `<img class="aico cim ${cls}" src="${cSrc(name)}" width="${size}" height="${size}" alt="" draggable="false">`
  : `<i class="li aico ${cls}" data-i="${ICON[name] || name}" style="width:${size}px;height:${size}px" aria-hidden="true"></i>`;
document.addEventListener("click", e => {
  const i = e.target.closest(".aico") || (e.target.closest("button,.skew") || {}).querySelector?.(".aico");
  if (i) { i.classList.remove("boing"); void i.offsetWidth; i.classList.add("boing"); }
});
function emojify(root) {
  if (!root || root.nodeType === 8) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => !n.parentNode || /SCRIPT|STYLE|TEXTAREA|INPUT/.test(n.parentNode.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  nodes.forEach(n => {
    const t = n.nodeValue;
    EM_RE.lastIndex = 0;
    if (!EM_RE.test(t)) return;
    EM_RE.lastIndex = 0;
    let out = "", last = 0, m, changed = false;
    while ((m = EM_RE.exec(t))) {
      const seq = m[0], k = emKey(seq);
      if (EM_KEEP.has(seq) || (/^[\u2190-\u21ff\u27a1\u2b05-\u2b07]$/.test(seq) && !EM_ARROW[k])) continue;   // текстовая стрелка
      let h = emHtml(seq, true), end = m.index + seq.length;
      if (!h && t[end] === " " && (m.index === 0 || t[m.index - 1] === " " || t[m.index - 1] === "\n")) end++;   // убрали смайл — убираем и пробел после него
      out += esc(t.slice(last, m.index)) + h; last = end; changed = true;
    }
    if (!changed) return;
    out += esc(t.slice(last));
    if (!/<(svg|span|i)\b/.test(out)) { n.nodeValue = out.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"); return; }
    const tpl = document.createElement("template"); tpl.innerHTML = out; n.replaceWith(tpl.content);
  });
}
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
  if (n.nodeType === 1 && !n.classList.contains("pem") && !n.classList.contains("kc")) emojify(n); else if (n.nodeType === 3 && n.parentNode) emojify(n.parentNode);
}))).observe(document.body, { childList: true, subtree: true });
const LOGO_OLD = `<svg class="logo" viewBox="0 0 40 40" fill="none"><rect x="2" y="2" width="36" height="36" rx="11" fill="var(--c)"/>
  <path class="l-a" d="m16 14-6 6 6 6" stroke="var(--on-c)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <path class="l-b" d="m24 14 6 6-6 6" stroke="var(--on-c)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <rect class="l-cur" x="19" y="12" width="2.6" height="16" rx="1.3" fill="var(--on-c)"/></svg>`;
const THEME_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <g class="sun"><circle cx="12" cy="12" r="4.2"/><path class="rays" d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></g>
  <path class="moon" d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>`;
/* ── помощник «Пикс» (Gemini через сервер; верный ответ знает только сервер) ── */
const KODIK = ico("chat", 34, "kodik-ico");
const kodikFab = (lid, qi = "") => `<button class="kodik-fab" data-act="kodik" data-lid="${lid}" data-qi="${qi}" aria-label="Спросить Пикса">${KODIK}<span>Спросить Пикса</span></button>`;
let CHAT = { lid: null, qi: null, hist: [] };
function renderChat() {
  const box = document.querySelector(".kodik-msgs"); if (!box) return;
  box.innerHTML = "";
  CHAT.hist.forEach(m => {
    const d = document.createElement("div"); d.className = "kmsg " + (m.role === "user" ? "me" : "bot");
    fillMsg(d, m.text);
    if (m.img) { const im = new Image(); im.src = m.img; im.className = "kmsg-img"; im.alt = ""; d.prepend(im); }
    box.append(d);
  });
  box.scrollTop = box.scrollHeight;
}
function fillMsg(d, text) {
  d.textContent = "";
  text.split("```").forEach((part, i) => {
    if (i % 2) { const pre = document.createElement("pre"); pre.textContent = part.replace(/^\w*\n/, ""); d.append(pre); }
    else if (part.trim()) { const p = document.createElement("p");
      part.trim().split("`").forEach((t, j) => { if (j % 2) { const c = document.createElement("code"); c.textContent = t; p.append(c); } else p.append(t); });
      d.append(p); }
  });
}
// фото решения: уменьшаем на телефоне до ~1280 px и JPEG, чтобы запрос был лёгким (≈150–300 КБ)
function shrinkPhoto(file, max = 1280) {
  return new Promise((ok, bad) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement("canvas"); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", 0.82));
    };
    im.onerror = () => { URL.revokeObjectURL(url); bad(new Error("img")); };
    im.src = url;
  });
}
let CHAT_BUSY = false;
async function sendChat(text, img = null) {
  if (CHAT_BUSY || (!text.trim() && !img)) return;
  CHAT_BUSY = true;
  if (img && !text.trim()) text = tr("Проверь моё решение на фото");
  const history = CHAT.hist.slice(-8).map(m => ({ role: m.role, text: m.img ? "[фото] " + m.text : m.text }));
  CHAT.hist.push({ role: "user", text, img }); renderChat();
  const box = document.querySelector(".kodik-msgs");
  const typing = document.createElement("div"); typing.className = "kmsg bot typing"; typing.innerHTML = "<i></i><i></i><i></i>"; box.append(typing); box.scrollTop = box.scrollHeight;
  let live = null;   // пузырь, в который по мере прихода дописывается ответ
  const p = { text, lid: CHAT.lid, qi: CHAT.qi === "" ? null : +CHAT.qi, history };
  if (img) p.image = { mime: "image/jpeg", data: img.split(",")[1] };
  const answer = await api.askStream(p, acc => {
    if (!live) { typing.remove(); live = document.createElement("div"); live.className = "kmsg bot"; box.append(live); }
    fillMsg(live, acc); box.scrollTop = box.scrollHeight;
  });
  CHAT.hist.push({ role: "model", text: answer }); renderChat();
  CHAT_BUSY = false;
}
function openKodik(lid, qi) {
  if (CHAT.lid !== lid || CHAT.qi !== qi) CHAT = { lid, qi, hist: [] };
  if (!CHAT.hist.length) CHAT.hist.push({ role: "model", text: tr("Привет! Я Пикс 🤖 Спроси что-нибудь по уроке — помогу подсказкой, но готовый ответ не скажу: ты справишься сам 💪") + "\n\n" + tr("📷 Реши в тетради и пришли фото — я найду, где ошибка, и подскажу.") });
  const wrap = document.createElement("div"); wrap.className = "kodik-wrap";
  wrap.innerHTML = `<div class="sheet-backdrop show" data-close></div><div class="kodik-sheet">
    <div class="kodik-head">${KODIK}<div class="grow"><b>Пикс</b><small class="muted">помощник по уроку «${esc(LESSON[lid].title)}»</small></div><button class="back-btn" data-close aria-label="Закрыть">✕</button></div>
    <div class="kodik-msgs"></div>
    <form class="kodik-form"><label class="kodik-cam" aria-label="Фото решения" title="Фото решения">${ico("camera", 24)}<input type="file" accept="image/*" hidden></label><input class="kodik-text" maxlength="300" placeholder="Задай вопрос…" autocomplete="off"><button class="btn" type="submit">➤</button></form></div>`;
  document.body.append(wrap);
  wrap.addEventListener("click", e => { if (e.target.closest("[data-close]")) wrap.remove(); });
  const ti = wrap.querySelector(".kodik-text");
  wrap.querySelector("form").addEventListener("submit", e => {
    e.preventDefault(); const v = ti.value; ti.value = ""; sendChat(v);
  });
  wrap.querySelector("input[type=file]").addEventListener("change", async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = "";
    if (!f) return;
    try { const img = await shrinkPhoto(f); const v = ti.value; ti.value = ""; haptic(); sendChat(v, img); }
    catch (err) { toast("Не получилось открыть фото 🙈"); }
  });
  renderChat(); setTimeout(() => ti.focus(), 250);
}

const brandbar = () => `<div class="brandbar"><span class="brand"><svg class="brand-logo" viewBox="0 0 512 512" aria-hidden="true"><defs><linearGradient id="qgrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b6bff"/><stop offset="1" stop-color="#4b2fe6"/></linearGradient></defs><rect width="512" height="512" rx="132" fill="url(#qgrad)"/><g transform="translate(5 36)"><circle cx="224" cy="224" r="112" fill="none" stroke="#fff" stroke-width="54"/><path d="M262 262 H330 V330 H396" fill="none" stroke="#5a3df0" stroke-width="68" stroke-linecap="round" stroke-linejoin="round"/><path d="M262 262 H330 V330 H396" fill="none" stroke="#c7f464" stroke-width="42" stroke-linecap="round" stroke-linejoin="round"/></g></svg><span class="brand-name">Qadam</span></span>
  <button class="lang-toggle ${LANG}" data-act="lang" role="switch" aria-checked="${LANG === "kk"}" aria-label="Язык / Тіл"><i class="lt-knob"></i><span class="lt-kk">ҚАЗ</span><span class="lt-ru">РУС</span></button>
  <button class="theme-toggle" data-act="theme" aria-label="Сменить тему" aria-pressed="${isLight()}">${ico(isLight() ? "sun" : "moon", 30)}</button></div>`;

const BACK_ICO = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>`;
const CLOSE_ICO = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>`;
const topbar = (title, sub = "", icon = BACK_ICO) => `<div class="topbar"><div class="grow">${sub ? `<small class="muted">${sub}</small>` : ""}<h2>${title}</h2></div>
  <button class="back-btn" data-act="back" aria-label="Назад">${icon === "✕" ? CLOSE_ICO : icon}</button></div>`;

// ─────────────── экраны ───────────────
const SCREENS = {};

SCREENS.loading = () => `
  <div class="skeleton" style="height:230px;border-radius:26px"></div>
  <div class="grid2" style="margin-top:14px">${'<div class="skeleton" style="height:120px"></div>'.repeat(4)}</div>
  <div style="max-width:220px;margin:26px auto 0">${codeCard()}</div>`;

SCREENS.grade = () => `
  ${stack.length > 1 ? topbar("Сменить класс") : ""}
  <div class="center" style="margin:22px 0 24px">
    <div style="max-width:200px;margin:0 auto 18px">${codeCard()}</div>
    <h1 style="font-size:32px">${blurIn("В каком ты классе?")}</h1>
    <p class="muted" style="margin:8px 0 0">Подберу курс программирования под твой возраст</p>
  </div>
  <div class="grades stagger">${Array.from({ length: 12 }, (_, i) => {
    const g = i + 1, t = trackForGrade(g), ubt = g === UBT_G;
    return `<button class="grade-tile ${ubt ? "ubt" : ""}" style="--tc:${t.color}" data-act="grade" data-g="${g}">
      <span class="e">${em(t.emoji)}</span><b>${ubt ? "ҰБТ" : g}</b><small>${ubt ? "подготовка" : "класс"}</small><span class="bar"></span></button>`;
  }).join("")}</div>
  <div class="panel reveal" style="margin-top:18px">
    ${C.tracks.map(t => `<div class="row" style="margin:7px 0"><span style="font-size:20px">${em(t.emoji)}</span>
      <span class="grow"><b>${gradesLabel(t)}</b> <span class="muted">· ${esc(t.title)}</span></span></div>`).join("")}
  </div>`;

SCREENS.home = () => {
  const t = myTrack(); setAccent(t.color);
  const done = passedCount(t), total = t.lessons.length;
  const next = t.lessons.find(l => !isPassed(l.id));
  const lessonsDone = Object.keys(S.results).filter(isPassed).length;
  const words = t.lessons.map(l => l.title.toLowerCase());
  const badges = S.achievements.map(c => ACH[c]).filter(Boolean);
  const marquee = [...badges.map(a => `<span>${em(a.emoji)} ${esc(a.title)}</span>`),
    ...C.achievements.filter(a => !S.achievements.includes(a.code)).map(a => `<span class="off">🔒 ${esc(a.title)}</span>`)].join("");
  const chBanner = CH ? `<section class="panel challenge spot"><div class="row"><span class="tile-ico">${picon("flash-1", 40, "gold")}</span>
    <div class="grow"><b>Вызов от друга!</b><div><small class="muted">Побей его результат:</small> <b class="ch-num">${CH.score}</b></div></div></div>
    <button class="btn shine" style="margin-top:12px" data-act="duelAccept">Принять вызов</button></section>` : "";
  return `${brandbar()}
  <div id="inv-slot">${invHtml()}</div>
  ${chBanner}
  <section class="hero">
    ${heroBg()}
    <div class="content">
      <span class="chip"><span class="dot"></span>${gradeText(S.user.grade)}</span>
      <h1><span data-typing="Привет, ${esc(S.user.name.split(" ")[0])}!"></span></h1>
      <p>Сегодня учим: <b style="color:var(--text)" data-cycle='${esc(JSON.stringify(words))}'></b></p>
      <div class="stats stagger">
        ${skew(counter(S.user.stars), "звёзд собрано", `${ico("star", 16)} за ответы`)}
        ${skew(`${FLAME(34)}${counter(S.user.streak)}`, "дней подряд", "серия")}
        ${skew(counter(lessonsDone), "уроков пройдено", "✅ всего")}
      </div>
    </div>
  </section>

  <div class="section"><h3>Продолжить</h3>${metis("Все уроки ↗", `data-act="openTrack" data-id="${t.id}"`)}</div>
  <div class="panel trail spot">
    <div class="row">
      ${ring(total ? done / total * 100 : 0, { size: 84, stroke: 9, label: `${done}/${total}`, sub: "уроков" })}
      <div class="grow">
        <small class="muted">${em(t.emoji)} ${esc(t.title)} · ${gradesLabel(t)}</small>
        <div style="font:600 19px/1.25 var(--serif);margin:3px 0 4px">${next ? esc(next.title) : "Курс пройден!"}</div>
        <small class="shimmer-text">${esc(S.user.rank)}${S.user.toNext ? ` · ещё ${S.user.toNext} ⭐ до нового звания` : ""}</small>
      </div>
    </div>
    <div style="margin-top:14px">${seg(total ? done / total * 100 : 0, "Прогресс курса")}</div>
    <button class="btn shine" style="margin-top:14px" data-act="${next ? "openLesson" : "openTrack"}" data-id="${next ? next.id : t.id}">
      ${next ? "Продолжить урок" : "Открыть курс"}</button>
  </div>

  ${pixCard()}
  ${goalHtml()}
  <div class="section"><h3>Игры</h3></div>
  <div class="grid2">
    <button class="panel game-tile" data-act="blitzOpen"><span class="tile-ico">${picon("flash-1", 40, "gold")}</span>
      <b>Блиц</b><small class="muted"><span>рекорд</span> ${S.blitz || 0}</small></button>
    <button class="panel game-tile" data-go="bugs"><span class="tile-ico">${picon("target-3", 40, "orange")}</span>
      <b>Охота на баги</b><small class="muted">${(S.bugs || []).length} из ${bugList().length}</small></button>
  </div>
  <button class="panel game-tile wide" data-go="friends"><span class="tile-ico">${picon("user-multiple-accounts", 40, "blue")}</span>
    <span class="grow"><b>Друзья</b><small class="muted">дуэли и уровни друзей</small></span>${SOC.friends.some(f => f.online) ? `<span class="fr-badge"><i></i><span>в сети</span> <b>${SOC.friends.filter(f => f.online).length}</b></span>` : ""}</button>

  <div class="section"><h3>Разделы</h3></div>
  <div class="grid2 static-grid">
    ${folder("Ошибки", `${S.mistakes.length ? `<span class="badge-count">${S.mistakes.length}</span>` : ""}<span class="tile-ico">${picon("synchronize", 36, "orange")}</span>
      <span class="tile-title">Повторение</span><span class="tile-sub">${S.mistakes.length ? "есть что исправить" : "всё чисто ✨"}</span>`, `data-go="review"`, "spot")}
    ${folder("Значки", `<span class="tile-ico">${picon("star-medal", 36, "gold")}</span><span class="tile-title">${S.achievements.length} из ${C.achievements.length}</span>
      <span class="tile-sub">собирай коллекцию</span>`, `data-go="progress"`, "spot")}
    ${folder("Справочник", `<span class="tile-ico">${picon("book-1", 36, "blue")}</span><span class="tile-title">${C.glossary.length} терминов</span>
      <span class="tile-sub">карточки-перевёртыши</span>`, `data-go="glossary"`, "spot")}
    ${folder("Класс", `<span class="tile-ico">${picon("graduation-cap", 36, "purple")}</span><span class="tile-title">${gradeText(S.user.grade)}</span>
      <span class="tile-sub">сменить курс</span>`, `data-go="grade"`, "spot")}
  </div>

  <div class="section"><h3>Значки</h3><small class="muted">${badges.length} из ${C.achievements.length}</small></div>
  <div class="marquee"><div class="marquee-track">${marquee}${marquee}</div></div>
  ${ONLINE ? "" : `<p class="muted center" style="font-size:12.5px;margin-top:22px">Прогресс хранится на этом устройстве. Общий прогресс появится, когда приложение подключено к серверу бота.</p>`}
  <p class="muted center" style="font-size:11px;margin-top:10px;opacity:.7"><span>Иконки:</span> <a href="https://github.com/webalys-hq/streamline-vectors" target="_blank" rel="noopener" style="color:inherit">Streamline</a> (CC BY 4.0)</p>`;
};


/* ── Пикс-питомец: живёт на главной, бодрится от занятий и скучает без них ── */
const PIX_FACTS = [
  ["Первый компьютерный баг был настоящим: в 1947 году в реле застряла моль.", "Алғашқы компьютер багы нағыз болған: 1947 жылы релеге көбелек қысылып қалған."],
  ["Слово «бит» произошло от binary digit — двоичная цифра.", "«Бит» сөзі binary digit — екілік цифр дегеннен шыққан."],
  ["В одном байте 8 бит, и он может хранить число от 0 до 255.", "Бір байтта 8 бит бар, ол 0-ден 255-ке дейінгі санды сақтай алады."],
  ["Первой программисткой считают Аду Лавлейс: она писала программы ещё в 1843 году.", "Тұңғыш бағдарламашы Ада Лавлейс болып саналады: ол 1843 жылы-ақ бағдарлама жазған."],
  ["Язык Python назван в честь комедийного шоу «Монти Пайтон», а не змеи.", "Python тілі жыланның емес, «Монти Пайтон» комедиялық шоуының құрметіне аталған."],
  ["Компьютер понимает только 0 и 1, но из них собирают и музыку, и видео, и игры.", "Компьютер тек 0 мен 1-ді түсінеді, бірақ олардан музыка да, бейне де, ойын да жасалады."],
  ["Первая компьютерная мышь была деревянной: её сделали в 1964 году.", "Тұңғыш компьютер тінтуірі ағаштан жасалған: оны 1964 жылы құрастырған."],
  ["Пароль из длинной фразы взломать намного сложнее, чем короткий с цифрами.", "Ұзын сөйлемнен жасалған құпиясөзді қысқа, цифрлы құпиясөзге қарағанда бұзу әлдеқайда қиын."],
  ["Программисты считают с нуля: первый элемент списка имеет номер 0.", "Бағдарламашылар нөлден санайды: тізімнің бірінші элементінің нөмірі 0."],
  ["Слово «алгоритм» пошло от имени учёного аль-Хорезми, жившего больше 1000 лет назад.", "«Алгоритм» сөзі мың жылдан астам бұрын өмір сүрген ғалым әл-Хорезми есімінен шыққан."],
  ["Одну ошибку в программе иногда ищут часами: отладка — главное умение программиста.", "Бағдарламадағы бір қатені кейде сағаттап іздейді: жөндеу — бағдарламашының басты шеберлігі."],
  ["Если застрял на задаче, объясни её вслух: ошибка часто находится сама.", "Тапсырмада тұрып қалсаң, оны дауыстап түсіндір: қате көбіне өзі табылады."],
];
const pixLevel = () => Math.min(6, 1 + Math.floor((S.user.stars || 0) / 12));
const pixMood = () => (S.pet == null ? 60 : S.pet) >= 60 ? "happy" : (S.pet >= 30 ? "ok" : "sad");
function pixSvg(mood, lvl, size = 150) {
  const eyes = mood === "happy" ? `<path d="M70 108 q9 -12 18 0 M112 108 q9 -12 18 0" fill="none" stroke="#c7f464" stroke-width="7" stroke-linecap="round"/>`
    : mood === "ok" ? `<circle cx="80" cy="106" r="8" fill="#c7f464"/><circle cx="120" cy="106" r="8" fill="#c7f464"/>`
    : `<path d="M70 108 h18 M112 108 h18" stroke="#c7f464" stroke-width="7" stroke-linecap="round" opacity=".8"/>`;
  const mouth = mood === "happy" ? `<path d="M88 124 q12 13 24 0" fill="none" stroke="#c7f464" stroke-width="6" stroke-linecap="round"/>`
    : mood === "ok" ? `<path d="M92 128 h16" stroke="#c7f464" stroke-width="6" stroke-linecap="round"/>`
    : `<path d="M90 132 q10 -10 20 0" fill="none" stroke="#c7f464" stroke-width="6" stroke-linecap="round"/>`;
  return `<svg class="pix mood-${mood}" viewBox="0 0 200 200" width="${size}" height="${size}" aria-hidden="true">
    <defs><linearGradient id="pixg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b6bff"/><stop offset="1" stop-color="#4b2fe6"/></linearGradient></defs>
    <ellipse cx="100" cy="188" rx="50" ry="8" fill="#000" opacity=".25"/>
    <rect x="62" y="162" width="28" height="22" rx="9" fill="#4b2fe6"/><rect x="110" y="162" width="28" height="22" rx="9" fill="#4b2fe6"/>
    <rect x="26" y="98" width="16" height="40" rx="8" fill="#6a4cff"/><rect x="158" y="98" width="16" height="40" rx="8" fill="#6a4cff"/>
    <rect x="40" y="56" width="120" height="112" rx="36" fill="url(#pixg)"/>
    ${lvl >= 5 ? `<rect x="46" y="150" width="108" height="14" rx="7" fill="#ff6b8a"/><rect x="116" y="156" width="18" height="30" rx="7" fill="#ff6b8a"/>` : ""}
    <rect x="54" y="72" width="92" height="70" rx="24" fill="#12142b"/>
    <g class="pix-eyes">${eyes}</g>${mouth}
    ${lvl >= 3 ? `<circle cx="62" cy="126" r="7" fill="#ff8fb1" opacity=".7"/><circle cx="138" cy="126" r="7" fill="#ff8fb1" opacity=".7"/>` : ""}
    ${lvl >= 4 ? `<rect x="64" y="92" width="32" height="30" rx="10" fill="none" stroke="#fff" stroke-width="4"/><rect x="104" y="92" width="32" height="30" rx="10" fill="none" stroke="#fff" stroke-width="4"/><path d="M96 106 h8" stroke="#fff" stroke-width="4"/>` : ""}
    ${lvl >= 2 ? `<path d="M44 92 V78 A56 56 0 0 1 156 78 V92" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/><rect x="34" y="88" width="14" height="34" rx="7" fill="#c7f464"/><rect x="152" y="88" width="14" height="34" rx="7" fill="#c7f464"/>` : ""}
    ${lvl >= 6 ? `<path d="M76 56 L82 32 L94 46 L100 26 L106 46 L118 32 L124 56 Z" fill="#ffd24a" stroke="#c98a00" stroke-width="3" stroke-linejoin="round"/>`
      : `<path d="M100 56 V34" stroke="#c7f464" stroke-width="6" stroke-linecap="round"/><circle class="pix-bulb" cx="100" cy="28" r="9" fill="#c7f464"/>`}
  </svg>`;
}
function pixCard() {
  const mood = pixMood(), lvl = pixLevel(), e = S.pet == null ? 60 : S.pet, left = 12 - (S.user.stars % 12);
  const say = mood === "happy" ? "Я бодр и полон сил!" : mood === "ok" ? "Давай ещё позанимаемся?" : "Я скучаю… реши пару заданий!";
  return `<section class="panel pix-card spot">
    <button class="pix-wrap" data-act="pixTap" aria-label="Пикс">${pixSvg(mood, lvl)}</button>
    <div class="pix-info">
      <div class="pix-bubble" id="pix-say">${say}</div>
      <div class="pix-meta"><b>Пикс</b><span class="pix-lvl"><span>уровень</span> <b>${lvl}</b></span></div>
      <div class="pix-bar"><i style="width:${e}%"></i></div>
      <small class="muted"><span>энергия</span>${lvl < 6 ? ` · <span>ещё</span> <b>${left}</b> <span>до нового уровня</span>` : ""}</small>
    </div>
  </section>`;
}

/* ── цель недели: сколько дней за неделю ученик занимался ── */
const WD = { ru: ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"], kk: ["Дс", "Сс", "Ср", "Бс", "Жм", "Сн", "Жк"] };
function weekDates() {
  const t = new Date(today() + "T00:00:00Z"), start = t - ((t.getUTCDay() + 6) % 7) * 864e5;
  return Array.from({ length: 7 }, (_, i) => new Date(start + i * 864e5).toISOString().slice(0, 10));
}
function goalHtml() {
  const days = weekDates(), act = S.act || {}, goal = S.goal || 4, now = today();
  const n = days.filter(d => act[d]).length, ok = n >= goal, wd = WD[LANG] || WD.ru;
  return `<div class="panel goal${ok ? " ok" : ""}">
    <div class="row">
      <span class="tile-ico">${picon("calendar-check", 38, "green")}</span>
      <div class="grow"><small class="muted">Цель недели</small>
        <div class="goal-num"><b>${n}</b> / ${goal}</div>
        <small class="muted">${ok ? "Цель выполнена!" : "дней активности"}</small></div>
      <button class="goal-chip" data-act="goal"><span>цель</span> <b>${goal}</b></button>
    </div>
    <div class="week">${days.map((d, i) => `<span class="wd${act[d] ? " on" : ""}${d === now ? " now" : ""}"><i></i><em>${wd[i]}</em></span>`).join("")}</div>
  </div>`;
}
function shareText(text, link) {
  const bot = (window.KK_CONFIG || {}).bot; link = link || (bot ? "https://t.me/" + bot : location.origin);
  const url = "https://t.me/share/url?url=" + encodeURIComponent(link) + "&text=" + encodeURIComponent(text);
  try { if (tg && tg.openTelegramLink) return tg.openTelegramLink(url); } catch (e) {}
  window.open(url, "_blank");
}

/* ── Блиц: 60 секунд, отвечай на максимум вопросов ── */
const mul32 = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const shuf = (arr, rnd) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
/* вызов друга приходит ссылкой: c-<курс>-<число>-<очки>; у обоих игроков одинаковые вопросы в одинаковом порядке */
function parseChallenge(str) {
  const m = /^c-(.+)-(\d+)-(\d+)$/.exec(str || "");
  return m && C.tracks.some(t => t.id === m[1]) ? { tid: m[1], seed: +m[2], score: +m[3] } : null;
}
let CH = null;
const BL_SEC = 60;
let BL = null;
function blitzPool() {
  const own = myTrack().lessons.filter(l => isUnlocked(l.id)).map(l => l.id);
  const extra = C.tracks.flatMap(t => t.lessons).filter(l => isPassed(l.id) && !own.includes(l.id)).map(l => l.id);
  const gather = (ids, strict) => ids.flatMap(id => LESSON[id].quiz.map((q, i) => [id, i, q])
    .filter(([eid, , q]) => !eid.startsWith("ent_") && !q.input && q.options && q.options.length >= 2 && (!strict || !q.code)).map(([id, i]) => [id, i]));
  let pool = gather([...own, ...extra], true);
  if (pool.length < 12) pool = gather([...own, ...extra], false);
  if (pool.length < 5) pool = gather(C.tracks.flatMap(t => t.lessons).map(l => l.id), false);
  return pool;
}
const blCur = () => { const [lid, qi] = BL.pool[BL.pos % BL.pool.length]; return LESSON[lid].quiz[qi]; };
const blPerm = () => { const idx = blCur().options.map((_, i) => i); BL.perm = BL.duel ? shuf(idx, mul32(BL.duel.seed * 7919 + BL.pos)) : fisher(idx); BL.lastPick = null; };
function blPlayHtml() {
  const q = blCur();
  const opts = BL.perm.map((i, k) => {
    const cls = BL.lock ? (i === q.answer ? "right" : i === BL.lastPick ? "wrong" : "") : "";
    return `<button class="option ${cls}" data-act="blitzPick" data-i="${i}" ${BL.lock ? "disabled" : ""}>
      <span class="letter">${"ABCD"[k]}</span><span>${esc(q.options[i])}</span></button>`;
  }).join("");
  return `<div class="q-title">${esc(q.q)}</div><div class="options">${opts}</div>`;
}
function blTick() {
  if (!BL || BL.phase !== "play") return;
  const el = document.getElementById("bl-time"); if (!el) return;
  const ms = BL.end - Date.now();
  el.textContent = Math.max(0, Math.ceil(ms / 1000));
  const bar = document.getElementById("bl-bar"); if (bar) bar.style.width = Math.max(0, Math.min(100, ms / (BL_SEC * 10))) + "%";
  if (ms <= 0) blFinish();
}
async function blFinish() {
  if (!BL || BL.phase !== "play") return;
  BL.phase = "over"; BL.record = BL.score > BL.prev && BL.score > 0;
  if (BL.live) BL.live.waitUntil = Date.now() + 15000;
  try { const r = await api.blitz({ score: BL.score }); S = r.state || S; } catch (e) {}
  if (stack.at(-1).name === "blitz") render(false);
}
/* обратный отсчёт 3-2-1 перед стартом блица */
let cdTimer = null;
function blCountdown() {
  clearTimeout(cdTimer); BL.phase = "count"; BL.n = 3; haptic();
  if (stack.at(-1).name === "blitz") render(false); else go("blitz");
  const step = () => {
    if (!BL || BL.phase !== "count") return;
    if (BL.n > 0) { BL.n--; haptic("light"); const el = document.getElementById("cd-num");
      if (el) { const n = BL.n || "Go!"; el.textContent = n; el.classList.toggle("go", !BL.n); el.style.animation = "none"; void el.offsetWidth; el.style.animation = ""; }
      cdTimer = setTimeout(step, BL.n ? 900 : 650); }
    else { BL.phase = "play"; BL.end = Date.now() + BL_SEC * 1000; haptic("ok"); if (stack.at(-1).name === "blitz") render(false); }
  };
  cdTimer = setTimeout(step, 900);
}
function duelPool(t, seed) {
  const gather = strict => t.lessons.flatMap(l => LESSON[l.id].quiz.map((q, i) => [l.id, i, q])
    .filter(([eid, , q]) => !eid.startsWith("ent_") && !q.input && q.options && q.options.length >= 2 && (!strict || !q.code)).map(([id, i]) => [id, i]));
  let pool = gather(true); if (pool.length < 12) pool = gather(false);
  return shuf(pool, mul32(seed));
}
function startDuel(tid, seed, target) {
  const t = C.tracks.find(x => x.id === tid) || myTrack();
  const pool = duelPool(t, seed);
  BL = { phase: "lobby", pool, pos: 0, score: 0, right: 0, wrong: 0, combo: 0, lock: false, prev: S.blitz || 0, end: 0,
         duel: { tid: t.id, seed, target } };
  blPerm(); haptic(); stack.at(-1).name === "blitz" ? render(false) : go("blitz");
}
const duelLink = (tid, seed, score) => { const bot = (window.KK_CONFIG || {}).bot, code = `c-${tid}-${seed}-${score}`;
  return bot ? `https://t.me/${bot}?start=${code}` : `${location.origin}/?c=${code}`; };
SCREENS.blitz = () => {
  setAccent();
  if (!BL) BL = { phase: "intro" };
  if (BL.phase === "play") {
    after(() => { timers.forEach(clearInterval); timers = []; every(blTick, 200); });
    const left = Math.max(0, Math.ceil((BL.end - Date.now()) / 1000));
    return `${topbar("Блиц", BL.duel ? "Дуэль с другом" : "", "✕")}
      ${BL.live ? `<div class="bl-vs"><span class="nm">${esc((liveOpp() || { name: "Друг" }).name)}</span><b id="bl-opp">${(liveOpp() || { score: 0 }).score}</b></div>` : ""}
      <div class="bl-hud">
        <div class="bl-time"><span id="bl-time">${left}</span><small>сек</small></div>
        <div class="bl-bar"><i id="bl-bar" style="width:${Math.min(100, (BL.end - Date.now()) / (BL_SEC * 10))}%"></i></div>
        <div class="bl-stat"><span class="bl-pill">${picon("flash-1", 20, "gold")}<b id="bl-score">${BL.score}</b></span>
          <span class="bl-pill">${FLAME(20)}<b id="bl-combo">${BL.combo}</b></span></div>
      </div>
      <div id="bl-body">${blPlayHtml()}</div>`;
  }
  if (BL.phase === "wait") return liveWaitHtml();
  if (BL.phase === "count" && BL.live) {
    const o = liveOpp() || { name: "Друг" };
    return `<div class="cd-wrap"><div class="cd-versus"><span class="nm">${esc(S.user.name.split(" ")[0])}</span><i>VS</i><span class="nm">${esc(o.name)}</span></div>
      <div class="cd-ring"><span id="cd-num" class="cd-num go">VS</span></div>
      <div class="cd-label muted" id="cd-sub"><span>Друг зашёл!</span></div></div>`;
  }
  if (BL.phase === "over" && BL.live) return liveOverHtml();
  if (BL.phase === "count") {
    return `<div class="cd-wrap"><div class="cd-label">${BL.duel ? (BL.duel.target == null ? "Дуэль с другом" : "Дуэль начинается") : "Блиц"}</div>
      <div class="cd-ring"><span id="cd-num" class="cd-num">${BL.n || "Go!"}</span></div>
      <div class="cd-label muted">Приготовься!</div></div>`;
  }
  if (BL.phase === "lobby") {
    const T0 = BL.duel.target;
    return `${topbar("Блиц", "Дуэль с другом")}
    <div class="panel center bl-intro">
      <div class="res-ico">${picon("flash-1", 72, "gold")}</div>
      <h1 style="margin:12px 0 8px">${T0 == null ? "Дуэль с другом" : "Вызов от друга!"}</h1>
      ${T0 == null
        ? `<ol class="duel-steps"><li>Сначала играешь ты: 60 секунд.</li><li>Потом отправишь другу ссылку.</li><li>У друга те же вопросы. Побеждает тот, кто набрал больше.</li></ol>`
        : `<p class="muted">Друг набрал</p><div style="max-width:200px;margin:8px auto">${skew(counter(T0), "очков")}</div><p class="muted">Вопросы те же. Побей его за 60 секунд!</p>`}
      <button class="btn shine" data-act="duelGo">Начать</button>
      <button class="btn ghost" style="margin-top:8px" data-act="blitzOpen">Назад</button>
    </div>`;
  }
  if (BL.phase === "over") {
    const d = BL.duel, best = Math.max(S.blitz || 0, BL.score), T0 = d && d.target;
    const win = T0 != null && BL.score > T0, draw = T0 != null && BL.score === T0;
    const head = !d ? (BL.record ? "Новый рекорд!" : "Время вышло!") : T0 == null ? "Вызов готов!" : win ? "Ты победил(а)!" : draw ? "Ничья!" : "Друг впереди!";
    const tx = LANG === "kk"
      ? (d ? `Саған Qadam-да сынақ тастаймын: 60 секундта ${BL.score} ұпайдан көп жинап көр!` : `Мен Qadam Блицінде 60 секундта ${BL.score} ұпай жинадым! Сен көп жинай аласың ба?`)
      : (d ? `Бросаю тебе вызов в Qadam: набери больше ${BL.score} очков за 60 секунд!` : `Я набрал ${BL.score} очков в Блице Qadam за 60 секунд! Сможешь больше?`);
    after(() => { if (BL.record || win) { confetti(160); haptic("ok"); } else haptic("light"); });
    const stats = d && T0 != null
      ? `<div class="grid2">${skew(counter(BL.score), "ты")}${skew(counter(T0), "друг")}</div>`
      : `<div class="grid2">${skew(counter(BL.right), "верных ответов")}${skew(counter(best), "рекорд")}</div>`;
    return `<div class="center" style="margin-top:26px">
      <div class="res-ico">${picon("flash-1", 72, "gold")}</div>
      <h1 style="margin:14px 0 4px;font-size:28px">${rise(head)}</h1>
      <div class="bl-big"><span data-ticker="${BL.score}"></span></div><p class="muted" style="margin:0 0 16px">${d && T0 == null ? "Отправь ссылку другу: у него будут те же вопросы." : "очков"}</p></div>
      ${stats}
      <div style="margin-top:18px">
        ${d ? `<button class="btn shine" data-act="share" data-text="${esc(tx)}" data-link="${esc(duelLink(d.tid, d.seed, BL.score))}">${T0 == null ? "Бросить вызов другу" : "Бросить ответный вызов"}</button>`
            : `<button class="btn shine" data-act="blitzStart">Ещё раз</button>
               <button class="btn ghost" style="margin-top:8px" data-act="share" data-text="${esc(tx)}">Поделиться</button>`}
        <button class="btn ghost" style="margin-top:8px" data-act="${d ? "blitzDuel" : "blitzOpenDuel"}">${d ? "Ещё раз" : "Дуэль с другом"}</button>
        <button class="btn ghost" style="margin-top:8px" data-act="home">В главное меню</button></div>`;
  }
  return `${topbar("Блиц", "60 секунд")}
    <div class="panel center bl-intro">
      <div class="res-ico">${picon("flash-1", 72, "gold")}</div>
      <h1 style="margin:12px 0 8px">Блиц</h1>
      <p class="muted">Отвечай как можно быстрее: за верный ответ +1 очко.</p>
      <p class="muted">Ошибка отнимает 5 секунд, а 5 верных подряд добавляют 3.</p>
      <div style="max-width:200px;margin:14px auto">${skew(counter(S.blitz || 0), "твой рекорд")}</div>
      <button class="btn shine" data-act="blitzStart">Старт</button>
      <button class="btn ghost" style="margin-top:8px" data-act="blitzDuel">Дуэль с другом</button>
      <p class="muted" style="font-size:12.5px;margin-top:10px">Друг получит те же вопросы в том же порядке.</p>
    </div>`;
};

/* ── Друзья и живая дуэль (нужен сервер /api/social) ── */
const SOC = { ok: null, off: 0, friends: [], invites: [], err: "" };
let PEND = { f: "", r: "" };          // ссылка-приглашение, с которой открыли приложение
const $id = id => document.getElementById(id);
const socId = () => String((tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id) || "");
async function soc(op, body) {
  if (!(tg && tg.initData)) throw new Error("no-tg");
  const r = await fetch(API_BASE + "/api/social", { method: "POST", headers: { "X-Init-Data": tg.initData, "Content-Type": "application/json" }, body: JSON.stringify({ op, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || "http " + r.status); e.status = r.status; throw e; }
  if (j.now) SOC.off = j.now - Date.now();
  return j;
}
const rankLabel = i => ((C.ranks[Math.min(i | 0, C.ranks.length - 1)] || C.ranks[0]).name || "").replace(/^\S+\s/, "");
function myProfile() {
  const u = S.user, t = myTrack(), st = u.stars || 0;
  const idx = C.ranks.reduce((a, r, i) => st >= r.need ? i : a, 0);
  return { lang: LANG, grade: u.grade || 0, track: t.title, stars: st, rankIdx: idx, rank: rankLabel(idx), streak: u.streak || 0,
    lessons: passedCount(t), total: t.lessons.length, blitz: S.blitz || 0, bugs: (S.bugs || []).length, ach: (S.achievements || []).length, pix: pixLevel() };
}
async function socSync() {
  if (!(tg && tg.initData) || !S || !S.user.grade || document.hidden) return;
  try { const j = await soc("sync", { profile: myProfile() }); SOC.ok = true; SOC.err = ""; SOC.invites = j.invites || []; invSlot(); }
  catch (e) { SOC.ok = false; SOC.err = e.message; }
}
let socTimer = 0;
async function socBoot() {
  if (!(tg && tg.initData)) return;
  await socSync();
  if (!socTimer) socTimer = setInterval(socSync, 25000);
  const p = PEND; PEND = { f: "", r: "" };
  if (SOC.ok && p.f) await friendFromLink(p.f);
  if (SOC.ok && p.r) await liveJoin(p.r);
  else if (SOC.ok) socFriends().catch(() => {});
}
async function socFriends() { const j = await soc("friends"); SOC.friends = j.friends || []; return SOC.friends; }
const isFriend = id => SOC.friends.some(f => f.id === String(id));

/* ссылки */
const botName = () => (window.KK_CONFIG || {}).bot || "";
const friendLink = () => botName() ? `https://t.me/${botName()}?start=f-${socId()}` : `${location.origin}/?f=${socId()}`;
const liveLink = code => botName() ? `https://t.me/${botName()}?start=d-${code}` : `${location.origin}/?r=${code}`;
async function copyText(s) {
  try { await navigator.clipboard.writeText(s); }
  catch (e) { const t = document.createElement("textarea"); t.value = s; t.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (e2) {} t.remove(); }
  haptic("ok"); toast("Ссылка скопирована");
}

/* приглашение на дуэль на главной */
const invHtml = () => (SOC.invites || []).slice(-1).map(i => `<section class="panel challenge spot"><div class="row"><span class="tile-ico">${picon("flash-1", 40, "gold")}</span>
  <div class="grow"><b class="nm">${esc(i.name)}</b> <span>зовёт на дуэль</span><div><small class="muted">Игра начнётся сразу, как ты зайдёшь</small></div></div></div>
  <button class="btn shine" style="margin-top:12px" data-act="liveAccept" data-code="${esc(i.code)}">Принять вызов</button></section>`).join("");
function invSlot() { const el = $id("inv-slot"); if (el) el.innerHTML = invHtml(); }

/* ── Друзья ── */
const agoText = ts => {
  const m = Math.max(1, Math.round((Date.now() + SOC.off - ts) / 60000));
  return m < 60 ? `был(а) ${m} мин назад` : m < 1440 ? `был(а) ${Math.round(m / 60)} ч назад` : `был(а) ${Math.round(m / 1440)} дн назад`;
};
function friendRow(p, actions) {
  const ini = esc((p.name || "?").trim().slice(0, 1).toUpperCase());
  return `<div class="fr-row"><button class="fr-main" data-act="friendOpen" data-id="${esc(p.id)}">
    <span class="fr-ava${p.online ? " on" : ""}">${ini}<i></i></span>
    <span class="fr-info"><b class="nm">${esc(p.name)}</b>
      <small class="muted">${esc(rankLabel(p.rankIdx))} · ${gradeText(p.grade)}</small>
      <small class="fr-stat"><b>${p.stars}</b> <span>звёзд</span> · ${FLAME(14)} <b>${p.streak}</b></small></span></button>
    <span class="fr-side">${p.online ? `<small class="fr-on">в сети</small>` : `<small class="muted">${agoText(p.ts)}</small>`}${actions || ""}</span></div>`;
}
const friendsHtml = () => SOC.friends.length
  ? SOC.friends.map(p => friendRow(p, `<button class="btn mini" data-act="liveFriend" data-id="${esc(p.id)}">На дуэль</button>`)).join("")
  : `<div class="panel center fr-empty"><div class="res-ico">${picon("user-multiple-accounts", 64, "blue")}</div><h3 style="margin:10px 0 4px">Пока нет друзей</h3>
     <p class="muted" style="margin:0">Отправь ссылку: когда друг её откроет, вы появитесь в списках друг у друга.</p></div>`;
async function friendsRefresh() {
  try { await socSync(); await socFriends(); } catch (e) {}
  const el = $id("fr-list"); if (el && stack.at(-1).name === "friends") el.innerHTML = friendsHtml();
}
SCREENS.friends = () => {
  setAccent();
  if (!(tg && tg.initData)) return `${topbar("Друзья")}<div class="panel center"><div class="res-ico">${picon("user-multiple-accounts", 64, "blue")}</div>
    <h3 style="margin:10px 0 4px">Друзья живут в Telegram</h3><p class="muted" style="margin:0">Открой Qadam через бота в Telegram, и здесь появятся друзья и дуэли.</p></div>`;
  if (SOC.ok === false) return `${topbar("Друзья")}<div class="panel center"><div class="res-ico">${picon("user-multiple-accounts", 64, "blue")}</div>
    <h3 style="margin:10px 0 4px">Сервер друзей недоступен</h3><p class="muted" style="margin:0">Попробуй чуть позже: приложение само переподключится.</p>
    <button class="btn ghost" style="margin-top:12px" data-act="friendsRetry">Повторить</button></div>`;
  after(() => { friendsRefresh(); every(friendsRefresh, 10000); });
  return `${topbar("Друзья", "дуэли и уровни")}
    <div class="panel"><div class="row"><span class="tile-ico">${picon("link-chain", 40, "green")}</span>
      <div class="grow"><b>Пригласить друга</b><div><small class="muted">Друг откроет ссылку, и вы станете друзьями</small></div></div></div>
      <div class="fr-actions"><button class="btn shine" data-act="friendShare">Поделиться</button><button class="btn ghost" data-act="friendCopy">Копировать ссылку</button></div></div>
    <div class="section"><h3>Мои друзья</h3></div>
    <div id="fr-list">${SOC.friends.length ? friendsHtml() : `<div class="skeleton" style="height:84px;border-radius:20px"></div>`}</div>`;
};
SCREENS.friend = ({ id }) => {
  setAccent();
  const p = SOC.friends.find(f => f.id === id);
  if (!p) return `${topbar("Друзья")}<div class="panel center"><p class="muted">Друг не найден.</p></div>`;
  const ini = esc((p.name || "?").trim().slice(0, 1).toUpperCase());
  return `${topbar("Профиль друга")}
    <div class="panel center fr-hero"><span class="fr-ava big${p.online ? " on" : ""}">${ini}<i></i></span>
      <h2 style="margin:12px 0 2px"><span class="nm">${esc(p.name)}</span></h2>
      ${p.username ? `<small class="muted nm">@${esc(p.username)}</small>` : ""}
      <div style="margin-top:6px">${p.online ? `<small class="fr-on">в сети</small>` : `<small class="muted">${agoText(p.ts)}</small>`}</div>
      <div class="chip" style="margin-top:12px">${esc(rankLabel(p.rankIdx))} · ${gradeText(p.grade)}</div></div>
    <div class="grid2" style="margin-top:14px">
      ${skew(counter(p.stars), "звёзд собрано")}
      ${skew(`${FLAME(30)}${counter(p.streak)}`, "дней подряд")}
      ${skew(`${p.lessons} из ${p.total}`, "уроков пройдено")}
      ${skew(counter(p.blitz), "рекорд в блице")}
      ${skew(counter(p.bugs), "багов найдено")}
      ${skew(counter(p.ach), "значков")}
    </div>
    <button class="btn shine" style="margin-top:16px" data-act="liveFriend" data-id="${esc(p.id)}">Вызвать на дуэль</button>
    <button class="btn ghost" style="margin-top:8px" data-act="friendRemove" data-id="${esc(p.id)}">Удалить из друзей</button>`;
};
async function friendFromLink(id) {
  if (!id || id === socId()) return;
  try {
    const j = await soc("friend_add", { id });
    if (j.ok) { await socFriends().catch(() => {}); haptic("ok"); toast(`<span>Друг добавлен:</span> <b class="nm">${esc(j.friend.name)}</b>`, 2800); go("friends"); }
    else toast(j.error === "unknown" ? "Этот друг ещё не заходил в Qadam" : j.error === "limit" ? "В списке друзей нет места" : "Не получилось добавить друга");
  } catch (e) { toast("Нет связи с сервером друзей"); }
}

/* ── Живая дуэль ── */
let liveT = 0, cdI = 0;
const liveOpp = () => { const L = BL && BL.live; if (!L || !L.room) return null; return L.role === "host" ? L.room.guest : L.room.host; };
function liveStart(room, role) {
  const t = C.tracks.find(x => x.id === room.tid) || myTrack();
  BL = { phase: room.guest ? "count" : "wait", pool: duelPool(t, room.seed), pos: 0, score: 0, right: 0, wrong: 0, combo: 0, lock: false, prev: S.blitz || 0, end: 0,
         duel: { tid: t.id, seed: room.seed, target: null }, live: { code: room.code, role, room, n: -9, finished: false, doneSent: false, fails: 0, invited: [] } };
  blPerm(); haptic();
  stack.at(-1).name === "blitz" ? render(false) : go("blitz");
  liveLoop(); if (BL.phase === "count") liveCd();
  socFriends().then(lobbyList).catch(() => {});
}
async function liveCreate(inviteId) {
  const t = myTrack(), seed = 100000 + Math.floor(Math.random() * 900000);
  let j;
  try { j = await soc("room_create", { tid: t.id, seed }); }
  catch (e) { toast("Сервер дуэлей недоступен"); SOC.ok = false; return startDuel(t.id, seed, null); }
  liveStart(j.room, "host");
  if (inviteId) liveInvite(inviteId);
}
async function liveJoin(code) {
  try {
    const j = await soc("room_join", { code });
    if (!j.ok) { toast(j.error === "full" ? "В этой дуэли уже есть соперник" : j.error === "started" ? "Эта дуэль уже идёт или закончилась" : "Дуэль не найдена или уже закончилась"); return; }
    SOC.invites = SOC.invites.filter(i => i.code !== code); invSlot();
    liveStart(j.room, j.role);
  } catch (e) { toast("Нет связи с сервером дуэлей"); }
}
async function liveInvite(id) {
  const L = BL && BL.live; if (!L) return;
  try {
    const j = await soc("invite", { to: id, code: L.code });
    if (j.sent) { L.invited.push(String(id)); lobbyList(); haptic("ok"); toast("Приглашение отправлено в Telegram"); }
    else toast(j.blocked ? "Друг ещё не запускал бота: отправь ему ссылку" : "Не получилось отправить приглашение");
  } catch (e) { toast("Нет связи с сервером"); }
}
function liveLoop() {
  clearInterval(liveT);
  const L = BL.live; let busy = false;
  liveT = setInterval(async () => {
    if (!BL || BL.live !== L || stack.at(-1).name !== "blitz") {
      clearInterval(liveT);
      if (L.role === "host" && !L.room.guest) soc("room_cancel", { code: L.code }).catch(() => {});
      return;
    }
    if (L.finished && L.doneSent) return clearInterval(liveT);
    if (BL.phase === "over" && !L.finished && Date.now() > L.waitUntil) { L.finished = true; render(false); }
    if (busy) return; busy = true;
    try {
      const sending = BL.phase === "play" || BL.phase === "over";
      const j = sending ? await soc("room_score", { code: L.code, score: BL.score, done: BL.phase === "over" }) : await soc("room_get", { code: L.code });
      L.fails = 0;
      if (!j.ok) { if (j.error === "gone") liveGone(); return; }
      if (BL.phase === "over") L.doneSent = true;
      L.room = j.room; liveUpdate();
    } catch (e) { if (++L.fails > 12) liveGone(); }
    finally { busy = false; }
  }, 800);
}
function liveGone() {
  clearInterval(liveT); clearInterval(cdI); closeExit();
  if (BL && BL.live && BL.phase === "over") { BL.live.finished = true; BL.live.doneSent = true; return render(false); }
  toast("Дуэль закончилась или комната закрыта");
  if (stack.at(-1).name === "blitz") { stack.length = 0; go("home"); }
}
function liveUpdate() {
  const L = BL.live, o = liveOpp();
  if (BL.phase === "wait" && L.room.guest) { BL.phase = "count"; haptic("ok"); render(false); liveCd(); return; }
  const el = $id("bl-opp"); if (el && o) el.textContent = o.score;
  if (o && o.left && !L.oppLeft) { L.oppLeft = true; haptic("warning"); if (BL.phase !== "over") toast("Друг вышел из дуэли", 3000); }
  if (BL.phase === "over" && !L.finished && o && o.done) { L.finished = true; haptic("ok"); render(false); }
}
function liveCd() {
  clearInterval(cdI);
  const L = BL.live;
  cdI = setInterval(() => {
    if (!BL || BL.live !== L || BL.phase !== "count" || stack.at(-1).name !== "blitz") return clearInterval(cdI);
    const rem = L.room.startAt - (Date.now() + SOC.off);
    const n = rem > 3000 ? 0 : rem > 2000 ? 3 : rem > 1000 ? 2 : rem > 0 ? 1 : -1;
    if (n === -1) {
      clearInterval(cdI); BL.phase = "play"; BL.end = (L.room.startAt - SOC.off) + BL_SEC * 1000; haptic("ok"); render(false); return;
    }
    if (n === L.n) return;
    L.n = n; haptic(n ? "light" : "ok");
    const el = $id("cd-num"), sub = $id("cd-sub");
    if (el) { el.textContent = n || "VS"; el.classList.toggle("go", !n); el.style.animation = "none"; void el.offsetWidth; el.style.animation = ""; }
    if (sub) sub.innerHTML = n ? "<span>Приготовься!</span>" : "<span>Друг зашёл!</span>";
  }, 100);
}
function lobbyList() {
  const el = $id("lv-friends"); if (!el || !BL || !BL.live) return;
  const inv = BL.live.invited;
  el.innerHTML = SOC.friends.length ? SOC.friends.map(p => {
    const sent = inv.includes(p.id);
    return friendRow(p, `<button class="btn mini${sent ? " ghost" : ""}" data-act="liveInvite" data-id="${esc(p.id)}" ${sent ? "disabled" : ""}>${sent ? "Отправлено" : "Позвать"}</button>`);
  }).join("") : `<p class="muted center" style="margin:6px 0 0">Друзей пока нет: отправь ссылку, и друг зайдёт сам.</p>`;
}
function liveWaitHtml() {
  after(lobbyList);
  return `${topbar("Дуэль", "ждём друга", "✕")}
    <div class="panel center wait-card">
      <div class="radar"><i></i><i></i><i></i><span>${picon("flash-1", 44, "gold")}</span></div>
      <h1 style="margin:14px 0 6px">Ждём друга…</h1>
      <p class="muted" style="margin:0">Игра начнётся, как только друг зайдёт. Без него дуэль не стартует.</p>
      <div class="fr-actions" style="margin-top:16px"><button class="btn shine" data-act="liveShare">Поделиться</button><button class="btn ghost" data-act="liveCopy">Копировать ссылку</button></div>
      <p class="muted" style="font-size:12.5px;margin:10px 0 0">Ссылку можно отправить в любом приложении.</p></div>
    <div class="section"><h3>Позвать из друзей</h3></div>
    <div id="lv-friends">${SOC.friends.length ? "" : `<div class="skeleton" style="height:76px;border-radius:20px"></div>`}</div>`;
}
function liveOverHtml() {
  const L = BL.live, o = liveOpp() || { id: "", name: "Друг", score: 0 };
  if (!L.finished) return `<div class="center" style="margin-top:34px"><div class="res-ico">${picon("flash-1", 72, "gold")}</div>
    <h1 style="margin:14px 0 4px;font-size:28px">${rise("Время вышло!")}</h1><p class="muted">Ждём, пока друг закончит…</p></div>
    <div class="grid2">${skew(counter(BL.score), "ты")}${skew(`<span id="ov-opp">${o.score}</span>`, esc(o.name))}</div>`;
  const win = !!o.left || BL.score > o.score, draw = !o.left && BL.score === o.score;
  const head = win ? "Ты победил(а)!" : draw ? "Ничья!" : "Друг впереди!";
  after(() => { haptic(win ? "ok" : "light"); });
  return `<div class="center" style="margin-top:26px"><div class="res-ico">${picon("flash-1", 72, win ? "gold" : "brand")}</div>
    <h1 style="margin:14px 0 4px;font-size:28px">${rise(head)}</h1>${o.left ? `<p class="muted" style="margin:0">Друг вышел из дуэли</p>` : ""}</div>
    <div class="grid2" style="margin-top:14px">${skew(counter(BL.score), "ты")}${skew(counter(o.score), esc(o.name))}</div>
    <div style="margin-top:18px">
      <button class="btn shine" data-act="liveRematch">Реванш</button>
      ${o.id && !isFriend(o.id) ? `<button class="btn ghost" style="margin-top:8px" data-act="liveAddFriend" data-id="${esc(o.id)}">Добавить в друзья</button>` : ""}
      <button class="btn ghost" style="margin-top:8px" data-act="home">В главное меню</button></div>`;
}
const liveShareText = () => LANG === "kk" ? "Qadam-да дуэльге кел! Кіргенде ойын бірден басталады." : "Заходи на дуэль в Qadam! Игра начнётся сразу, как ты зайдёшь.";

const SOCIAL_ACTIONS = {
  friendOpen(el) { haptic(); go("friend", { id: el.dataset.id }); },
  friendShare() { haptic(); shareText(LANG === "kk" ? "Qadam-да дос болайық: информатика үйреніп, дуэльде ойнаймыз!" : "Давай дружить в Qadam: учим информатику и играем в дуэли!", friendLink()); },
  friendCopy() { copyText(friendLink()); },
  friendsRetry() { SOC.ok = null; socSync().then(() => render(false)); },
  friendRemove(el) {
    if (el.dataset.sure !== "1") { el.dataset.sure = "1"; el.textContent = "Точно удалить?"; haptic("warning"); return; }
    soc("friend_remove", { id: el.dataset.id }).then(() => { SOC.friends = SOC.friends.filter(f => f.id !== el.dataset.id); back(); toast("Друг удалён"); }).catch(() => toast("Нет связи с сервером"));
  },
  liveFriend(el) { haptic(); liveCreate(el.dataset.id); },
  liveInvite(el) { liveInvite(el.dataset.id); },
  liveShare() { haptic(); shareText(liveShareText(), liveLink(BL.live.code)); },
  liveCopy() { copyText(liveLink(BL.live.code)); },
  liveAccept(el) { haptic(); liveJoin(el.dataset.code); },
  liveRematch() { const o = liveOpp(); haptic(); liveCreate(o && isFriend(o.id) ? o.id : null); },
  liveAddFriend(el) {
    soc("friend_add", { id: el.dataset.id }).then(j => {
      if (j.ok) { SOC.friends.push(j.friend); el.remove(); haptic("ok"); toast("Друг добавлен"); } else toast("Не получилось добавить друга");
    }).catch(() => toast("Нет связи с сервером"));
  },
};

/* ── Охота на баги: найди строку с ошибкой и выбери исправление ── */
let BG = null;
const BUG_LV = { 1: "Новичок", 2: "Знаток", 3: "Эксперт" };
const bugList = () => window.BUGS || [];
const nextBug = () => bugList().find(b => !(S.bugs || []).includes(b.id));
SCREENS.bugs = () => {
  setAccent();
  const list = bugList(), solved = S.bugs || [], nxt = nextBug();
  const groups = [1, 2, 3].map(lv => `<div class="section"><h3>${BUG_LV[lv]}</h3></div><div class="bug-grid">${list.map((b, i) => [b, i]).filter(([b]) => b.lv === lv)
    .map(([b, i]) => `<button class="bug-cell${solved.includes(b.id) ? " done" : ""}" data-act="bugOpen" data-id="${b.id}">${solved.includes(b.id) ? ico("check", 20) : i + 1}</button>`).join("")}</div>`).join("");
  return `${topbar("Охота на баги", `${solved.length} из ${list.length}`)}
    <div class="panel"><p class="muted" style="margin:0">В каждой программе спрятан один баг. Найди строку с ошибкой и исправь её.</p>
      ${nxt ? `<button class="btn shine" style="margin-top:12px" data-act="bugOpen" data-id="${nxt.id}">Следующий баг</button>` : `<h3 style="margin:12px 0 0">Все баги найдены!</h3>`}</div>
    ${groups}`;
};
SCREENS.bug = ({ id }) => {
  setAccent();
  const list = bugList(), b = list.find(x => x.id === id), n = list.indexOf(b) + 1;
  if (!BG || BG.id !== id) BG = { id, stage: 1, miss: [], opts: shuf([0, 1, 2], Math.random), wrongFix: [], gained: 0 };
  const fixed = BG.stage === 3, lines = b.code.map((line, i) => {
    const text = fixed && i === b.bug ? b.fix[0] : line;
    const cls = i === b.bug ? (fixed ? " ok" : BG.stage === 2 ? " bad" : "") : BG.miss.includes(i) ? " miss" : "";
    return line === "" && i !== b.bug ? `<div class="bug-line empty"><span class="ln">${i + 1}</span><code> </code></div>`
      : `<button class="bug-line${cls}" data-act="bugLine" data-i="${i}" ${BG.stage !== 1 ? "disabled" : ""}><span class="ln">${i + 1}</span><code>${esc(text) || " "}</code></button>`;
  }).join("");
  let tail = "";
  if (BG.stage === 1) tail = `<p class="muted center" style="margin-top:14px">Нажми на строку, в которой баг</p>`;
  else if (BG.stage === 2) tail = `<p class="center" style="margin:14px 0 8px"><b>Нашёл! Теперь выбери, как исправить</b></p>
    <div class="options">${BG.opts.map(k => `<button class="option bug-opt${BG.wrongFix.includes(k) ? " wrong" : ""}" data-act="bugFix" data-k="${k}"><code>${esc(b.fix[k])}</code></button>`).join("")}</div>`;
  else tail = `<div class="panel bug-out"><small class="muted">Вывод программы</small><pre>${esc(b.out)}</pre></div>
    <div class="panel"><div class="center"><h2 style="margin:0 0 6px">${rise("Баг пойман!")}</h2></div><small class="muted">Почему так</small><p style="margin:4px 0 0">${esc(b.why[LANG] || b.why.ru)}</p>
      ${BG.gained ? `<div style="max-width:220px;margin:12px auto 0">${skew(`+${BG.gained} ${ico("star", 26)}`, "звезда за баг")}</div>` : ""}</div>
    <div class="sticky-bottom">${nextBug() ? `<button class="btn shine" data-act="bugOpen" data-id="${nextBug().id}">Следующий баг</button>` : ""}
      <button class="btn ghost" style="margin-top:8px" data-act="back">К списку багов</button></div>`;
  return `${topbar("Охота на баги", `№ ${n}`)}
    <div class="panel"><small class="muted">Задача</small><p style="margin:4px 0 0">${esc(b.goal[LANG] || b.goal.ru)}</p></div>
    <div class="bug-code">${lines}</div>${tail}`;
};

SCREENS.tracks = () => `
  <div class="topbar"><div class="grow"><small class="muted">1–11 класс</small><h2>Все курсы</h2></div></div>
  <div class="stagger">${C.tracks.map(t => {
    const d = passedCount(t), n = t.lessons.length, mine = t.id === myTrack().id;
    return `<div style="--c:${t.color};margin-bottom:14px">${folder(gradesLabel(t) + (mine ? " · твой" : ""), `
      <span class="track-row"><span class="track-emoji" style="--tc:${t.color}">${em(t.emoji)}</span>
        <span class="grow"><span class="tile-title" style="margin:0">${esc(t.title)}</span><span class="tile-sub">${esc(t.subtitle)}</span></span></span>
      <div style="margin-top:12px">${seg(d / n * 100, `${d} из ${n} уроков`)}</div>`, `data-act="openTrack" data-id="${t.id}"`, "spot")}</div>`;
  }).join("")}</div>`;

SCREENS.track = ({ id }) => {
  const t = TRACK[id]; setAccent(t.color);
  const firstOpen = t.lessons.find(l => !isPassed(l.id));
  const d = passedCount(t);
  return `${topbar(esc(t.title), `${em(t.emoji)} ${gradesLabel(t)}`)}
  <section class="hero">
    ${heroBg()}
    <div class="content">
      <span class="chip"><span class="dot"></span>${t.subject} · ${t.lessons.length} уроков</span>
      <h1 style="font-size:24px">${blurIn(t.subtitle)}</h1>
      <div style="margin-top:14px">${seg(d / t.lessons.length * 100, `Пройдено ${d} из ${t.lessons.length}`)}</div>
    </div>
  </section>
  <div class="path stagger">${t.lessons.map((l, i) => {
    const sec = t.sections && t.sections.find(x => x.ids[0] === l.id);
    const r = S.results[l.id], passed = isPassed(l.id), open = isUnlocked(l.id);
    const cls = passed ? (r[0] === r[1] ? "perfect" : "done") : !open ? "locked" : l === firstOpen ? "current" : "";
    return `${sec ? `<div class="path-section"><span>${esc(sec.title)}</span></div>` : ""}<div class="node-wrap" style="--k:${Math.sin(i * 1.25).toFixed(2)}">
      ${l === firstOpen && open ? `<span class="node-tag">СТАРТ</span>` : ""}
      <button class="node ${cls}" data-act="openLesson" data-id="${l.id}" aria-label="${esc(l.title)}">${!open ? ico("lock", 40) : em(l.emoji)}</button>
      <div class="node-label">${i + 1}. ${esc(l.title)}
        ${r ? `<div class="node-stars">${"⭐".repeat(r[0])}${"☆".repeat(r[1] - r[0])}</div>` : ""}</div>
    </div>`;
  }).join("")}</div>`;
};

SCREENS.lesson = ({ id, step = 0 }) => {
  const l = LESSON[id], t = LTRACK[id]; setAccent(t.color);
  const idx = t.lessons.indexOf(l) + 1;
  const head = topbar(esc(l.title), `${em(t.emoji)} Урок ${idx} · ${["Теория", "Пример", "Практика"][step]}`) +
    `<div class="steps">${[0, 1, 2].map(s => `<i class="${s <= step ? "on" : ""}"></i>`).join("")}</div>`;
  if (step === 0) {
    const blocks = l.theory.split("\n\n").map(b => `<p style="margin:0 0 12px">${b.replace(/\n/g, "<br>")}</p>`).join("");
    return head + `${videoCard(l)}
      <div class="panel lesson-text reveal"><div style="font-size:34px;margin-bottom:6px">${em(l.emoji)}</div>${blocks}</div>
      <div class="sticky-bottom"><button class="btn shine" data-act="step" data-id="${id}" data-step="1">Понятно, дальше</button></div>`;
  }
  return head + `${l.code ? codeWindow(l.code, id, true) : ""}
    <div class="tip reveal"><div>💡 ${esc(l.tip)}</div></div>
    ${pzOf(id) ? `<button class="panel pz-entry" data-act="openPz" data-id="${id}">${ico("puzzle", 30)}<div class="grow"><b>Собери код из блоков</b><br><small class="muted">Без печати: расставь строки по порядку</small></div>${pzDone().includes(id) ? ico("check", 26) : `<span class="pz-go">›</span>`}</button>` : ""}
    <div class="panel" style="margin-top:12px"><div class="row"><span style="font-size:26px">🧠</span>
      <div class="grow"><b>Дальше — ${l.quiz.length} задания</b><br><small class="muted">Ответ с первой попытки — ⭐. Ошибёшься — дам подсказку.</small></div></div></div>
    <div class="sticky-bottom"><button class="btn shine" data-act="startQuiz" data-id="${id}">К практике</button></div>`;
};

// ─────────────── движок заданий ───────────────
let Q = null;
function fisher(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function startSession(mode, items, lid) {
  Q = { mode, items, lid, pos: 0, correct: 0, tries: 0, excluded: [], revealed: false, wrong: [], right: [], feedback: null };
  go("quiz", {}, stack.at(-1).name === "quiz");
}

SCREENS.quiz = () => {
  if (!Q) return SCREENS.home();
  const [lid, qi] = Q.items[Q.pos], l = LESSON[lid], q = l.quiz[qi], t = LTRACK[lid];
  setAccent(t.color);
  const n = Q.items.length;
  let body;
  if (q.input) {
    body = `<input class="answer-input" id="ans" inputmode="text" autocomplete="off" placeholder="Твой ответ" ${Q.revealed ? "disabled" : ""}>
      ${Q.revealed ? "" : `<button class="btn" style="margin-top:12px" data-act="checkInput">Проверить</button>`}`;
  } else {
    const perm = (Q.perms = Q.perms || {})[Q.pos] = (Q.perms || {})[Q.pos] || fisher(q.options.map((_, i) => i));
    body = `<div class="options stagger">${perm.map((i, k) => { const o = q.options[i];
      let cls = "";
      if (Q.revealed && i === q.answer) cls = "right";
      else if (Q.revealed && i === Q.lastPick) cls = "wrong";
      else if (Q.excluded.includes(i)) cls = "gone";
      return `<button class="option ${cls}" data-act="pick" data-i="${i}" ${Q.revealed ? "disabled" : ""}>
        <span class="letter">${cls === "right" ? ico("check-mark", 18) : cls === "wrong" ? ico("cross-mark", 18) : "ABCD"[k]}</span><span>${esc(o)}</span></button>`;
    }).join("")}</div>`;
  }
  const fb = Q.feedback ? `<div class="feedback ${Q.feedback.kind}">${Q.feedback.html}</div>` : "";
  const bottom = Q.revealed
    ? `<div class="sticky-bottom"><button class="btn shine" data-act="next">${Q.pos + 1 >= n ? "Итоги" : "Дальше"}</button></div>`
    : `<button class="btn ghost" style="margin-top:14px" data-act="skip">Не знаю — покажи ответ</button>`;
  const sub = Q.mode === "lesson" ? `${em(t.emoji)} ${esc(l.title)}` : `🔁 Работа над ошибками · ${esc(l.title)}`;
  return `${topbar(`Задание ${Q.pos + 1} из ${n}`, sub, "✕")}
    ${seg(Q.pos / n * 100, "Практика")}
    ${q.ctx ? `<div class="ctx-note">${esc(q.ctx)}</div>` : ""}
    <div class="q-title">${esc(q.q)}</div>
    ${q.code ? `<div style="margin-bottom:14px">${codeWindow(q.code, lid)}</div>` : ""}
    ${Q.revealed ? "" : kodikFab(lid, qi)}
    ${body}${fb}${simCard()}${bottom}`;
};

/* «Ещё одно задание»: после ошибки ИИ придумывает похожую задачу. Это тренировка — на звёзды и прогресс не влияет. */
function simCard() {
  if (!Q.revealed || !Q.missed) return "";
  const m = Q.sim;
  if (!m) return `<button class="btn ghost sim-btn" data-act="simTask">${ico("sparkles", 22)} Ещё одно такое задание</button>`;
  if (m.loading) return `<div class="panel sim"><div class="sim-head">🎯 Придумываю похожее задание…</div><div class="skeleton" style="height:18px;margin:10px 0"></div><div class="skeleton" style="height:46px;margin-top:8px"></div><div class="skeleton" style="height:46px;margin-top:8px"></div></div>`;
  if (m.error) return `<div class="panel sim"><div class="sim-head">${esc(m.error)}</div><button class="btn ghost" style="margin-top:10px" data-act="simTask">Попробовать ещё раз</button></div>`;
  const t = m.task, done = m.pick != null;
  const opts = t.options.map((o, i) => {
    const cls = done && i === t.answer ? "right" : done && i === m.pick ? "wrong" : "";
    return `<button class="option ${cls}" data-act="simPick" data-i="${i}" ${done ? "disabled" : ""}>
      <span class="letter">${cls === "right" ? ico("check-mark", 18) : cls === "wrong" ? ico("cross-mark", 18) : "ABCD"[i]}</span><span>${esc(o)}</span></button>`;
  }).join("");
  const res = !done ? "" : m.pick === t.answer
    ? `<div class="feedback ok"><div class="fb-head">${ico("check", 34)}Теперь получилось! 💪</div>${esc(t.explain)}</div>`
    : `<div class="feedback no"><div class="fb-head">✕ Пока не то</div>Правильный ответ: <b>${esc(t.options[t.answer])}</b><br><span class="muted">${esc(t.explain)}</span></div>`;
  return `<div class="panel sim"><div class="sim-head">🎯 Тренировка <small class="muted">· не влияет на звёзды · придумал ИИ, может ошибаться</small></div>
    <div class="q-title sim-q">${esc(t.q)}</div>
    ${t.code ? `<div style="margin-bottom:12px">${codeWindow(t.code, Q.items[Q.pos][0])}</div>` : ""}
    <div class="options">${opts}</div>${res}
    ${done ? `<button class="btn ghost" style="margin-top:12px" data-act="simTask">${ico("sparkles", 22)} Ещё одно</button>` : ""}</div>`;
}
function rerenderSim() {
  render(false);
  document.querySelector(".page").style.animation = "none";
  document.querySelectorAll(".stagger > *, .seg i").forEach(e => { e.style.animation = "none"; e.style.opacity = 1; });
  const c = document.querySelector(".sim .feedback") || document.querySelector(".sim");
  if (c) c.scrollIntoView({ behavior: "smooth", block: "center" });
}

/* ─────────────── «Собери код»: Python из готовых строк (печатать на телефоне не нужно) ─────────────── */
const PZ_DATA = window.PARSONS || {};
const pzOf = id => PZ_DATA[id] && (PZ_DATA[id][LANG] || PZ_DATA[id].ru);
const pzDone = () => { try { return JSON.parse(store.get("kk_pz") || "[]"); } catch (e) { return []; } };
let PZ = null;
function pzStart(id) {
  const p = pzOf(id), all = [...p.lines, ...p.extra].map((_, i) => i);
  let pool; do { pool = [...all].sort(() => Math.random() - .5); } while (pool.length > 2 && pool.every((v, i) => v === i));
  PZ = { id, p, placed: [], pool, checks: 0, bad: -1, done: false };
}
const pzLine = (i, extra = "") => {
  const s = PZ.p.lines.concat(PZ.p.extra)[i], ind = (s.length - s.trimStart().length) / 4;
  return `<button class="pz-block ${extra}" data-act="pzTap" data-b="${i}" style="--ind:${ind}">${ind ? `<span class="pz-ind">${"<i></i>".repeat(ind)}</span>` : ""}<code>${highlight(s.trimStart(), PZ.id)}</code></button>`;
};
function pzPrefix() {   // сколько первых строк уже стоят верно (по лучшему из допустимых порядков)
  let best = 0, seq = PZ.p.accept[0];
  for (const a of PZ.p.accept) { let k = 0; while (k < PZ.placed.length && PZ.placed[k] === a[k]) k++; if (k > best) { best = k; seq = a; } }
  return { best, seq };
}
function pzRunHtml() {
  const p = PZ.p, tr_ = p.trace, n = tr_.length, k = Math.min(PZ.step, n - 1), ev = tr_[k], prev = k > 0 ? tr_[k - 1] : null;
  const last = k === n - 1;
  const rows = p.lines.map((s, i) => {
    const ind = (s.length - s.trimStart().length) / 4;
    return `<div class="pz-rrow ${ev.i === i ? "cur" : ""}" data-i="${i}"><span class="pz-n">${i + 1}</span><div class="pz-rline" style="--ind:${ind}">${ind ? `<span class="pz-ind">${"<i></i>".repeat(ind)}</span>` : ""}<code>${highlight(s.trimStart(), PZ.id)}</code></div></div>`;
  }).join("");
  const vars = Object.entries(ev.vars || {});
  const chips = vars.length ? vars.map(([name, v]) => `<span class="pz-var ${prev && (prev.vars || {})[name] !== v ? "chg" : ""}"><b>${esc(name)}</b> = ${esc(v)}</span>`).join("")
    : `<small class="muted">Пока нет переменных</small>`;
  const outTxt = ev.out.replace(/\n$/, "");
  const explain = p.lines.map((s, i) => `<div class="pz-exrow ${ev.i === i ? "cur" : ""}"><code>${highlight(s.trim(), PZ.id)}</code><span>${esc(p.ex[i])}</span></div>`).join("");
  return `<div class="pz-label">Запуск программы <small class="muted">· <span>Шаг ${k + 1} из ${n}</span></small></div>
    <div class="code-window pz-prog pz-run"><div class="bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span>main.py</span></div>${rows}</div>
    <div class="pz-say"><div class="pz-say-t">${ev.depth ? `<span class="pz-depth">Вызов функции · уровень ${ev.depth}</span>` : ""}${esc(p.ex[ev.i])}</div></div>
    <div class="pz-vars">${chips}</div>
    <div class="pz-label" style="margin-top:12px">Вывод программы</div>
    <pre class="pz-out pz-term">${outTxt ? esc(outTxt) : `<span class="pz-dim">пока пусто</span>`}</pre>
    <div class="pz-ctrl">
      <button class="btn ghost" data-act="pzRestart" aria-label="Сначала">${SVG_REDO}</button>
      <button class="btn ghost" data-act="pzStep" data-d="-1" ${k === 0 ? "disabled" : ""} aria-label="Назад">‹</button>
      <button class="btn pz-play" data-act="pzPlay">${PZ.playing ? SVG_PAUSE + "Пауза" : last ? SVG_REDO + "Ещё раз" : SVG_PLAY + "Дальше"}</button>
      <button class="btn ghost" data-act="pzStep" data-d="1" ${last ? "disabled" : ""} aria-label="Вперёд">›</button>
    </div>
    ${last ? `<div class="feedback ok"><div class="fb-head">${ico("check", 34)}Готово! Программа выполнена</div>Python прошёл по строкам сверху вниз и вывел то, что ты видишь выше.</div>` : ""}
    <div class="pz-label">Разбор по блокам</div>
    <div class="panel pz-explain">${explain}</div>`;
}
function pzBoard() {
  const p = PZ.p, need = p.lines.length;
  if (PZ.done) return `${pzRunHtml()}<div class="sticky-bottom"><button class="btn shine" data-act="pzNext">${LESSON[PZ.id].quiz.length ? "К практике" : "Готово"}</button></div>`;
  const prog = PZ.placed.map((b, k) => `<div class="pz-row"><span class="pz-n">${k + 1}</span>${pzLine(b, PZ.bad >= 0 && k >= PZ.bad ? "bad" : "")}</div>`).join("")
    + Array.from({ length: Math.max(0, need - PZ.placed.length) }, (_, k) => `<div class="pz-row"><span class="pz-n">${PZ.placed.length + k + 1}</span><div class="pz-slot"></div></div>`).join("");
  const pool = PZ.pool.filter(b => !PZ.placed.includes(b));
  const res = `${PZ.bad >= 0 ? `<div class="feedback hint"><div class="fb-head">${ico("sparkles", 30)}Почти!</div><span>${PZ.bad === 0 ? "Подумай, с какой строки программа должна начаться." : `Первые ${PZ.bad} стр. верно, а с выделенной что-то не так.`}</span>${p.extra.length ? " <span>Одна строка здесь лишняя — она с ошибкой.</span>" : ""}</div>` : ""}
       <div class="pz-actions"><button class="btn ghost" data-act="pzReset">Сбросить</button>
       ${PZ.checks >= 2 ? `<button class="btn ghost" data-act="pzHint">Подсказка</button>` : ""}
       <button class="btn pz-runbtn" data-act="pzCheck" ${PZ.placed.length === need ? "" : "disabled"}>${SVG_PLAY}Запустить</button></div>`;
  return `<div class="pz-label">Твоя программа <small class="muted">· нажми на строку, чтобы убрать</small></div>
    <div class="code-window pz-prog"><div class="bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span>main.py</span></div>${prog}</div>
    <div class="pz-label">Строки кода <small class="muted">· <span>нажимай по порядку</span>${p.extra.length ? " · <span>одна лишняя</span>" : ""}</small></div><div class="pz-pool">${pool.map(b => pzLine(b)).join("") || `<small class="muted">Все строки на месте — нажми «Запустить»</small>`}</div>
    ${res}`;
}
function pzRedraw() { const b = document.querySelector(".pz-board"); if (b) b.innerHTML = pzBoard(); }
const SVG_PLAY = `<svg class="pz-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8z" fill="currentColor"/></svg>`;
const SVG_PAUSE = `<svg class="pz-svg" viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="4" width="4.5" height="16" rx="1.4" fill="currentColor"/><rect x="14" y="4" width="4.5" height="16" rx="1.4" fill="currentColor"/></svg>`;
const SVG_REDO = `<svg class="pz-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v5h5"/></svg>`;
function pzStop() { if (PZ) PZ.playing = false; clearInterval(PZ_TIMER); PZ_TIMER = 0; }
let PZ_TIMER = 0;
function pzTick() {
  if (!PZ || !PZ.done || !document.querySelector(".pz-run")) { pzStop(); return; }
  PZ.step++;
  if (PZ.step >= PZ.p.trace.length - 1) pzStop();
  pzRunRedraw();
}
function pzRunRedraw() {   // перерисовать запуск, не сдвигая страницу
  const y = window.scrollY, b = document.querySelector(".pz-board"); if (!b) return;
  b.innerHTML = pzBoard(); window.scrollTo(0, y);
}
function pzPlay() {
  pzStop(); PZ.playing = true; pzRunRedraw(); PZ_TIMER = setInterval(pzTick, 1500);
}
SCREENS.parsons = ({ id }) => {
  const l = LESSON[id], t = LTRACK[id]; setAccent(t.color);
  if (!PZ || PZ.id !== id) pzStart(id);
  return `${topbar("Собери код", `🧩 ${esc(l.title)}`)}
    <div class="panel pz-goal"><div class="pz-label" style="margin-top:0">Программа должна вывести:</div><pre class="pz-out">${esc(PZ.p.output)}</pre></div>
    <div class="pz-board">${pzBoard()}</div>`;
};

function answer(correct, pick = null, skipped = false) {
  if (!Q || Q.revealed) return;
  const [lid, qi] = Q.items[Q.pos], q = LESSON[lid].quiz[qi];
  if (!correct && !skipped && Q.tries === 0) {
    Q.tries = 1; haptic("warning");
    if (pick !== null) Q.excluded.push(pick);
    Q.fbMake = () => ({ kind: "hint", html: `<div class="fb-head">💡 Почти! Попробуй ещё раз</div>${esc(q.hint || "Перечитай теорию урока — ответ там 😉")}` });
    Q.feedback = Q.fbMake();
    return rerenderQuiz(true);
  }
  Q.revealed = true; Q.lastPick = pick; Q.missed = !correct;
  const firstTry = correct && Q.tries === 0;
  if (firstTry) Q.correct++;
  (correct ? Q.right : Q.wrong).push([lid, qi]);
  const right = q.input ? q.answers[0] : q.options[q.answer];
  const praise = ["Верно!", "Отлично!", "Супер!", "В точку!", "Так держать!"][Math.floor(Math.random() * 5)];
  if (correct) {
    haptic("ok"); if (firstTry) toast("+1 ⭐", 1200);
    Q.fbMake = () => ({ kind: "ok", html: `<div class="fb-head">${ico("check", 34)}${praise}${firstTry ? "" : " <small class='muted' style='font:600 13px var(--sans)'>со второй попытки</small>"}</div>${esc(q.explain)}` });
  } else {
    haptic("error");
    Q.fbMake = () => ({ kind: "no", html: `<div class="fb-head">${skipped ? "📘 Разберёмся" : "✕ Ошибка"}</div>
      Правильный ответ: <b>${esc(right)}</b><br><span class="muted">${esc(q.explain)}</span>
      ${skipped ? "" : `<br><small class="muted">Задание попадёт в «Работу над ошибками».</small>`}` });
  }
  Q.feedback = Q.fbMake();
  rerenderQuiz(false);
}

function rerenderQuiz(wrongShake) {
  const keep = document.getElementById("ans") ? document.getElementById("ans").value : "";
  render(false);
  document.querySelector(".page").style.animation = "none";
  document.querySelectorAll(".stagger > *, .seg i").forEach(e => { e.style.animation = "none"; e.style.opacity = 1; });
  const inp = document.getElementById("ans");
  if (inp) {
    inp.value = Q.revealed ? keep : "";
    if (wrongShake) inp.classList.add("wrong");
    if (!Q.revealed) inp.focus();
  }
  const fb = document.querySelector(".feedback");
  if (fb) fb.scrollIntoView({ behavior: "smooth", block: "center" });
}

const norm = s => s.trim().replace(/^["'«»]+|["'«»]+$/g, "").toLowerCase().replace(/,/g, ".").replace(/\s+/g, " ");

async function finishQuiz() {
  const q = Q; Q = null;
  go("loadingResult", {}, true);
  let res;
  try {
    res = q.mode === "lesson"
      ? await api.result({ lid: q.lid, correct: q.correct, total: q.items.length, wrong: q.wrong.map(x => x[1]), right: q.right.map(x => x[1]) })
      : await api.review({ right: q.right, wrong: q.wrong });
  } catch (e) {
    toast("😕 Нет связи с сервером. Попробуй ещё раз.");
    stack.length = 0; return go("home");
  }
  S = res.state;
  go("result", { q, gained: res.gained || 0, ach: res.newAchievements || [] }, true);
}

SCREENS.loadingResult = () => `<div style="max-width:240px;margin:110px auto 0">${codeCard()}</div>
  <p class="muted center" style="margin-top:18px">Считаем звёзды…</p>`;

SCREENS.result = ({ q, gained, ach }) => {
  const total = q.items.length, pct = Math.round(q.correct / total * 100);
  const ok = q.mode === "review" || q.correct >= total * C.passRatio;
  const perfect = q.correct === total;
  after(() => { if (ok) { confetti(perfect ? 200 : 120); haptic("ok"); } setTimeout(() => showAchievements(ach), 1400); });
  if (q.mode === "review") {
    return `<div class="center" style="margin-top:34px">
      ${ring(pct, { size: 150, stroke: 13, label: `${q.correct}/${total}`, sub: "с первой попытки" })}
      <h1 style="margin:18px 0 6px;font-size:30px">${rise(S.mistakes.length ? "Хорошая работа!" : "Ошибок не осталось!")}</h1>
      <p class="muted">${S.mistakes.length ? `Осталось на повторение: ${S.mistakes.length}` : "Ты молодец 🧹✨"}</p></div>
      ${S.mistakes.length ? `<button class="btn shine" style="margin-top:12px" data-act="review">Продолжить</button>` : ""}
      <button class="btn ghost" style="margin-top:10px" data-act="home">В главное меню</button>`;
  }
  const t = LTRACK[q.lid], i = t.lessons.findIndex(l => l.id === q.lid), next = t.lessons[i + 1];
  return `<div class="center" style="margin-top:26px">
    <div class="res-ico res-emoji">${perfect ? "🏆" : ok ? "🎉" : "💪"}</div>
    ${ring(pct, { size: 160, stroke: 14, label: `${q.correct}/${total}`, sub: "с 1-й попытки", color: ok ? "var(--c)" : "var(--bad)" })}
    <h1 style="margin:18px 0 6px;font-size:30px">${rise(perfect ? "Идеально!" : ok ? "Урок пройден!" : "Почти получилось")}</h1>
    <p class="muted" style="margin:0 0 16px">${ok ? (next ? "🔓 Открыт следующий урок" : "🎓 Курс пройден! Контрольная ждёт в боте") : "Реши с первой попытки хотя бы половину. Повтори теорию — получится 💪"}</p>
    </div>
    <div class="grid2">${skew(`+<span data-ticker="${gained}"></span> ${ico("star", 30)}`, "новые звёзды")}${skew(`<span data-ticker="${S.user.stars}"></span>`, "всего звёзд", esc(S.user.rank))}</div>
    <div style="margin-top:18px">
      ${ok && next ? `<button class="btn shine" data-act="openLesson" data-id="${next.id}">Следующий урок</button>`
        : !ok ? `<button class="btn shine" data-act="openLesson" data-id="${q.lid}">Повторить теорию</button>` : ""}
      <div class="grid2" style="margin-top:8px">
        <button class="btn ghost" data-act="startQuiz" data-id="${q.lid}">Ещё раз</button>
        <button class="btn ghost" data-act="openTrack" data-id="${t.id}">К курсу</button>
      </div>
      ${ok ? `<button class="btn ghost" style="margin-top:8px" data-act="share" data-text="${esc(LANG === "kk"
        ? `Мен Qadam қосымшасында «${LESSON[q.lid].title}» сабағын ${q.correct}/${total} нәтижемен өттім!`
        : `Я прошёл урок «${LESSON[q.lid].title}» в Qadam: ${q.correct}/${total}!`)}">Поделиться</button>` : ""}
      <button class="btn ghost" style="margin-top:8px" data-act="home">В главное меню</button></div>`;
};

SCREENS.review = () => {
  setAccent(myTrack().color);
  if (!S.mistakes.length) return `${topbar("Работа над ошибками")}
    <div class="panel center" style="padding:40px 20px"><div style="font-size:60px">✨</div>
      <h2 style="margin:10px 0 6px">${blurIn("Ошибок нет!")}</h2><p class="muted">Все задания решены верно. Так держать!</p></div>`;
  const groups = {};
  S.mistakes.forEach(([lid]) => groups[lid] = (groups[lid] || 0) + 1);
  return `${topbar("Работа над ошибками", "как в ЯКласс")}
    <div class="panel trail center"><div style="font-size:44px">🔁</div>
      <h2 style="margin:6px 0">${counter(S.mistakes.length)} на повторение</h2>
      <p class="muted" style="margin:0 0 16px">Ошибки возвращаются, пока не решишь их верно</p>
      <button class="btn shine" data-act="review">Начать (до 5 заданий)</button></div>
    <div class="section"><h3>По темам</h3></div>
    <div class="stagger">${Object.entries(groups).map(([lid, n]) => `<div class="panel row">
      <span style="font-size:24px">${em(LESSON[lid].emoji)}</span><span class="grow"><b>${esc(LESSON[lid].title)}</b><br>
      <small class="muted">${em(LTRACK[lid].emoji)} ${esc(LTRACK[lid].title)}</small></span><b>${n}</b></div>`).join("")}</div>`;
};

SCREENS.progress = () => {
  setAccent(myTrack().color);
  const all = C.tracks.reduce((a, t) => a + t.lessons.length, 0);
  const passed = Object.keys(S.results).filter(isPassed).length;
  const nextRank = C.ranks.find(r => r.need > S.user.stars);
  const prevNeed = [...C.ranks].reverse().find(r => r.need <= S.user.stars).need;
  const rankPct = nextRank ? (S.user.stars - prevNeed) / (nextRank.need - prevNeed) * 100 : 100;
  return `<div class="topbar"><div class="grow"><small class="muted">${esc(S.user.name)}</small><h2>Мой прогресс</h2></div></div>
    <section class="hero">${heroBg()}
      <div class="content">
        <div class="row">${ring(passed / all * 100, { size: 96, stroke: 10, label: `${passed}`, sub: "уроков" })}
          <div class="grow"><span class="chip"><span class="dot"></span>${esc(S.user.rank)}</span>
            <h1 style="font-size:36px;margin:8px 0 2px"><span data-ticker="${S.user.stars}"></span> <span class="grad-text">звёзд</span></h1>
            <p style="font-size:13px">${nextRank ? `До «${esc(nextRank.name)}» — ${S.user.toNext} ⭐` : "Максимальное звание! 🚀"}</p></div></div>
        <div style="margin-top:14px">${seg(rankPct, "До следующего звания")}</div>
        <div class="stats stagger">
          ${skew(`${FLAME(34)}${counter(S.user.streak)}`, "дней подряд")}
          ${skew(counter(Object.values(S.results).filter(([b, t]) => b === t).length), "без ошибок")}
          ${skew(counter(S.mistakes.length), "на повторении")}
        </div>
      </div>
    </section>
    <div class="section"><h3>Значки</h3><small class="muted">${S.achievements.length} из ${C.achievements.length}</small></div>
    <div class="badges stagger">${C.achievements.map(a => {
      const got = S.achievements.includes(a.code);
      return `<button class="badge ${got ? "got" : "locked"}" data-act="badgeInfo" data-code="${a.code}"><span class="e">${em(a.emoji)}</span><b>${esc(a.title)}</b></button>`;
    }).join("")}</div>
    <div class="section"><h3>Курсы</h3></div>
    <div class="stagger">${C.tracks.map(t => { const d = passedCount(t); return `<div class="panel" style="--c:${t.color}">
      <div class="row" style="margin-bottom:10px"><span style="font-size:22px">${em(t.emoji)}</span><b class="grow">${esc(t.title)}</b><small class="muted">${gradesLabel(t)}</small></div>
      ${seg(d / t.lessons.length * 100, `${d} из ${t.lessons.length} уроков`)}</div>`; }).join("")}</div>`;
};

SCREENS.glossary = () => `${topbar("Справочник", "нажми на карточку, чтобы перевернуть")}
  <div class="grid2 stagger">${C.glossary.map(g => `
    <button class="flip" data-act="flip"><span class="flip-inner" style="display:block">
      <span class="flip-face flip-front">${esc(g.term)}</span>
      <span class="flip-face flip-back">${esc(g.desc)}</span></span></button>`).join("")}</div>`;

/* смена языка на лету: без перезагрузки, анимаций и мигания */
function setLang(l) {
  if (l === LANG) return;
  const old = LANG, y = window.scrollY;
  store.set("kk_lang", l); LANG = l; window.LANG = l; document.documentElement.lang = l;
  applyContentLang();
  if (S && S.user && !ONLINE) S.user.rank = rankFor(S.user.stars)[0];
  document.querySelector(".nav")?.remove();                 // нижнее меню пересоздастся на новом языке
  document.querySelector(".kodik-wrap")?.remove(); CHAT = { lid: null, qi: null, hist: [] }; CHAT_BUSY = false;
  pzStop(); PZ = null;
  if (Q && Q.fbMake) Q.feedback = Q.fbMake();
  INSTANT = true; try { render(false); } finally { INSTANT = false; }
  window.scrollTo(0, y);
  const t = document.querySelector(".lang-toggle");          // бегунок плавно переезжает
  if (t) { t.classList.replace(l, old); requestAnimationFrame(() => requestAnimationFrame(() => { t.classList.replace(old, l); t.setAttribute("aria-checked", l === "kk"); })); }
}

// ─────────────── действия ───────────────
const ACTIONS = {
  back: userBack,
  xStay() { closeExit(); },
  xLeave() { closeExit(); const cb = EXIT_CB; EXIT_CB = null; if (cb) cb(); },
  home: () => { stack.length = 0; go("home"); },
  async grade(el) {
    haptic("medium");
    S = await api.grade(+el.dataset.g);
    stack.length = 0; go("home"); socBoot();
  },
  kodik(el) { openKodik(el.dataset.lid, el.dataset.qi); },
  vidlang(el) { store.set("kk_vlang", el.dataset.v); go("lesson", { id: el.dataset.id, step: 0 }, true); },
  lang() { setLang(LANG === "kk" ? "ru" : "kk"); },
  theme() {
    store.set("kk_theme", isLight() ? "dark" : "light");
    document.documentElement.classList.add("theme-anim");
    applyTheme(); setTimeout(() => document.documentElement.classList.remove("theme-anim"), 500);
    tg && tg.HapticFeedback && tg.HapticFeedback.selectionChanged();
  },
  playVideo(el) {
    el.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${el.dataset.vid}?rel=0&autoplay=1&playsinline=1" title="Видео-объяснение"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe>`;
    el.removeAttribute("data-act"); el.classList.add("playing");
  },
  openTrack: el => go("track", { id: el.dataset.id }),
  openLesson(el) {
    const id = el.dataset.id;
    if (!isUnlocked(id)) { haptic("error"); return toast("🔒 Сначала пройди предыдущий урок"); }
    haptic(); go("lesson", { id, step: 0 });
  },
  step: el => go("lesson", { id: el.dataset.id, step: +el.dataset.step }, true),
  startQuiz(el) { const id = el.dataset.id; startSession("lesson", LESSON[id].quiz.map((_, i) => [id, i]), id); },
  review() {
    if (!S.mistakes.length) return toast("Ошибок нет 🎉");
    startSession("review", [...S.mistakes].sort(() => Math.random() - .5).slice(0, 5), null);
  },
  pick(el) { const i = +el.dataset.i, [lid, qi] = Q.items[Q.pos]; answer(i === LESSON[lid].quiz[qi].answer, i); },
  checkInput() {
    const inp = document.getElementById("ans");
    if (!inp.value.trim()) return inp.focus();
    const [lid, qi] = Q.items[Q.pos], q = LESSON[lid].quiz[qi];
    answer(q.answers.map(norm).includes(norm(inp.value)), null);
  },
  skip: () => answer(false, null, true),
  openPz(el) { haptic(); pzStop(); PZ = null; go("parsons", { id: el.dataset.id }); },
  pzTap(el) {
    if (!PZ || PZ.done) return;
    const b = +el.dataset.b, k = PZ.placed.indexOf(b);
    if (k >= 0) PZ.placed.splice(k, 1); else PZ.placed.push(b);
    PZ.bad = -1; tg && tg.HapticFeedback && tg.HapticFeedback.selectionChanged(); pzRedraw();
  },
  pzReset() { PZ.placed = []; PZ.bad = -1; haptic(); pzRedraw(); },
  pzCheck() {
    if (!PZ || PZ.placed.length !== PZ.p.lines.length) return;
    PZ.checks++;
    const { best } = pzPrefix();
    if (best === PZ.placed.length) {
      PZ.done = true; PZ.step = 0; haptic("ok"); confetti(70);
      const d = pzDone(); if (!d.includes(PZ.id)) { d.push(PZ.id); store.set("kk_pz", JSON.stringify(d)); }
    } else { PZ.bad = best; haptic("error"); }
    pzRedraw();
    if (PZ.done) { window.scrollTo({ top: 0, behavior: "smooth" }); if (PZ.p.trace) pzPlay(); }
    else { const f = document.querySelector(".pz-board .feedback"); if (f) f.scrollIntoView({ behavior: "smooth", block: "center" }); }
  },
  pzPlay() {
    if (!PZ || !PZ.done) return;
    if (PZ.playing) { pzStop(); pzRunRedraw(); return; }
    if (PZ.step >= PZ.p.trace.length - 1) PZ.step = 0;
    haptic(); pzPlay();
  },
  pzStep(el) { if (!PZ || !PZ.done) return; pzStop(); PZ.step = Math.max(0, Math.min(PZ.p.trace.length - 1, PZ.step + +el.dataset.d)); haptic(); pzRunRedraw(); },
  pzRestart() { if (!PZ || !PZ.done) return; PZ.step = 0; haptic(); pzPlay(); },
  pzHint() {   // ставит следующую верную строку (лишнее после верного начала убирается)
    const { best, seq } = pzPrefix();
    PZ.placed = PZ.placed.slice(0, best); if (best < seq.length) PZ.placed.push(seq[best]);
    PZ.bad = -1; haptic(); pzRedraw();
  },
  pzNext() { const id = PZ.id; pzStop(); PZ = null; if (LESSON[id].quiz.length) startSession("lesson", LESSON[id].quiz.map((_, i) => [id, i]), id); else back(); },
  async simTask() {
    if (!Q || (Q.sim && Q.sim.loading)) return;
    haptic(); const pos = Q.pos, [lid, qi] = Q.items[pos];
    Q.sim = { loading: true }; rerenderSim();
    const d = await api.similar(lid, qi);
    if (!Q || Q.pos !== pos) return;
    Q.sim = d.task ? { task: d.task, pick: null } : { error: d.error }; rerenderSim();
  },
  simPick(el) {
    const m = Q && Q.sim; if (!m || !m.task || m.pick != null) return;
    m.pick = +el.dataset.i; haptic(m.pick === m.task.answer ? "ok" : "error"); rerenderSim();
  },
  next() {
    Q.pos++; Q.tries = 0; Q.excluded = []; Q.revealed = false; Q.feedback = null; Q.lastPick = null; Q.missed = false; Q.sim = null;
    if (Q.pos >= Q.items.length) return finishQuiz();
    go("quiz", {}, true);
  },
  flip: el => { el.classList.toggle("on"); haptic(); },
  goal() { const o = [3, 4, 5, 7], g = S.goal || 4; haptic(); api.goal(o[(o.indexOf(g) + 1) % o.length]).then(st => { S = st; render(false); }); },
  share(el) { haptic(); shareText(el.dataset.text, el.dataset.link); },
  pixTap(el) {
    haptic("light");
    const f = PIX_FACTS[Math.floor(Math.random() * PIX_FACTS.length)], say = document.getElementById("pix-say");
    if (say) say.textContent = tr(f[LANG === "kk" ? 1 : 0]);
    const svg = el.querySelector("svg"); if (svg) { svg.classList.remove("jump"); void svg.getBoundingClientRect(); svg.classList.add("jump"); }
  },
  blitzDuel() {
    if (tg && tg.initData && SOC.ok !== false) return liveCreate();
    startDuel(myTrack().id, 100000 + Math.floor(Math.random() * 900000), null);
  },
  ...SOCIAL_ACTIONS,
  duelGo() { if (!BL || BL.phase !== "lobby") return; blCountdown(); },
  blitzOpenDuel() { BL = { phase: "intro" }; render(false); },
  duelAccept() { const c = CH; CH = null; if (c) startDuel(c.tid, c.seed, c.score); },
  bugOpen(el) { haptic(); BG = null; go("bug", { id: el.dataset.id }, stack.at(-1).name === "bug"); },
  bugLine(el) {
    const b = bugList().find(x => x.id === BG.id), i = +el.dataset.i;
    if (i === b.bug) { BG.stage = 2; haptic("ok"); render(false); return; }
    haptic("error"); if (!BG.miss.includes(i)) BG.miss.push(i); toast(tr("Здесь всё в порядке. Ищи дальше!")); render(false);
  },
  async bugFix(el) {
    const k = +el.dataset.k, b = bugList().find(x => x.id === BG.id);
    if (k !== 0) { haptic("error"); if (!BG.wrongFix.includes(k)) BG.wrongFix.push(k); toast(tr("Не то. Попробуй ещё!")); render(false); return; }
    const r = await api.bug({ id: b.id }); S = r.state || S; BG.gained = r.gained || 0; BG.stage = 3; haptic("ok");
    if (BG.gained) confetti(90);
    render(false);
  },
  blitzOpen() { haptic(); BL = null; go("blitz"); },
  blitzStart() {
    const pool = fisher(blitzPool().slice());
    BL = { phase: "play", pool, pos: 0, score: 0, right: 0, wrong: 0, combo: 0, lock: false, prev: S.blitz || 0, end: 0 };
    blPerm(); blCountdown();
  },
  blitzPick(el) {
    if (!BL || BL.phase !== "play" || BL.lock) return;
    const i = +el.dataset.i, ok = i === blCur().answer;
    BL.lastPick = i; BL.lock = true;
    if (ok) { BL.score++; BL.right++; BL.combo++; haptic("light"); if (BL.combo % 5 === 0) BL.end += 3000; }
    else { BL.combo = 0; BL.end -= 5000; haptic("error"); }
    const body = document.getElementById("bl-body"); if (body) body.innerHTML = blPlayHtml();
    const sc = document.getElementById("bl-score"), cb = document.getElementById("bl-combo");
    if (sc) sc.textContent = BL.score; if (cb) cb.textContent = BL.combo;
    setTimeout(() => {
      if (!BL || BL.phase !== "play") return;
      BL.lock = false; BL.pos++; blPerm();
      const b = document.getElementById("bl-body"); if (b) b.innerHTML = blPlayHtml();
      blTick();
    }, ok ? 260 : 800);
    blTick();
  },
  badgeInfo(el) { const a = ACH[el.dataset.code]; toast(`${em(a.emoji)} <b>${esc(a.title)}</b> — ${esc(a.desc)}`, 2600); },
};

document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-act]");
  if (a) { e.preventDefault(); return ACTIONS[a.dataset.act](a); }
  const n = e.target.closest("[data-nav]");
  if (n) { haptic(); return navTo(n.dataset.nav); }
  const g = e.target.closest("[data-go]");
  if (g) { haptic(); go(g.dataset.go); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "ans") ACTIONS.checkInput(); });

// ─────────────── темы ───────────────
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
                set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
function isLight() {
  const m = store.get("kk_theme");
  if (m === "light" || m === "dark") return m === "light";
  return tg && tg.colorScheme ? tg.colorScheme === "light" : matchMedia("(prefers-color-scheme: light)").matches;
}
function applyTheme() {
  const light = isLight();
  document.documentElement.classList.toggle("light", light);
  const bg = light ? "#f2f1ff" : "#0e0f1f";
  if (tg) try { tg.setHeaderColor(bg); tg.setBackgroundColor(bg); } catch (e) {}
  document.querySelectorAll(".theme-toggle").forEach(b => { b.setAttribute("aria-pressed", light); b.innerHTML = ico(light ? "sun" : "moon", 30); });
}

// ─────────────── старт ───────────────
async function boot() {
  applyTheme();
  if (tg) { tg.ready(); tg.expand(); tg.BackButton.onClick(userBack); }
  setAccent("#8b7bff");
  go("loading");
  if (ONLINE) {   // нет сервера бота (например, статичный хостинг) — работаем локально, как в демо
    try {
      const r = await fetch(API_BASE + "/api/ping", { signal: AbortSignal.timeout(4000) });
      const j = r.ok ? await r.json() : null;
      if (!j || !j.ok) ONLINE = false;
    } catch (e) { ONLINE = false; }
  }
  if (!ONLINE) await demo.pull();
  try { S = await api.me(); } catch (e) {
    $app.innerHTML = `<div class="panel center" style="margin-top:40px"><div style="font-size:48px">😕</div>
      <h2>Не удалось загрузить</h2><p class="muted">Проверьте интернет и откройте приложение ещё раз.</p></div>`;
    return;
  }
  try {
    const u = new URL(location.href), raw = u.searchParams.get("c") || (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param);
    CH = parseChallenge(raw);
    const sp = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || "";
    PEND = { f: u.searchParams.get("f") || (/^f-(\d{3,15})$/.exec(sp) || [])[1] || "", r: (u.searchParams.get("r") || (/^d-([A-Z2-9]{6})$/.exec(sp) || [])[1] || "").toUpperCase() };
    let ch = false;
    for (const k of ["c", "f", "r"]) if (u.searchParams.has(k)) { u.searchParams.delete(k); ch = true; }
    if (ch) history.replaceState(null, "", u.pathname + u.search + u.hash);
  } catch (e) {}
  stack.length = 0;
  go(S.user.grade ? "home" : "grade");
  if (S.user.grade) socBoot();
}
boot();
})();
