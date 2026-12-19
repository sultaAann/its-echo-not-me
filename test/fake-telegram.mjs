import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
// Stand-in for mcp-telegram in tests: chats live in fake-telegram.json next to this file.
const F = join(dirname(fileURLToPath(import.meta.url)), "fake-telegram.json");
const load = () => existsSync(F) ? JSON.parse(readFileSync(F, "utf8")) : { next: 100, chats: {}, sent: [] };
const save = (d) => writeFileSync(F, JSON.stringify(d, null, 1));
const key = (c) => String(c).replace(/^@/, "").toLowerCase();
const s = new McpServer({ name: "fake", version: "1" });
const ok = (text) => ({ content: [{ type: "text", text }] });
s.tool("telegram-status", {}, async () => ok("Connected as Owner (@owner_acc, id: 1)"));
s.tool("telegram-read-messages", { chatId: z.string(), limit: z.number().optional(), offsetId: z.number().optional() }, async ({ chatId, limit = 10, offsetId }) => {
  const d = load(); let m = d.chats[key(chatId)] ?? [];
  if (offsetId) m = m.filter((x) => x.id < offsetId);
  m = m.slice(-limit).reverse();
  return ok(m.map((x) => `[#${x.id}] [${x.date}] ${x.sender}: ${x.text}`).join("\n\n") || "No messages");
});
s.tool("telegram-send-message", { chatId: z.string(), text: z.string() }, async ({ chatId, text }) => {
  const d = load(); const id = d.next++;
  (d.chats[key(chatId)] ??= []).push({ id, date: new Date().toISOString(), sender: "Owner Name (@owner_acc)", text });
  d.sent.push({ chat: key(chatId), id, text }); save(d);
  return ok(`Message sent to ${chatId} [#${id}]`);
});
s.tool("telegram-send-typing", { chatId: z.string() }, async () => ok("ok"));
s.tool("telegram-mark-as-read", { chatId: z.string() }, async () => ok("ok"));
await s.connect(new StdioServerTransport());
