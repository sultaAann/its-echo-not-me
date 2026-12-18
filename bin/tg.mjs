#!/usr/bin/env node
import "../lib/quiet.mjs";
import { readFileSync, writeFileSync, existsSync, copyFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  ROOT, CHATS, CHAT_DEFAULTS, norm, chatDir, listChats, loadChat, loadOwner, saveChatConfig,
  loadState, saveState, log, ensureDir, inQuietHours, today, usage, readMemory, appendMemory,
} from "../lib/config.mjs";
import { Telegram } from "../lib/telegram.mjs";
import { saveMessage, saveEvent, stats as dbStats, query as dbQuery } from "../lib/db.mjs";
import { explore } from "../lib/explore.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = ([a, b]) => a + Math.random() * (b - a);
const out = (x) => console.log(typeof x === "string" ? x : JSON.stringify(x));
const BOT_QUESTION = /(?:^|[^\p{L}])(?:ты|вы|это)[^?]{0,25}(?<!\p{L})(?:(?:бот|ии|ai|робот|robot|агент|agent|chat ?gpt|gpt|claude|автоответчик)(?!\p{L})|нейросет\p{L}*)|(?:are|r) (?:you|u)[^?]{0,15}(?:bot|ai|robot|agent|gpt|human|real)(?!\p{L})|is (?:this|it) (?:a |an )?(?:bot|ai|robot|agent)(?!\p{L})/iu;
const MEDIA_KINDS = new Set(["photo", "video", "voice", "audio", "document", "file", "round", "video_note", "gif", "animation"]);

function flags(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") { pos.push(...argv.slice(i + 1)); break; }
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=");
      opt[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true);
    } else pos.push(a);
  }
  return { pos, opt };
}

const ESC_FILE = join(ROOT, "state", "escalations.json");
function escalationIds() {
  return existsSync(ESC_FILE) ? new Set(JSON.parse(readFileSync(ESC_FILE, "utf8"))) : new Set();
}
function addEscalationId(id) {
  ensureDir(join(ROOT, "state"));
  const ids = [...escalationIds(), id].slice(-500);
  writeFileSync(ESC_FILE, JSON.stringify(ids) + "\n");
}

const jsonFile = (name, def) => ({
  get: () => (existsSync(join(ROOT, "state", name)) ? JSON.parse(readFileSync(join(ROOT, "state", name), "utf8")) : def),
  set: (v) => { ensureDir(join(ROOT, "state")); writeFileSync(join(ROOT, "state", name), JSON.stringify(v, null, 2) + "\n"); },
});
const pending = jsonFile("memory-pending.json", []);
const handled = jsonFile("handled.json", []);
const markHandled = (id) => handled.set([...handled.get(), id].slice(-500));

async function escalate(tg, chat, text, { pause = true, question = false } = {}) {
  const owner = loadOwner();
  const full = `${owner.escalation_prefix} @${chat}: ${text}`;
  const id = await tg.send(owner.escalation_chat, full);
  addEscalationId(id);
  saveMessage({ chat: owner.escalation_chat, tg_id: id, direction: "out", by_bot: true, type: "escalation", sender: owner.self_username, text: full, meta: { about: chat, pause, question } });
  saveEvent(chat, pause ? "escalate+pause" : "escalate", text);
  const s = loadState(chat);
  if (pause) { s.paused = true; s.paused_reason = text.slice(0, 120); }
  if (question) s.pending_question = text.slice(0, 300);
  saveState(chat, s);
  log(chat, `escalated #${id}${pause ? " +pause" : ""}: ${text}`);
  return id;
}

function fmt(m, self) {
  const who = m.username === self ? "me" : "them";
  return `#${m.id} ${m.date.slice(5, 16).replace("T", " ")} ${who}: ${m.text.replace(/\n/g, " / ")}`;
}

