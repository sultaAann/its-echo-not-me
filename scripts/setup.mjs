#!/usr/bin/env node
// One-time setup: owner config, Telegram login (QR), MCP server registration for this project.
import { createInterface } from "node:readline/promises";
import { existsSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SERVER_DIR = join(ROOT, "node_modules", "@overpod", "mcp-telegram", "dist");
const OWNER = join(ROOT, "config", "owner.yaml");
let rl = createInterface({ input: process.stdin, output: process.stdout });
const has = (cmd) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;
const ask = async (q, def = "") => (await rl.question(def ? `${q} [${def}]: ` : `${q}: `)).trim() || def;
const yes = async (q, def = true) => /^y|^д/i.test(await ask(`${q} (y/n)`, def ? "y" : "n"));
async function askHidden(q) {
  rl.close();
  const stdin = process.stdin;
  const value = await new Promise((resolve) => {
    let s = "";
    if (!stdin.isTTY) {
      process.stdout.write(q);
      stdin.resume();
      stdin.once("data", (b) => { stdin.pause(); resolve(String(b).split(/\r?\n/)[0]); });
      return;
    }
    stdin.setRawMode(true);
    process.stdout.write(q);
    stdin.resume();
    const onData = (buf) => {
      for (const ch of String(buf)) {
        const code = ch.charCodeAt(0);
        if (ch === "\r" || ch === "\n") {
          stdin.off("data", onData); stdin.setRawMode(false); stdin.pause();
          process.stdout.write("\n");
          return resolve(s);
        }
        if (code === 3) { stdin.setRawMode(false); process.exit(130); }
        if (code === 127 || code === 8) { if (s) { s = s.slice(0, -1); process.stdout.write("\b \b"); } continue; }
        s += ch;
        process.stdout.write("*");
      }
    };
    stdin.on("data", onData);
  });
  rl = createInterface({ input: process.stdin, output: process.stdout });
  return value.trim();
}
async function askValid(q, def, check) {
  for (;;) {
    const v = await ask(q, def);
    const err = check(v);
    if (!err) return v;
    console.log("  ✗ " + err);
  }
}
const bare = (s) => s.trim().replace(/^@/, "").toLowerCase();
const isUsername = (s) => (/^[a-z0-9_]{4,32}$/.test(bare(s)) ? "" : "a Telegram @username: 4-32 letters, digits or _");
const isTimezone = (s) => { try { new Intl.DateTimeFormat("en", { timeZone: s }); return ""; } catch { return "unknown timezone, e.g. Europe/Berlin"; } };
const isHours = (s) => {
  const m = s.match(/^(\d{1,2})-(\d{1,2})$/);
  return m && Number(m[1]) <= 23 && Number(m[2]) <= 23 ? "" : "two hours 0-23 as from-to, e.g. 0-9 (0-0 turns quiet hours off)";
};
const isPercent = (s) => (/^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= 100 ? "" : "a number 1-100");
const fail = (m) => { console.error("\n✗ " + m); process.exit(1); };

console.log("its-echo-not-me setup\n");
const [maj, min] = process.versions.node.split(".").map(Number);
if (maj < 22 || (maj === 22 && min < 13)) fail("Node.js 22.13+ is required (built-in SQLite)");
if (!existsSync(join(SERVER_DIR, "index.js"))) fail("dependencies are missing: run npm install");
if (!has("claude")) fail("Claude Code CLI not found: https://claude.com/claude-code");
if (!has("jq")) console.warn("! jq not found: the Claude usage limit in the status line will not work (brew install jq / apt install jq)");

console.log("1/3 Telegram API keys: https://my.telegram.org → API development tools → create app");
const apiId = await ask("api_id");
const apiHash = await ask("api_hash");
if (!/^\d+$/.test(apiId) || !/^[0-9a-f]{32}$/i.test(apiHash)) fail("api_id must be a number and api_hash 32 hex characters");
const env = { ...process.env, TELEGRAM_API_ID: apiId, TELEGRAM_API_HASH: apiHash };

const session = process.env.TELEGRAM_SESSION_PATH ?? join(homedir(), ".mcp-telegram", "session");
console.log("\n2/3 Telegram login");
if (!existsSync(session) || (await yes("A session already exists. Log in again?", false))) {
  const password = process.env.TELEGRAM_2FA_PASSWORD ?? (await askHidden("Two-step verification (cloud) password, empty if none: "));
  console.log("Scan the QR code: Telegram → Settings → Devices → Link Desktop Device");
  const loginEnv = password ? { ...env, TELEGRAM_2FA_PASSWORD: password } : env;
  // Used only by this login process to answer Telegram's SRP challenge; never written to disk.
  const login = spawnSync(process.execPath, [join(SERVER_DIR, "cli.js"), "login"], { stdio: "inherit", env: loginEnv });
  if (login.status !== 0) fail("login failed");
}

console.log("\n3/3 Owner settings (config/owner.yaml)");
if (!existsSync(OWNER) || (await yes("config/owner.yaml exists. Overwrite?", false))) {
  const self = bare(await askValid("Your Telegram @username (the account the bot writes from)", "", isUsername));
  const esc = bare(await askValid("Where to call you (@username of your second account)", "",
    (s) => isUsername(s) || (bare(s) === self ? "must be a different account than the bot's" : "")));
  const tz = await askValid("Timezone", Intl.DateTimeFormat().resolvedOptions().timeZone, isTimezone);
  const [qf, qt] = (await askValid("Quiet hours, no messages from-to", "0-9", isHours)).split("-").map(Number);
  const stop = await askValid("Stop at Claude usage %", "70", isPercent);
  const testMode = await yes(`Test mode: the bot may also answer in @${esc} (only for testing with two accounts)?`, false);
  const tpl = readFileSync(join(ROOT, "config", "owner.example.yaml"), "utf8")
    .replace(/^self_username:.*$/m, `self_username: "${self}"`)
    .replace(/^escalation_chat:.*$/m, `escalation_chat: "${esc}"`)
    .replace(/^timezone:.*$/m, `timezone: "${tz}"`)
    .replace(/^quiet_hours:.*$/m, `quiet_hours: [${qf}, ${qt}]`)
    .replace(/^usage_stop_percent:.*$/m, `usage_stop_percent: ${Number(stop)}`)
    .replace(/^test_mode:.*$/m, `test_mode: ${testMode}`)
    .replace(/^# Copy to.*\n/m, "");
  writeFileSync(OWNER, tpl);
}

mkdirSync(join(ROOT, "state"), { recursive: true });
const MEMORY = join(ROOT, "config", "memory.md");
if (!existsSync(MEMORY)) writeFileSync(MEMORY, readFileSync(join(ROOT, "config", "memory.example.md"), "utf8"));

spawnSync("claude", ["mcp", "remove", "telegram", "-s", "local"], { cwd: ROOT, stdio: "ignore" });
const add = spawnSync("claude", [
  "mcp", "add", "telegram", "-s", "local",
  "-e", `TELEGRAM_API_ID=${apiId}`, "-e", `TELEGRAM_API_HASH=${apiHash}`,
  "--", process.execPath, join(SERVER_DIR, "index.js"),
], { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"] });
if (add.status !== 0) fail("could not register the MCP server (claude mcp add)");

rl.close();
const doctor = spawnSync(process.execPath, [join(ROOT, "scripts", "doctor.mjs"), "--offline"], { cwd: ROOT, stdio: "inherit" });
if (doctor.status !== 0) fail("fix the problems above, then run npm run doctor");
console.log(`
✓ Done. Next:
  npm start                 opens Claude Code here
  /chat-add @friend         add a chat, export samples, build its style
  /chat-start               start answering
`);
