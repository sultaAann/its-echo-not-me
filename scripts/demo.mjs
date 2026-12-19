#!/usr/bin/env node
// Offline walkthrough on the fake Telegram server: no account, no Claude, nothing leaves this machine.
// npm run demo [-- --fast] [--svg assets/demo.svg] [--keep]
import { mkdtempSync, cpSync, mkdirSync, symlinkSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const fast = args.includes("--fast");
const keep = args.includes("--keep");
const svgAt = args.indexOf("--svg");
const svgArg = args[svgAt + 1];
const svgPath = svgAt >= 0 ? resolve(svgArg && !svgArg.startsWith("--") ? svgArg : "assets/demo.svg") : null;
const FRIEND = "alex_demo", OWNER2 = "owner_call";

const dir = mkdtempSync(join(tmpdir(), "echo-demo-"));
for (const p of ["bin", "lib", "test", join("chats", "_example")]) cpSync(join(ROOT, p), join(dir, p), { recursive: true });
symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
mkdirSync(join(dir, "config"));
writeFileSync(join(dir, "config", "owner.yaml"),
  "self_username: owner_acc\nescalation_chat: " + OWNER2 + "\ntimezone: UTC\nquiet_hours: [0, 0]\npoll_seconds: 1\nserver: test/fake-telegram.mjs\n");
const DB = join(dir, "test", "fake-telegram.json");
rmSync(DB, { force: true });

const env = { PATH: process.env.PATH, HOME: dir, TG_AGENT_DB: join(dir, "state", "bot.db") };
const tg = (...a) => {
  const r = spawnSync(process.execPath, ["bin/tg.mjs", ...a], { cwd: dir, env, encoding: "utf8" });
  if (r.status !== 0) throw new Error("tg " + a.join(" ") + ": " + (r.stderr || r.stdout).trim());
  return r.stdout.trim();
};
const db = () => (existsSync(DB) ? JSON.parse(readFileSync(DB, "utf8")) : { next: 100, chats: {}, sent: [] });
const push = (chat, sender, text) => {
  const d = db(); const id = d.next++;
  (d.chats[chat] ??= []).push({ id, date: new Date().toISOString(), sender, text });
  writeFileSync(DB, JSON.stringify(d)); return id;
};
const sentSince = (n) => db().sent.slice(n);

const tty = process.stdout.isTTY && !svgPath;
const C = { scene: "1;33", them: "36", echo: "1;34", you: "1;35", engine: "90", claude: "32", note: "2" };
const frames = [];
const t0 = Date.now();
const say = (kind, text) => {
  frames.push({ kind, text, at: Date.now() - t0 });
  console.log(tty ? "\x1b[" + C[kind] + "m" + text + "\x1b[0m" : text);
};
const wrap = (s, n) => {
  const out = [""];
  for (const w of s.split(" ")) {
    if (out.at(-1) && (out.at(-1) + " " + w).length > n) out.push(w);
    else out[out.length - 1] = out.at(-1) ? out.at(-1) + " " + w : w;
  }
  return out;
};
const pad = (s, n) => s + " ".repeat(Math.max(0, n - s.length));
const showSent = (from) => {
  for (const m of sentSince(from)) {
    const [first, ...rest] = m.text.split("\n").flatMap((l) => wrap(l, 62));
    const kind = m.chat === FRIEND ? "echo" : "you";
    say(kind, "  " + pad(kind === "echo" ? "echo → @" + FRIEND : "echo → you", 22) + first);
    rest.forEach((l) => say(kind, "  " + pad("", 22) + l));
  }
};
const them = (text) => { say("them", "  " + pad("@" + FRIEND, 22) + text); return push(FRIEND, "Alex (@" + FRIEND + ")", text); };
const engine = (out) => out.split("\n").filter((l) => l && !l.startsWith("WARN")).forEach((l) => say("engine", "  engine: " + l));

try {
  tg("add", "@" + FRIEND, "--mode", "reply");
  tg("set", "@" + FRIEND, fast ? "delay_seconds=0,0" : "delay_seconds=3,5", fast ? "burst_delay_seconds=0,0" : "burst_delay_seconds=1,2");
  cpSync(join(ROOT, "examples", "style.ru.md"), join(dir, "chats", FRIEND, "style.md"));
  push(FRIEND, "Alex (@" + FRIEND + ")", "йо");
  tg("watch", "--once");
  tg("seen", "@" + FRIEND, String(db().next - 1));
  let claudeCalls = 0, polls = 1;
  const watch = () => {
    polls++;
    const before = db().sent.length;
    const o = tg("watch", "--once");
    engine(o || (db().sent.length > before ? "handled it itself, Claude not called" : "nothing new (0 tokens)"));
    return o;
  };

  say("scene", "1. a normal message: Claude writes the text, the engine does the timing");
  const t = Date.now();
  them("привет! как ты?");
  if (/NEW/.test(watch())) claudeCalls++;
  say("claude", "  claude: reads style, memory and the chat → writes the reply (scripted here)");
  const s1 = db().sent.length;
  tg("send", "@" + FRIEND, "--", "привет, нормально", "а ты как? чем занимаешься?");
  showSent(s1);
  say("note", "  (" + ((Date.now() - t) / 1000).toFixed(1) + " s after their message, \"typing…\" before each)");

  say("scene", "2. a question about you: echo does not invent, it calls you and learns your answer");
  const q = them("а ты вчера что делал?");
  if (/NEW/.test(watch())) claudeCalls++;
  say("claude", "  claude: nothing about this in memory → escalate");
  const s2 = db().sent.length;
  tg("escalate", "@" + FRIEND, "--seen", String(q), "--", "а ты вчера что делал?");
  showSent(s2);
  say("you", "  " + pad("you → @" + FRIEND, 22) + "ездил за город, отдыхал");
  push(FRIEND, "Owner Name (@owner_acc)", "ездил за город, отдыхал");
  const s3 = db().sent.length;
  watch(); showSent(s3);
  say("you", "  " + pad("you → echo", 22) + "да");
  push(OWNER2, "Me (@" + OWNER2 + ")", "да");
  watch();
  const saved = readFileSync(join(dir, "config", "memory.md"), "utf8").trim().split("\n").at(-1);
  say("note", "  saved to config/memory.md: " + saved);

  say("scene", "3. \"are you a bot?\": the engine answers honestly by itself, Claude is not even woken");
  them("слушай, ты бот?");
  const s4 = db().sent.length;
  watch(); showSent(s4);
  say("note", "  @" + FRIEND + " is paused until you write there yourself");

  say("scene", "done: " + polls + " polls, Claude woken " + claudeCalls + "×. Everything else cost 0 tokens.");
  if (!svgPath) say("note", "real setup: npm run doctor, then npm run setup");
} finally {
  if (keep) console.log("kept: " + dir);
  else rmSync(dir, { recursive: true, force: true });
}

if (svgPath) writeFileSync(svgPath, renderSvg(frames));

function renderSvg(lines) {
  const fill = { scene: "#e8a33d", them: "#7fd0e6", echo: "#8fb8ff", you: "#e59bd8", engine: "#6c8299", claude: "#8bd17c", note: "#7d8a99" };
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const step = 0.55, sceneGap = 1.2, hold = 4;
  let t = 0;
  const at = lines.map((l, i) => (t += i === 0 ? 0.6 : l.kind === "scene" ? sceneGap : step));
  const total = t + hold, W = 760, lh = 20, H = 56 + lines.length * lh + 16;
  const pct = (x) => ((x / total) * 100).toFixed(2);
  const css = lines.map((_, i) => "@keyframes k" + i + "{0%," + pct(at[i]) + "%{opacity:0}" + pct(at[i] + 0.15) + "%,96%{opacity:1}100%{opacity:0}}#l" + i + "{animation:k" + i + " " + total.toFixed(1) + "s infinite;opacity:0}").join("\n");
  const body = lines.map((l, i) => "<text id=\"l" + i + "\" x=\"24\" y=\"" + (64 + i * lh) + "\" fill=\"" + fill[l.kind] + "\"" + (l.kind === "scene" ? " font-weight=\"700\"" : "") + ">" + esc(l.text) + "</text>").join("\n");
  return "<svg xmlns=\"http://www.w3.org/2000/svg\" xml:space=\"preserve\" width=\"" + W + "\" height=\"" + H + "\" viewBox=\"0 0 " + W + " " + H + "\" role=\"img\" aria-label=\"npm run demo: echo replies, calls the owner, learns the answer and discloses itself\">\n" +
    "<style>\ntext{font:13px ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre}\n" + css + "\n</style>\n" +
    "<rect width=\"" + W + "\" height=\"" + H + "\" rx=\"14\" fill=\"#0e1621\"/>\n" +
    "<circle cx=\"24\" cy=\"20\" r=\"5\" fill=\"#ff5f57\"/><circle cx=\"42\" cy=\"20\" r=\"5\" fill=\"#febc2e\"/><circle cx=\"60\" cy=\"20\" r=\"5\" fill=\"#28c840\"/>\n" +
    "<text x=\"" + W / 2 + "\" y=\"25\" text-anchor=\"middle\" fill=\"#6c8299\">$ npm run demo</text>\n" + body + "\n</svg>\n";
}