const commands = {
  list() {
    const rows = listChats().map((n) => {
      const c = loadChat(n), s = loadState(n);
      const samples = existsSync(join(chatDir(n), "samples")) ? readdirSync(join(chatDir(n), "samples")).length : 0;
      return { chat: "@" + n, enabled: c.enabled, mode: c.mode, paused: s.paused, sent: `${s.sent_count}/${c.max_messages}`, samples, style_from: c.style_from.join(",") };
    });
    console.table(rows);
  },

  add({ pos, opt }) {
    const n = norm(pos[0]);
    const dir = chatDir(n);
    if (existsSync(join(dir, "chat.yaml"))) throw new Error(`@${n} already exists`);
    ensureDir(join(dir, "samples"));
    for (const f of ["chat.yaml", "style.md", "facts.md"]) copyFileSync(join(CHATS, "_example", f), join(dir, f));
    if (opt.mode) saveChatConfig(n, { mode: opt.mode });
    out(`added @${n} (${opt.mode ?? "reply"}): edit chats/${n}/chat.yaml, then export samples`);
  },

  set({ pos }) {
    const n = norm(pos[0]);
    const patch = {};
    for (const kv of pos.slice(1)) {
      const [k, ...rest] = kv.split("=");
      const raw = rest.join("=");
      const def = CHAT_DEFAULTS[k];
      let v;
      if (Array.isArray(def)) v = raw === "" ? [] : raw.split(",").map((x) => (k === "style_from" ? norm(x) : Number(x)));
      else if (typeof def === "boolean") v = raw === "true";
      else if (typeof def === "number") { v = Number(raw); if (Number.isNaN(v)) throw new Error(`${k} must be a number`); }
      else v = raw;
      patch[k] = v;
    }
    saveChatConfig(n, patch);
    loadChat(n);
    out({ chat: "@" + n, set: patch });
  },

  pause({ pos }) {
    const n = norm(pos[0]); const s = loadState(n);
    s.paused = true; s.paused_reason = pos.slice(1).join(" ") || "manual"; saveState(n, s); log(n, "paused manually");
    out(`@${n} paused`);
  },

  resume({ pos }) {
    const n = norm(pos[0]); const s = loadState(n);
    s.paused = false; s.paused_reason = ""; s.sent_count = 0; saveState(n, s); log(n, "resumed, counter reset");
    out(`@${n} resumed, counter reset`);
  },

  async export({ pos, opt }) {
    const n = norm(pos[0]);
    const c = loadChat(n);
    const src = opt.from ? norm(opt.from) : n;
    if (src !== n && !c.style_from.includes(src)) saveChatConfig(n, { style_from: [...c.style_from, src] });
    const limit = Number(opt.limit ?? c.samples);
    const tg = new Telegram();
    try {
      const self = tg.acl.owner.self_username;
      const msgs = await tg.readAll(src, limit);
      const lines = msgs.map((m) => `${m.username === self ? "me" : "them"}: ${m.text.replace(/\n/g, " / ")}`);
      ensureDir(join(chatDir(n), "samples"));
      const f = join(chatDir(n), "samples", `${src}.txt`);
      writeFileSync(f, lines.join("\n") + "\n");
      out({ chat: "@" + n, source: "@" + src, messages: msgs.length, mine: lines.filter((l) => l.startsWith("me:")).length, file: f.replace(ROOT + "/", "") });
    } finally { await tg.close(); }
  },

  async context({ pos, opt }) {
    const n = norm(pos[0]);
    const c = loadChat(n), s = loadState(n), owner = loadOwner();
    const read = (f) => (existsSync(join(chatDir(n), f)) ? readFileSync(join(chatDir(n), f), "utf8").trim() : "");
    const mem = readMemory(n);
    const tg = new Telegram();
    try {
      const msgs = await tg.read(n, Number(opt.limit ?? 15));
      const parts = [
        `chat @${n} | mode ${c.mode} | autonomy ${c.autonomy} | sent ${s.sent_count}/${c.max_messages} | paused ${s.paused}${s.paused_reason ? " (" + s.paused_reason + ")" : ""} | small_talk ${c.small_talk} | stickers ${c.stickers} | quiet_now ${inQuietHours(owner)}`,
        c.notes ? `notes: ${c.notes}` : "",
        "## memory: this chat (facts.md)", mem.chat || "(empty)",
        "## memory: shared (config/memory.md)", mem.shared || "(empty)",
        "## style", read("style.md") || "(no style yet: run /chat-style)",
        `## messages (new after #${s.last_seen})`, ...msgs.map((m) => (m.id > s.last_seen ? "> " : "  ") + fmt(m, owner.self_username)),
      ];
      out(parts.filter(Boolean).join("\n"));
    } finally { await tg.close(); }
  },

  async send({ pos, opt }) {
    const n = norm(pos[0]);
    const texts = pos.slice(1).map((t) => t.trim()).filter(Boolean);
    if (!texts.length || texts.length > 3) throw new Error("send 1-3 messages");
    const c = loadChat(n), owner = loadOwner();
    let s = loadState(n);
    if (!c.enabled || c.mode !== "reply") throw new Error(`@${n} is not in reply mode`);
    if (s.paused) throw new Error(`@${n} is paused: ${s.paused_reason}`);
    if (inQuietHours(owner)) throw new Error("quiet hours: not sending");
    if (s.sent_count + texts.length > c.max_messages) throw new Error(`limit: ${s.sent_count}+${texts.length} > ${c.max_messages}`);
    const tg = new Telegram();
    try {
      const msgs = await tg.read(n, 10);
      const last = msgs.at(-1);
      const self = owner.self_username;
      if (last && last.username === self && !opt.initiative) {
        const ageMin = (Date.now() - Date.parse(last.date)) / 60000;
        if (ageMin > c.silence_minutes) throw new Error(`last message is ours and ${Math.round(ageMin)} min old: waiting for the peer`);
      }
      const delay = 1000 * (opt.now ? rand(c.burst_delay_seconds) : rand(c.delay_seconds));
      await sleep(delay);
      const trigger = msgs.filter((m) => m.id > s.last_seen && m.username !== self).map((m) => m.id);
      const ids = [];
      for (const [i, t] of texts.entries()) {
        if (i) await sleep(1000 * rand(c.burst_delay_seconds));
        await tg.typing(n);
        await sleep(Math.min(6000, 800 + t.length * 60));
        const id = await tg.send(n, t);
        ids.push(id);
        saveMessage({ chat: n, tg_id: id, direction: "out", by_bot: true, type: opt.initiative ? "initiative" : "reply", sender: self, text: t,
          tg_date: new Date().toISOString(), reply_to: trigger, delay_ms: Math.round(delay), autonomy: c.autonomy });
      }
      await tg.markRead(n);
      s = loadState(n);
      s.sent_ids.push(...ids);
      s.sent_count += ids.length;
      s.last_seen = Math.max(s.last_seen, ...msgs.map((m) => m.id), ...ids);
      if (opt.initiative) { const d = today(owner.timezone); s.initiatives = { [d]: (s.initiatives?.[d] ?? 0) + 1 }; }
      saveState(n, s);
      log(n, `sent ${ids.join(",")}`);
      let escalated = null;
      if (s.sent_count >= c.max_messages) escalated = await escalate(tg, n, `лимит ${c.max_messages} сообщений — напиши «продолжай» в Claude Code или ответь сам`);
      out({ chat: "@" + n, sent: ids, count: `${s.sent_count}/${c.max_messages}`, escalated });
    } finally { await tg.close(); }
  },

  async escalate({ pos, opt }) {
    const n = norm(pos[0]);
    const tg = new Telegram();
    try {
      const id = await escalate(tg, n, pos.slice(1).join(" "), { pause: !opt["no-pause"], question: !opt["no-learn"] });
      const s = loadState(n);
      if (opt.seen) { s.last_seen = Math.max(s.last_seen, Number(opt.seen)); saveState(n, s); }
      out({ chat: "@" + n, escalation: id, paused: s.paused });
    } finally { await tg.close(); }
  },

  async status() {
    const tg = new Telegram();
    try { out(await tg.call("telegram-status", {})); out({ chats: listChats(), usage: usage() }); }
    finally { await tg.close(); }
  },

  // Memory proposals: list | approve N [--chat] | reject N | add [--chat @u] -- text
  async memory({ pos, opt }) {
    const [sub, arg] = pos;
    const list = pending.get();
    if (sub === "list" || !sub) return out(list.length ? list : "no pending proposals");
    if (sub === "add") {
      const chat = typeof opt.chat === "string" ? norm(opt.chat) : null;
      return out({ added: appendMemory(pos.slice(1).join(" "), chat).replace(ROOT + "/", "") });
    }
    const p = list.find((x) => x.n === Number(arg));
    if (!p) throw new Error(`no proposal #${arg}`);
    pending.set(list.filter((x) => x !== p));
    if (sub === "reject") return out(`rejected #${p.n}`);
    if (sub === "approve") return out({ added: applyProposal(p, opt.chat ? "chat" : "shared") });
    throw new Error("memory list|approve N [--chat]|reject N|add [--chat @u] -- text");
  },

  db({ pos }) {
    const [sub, ...rest] = pos;
    if (!sub || sub === "stats") return console.log(JSON.stringify(dbStats(), null, 2));
    if (sub === "sql") return console.table(dbQuery(rest.join(" ")));
    throw new Error('db stats | db sql "SELECT …"');
  },

  // explore active|largest [--top 10] [--messages 100] [--days 7] [--scan 100]
  async explore({ pos, opt }) {
    const tg = new Telegram();
    try { out(await explore(tg, pos[0] ?? "active", opt)); } finally { await tg.close(); }
  },

  // Honest answer to "are you a bot?", then call the owner and pause.
  async disclose({ pos, opt }) {
    const n = norm(pos[0]);
    const tg = new Telegram();
    try { out(await disclose(tg, loadChat(n), loadOwner(), Number(opt.seen ?? 0), pos.slice(1).join(" "))); }
    finally { await tg.close(); }
  },

  async seen({ pos }) {
    const n = norm(pos[0]); const s = loadState(n);
    s.last_seen = Math.max(s.last_seen, Number(pos[1])); saveState(n, s);
    out(`@${n} last_seen=${s.last_seen}`);
  },

  // Deterministic watcher for the Monitor tool: prints a line only when Claude has to write text.
  async watch({ opt }) {
    const owner = loadOwner();
    const tg = new Telegram();
    const emitted = {};
    let lastError = "", usageWarned = false;
    while (true) {
      try {
        const u = usage();
        if (u && Math.max(u.five_hour ?? 0, u.seven_day ?? 0) >= owner.usage_stop_percent) {
          if (!usageWarned) {
            const id = await tg.send(owner.escalation_chat, `${owner.escalation_prefix} лимит Claude ${owner.usage_stop_percent}%: 5ч ${u.five_hour}%, неделя ${u.seven_day}% — останавливаюсь`);
            addEscalationId(id);
          }
          out(`STOP usage 5h=${u.five_hour}% 7d=${u.seven_day}%`);
          await tg.close();
          process.exit(0);
        }
        tg.acl = (await import("../lib/config.mjs")).access();
        await watchMemoryReplies(tg, owner);
        for (const n of listChats()) {
          const c = loadChat(n);
          if (!c.enabled || c.mode !== "reply") continue;
          await watchChat(tg, c, owner, emitted);
        }
        lastError = "";
      } catch (e) {
        const msg = String(e?.message ?? e).slice(0, 200);
        if (msg !== lastError) out(`ERROR ${msg}`);
        lastError = msg;
        await tg.close();
      }
      if (opt.once) { await tg.close(); return; }
      await sleep(1000 * owner.poll_seconds);
    }
  },
};

