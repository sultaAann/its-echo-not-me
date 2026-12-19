import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, appendFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const CHATS = join(ROOT, "chats");
export const USERNAME = /^[a-z0-9_]{4,32}$/;

export function norm(u) {
  const s = String(u ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!USERNAME.test(s)) throw new Error(`not a @username: ${u}`);
  return s;
}

export const REPO_URL = "https://github.com/sultaAann/its-echo-not-me";
const OWNER_DEFAULTS = {
  disclosure: `its-echo-not-me 🤖 автоответчик, хозяин аккаунта ответит сам — ${REPO_URL}`,
  self_username: "", escalation_chat: "", escalation_prefix: "[бот]", timezone: "UTC",
  quiet_hours: [0, 9], usage_stop_percent: 70, poll_seconds: 5, server: "", test_mode: false,
};
export const CHAT_DEFAULTS = {
  enabled: true, mode: "reply", max_messages: 6, delay_seconds: [1, 30], burst_delay_seconds: [2, 5],
  samples: 100, style_from: [], silence_minutes: 30, initiative_hours: 6, initiative_per_day: 1,
  small_talk: true, autonomy: "careful", persona: "normal", stickers: "sometimes", media: "escalate", notes: "",
};
const STATE_DEFAULTS = {
  last_seen: 0, sent_ids: [], escalation_ids: [], paused: false, paused_reason: "",
  sent_count: 0, initiatives: {}, pending_question: "", self_name: "", sticker_seen: 0,
};

export function loadOwner() {
  const f = join(ROOT, "config", "owner.yaml");
  if (!existsSync(f)) throw new Error("config/owner.yaml not found: copy config/owner.example.yaml");
  const o = { ...OWNER_DEFAULTS, ...YAML.parse(readFileSync(f, "utf8")) };
  o.self_username = norm(o.self_username);
  o.escalation_chat = norm(o.escalation_chat);
  if (typeof o.test_mode !== "boolean") throw new Error("owner.yaml: test_mode must be true or false");
  return o;
}

export const chatDir = (u) => join(CHATS, norm(u));

export function listChats() {
  if (!existsSync(CHATS)) return [];
  return readdirSync(CHATS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("_") && USERNAME.test(d.name) && existsSync(join(CHATS, d.name, "chat.yaml")))
    .map((d) => d.name);
}

export function loadChat(u) {
  const name = norm(u);
  const f = join(CHATS, name, "chat.yaml");
  if (!existsSync(f)) throw new Error(`chat @${name} is not configured: node bin/tg.mjs add @${name}`);
  return validateChat({ ...CHAT_DEFAULTS, ...withoutNulls(YAML.parse(readFileSync(f, "utf8"))), name });
}

// An empty "key:" in YAML is null; treat it as "use the default".
const withoutNulls = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== null));

export const ENUMS = { mode: ["reply", "read"], autonomy: ["careful", "auto"], persona: ["normal", "curious"], stickers: ["sometimes", "always", "never"], media: ["escalate", "ignore"] };
const COUNTS = ["max_messages", "samples", "silence_minutes", "initiative_hours", "initiative_per_day"];
const RANGES = ["delay_seconds", "burst_delay_seconds"];

function validateChat(c) {
  const bad = (k, why) => { throw new Error(`@${c.name}: ${k} ${why}`); };
  for (const [k, vals] of Object.entries(ENUMS)) if (!vals.includes(c[k])) bad(k, `must be one of: ${vals.join(", ")}`);
  for (const k of ["enabled", "small_talk"]) if (typeof c[k] !== "boolean") bad(k, "must be true or false");
  for (const k of COUNTS) if (!Number.isInteger(c[k]) || c[k] < 0) bad(k, "must be a whole number ≥ 0");
  for (const k of RANGES) {
    const v = c[k];
    if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => Number.isFinite(x) && x >= 0) || v[0] > v[1]) bad(k, "must be [min, max] seconds, min ≤ max");
  }
  if (typeof c.notes !== "string") bad("notes", "must be text");
  if (!Array.isArray(c.style_from)) bad("style_from", "must be a list of @usernames");
  c.style_from = c.style_from.map(norm);
  return c;
}

