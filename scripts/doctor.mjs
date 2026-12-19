#!/usr/bin/env node
// Checks the environment before setup and before going live. npm run doctor [-- --offline]
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const offline = process.argv.includes("--offline");
// The engine reaches Telegram through the mcp-telegram that Claude Code starts in this folder, so it needs that session open.
const HINT = "(open Claude Code here with npm start and retry; if it still fails, npm run setup)";
let failed = 0;
const mark = { ok: "✓", warn: "!", fail: "✗" };
const report = (level, what, detail = "") => {
  if (level === "fail") failed++;
  console.log(mark[level] + " " + what + (detail ? ": " + detail : ""));
};

const [maj, min] = process.versions.node.split(".").map(Number);
if (maj > 22 || (maj === 22 && min >= 13)) report("ok", "node " + process.versions.node);
else report("fail", "node " + process.versions.node, "need 22.13 or newer (node:sqlite)");
try { await import("node:sqlite"); report("ok", "node:sqlite"); }
catch { report("fail", "node:sqlite", "not available in this Node build"); }

const deps = {
  "mcp-telegram": join("node_modules", "@overpod", "mcp-telegram", "dist", "index.js"),
  "mcp sdk": join("node_modules", "@modelcontextprotocol", "sdk", "package.json"),
  yaml: join("node_modules", "yaml", "package.json"),
};
const missing = Object.entries(deps).filter(([, p]) => !existsSync(join(ROOT, p))).map(([n]) => n);
if (missing.length) report("fail", "dependencies", "missing " + missing.join(", ") + ": run npm install");
else report("ok", "dependencies");

const claude = spawnSync("claude", ["--version"], { encoding: "utf8" });
if (claude.status === 0) report("ok", "claude code " + claude.stdout.trim().split(" ")[0]);
else report("fail", "claude code", "not found in PATH: https://claude.com/claude-code");

let cfg = null;
if (!missing.length) {
  cfg = await import("../lib/config.mjs");
  if (!existsSync(join(ROOT, "config", "owner.yaml"))) { report("fail", "config/owner.yaml", "missing: run npm run setup"); cfg = null; }
}
let acl = null;
if (cfg) {
  const { parse } = await import("yaml");
  const raw = parse(readFileSync(join(ROOT, "config", "owner.yaml"), "utf8")) ?? {};
  if (!raw.self_username || !raw.escalation_chat) report("fail", "config/owner.yaml", "self_username and escalation_chat are required");
  else try {
    acl = cfg.access();
    const o = acl.owner;
    if (o.self_username === o.escalation_chat) report("fail", "config/owner.yaml", "escalation_chat must be a different account");
    else report("ok", "config/owner.yaml", "tz " + o.timezone + ", quiet hours " + o.quiet_hours.join("-") + ", stop at " + o.usage_stop_percent + "%");
    if (o.test_mode) report("warn", "test_mode is on", "echo also answers in the escalation chat; turn it off for real use");
  } catch (e) { report("fail", "config/owner.yaml", e.message); }
}
if (acl) {
  acl.errors.forEach((e) => report("fail", "chat config", e));
  const replying = [...acl.reply].filter((c) => c !== acl.owner.escalation_chat);
  const n = cfg.listChats().length;
  if (!n) report("warn", "chats", "none yet: /chat-add @friend in Claude Code");
  else report(replying.length ? "ok" : "warn", "chats", n + " configured, " + replying.length + " replying");
  let u;
  try { u = cfg.usage(); } catch { u = { broken: true }; }
  if (u?.broken) report("warn", "claude usage", "state/usage.json is unreadable");
  else if (!u) report("warn", "claude usage", "no state/usage.json yet: it appears once Claude Code runs in this folder");
  else if (u.age_s > 900) report("warn", "claude usage", "last update " + Math.round(u.age_s / 60) + " min ago: is the Claude Code session open?");
  else report("ok", "claude usage", "5h " + (u.five_hour ?? "?") + "%, 7d " + (u.seven_day ?? "?") + "%");
}
if (acl && !offline) {
  const { Telegram } = await import("../lib/telegram.mjs");
  const tg = new Telegram();
  try {
    const status = await Promise.race([
      tg.call("telegram-status", {}),
      new Promise((_, no) => setTimeout(() => no(new Error("no answer in 30 s")), 30000)),
    ]);
    if (/^Connected as/.test(status)) report("ok", "telegram", status.split("\n")[0]);
    else report("fail", "telegram", status.split("\n")[0] + " " + HINT);
  } catch (e) { report("fail", "telegram", e.message.split("\n")[0] + " " + HINT); }
  finally { await tg.close(); }
}

console.log(failed ? "\n" + failed + " problem(s) found" : "\nall good");
process.exit(failed ? 1 : 0);