async function watchChat(tg, c, owner, emitted) {
  const n = c.name, self = owner.self_username;
  const msgs = await tg.read(n, 20);
  if (!msgs.length) return;
  let s = loadState(n);
  const maxId = msgs.at(-1).id;
  if (!s.last_seen) { s.last_seen = maxId; saveState(n, s); log(n, `start at #${maxId}`); return; }
  const ours = new Set([...s.sent_ids, ...escalationIds(), ...handled.get()]);
  const fresh = msgs.filter((m) => m.id > s.last_seen && !ours.has(m.id));
  const manual = fresh.filter((m) => m.username === self);
  if (manual.length) {
    if (s.pending_question) {
      await proposeMemory(tg, owner, n, s.pending_question, manual.map((m) => m.text).join(" / "));
      s.pending_question = "";
    }
    s.sent_count = 0; s.paused = false; s.paused_reason = "";
    log(n, `owner wrote #${manual.map((m) => m.id).join(",")}: counter reset, unpaused`);
  }
  for (const m of fresh) {
    saveMessage({ chat: n, tg_id: m.id, direction: m.username === self ? "out" : "in", by_bot: false,
      type: m.username === self ? "owner" : "incoming", sender: m.username || m.name, text: m.text, kind: m.kind, tg_date: m.date });
  }
  const peer = fresh.filter((m) => m.username !== self && m.id > Math.max(0, ...manual.map((x) => x.id)));
  const done = () => { s.last_seen = maxId; saveState(n, s); };

  if (!peer.length) {
    done();
    const last = msgs.at(-1);
    const ageH = (Date.now() - Date.parse(last.date)) / 3.6e6;
    const d = today(owner.timezone);
    if (c.initiative_hours > 0 && last.username !== self && ageH >= c.initiative_hours && !s.paused &&
        (s.initiatives?.[d] ?? 0) < c.initiative_per_day && !inQuietHours(owner) && emitted[n] !== `init-${d}`) {
      emitted[n] = `init-${d}`;
      out(`INITIATE @${n} (silence ${Math.round(ageH)}h)`);
    }
    return;
  }
  if (s.paused) { done(); log(n, `paused, skipped #${peer.map((m) => m.id).join(",")}`); return; }

  const botQ = peer.filter((m) => m.kind === "text" && BOT_QUESTION.test(m.text)).at(-1);
  if (botQ) {
    await disclose(tg, c, owner, maxId, botQ.text);
    return;
  }
  const media = peer.filter((m) => MEDIA_KINDS.has(m.kind));
  if (media.length && c.media === "escalate") {
    await escalate(tg, n, `прислали ${media.map((m) => m.kind).join(", ")} (#${media.at(-1).id}) — посмотри сам`);
    s = loadState(n); done(); return;
  }
  const rest = peer.filter((m) => !MEDIA_KINDS.has(m.kind));
  if (!rest.length) { done(); return; }
  if (s.sent_count >= c.max_messages) {
    await escalate(tg, n, `лимит ${c.max_messages} сообщений, пришло новое: «${rest.at(-1).text.slice(0, 80)}»`);
    s = loadState(n); done(); return;
  }
  if (inQuietHours(owner)) return;

  if (rest.every((m) => m.kind === "sticker")) {
    await escalate(tg, n, `прислали стикер (#${rest.at(-1).id})`, { pause: false });
    s = loadState(n);
    const answer = c.stickers === "always" || (c.stickers === "sometimes" && Math.random() < 0.5);
    if (!answer) { done(); return; }
  }
  const key = `new-${rest.at(-1).id}`;
  if (emitted[n] === key) return;
  emitted[n] = key;
  saveState(n, s);
  out(`NEW @${n} #${rest.at(-1).id} (${rest.length} msg)`);
}

