// SQLite log of everything the bot sees and sends (node:sqlite, no native deps).
import "./quiet.mjs";
import { join } from "node:path";
import { ROOT, ensureDir } from "./config.mjs";

// Loaded after quiet.mjs so its ExperimentalWarning is filtered.
const { DatabaseSync } = await import("node:sqlite");

const DB_PATH = () => process.env.TG_AGENT_DB ?? join(ROOT, "state", "bot.db");
let db;
export function open() {
  if (db) return db;
  ensureDir(join(ROOT, "state"));
  db = new DatabaseSync(DB_PATH());
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      tg_id INTEGER,
      direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
      by_bot INTEGER NOT NULL DEFAULT 0,
      type TEXT NOT NULL,
      sender TEXT,
      text TEXT,
      kind TEXT,
      tg_date TEXT,
      reply_to TEXT,
      delay_ms INTEGER,
      autonomy TEXT,
      meta TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (chat, tg_id)
    );
    CREATE INDEX IF NOT EXISTS messages_chat_created ON messages (chat, created_at);
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT,
      type TEXT NOT NULL,
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
  return db;
}

// type: reply | initiative | disclosure | escalation | memory | incoming | owner
export function saveMessage(m) {
  open().prepare(`INSERT OR IGNORE INTO messages
    (chat, tg_id, direction, by_bot, type, sender, text, kind, tg_date, reply_to, delay_ms, autonomy, meta)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    m.chat, m.tg_id ?? null, m.direction, m.by_bot ? 1 : 0, m.type, m.sender ?? null, m.text ?? null,
    m.kind ?? "text", m.tg_date ?? null, m.reply_to ? JSON.stringify(m.reply_to) : null,
    m.delay_ms ?? null, m.autonomy ?? null, m.meta ? JSON.stringify(m.meta) : null);
}

export function saveEvent(chat, type, detail) {
  open().prepare("INSERT INTO events (chat, type, detail) VALUES (?, ?, ?)").run(chat ?? null, type, detail ?? null);
}

export function stats() {
  const d = open();
  return {
    by_type: d.prepare("SELECT type, direction, COUNT(*) AS n FROM messages GROUP BY type, direction ORDER BY n DESC").all(),
    by_chat: d.prepare("SELECT chat, SUM(by_bot) AS bot_sent, SUM(direction = 'in') AS received, MAX(created_at) AS last FROM messages GROUP BY chat ORDER BY last DESC").all(),
    events: d.prepare("SELECT type, COUNT(*) AS n FROM events GROUP BY type ORDER BY n DESC").all(),
  };
}

export function query(sql) {
  open();
  const ro = new DatabaseSync(DB_PATH(), { readOnly: true });
  try { return ro.prepare(sql).all(); } finally { ro.close(); }
}