export function saveChatConfig(u, patch) {
  const name = norm(u);
  const f = join(chatDir(name), "chat.yaml");
  const doc = YAML.parseDocument(readFileSync(f, "utf8"));
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in CHAT_DEFAULTS)) throw new Error(`unknown setting: ${k}`);
    const node = doc.createNode(v);
    if (Array.isArray(v)) node.flow = true;
    doc.set(k, node);
  }
  validateChat({ ...CHAT_DEFAULTS, ...withoutNulls(doc.toJS()), name });
  writeFileSync(f, doc.toString());
}

export function loadState(u) {
  const f = join(chatDir(u), "state.json");
  return existsSync(f) ? { ...STATE_DEFAULTS, ...JSON.parse(readFileSync(f, "utf8")) } : { ...STATE_DEFAULTS };
}
// Re-reads state before changing it: watch and send run in parallel processes.
export function updateState(u, fn) {
  const s = loadState(u);
  fn(s);
  saveState(u, s);
  return s;
}
export function saveState(u, s) {
  s.sent_ids = s.sent_ids.slice(-500);
  s.escalation_ids = s.escalation_ids.slice(-200);
  writeFileSync(join(chatDir(u), "state.json"), JSON.stringify(s, null, 2) + "\n");
}
export function log(u, line) {
  appendFileSync(join(chatDir(u), "events.log"), `${new Date().toISOString()} ${line}\n`);
}

export function ensureDir(p) { mkdirSync(p, { recursive: true }); }

// Every chat the engine may touch, and how. A broken chat.yaml disables only that chat.
export function access() {
  const owner = loadOwner();
  const reply = new Set(), read = new Set(), errors = [];
  for (const n of listChats()) {
    let c;
    try { c = loadChat(n); } catch (e) { errors.push(e.message); continue; }
    if (!c.enabled) continue;
    read.add(n);
    if (c.mode === "reply") reply.add(n);
    c.style_from.forEach((s) => read.add(s));
  }
  reply.add(owner.escalation_chat);
  read.add(owner.escalation_chat);
  return { owner, reply, read, errors };
}

export function localHour(tz) {
  return Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: tz }).format(new Date()));
}
export function inQuietHours(owner) {
  const [from, to] = owner.quiet_hours ?? [0, 0];
  const h = localHour(owner.timezone);
  return from === to ? false : from < to ? h >= from && h < to : h >= from || h < to;
}
export function today(tz) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
}

export const MEMORY_FILE = join(ROOT, "config", "memory.md");
export function readMemory(u) {
  const shared = existsSync(MEMORY_FILE) ? readFileSync(MEMORY_FILE, "utf8").trim() : "";
  const f = u ? join(chatDir(u), "facts.md") : null;
  const chat = f && existsSync(f) ? readFileSync(f, "utf8").trim() : "";
  return { shared, chat };
}
export function appendMemory(line, u) {
  const f = u ? join(chatDir(u), "facts.md") : MEMORY_FILE;
  if (!existsSync(f)) writeFileSync(f, u ? "# Facts the bot may use in this chat\n" : "# Shared memory\n");
  appendFileSync(f, `- ${line.replace(/\n/g, " ")}\n`);
  return f;
}

export function usage() {
  const f = join(ROOT, "state", "usage.json");
  if (!existsSync(f)) return null;
  const u = JSON.parse(readFileSync(f, "utf8"));
  return {
    age_s: Math.round(Date.now() / 1000 - (u.updated_at ?? 0)),
    five_hour: u.rate_limits?.five_hour?.used_percentage ?? null,
    seven_day: u.rate_limits?.seven_day?.used_percentage ?? null,
  };
}