async function disclose(tg, c, owner, seenId, question = "") {
  const n = c.name;
  await sleep(1000 * rand(c.burst_delay_seconds));
  await tg.typing(n);
  await sleep(1500);
  const id = await tg.send(n, owner.disclosure);
  let s = loadState(n);
  s.sent_ids.push(id);
  if (seenId) s.last_seen = Math.max(s.last_seen, seenId, id);
  saveState(n, s);
  saveMessage({ chat: n, tg_id: id, direction: "out", by_bot: true, type: "disclosure", sender: owner.self_username, text: owner.disclosure, tg_date: new Date().toISOString(), autonomy: c.autonomy });
  const esc = await escalate(tg, n, `спросили, бот ли это${question ? `: «${question.slice(0, 100)}»` : ""} — я ответил «its-echo-not-me» со ссылкой, дальше ты`);
  log(n, `disclosed #${id}`);
  return { chat: "@" + n, disclosure: id, escalation: esc };
}

function applyProposal(p, where) {
  const file = appendMemory(`В: ${p.question} → О: ${p.answer}`, where === "chat" ? p.chat : null);
  return file.replace(ROOT + "/", "");
}

async function proposeMemory(tg, owner, chat, question, answer) {
  const list = pending.get();
  const n = Math.max(0, ...list.map((x) => x.n)) + 1;
  const id = await tg.send(owner.escalation_chat,
    `${owner.escalation_prefix} запомнить #${n} для @${chat}?\nВ: ${question.slice(0, 200)}\nО: ${answer.slice(0, 300)}\nОтветь «да» (для всех чатов), «да чат» (только этот чат) или «нет»`);
  addEscalationId(id);
  saveMessage({ chat: owner.escalation_chat, tg_id: id, direction: "out", by_bot: true, type: "memory", sender: owner.self_username, text: `proposal #${n}`, meta: { about: chat, question, answer } });
  pending.set([...list, { n, chat, question, answer, esc_id: id, created: new Date().toISOString() }]);
  log(chat, `memory proposal #${n} (#${id})`);
}

