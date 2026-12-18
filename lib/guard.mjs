// PreToolUse guard for mcp__telegram__*: Claude may only check status and read configured chats.
// Sending goes through bin/tg.mjs, which enforces limits, delays and quiet hours. Fails closed.
import { access, norm } from "./config.mjs";

const deny = (why) => { process.stderr.write(`telegram-guard: ${why}\n`); process.exit(2); };
try {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  const { tool_name, tool_input = {} } = JSON.parse(raw);
  const name = String(tool_name ?? "").replace(/^mcp__telegram__/, "");
  if (name === "telegram-status") process.exit(0);
  if (name !== "telegram-read-messages") deny(`${name} is not allowed; use node bin/tg.mjs`);
  const extra = Object.keys(tool_input).filter((k) => !["chatId", "limit", "offsetId", "minDate", "maxDate"].includes(k));
  if (extra.length) deny(`fields not allowed: ${extra.join(",")}`);
  const chat = norm(tool_input.chatId);
  if (!access().read.has(chat)) deny(`@${chat} is not a configured chat`);
  process.exit(0);
} catch (e) {
  deny(String(e?.message ?? e));
}
