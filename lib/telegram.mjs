import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, isAbsolute } from "node:path";
import { ROOT, access, norm } from "./config.mjs";

const MEDIA = /\[(photo|video|voice|audio|document|file|round|video_note|gif|animation)\b[^\]]*\]/i;
const STICKER = /\[sticker\b[^\]]*\]/i;

function serverPath(owner) {
  const candidates = [
    owner.server && (isAbsolute(owner.server) ? owner.server : join(ROOT, owner.server)),
    join(ROOT, "node_modules", "@overpod", "mcp-telegram", "dist", "index.js"),
    join(ROOT, "mcp-telegram", "dist", "index.js"),
  ].filter(Boolean);
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error("mcp-telegram not found: run npm install");
  return found;
}

// Parses telegram-read-messages text: "[#id] [iso] Name (@user): text" + indented continuation lines.
export function parseMessages(text) {
  const out = [];
  for (const line of text.split("\n")) {
    const m = line.match(/^\[#(\d+)\] \[([^\]]+)\] ((.*?)(?: \(@(\w+)\))?: ?(.*))$/);
    if (m) {
      out.push({ id: Number(m[1]), date: m[2], head: m[3], name: m[4], username: (m[5] ?? "").toLowerCase(), text: m[6] });
    } else if (out.length && line.startsWith("  ")) {
      out[out.length - 1].text += "\n" + line.trim();
    }
  }
  for (const msg of out) {
    msg.kind = STICKER.test(msg.text) ? "sticker" : MEDIA.test(msg.text) ? (msg.text.match(MEDIA)[1].toLowerCase()) : "text";
  }
  return out.sort((a, b) => a.id - b.id);
}

// The server gives no sender id or outgoing flag, only "Name (@user): text", and a peer controls both their
// display name and the text. In a private chat with @peer a message is the owner's only if no "(@peer): "
// sender tag appears in the line and the display name matches the one seen on messages the bot sent.
export function fromSelf(m, self, peer, selfName) {
  if (m.username !== self) return false;
  if (peer && peer !== self && m.head.includes(` (@${peer}): `)) return false;
  if (selfName && m.name !== selfName) return false;
  return true;
}

export class Telegram {
  constructor() {
    this.acl = access();
    this.client = null;
  }

  async connect() {
    if (this.client) return;
    const env = { PATH: process.env.PATH ?? "", HOME: homedir() };
    for (const k of Object.keys(process.env)) if (k.startsWith("TELEGRAM_")) env[k] = process.env[k];
    env.TELEGRAM_SESSION_PATH ??= join(homedir(), ".mcp-telegram", "session");
    const transport = new StdioClientTransport({
      command: process.execPath, args: [serverPath(this.acl.owner)], cwd: ROOT, env, stderr: "ignore",
    });
    const c = new Client({ name: "its-echo-not-me", version: "0.1.0" });
    await c.connect(transport);
    this.client = c;
  }

  async close() {
    try { await this.client?.close(); } catch {}
    this.client = null;
  }

  async call(name, args) {
    await this.connect();
    const res = await this.client.callTool({ name, arguments: args });
    const text = (res.content ?? []).map((x) => x.text ?? "").join("\n");
    if (res.isError) throw new Error(text.slice(0, 300));
    return text;
  }

  check(chat, kind) {
    const n = norm(chat);
    if (!(kind === "reply" ? this.acl.reply : this.acl.read).has(n)) throw new Error(`@${n} is not allowed to ${kind}`);
    return "@" + n;
  }

  async read(chat, limit = 20) {
    return parseMessages(await this.call("telegram-read-messages", { chatId: this.check(chat, "read"), limit }));
  }
  async readAll(chat, total) {
    const all = new Map();
    let offsetId;
    while (all.size < total) {
      const args = { chatId: this.check(chat, "read"), limit: Math.min(100, total - all.size) };
      if (offsetId) args.offsetId = offsetId;
      const page = parseMessages(await this.call("telegram-read-messages", args));
      if (!page.length) break;
      page.forEach((m) => all.set(m.id, m));
      const min = Math.min(...page.map((m) => m.id));
      if (min === offsetId) break;
      offsetId = min;
    }
    return [...all.values()].sort((a, b) => a.id - b.id);
  }
  async send(chat, text) {
    const r = await this.call("telegram-send-message", { chatId: this.check(chat, "reply"), text });
    const id = Number(r.match(/#(\d+)/)?.[1]);
    if (!id) throw new Error("send: no message id in response: " + r.slice(0, 100));
    return id;
  }
  // Unrestricted read-only access for "explore" (whole account overview, explicit command only).
  async listDialogs(limit = 100) {
    const text = await this.call("telegram-list-chats", { limit });
    return text.split("\n").map((l) => l.match(/^([PGC]) (.*) \((-?\d+)\)(.*)$/)).filter(Boolean).map((m) => ({
      type: { P: "private", G: "group", C: "channel" }[m[1]], name: m[2], id: m[3],
      bot: m[4].includes("[bot]"), unread: Number(m[4].match(/\[(\d+) unread\]/)?.[1] ?? 0),
    }));
  }
  async readRaw(chatId, args = {}) {
    return parseMessages(await this.call("telegram-read-messages", { chatId: String(chatId), ...args }));
  }
  async readRawAll(chatId, total, args = {}) {
    const all = new Map();
    let offsetId;
    while (all.size < total) {
      const page = await this.readRaw(chatId, { ...args, limit: Math.min(100, total - all.size), ...(offsetId ? { offsetId } : {}) });
      if (!page.length) break;
      page.forEach((m) => all.set(m.id, m));
      const min = Math.min(...page.map((m) => m.id));
      if (min === offsetId) break;
      offsetId = min;
    }
    return [...all.values()].sort((a, b) => a.id - b.id);
  }
  async chatInfo(chatId) {
    const text = await this.call("telegram-get-chat-info", { chatId: String(chatId) });
    return { members: Number(text.match(/^Members: (\d+)/m)?.[1] ?? 0), username: text.match(/^Username: @(\w+)/m)?.[1] ?? "" };
  }

  typing(chat) { return this.call("telegram-send-typing", { chatId: this.check(chat, "reply") }); }
  markRead(chat) { return this.call("telegram-mark-as-read", { chatId: this.check(chat, "reply") }); }
}