// Owner answers "да" / "да чат" / "нет" [N] from the escalation account.
async function watchMemoryReplies(tg, owner) {
  const list = pending.get();
  if (!list.length) return;
  const since = Math.min(...list.map((p) => p.esc_id));
  const done = new Set(handled.get());
  const msgs = (await tg.read(owner.escalation_chat, 10)).filter(
    (m) => m.id > since && !done.has(m.id) && m.username !== owner.self_username);
  for (const m of msgs) {
    const r = m.text.trim().toLowerCase().match(/^(да|yes|ок|ok|нет|no)(?:\s+(чат|chat))?(?:\s+#?(\d+))?$/);
    if (!r) continue;
    const cur = pending.get();
    const p = r[3] ? cur.find((x) => x.n === Number(r[3])) : cur.filter((x) => x.esc_id < m.id).at(-1);
    if (!p) continue;
    markHandled(m.id);
    pending.set(cur.filter((x) => x !== p));
    const ok = !/^(нет|no)$/.test(r[1]);
    const reply = ok ? `запомнил #${p.n} в ${applyProposal(p, r[2] ? "chat" : "shared")}` : `не запоминаю #${p.n}`;
    const rid = await tg.send(owner.escalation_chat, `${owner.escalation_prefix} ${reply}`);
    addEscalationId(rid);
    saveMessage({ chat: owner.escalation_chat, tg_id: rid, direction: "out", by_bot: true, type: "memory", sender: owner.self_username, text: reply, meta: { about: p.chat, proposal: p.n, approved: ok } });
    saveEvent(p.chat, ok ? "memory+" : "memory-", `#${p.n}`);
    log(p.chat, reply);
  }
}

const [cmd, ...argv] = process.argv.slice(2);
if (!commands[cmd]) {
  console.error("usage: tg <status|list|add|set|pause|resume|export|context|send|escalate|disclose|memory|db|explore|seen|watch> ...");
  process.exit(2);
}
try { await commands[cmd](flags(argv)); }
catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
