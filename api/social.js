/* Друзья и живые дуэли Qadam (Vercel-функция).
   Нужно в Vercel → Settings → Environment Variables:
     BOT_TOKEN                      — токен бота (проверка подписи Telegram и уведомления друзьям)
     KV_REST_API_URL, KV_REST_API_TOKEN  (или UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN)
                                    — их создаёт интеграция Upstash Redis (Vercel → Storage → Upstash → Create)
     APP_URL                        — по желанию: адрес сайта, если он отличается от адреса запроса
   Открой в браузере https://ваш-сайт/api/social — покажет, что подключено (значения не раскрываются). */
const crypto = require("crypto");

// Upstash-интеграция может добавить свой префикс к именам (например STORAGE_KV_REST_API_URL), поэтому ищем по окончанию имени
const envBy = re => { const k = Object.keys(process.env).find(n => re.test(n) && process.env[n]); return k ? process.env[k] : ""; };
const URL_ = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || envBy(/(KV_REST_API_URL|UPSTASH_REDIS_REST_URL)$/);
const TOKEN_ = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || envBy(/(KV_REST_API_TOKEN|UPSTASH_REDIS_REST_TOKEN)$/);
const ONLINE_MS = 70000;          // «в сети»: приложение присылало сигнал не позже, чем минуту назад
const ROOM_TTL = 3600;            // комната живёт час
const START_DELAY = 6500;         // от входа друга до старта: 3 с «Друг зашёл!» + отсчёт 3-2-1
const MAX_SCORE = 400;
const MAX_FRIENDS = 200;

