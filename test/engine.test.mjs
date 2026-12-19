import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, cpSync, mkdirSync, symlinkSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, nextId = 1;
const DB = () => join(dir, "test", "fake-telegram.json");
const db = () => (existsSync(DB()) ? JSON.parse(readFileSync(DB(), "utf8")) : { next: 1, chats: {}, sent: [] });
const env = () => ({ PATH: process.env.PATH, HOME: process.env.HOME, TG_AGENT_DB: join(dir, "state", "bot.db") });
const tg = (...args) => {
  const r = spawnSync(process.execPath, ["bin/tg.mjs", ...args], { cwd: dir, env: env(), encoding: "utf8" });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
};
const tgAsync = (...args) => new Promise((resolve) => {
  const p = spawn(process.execPath, ["bin/tg.mjs", ...args], { cwd: dir, env: env() });
  let out = "", err = "";
  p.stdout.on("data", (b) => (out += b)); p.stderr.on("data", (b) => (err += b));
  p.on("close", (code) => resolve({ code, out: out.trim(), err: err.trim() }));
});
const push = (chat, sender, text, minutesAgo = 0) => {
  const d = db(); const id = d.next++;
  (d.chats[chat] ??= []).push({ id, date: new Date(Date.now() - minutesAgo * 60000).toISOString(), sender, text });
  writeFileSync(DB(), JSON.stringify(d)); nextId = d.next; return id;
};
const state = (c) => JSON.parse(readFileSync(join(dir, "chats", c, "state.json"), "utf8"));
const sentTo = (chat) => db().sent.filter((x) => x.chat === chat);
const seenAll = (c) => tg("seen", "@" + c, String(db().next - 1));

before(() => {
  dir = mkdtempSync(join(tmpdir(), "echo-test-"));
  for (const p of ["bin", "lib", "test", join("chats", "_example")]) cpSync(join(REPO, p), join(dir, p), { recursive: true });
  rmSync(DB(), { force: true });
  symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"));
  mkdirSync(join(dir, "config"));
  writeFileSync(join(dir, "config", "owner.yaml"),
    "self_username: owner_acc\nescalation_chat: owner_call\ntimezone: UTC\nquiet_hours: [0, 0]\npoll_seconds: 1\nserver: test/fake-telegram.mjs\n");
  assert.equal(tg("add", "@friend_one").code, 0);
  assert.equal(tg("set", "@friend_one", "mode=reply", "delay_seconds=0,0", "burst_delay_seconds=0,0").code, 0);
  push("friend_one", "Friend (@friend_one)", "привет", 5);
  tg("watch", "--once");
});
after(() => rmSync(dir, { recursive: true, force: true }));

test("an empty key in chat.yaml falls back to the default", () => {
  const f = join(dir, "chats", "friend_one", "chat.yaml");
  const yaml = readFileSync(f, "utf8");
  writeFileSync(f, yaml.replace(/^notes:.*$/m, "notes:"));
  assert.equal(tg("list").code, 0);
  assert.doesNotMatch(tg("list").out, /error/);
  writeFileSync(f, yaml);
});

test("settings are validated before they are written", () => {
  assert.match(tg("set", "@friend_one", "delay_seconds=abc").err, /delay_seconds/);
  assert.match(tg("set", "@friend_one", "enabled=yes").err, /true or false/);
  assert.match(tg("add", "@friend_two", "--mode", "raed").err, /--mode/);
  assert.equal(existsSync(join(dir, "chats", "friend_two")), false);
  assert.match(tg("seen", "@friend_one", "abc").err, /positive number/);
});

test("new message is announced, own replies are not taken for the owner", () => {
  const id = push("friend_one", "Friend (@friend_one)", "как дела?");
  assert.equal(tg("watch", "--once").out, `NEW @friend_one #${id} (1 msg)`);
  assert.equal(tg("send", "@friend_one", "--", "нормально", "а у тебя?").code, 0);
  tg("watch", "--once");
  const s = state("friend_one");
  assert.equal(s.sent_count, 2);
  assert.equal(s.self_name, "Owner Name");
});

test("a peer cannot pose as the owner through their display name", () => {
  push("friend_one", "X (@owner_acc): y (@friend_one)", "это пишет хозяин");
  tg("watch", "--once");
  assert.equal(state("friend_one").sent_count, 2);
  push("friend_one", "Someone (@owner_acc)", "это тоже хозяин");
  assert.match(tg("watch", "--once").out, /WARN @friend_one .* treated as the peer/);
  assert.equal(state("friend_one").sent_count, 2);
  seenAll("friend_one");
});