async function rd(...cmd) {
  const r = await fetch(URL_(), { method: "POST", headers: { Authorization: "Bearer " + TOKEN_(), "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || "redis " + r.status);
  return j.result;
}

function checkInitData(initData) {
  const token = process.env.BOT_TOKEN;
  if (!initData || !token) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get("hash"); p.delete("hash");
  const str = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  const calc = crypto.createHmac("sha256", secret).update(str).digest("hex");
  if (!hash || calc.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
  if (Date.now() / 1000 - Number(p.get("auth_date") || 0) > 86400) return null;
  try { return JSON.parse(p.get("user")); } catch { return null; }
}

const num = (v, lo, hi) => Math.min(hi, Math.max(lo, Number.parseInt(v, 10) || 0));
const txt = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
const parse = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const CODE_RE = /^[A-Z2-9]{6}$/;
const newCode = () => Array.from(crypto.randomBytes(6), b => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
const pub = (p, now) => p && ({ id: p.id, name: p.name, username: p.username || "", grade: p.grade, track: p.track, stars: p.stars, rank: p.rank, rankIdx: p.rankIdx,
  streak: p.streak, lessons: p.lessons, total: p.total, blitz: p.blitz, bugs: p.bugs, ach: p.ach, pix: p.pix, online: now - (p.ts || 0) < ONLINE_MS, ts: p.ts || 0 });

async function profile(id) { return parse(await rd("GET", "p:" + id)); }

async function notify(token, chatId, text, btnText, url) {
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, reply_markup: { inline_keyboard: [[{ text: btnText, web_app: { url } }]] } }),
  });
  const j = await r.json().catch(() => ({}));
  return { ok: !!j.ok, code: j.error_code || 0 };
}

async function roomView(code, now) {
  const [r, g, sh, sg] = await rd("MGET", "r:" + code, "rg:" + code, "rs:" + code + ":h", "rs:" + code + ":g");
  const room = parse(r); if (!room) return null;
  const guest = parse(g), hs = parse(sh), gs = parse(sg);
  return { code, tid: room.tid, seed: room.seed, created: room.created, startAt: guest ? guest.startAt : 0,
    host: { id: room.host.id, name: room.host.name, score: hs ? hs.score : 0, done: !!(hs && hs.done), left: !!(hs && hs.left) },
    guest: guest ? { id: guest.id, name: guest.name, score: gs ? gs.score : 0, done: !!(gs && gs.done), left: !!(gs && gs.left) } : null, now };
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") {
    const out = { ok: true, botToken: !!process.env.BOT_TOKEN, redis: !!(URL_() && TOKEN_()) };
    if (req.query && req.query.check !== undefined && process.env.BOT_TOKEN) {   // /api/social?check — какому боту принадлежит токен и подключён ли он
      const tg = m => fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/${m}`).then(r => r.json()).catch(() => ({}));
      const [me, wh] = await Promise.all([tg("getMe"), tg("getWebhookInfo")]);
      out.bot = me.ok ? "@" + me.result.username : "токен не подходит";
      if (wh.ok) out.webhook = { set: !!wh.result.url, pending: wh.result.pending_update_count, lastError: String(wh.result.last_error_message || "").slice(0, 120) };
    }
    if (out.redis && req.query && req.query.check !== undefined) { try { await rd("SET", "ping", "1", "EX", 30); out.redisWrite = (await rd("GET", "ping")) === "1"; } catch (e) { out.redisWrite = false; out.redisError = String(e.message).slice(0, 80); } }
    return res.json(out);
  }
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  if (!process.env.BOT_TOKEN) return res.status(500).json({ error: "BOT_TOKEN не задан" });
  if (!URL_() || !TOKEN_()) return res.status(503).json({ error: "redis", message: "Не подключено хранилище (Upstash Redis)" });
  const user = checkInitData(req.headers["x-init-data"]);
  if (!user) return res.status(401).json({ error: "unauthorized" });
  const b = typeof req.body === "string" ? (parse(req.body) || {}) : (req.body || {});
  const me = String(user.id), now = Date.now();
  try {
    switch (b.op) {
      case "sync": {
        const p = b.profile || {};
        const prof = { id: me, name: txt(user.first_name, 40) || "Ученик", username: txt(user.username, 40), lang: p.lang === "kk" ? "kk" : "ru",
          grade: num(p.grade, 0, 12), track: txt(p.track, 40), stars: num(p.stars, 0, 100000), rank: txt(p.rank, 30), rankIdx: num(p.rankIdx, 0, 20),
          streak: num(p.streak, 0, 5000), lessons: num(p.lessons, 0, 1000), total: num(p.total, 0, 1000), blitz: num(p.blitz, 0, MAX_SCORE),
          bugs: num(p.bugs, 0, 500), ach: num(p.ach, 0, 200), pix: num(p.pix, 1, 20), ts: now };
        await rd("SET", "p:" + me, JSON.stringify(prof), "EX", 7776000);
        const inv = (parse(await rd("GET", "iv:" + me)) || []).filter(i => now - i.t < 600000);
        return res.json({ ok: true, now, invites: inv });
      }
      case "friends": {
        const ids = await rd("SMEMBERS", "fr:" + me);
        const list = ids.length ? (await rd("MGET", ...ids.map(i => "p:" + i))).map(parse).filter(Boolean).map(p => pub(p, now)) : [];
        list.sort((a, c) => (c.online - a.online) || (c.ts - a.ts));
        return res.json({ ok: true, now, friends: list });
      }
      case "friend_add": {
        const id = String(b.id || "");
        if (!/^\d{3,15}$/.test(id) || id === me) return res.json({ ok: false, error: "bad" });
        const p = await profile(id);
        if (!p) return res.json({ ok: false, error: "unknown" });
        if ((await rd("SCARD", "fr:" + me)) >= MAX_FRIENDS) return res.json({ ok: false, error: "limit" });
        await rd("SADD", "fr:" + me, id); await rd("SADD", "fr:" + id, me);
        return res.json({ ok: true, friend: pub(p, now) });
      }
      case "friend_remove": {
        const id = String(b.id || "");
        if (/^\d{3,15}$/.test(id)) { await rd("SREM", "fr:" + me, id); await rd("SREM", "fr:" + id, me); }
        return res.json({ ok: true });
      }
      case "room_create": {
        const me_p = await profile(me);
        const code = newCode();
        const room = { tid: txt(b.tid, 20), seed: num(b.seed, 100000, 999999999), created: now, host: { id: me, name: me_p ? me_p.name : txt(user.first_name, 40) } };
        await rd("SET", "r:" + code, JSON.stringify(room), "EX", ROOM_TTL);
        return res.json({ ok: true, code, room: await roomView(code, now) });
      }
      case "room_get": {
        const code = String(b.code || "").toUpperCase();
        if (!CODE_RE.test(code)) return res.json({ ok: false, error: "bad" });
        const room = await roomView(code, now);
        return res.json(room ? { ok: true, room, now } : { ok: false, error: "gone" });
      }
      case "room_join": {
        const code = String(b.code || "").toUpperCase();
        if (!CODE_RE.test(code)) return res.json({ ok: false, error: "bad" });
        let room = await roomView(code, now);
        if (!room) return res.json({ ok: false, error: "gone" });
        const started = !!room.startAt && now >= room.startAt;   // игра уже идёт или закончилась: войти нельзя никому, даже вышедшим
        if (started) return res.json({ ok: false, error: "started" });
        if (room.host.id === me) return res.json({ ok: true, role: "host", room, now });
        if (room.guest) return res.json(room.guest.id === me ? { ok: true, role: "guest", room, now } : { ok: false, error: "full" });
        const p = await profile(me);
        const claim = { id: me, name: p ? p.name : txt(user.first_name, 40), startAt: now + START_DELAY };
        const set = await rd("SET", "rg:" + code, JSON.stringify(claim), "NX", "EX", ROOM_TTL);
        if (set !== "OK") return res.json({ ok: false, error: "full" });
        room = await roomView(code, now);
        return res.json({ ok: true, role: "guest", room, now });
      }
      case "room_score": {
        const code = String(b.code || "").toUpperCase();
        if (!CODE_RE.test(code)) return res.json({ ok: false, error: "bad" });
        const room = await roomView(code, now);
        if (!room) return res.json({ ok: false, error: "gone" });
        const role = room.host.id === me ? "h" : room.guest && room.guest.id === me ? "g" : null;
        if (!role) return res.json({ ok: false, error: "forbidden" });
        if (!room.startAt || now < room.startAt - 1500) return res.json({ ok: false, error: "early" });
        const old = parse(await rd("GET", "rs:" + code + ":" + role)) || { score: 0, done: false };
        if (old.done) return res.json({ ok: true, room, now });
        const score = Math.max(old.score, num(b.score, 0, MAX_SCORE));
        await rd("SET", "rs:" + code + ":" + role, JSON.stringify({ score, done: b.done === true }), "EX", ROOM_TTL);
        return res.json({ ok: true, room: await roomView(code, now), now });
      }
      case "room_leave": {   // игрок вышел посреди дуэли: соперник узнаёт об этом, победа достаётся ему
        const code = String(b.code || "").toUpperCase();
        if (!CODE_RE.test(code)) return res.json({ ok: false, error: "bad" });
        const room = await roomView(code, now);
        if (!room) return res.json({ ok: true });
        const role = room.host.id === me ? "h" : room.guest && room.guest.id === me ? "g" : null;
        if (!role) return res.json({ ok: false, error: "forbidden" });
        const old = parse(await rd("GET", "rs:" + code + ":" + role)) || { score: 0 };
        if (!old.done) await rd("SET", "rs:" + code + ":" + role, JSON.stringify({ score: old.score, done: true, left: true }), "EX", ROOM_TTL);
        return res.json({ ok: true });
      }
      case "room_cancel": {
        const code = String(b.code || "").toUpperCase();
        if (!CODE_RE.test(code)) return res.json({ ok: false });
        const room = parse(await rd("GET", "r:" + code));
        if (room && room.host.id === me) await rd("DEL", "r:" + code, "rg:" + code, "rs:" + code + ":h", "rs:" + code + ":g");
        return res.json({ ok: true });
      }
      case "invite": {
        const to = String(b.to || ""), code = String(b.code || "").toUpperCase();
        if (!/^\d{3,15}$/.test(to) || !CODE_RE.test(code)) return res.json({ ok: false, error: "bad" });
        if (!(await rd("SISMEMBER", "fr:" + me, to))) return res.json({ ok: false, error: "notfriend" });
        const room = await roomView(code, now);
        if (!room || room.host.id !== me || room.guest) return res.json({ ok: false, error: "gone" });
        const [mine, theirs] = [await profile(me), await profile(to)];
        const lang = theirs && theirs.lang === "kk" ? "kk" : "ru";
        const name = mine ? mine.name : txt(user.first_name, 40);
        const origin = process.env.APP_URL || `https://${req.headers["x-forwarded-host"] || req.headers.host}`;
        const url = `${origin}/?lang=${lang}&r=${code}`;
        const T = lang === "kk"
          ? [`⚔️ ${name} сені Qadam-да дуэльге шақырады!\nМұнда кіріп, ойынды бірге бастаңдар.`, "Дуэльге қосылу"]
          : [`⚔️ ${name} зовёт тебя на дуэль в Qadam!\nЗаходи: игра начнётся, как только ты присоединишься.`, "Принять вызов"];
        const sent = await notify(process.env.BOT_TOKEN, to, T[0], T[1], url);
        if (sent.ok) {
          const inv = (parse(await rd("GET", "iv:" + to)) || []).filter(i => now - i.t < 600000 && i.code !== code);
          inv.push({ code, from: me, name, t: now });
          await rd("SET", "iv:" + to, JSON.stringify(inv.slice(-5)), "EX", 600);
        }
        return res.json({ ok: true, sent: sent.ok, blocked: !sent.ok && (sent.code === 403 || sent.code === 400) });
      }
      default:
        return res.status(400).json({ error: "op" });
    }
  } catch (e) {
    console.error("social failed", e);
    return res.status(500).json({ error: "server", message: String(e && e.message || e).slice(0, 120) });
  }
};