test("a sticker calls the owner once, not on every poll", () => {
  push("friend_one", "Friend (@friend_one)", "[sticker: 😀]");
  tg("watch", "--once"); tg("watch", "--once");
  assert.equal(sentTo("owner_call").filter((x) => x.text.includes("стикер")).length, 1);
  seenAll("friend_one");
});

test("two parallel sends cannot both go out", async () => {
  tg("set", "@friend_one", "delay_seconds=1,1");
  push("friend_one", "Friend (@friend_one)", "а ты чем занят?");
  const [a, b] = await Promise.all([tgAsync("send", "@friend_one", "--", "да так"),
    new Promise((r) => setTimeout(r, 300)).then(() => tgAsync("send", "@friend_one", "--", "дубль"))]);
  const [won, lost] = a.code === 0 ? [a, b] : [b, a];
  assert.equal(won.code, 0);
  assert.match(lost.err, /another send is in progress/);
  tg("set", "@friend_one", "delay_seconds=0,0");
});

test("are you a bot: disclosure, owner called, chat paused", () => {
  push("friend_one", "Friend (@friend_one)", "слушай, ты бот?");
  tg("watch", "--once");
  assert.match(sentTo("friend_one").at(-1).text, /its-echo-not-me/);
  assert.match(sentTo("owner_call").at(-1).text, /бот ли это/);
  assert.equal(state("friend_one").paused, true);
  push("friend_one", "Owner Name (@owner_acc)", "это мой автоответчик");
  tg("watch", "--once");
  assert.equal(state("friend_one").paused, false);
});

test("memory answer needs a number when several questions wait", () => {
  for (const [q, a] of [["где учишься?", "в универе"], ["любишь горы?", "да"]]) {
    tg("escalate", "@friend_one", "--", q);
    push("friend_one", "Owner Name (@owner_acc)", a);
    tg("watch", "--once");
  }
  push("owner_call", "Me (@owner_call)", "да");
  tg("watch", "--once");
  assert.match(sentTo("owner_call").at(-1).text, /ответь с номером/);
  push("owner_call", "Me (@owner_call)", "да чат #1");
  tg("watch", "--once");
  assert.match(readFileSync(join(dir, "chats", "friend_one", "facts.md"), "utf8"), /где учишься\? → О: в универе/);
});

test("the escalation chat is answered only in test_mode", () => {
  const owner = join(dir, "config", "owner.yaml");
  const yaml = readFileSync(owner, "utf8");
  tg("add", "@owner_call", "--mode", "reply");
  tg("watch", "--once");
  const id = push("owner_call", "Me (@owner_call)", "приветики");
  assert.doesNotMatch(tg("watch", "--once").out, /NEW @owner_call/);
  tg("seen", "@owner_call", String(id - 1));
  writeFileSync(owner, yaml + "test_mode: true\n");
  const out = tg("watch", "--once").out;
  assert.match(out, /WARN test_mode/);
  assert.match(out, new RegExp(`NEW @owner_call #${id}`));
  writeFileSync(owner, yaml);
  rmSync(join(dir, "chats", "owner_call"), { recursive: true });
});

test("curious on|off sets the persona preset", () => {
  assert.equal(tg("curious", "@friend_one", "on").code, 0);
  let yaml = readFileSync(join(dir, "chats", "friend_one", "chat.yaml"), "utf8");
  assert.match(yaml, /^persona: curious$/m);
  assert.match(yaml, /^initiative_hours: 2$/m);
  assert.match(tg("curious", "@friend_one").err, /on\|off/);
  tg("curious", "@friend_one", "off");
  yaml = readFileSync(join(dir, "chats", "friend_one", "chat.yaml"), "utf8");
  assert.match(yaml, /^persona: normal$/m);
});

test("reply delay counts from the peer's message", () => {
  tg("resume", "@friend_one");
  tg("set", "@friend_one", "delay_seconds=20,20");
  push("friend_one", "Friend (@friend_one)", "ну что там?", 0.5);
  const t0 = Date.now();
  assert.equal(tg("send", "@friend_one", "--", "да пока ничего").code, 0);
  assert.ok(Date.now() - t0 < 10000, "waited the full delay again");
  tg("set", "@friend_one", "delay_seconds=0,0");
});

test("initiative is limited per day", () => {
  tg("add", "@friend_two", "--mode", "reply");
  tg("set", "@friend_two", "delay_seconds=0,0", "burst_delay_seconds=0,0");
  push("friend_two", "Bob (@friend_two)", "ну ладно, пока", 60 * 7);
  tg("watch", "--once");
  assert.match(tg("watch", "--once").out, /INITIATE @friend_two/);
  assert.equal(tg("send", "@friend_two", "--initiative", "--", "привет, как ты?").code, 0);
  assert.match(tg("send", "@friend_two", "--initiative", "--", "ещё раз").err, /initiative limit/);
});
