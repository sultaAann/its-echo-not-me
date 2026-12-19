<div align="center">

<img src="assets/hero.svg" alt="its-echo-not-me demo" width="760">

# its-echo-not-me

**Your Telegram, on autopilot. It talks like you, stays honest, and calls you when it matters.**

[![License: MIT](https://img.shields.io/badge/license-MIT-e8a33d.svg)](LICENSE)
![Node 22.13+](https://img.shields.io/badge/node-22.13%2B-2b5278.svg)
![Claude Code](https://img.shields.io/badge/built%20for-Claude%20Code-182533.svg)
![Telegram](https://img.shields.io/badge/telegram-MTProto-229ED9.svg)

[Demo](#-try-it-in-30-seconds) · [Quick start](#-quick-start) · [How it works](#-how-it-works) · [Per-chat config](#-per-chat-config) · [Safety](#-honesty--safety) · [Account safety](#️-account-safety) · [Contributing](CONTRIBUTING.md)

</div>

---

## 🤔 What is this?

You're in a meeting, on a hike, or just not in the mood. **echo** keeps your chats alive in *your* style: short replies, your slang, your laugh ("хахах", "lol", whatever you actually type). It never pretends to be human, though. Ask it "are you a bot?" and it answers:

> its-echo-not-me 🤖 github.com/sultaAann/its-echo-not-me

Then it pings you and goes quiet until you take over.

<div align="center"><img src="assets/meme.svg" alt="you in a meeting vs your echo" width="760"></div>

## ✨ Features

| | |
|---|---|
| 🗣️ **Writes like you** | Builds a `style.md` per chat from your real messages (last 100, 200… your choice), or borrows another chat's style |
| 🎛️ **Per-chat everything** | Limits, delays, quiet hours, autonomy, notes: one `chat.yaml` per person |
| 🧠 **Memory that asks first** | When you answer a question yourself, echo asks *"remember this?"* and only saves it after your «да» |
| 🙋 **Two autonomy modes** | `careful` calls you on any personal question; `auto` answers from memory and calls you only when it has no answer |
| 👀 **Curious mode** | One command makes echo take the lead: it asks about them, follows up on what they said, and revives a quiet chat |
| ⏱️ **Human timing** | Random delay counted from *their* message, a short one in a live back-and-forth, "typing…" before each reply |
| 🔔 **Calls you when it matters** | Bot questions, money, meetings, conflicts, photos and voice notes all go to your second account |
| 💸 **Cheap** | A deterministic engine does polling, delays, typing, limits and escalations. Claude only writes the text, so a quiet chat costs **0 tokens** |
| 🗄️ **Full log** | Every message echo sends or reads goes to SQLite (`state/bot.db`) |
| 🔭 **Explore** | Top 10 most active chats this week or the largest groups, with their last messages |

## 🎬 Try it in 30 seconds

No Telegram account, no Claude, nothing leaves your machine: the demo runs the real engine against a fake Telegram server.

```bash
git clone https://github.com/sultaAann/its-echo-not-me && cd its-echo-not-me
npm install && npm run demo
```

<div align="center"><img src="assets/demo.svg" alt="npm run demo output" width="760"></div>

In the demo Claude's replies are scripted; in real use Claude writes them in your style.

## 🚀 Quick start

You need [Node.js 22.13+](https://nodejs.org), [Claude Code](https://claude.com/claude-code) and a Telegram account.

```bash
git clone https://github.com/sultaAann/its-echo-not-me && cd its-echo-not-me
npm run setup   # API keys → QR login → your accounts → registers the MCP server for this folder
npm start       # opens Claude Code here
npm run doctor  # any time: checks Node, dependencies, config, Claude usage and the Telegram connection
```

Then in Claude Code:

```text
/chat-add @friend              add a chat, read its history, build style.md
/chat-set @friend autonomy=auto max_messages=10
/chat-curious @friend on       optional: echo leads the conversation
/chat-start                    echo is live 🎉
/chat-stop                     pause everything
```

A new chat starts read-only and switches to replying once its `style.md` is built, so echo never answers without knowing your manner.

<details>
<summary><b>🧪 Only two accounts? Use test mode</b></summary>

Normally echo calls you in your second account and never answers there. To try it with just two accounts, set `test_mode: true` in `config/owner.yaml` (setup asks too), add the second account as a chat and write to your main account from it:

```text
/chat-add @your_second_account
/chat-start
```

Replies and calls then land in the same chat. Turn it off for real use.

</details>

> 🔑 Get `api_id` / `api_hash` at [my.telegram.org](https://my.telegram.org) → *API development tools*. Keys go only into Claude Code's local config, never into the repo.

## 🧩 How it works

```mermaid
flowchart LR
    TG((Telegram)) <--> MCP[mcp-telegram<br/>one connection]
    MCP <--> ENG[bin/tg.mjs<br/>engine]
    ENG -- "NEW @friend" --> CC[Claude Code]
    CC -- "tg send @friend -- text" --> ENG
    ENG -- "[бот] ..." --> YOU((your 2nd account))
    ENG --> DB[(SQLite log)]
```

1. **`tg watch`** polls your configured chats every 5 s. No AI involved, no tokens.
2. It handles the boring cases itself: quiet hours, message limit, media → call you, stickers, *"are you a bot?"* → honest disclosure.
3. Only when a real reply is needed does it wake Claude with `NEW @friend`.
4. Claude reads a compact `tg context` (style, memory, last 15 messages) and replies with `tg send`. The engine waits out the rest of the random delay (counted from their message, so Claude's writing time is part of it), shows typing, sends, and logs everything.

## 🎛️ Per-chat config

```text
chats/
  friend/
    chat.yaml    # limits, delays, autonomy, stickers, media, notes
    style.md     # how you write to this person (generated, editable)
    facts.md     # what echo may say about you here
    samples/     # exported real messages used to build style.md
config/
  owner.yaml     # your account, escalation chat, timezone, quiet hours, disclosure text
  memory.md      # shared memory for all chats
```

Filled examples of a generated style: [Russian](examples/style.ru.md), [English](examples/style.en.md).

<details>
<summary><b>chat.yaml keys</b></summary>

| key | default | what it does |
|---|---|---|
| `enabled` | `true` | `false` turns the chat off completely |
| `mode` | `read` for new chats | `reply` or `read` (style reference only); `/chat-add` switches to `reply` after the style is built |
| `autonomy` | `careful` | `careful` / `auto` (see below) |
| `persona` | `normal` | `curious`: takes the lead, asks about them, revives the chat. Quick switch: `/chat-curious @friend on` |
| `max_messages` | `6` | bot messages since you last wrote in the chat yourself (or `resume`); then it stops and calls you |
| `delay_seconds` | `[1, 30]` | random reply delay, counted from their message |
| `burst_delay_seconds` | `[2, 5]` | delay in a live back-and-forth (they answered within 3 min) and between your 2-3 messages |
| `samples` | `100` | how many real messages to learn the style from |
| `style_from` | `[]` | other chats to borrow style from (read-only) |
| `silence_minutes` | `30` | never double-text after this |
| `initiative_hours` | `6` | start a conversation after this much silence (0 = never) |
| `initiative_per_day` | `1` | at most this many openers a day (`curious on` sets 2 h / 3 a day) |
| `small_talk` | `true` | answer "how are you" itself |
| `stickers` | `sometimes` | `sometimes` / `always` / `never` reply to stickers |
| `media` | `escalate` | photos, voice, video → call you |
| `notes` | `""` | free-form instructions for this chat |

</details>

<details>
<summary><b>owner.yaml keys</b></summary>

| key | default | what it does |
|---|---|---|
| `self_username` | | the account echo writes from |
| `escalation_chat` | | where echo calls you (your second account) |
| `disclosure` | its-echo-not-me + repo link | the answer to *"are you a bot?"* |
| `timezone`, `quiet_hours` | system, `[0, 9]` | no messages to anyone in these hours |
| `usage_stop_percent` | `70` | stop when your Claude plan usage reaches it |
| `poll_seconds` | `5` | how often chats are checked (free: no tokens) |
| `test_mode` | `false` | let echo also answer in the escalation chat (testing with two accounts) |

</details>

### 🙋 Autonomy

| mode | small talk | "what do you do for work?" | no answer in memory |
|---|---|---|---|
| `careful` | answers | **calls you** | calls you |
| `auto` | answers | answers from memory | calls you |

Some cases always go to you, in any mode: *"are you a bot?"*, money and codes, meetings and promises, conflicts, media.

## 🛠️ CLI

```bash
node bin/tg.mjs status                     # connection, chats, Claude usage
node bin/tg.mjs list                       # chats and their state
node bin/tg.mjs add @friend [--mode reply] # new chat (read-only by default)
node bin/tg.mjs set @friend max_messages=10 delay_seconds=5,20
node bin/tg.mjs curious @friend on|off     # proactive persona
node bin/tg.mjs pause @friend | resume @friend   # resume also resets the message counter
node bin/tg.mjs export @friend --limit 200 [--from @other]
node bin/tg.mjs memory list|approve N|reject N|add -- "В: … → О: …"
node bin/tg.mjs db stats                   # what echo has sent
node bin/tg.mjs db sql "SELECT type, text FROM messages WHERE by_bot = 1"
node bin/tg.mjs explore active --top 10 --messages 200 --days 7
node bin/tg.mjs explore largest --top 10
```

## 🛡️ Honesty & safety

- 🤖 **Never pretends to be human.** *"Are you a bot / AI / agent?"* gets the disclosure line with this repo's link, and you get pinged.
- 🙊 **Never invents facts about you.** It says only what's in memory, and in `careful` mode not even that.
- 🔒 **Locked down.** A hook lets Claude only *read* configured chats. Sending goes through the engine's limits. Telegram session files are off-limits.
- 🌙 **Quiet hours**, a **message limit**, and a stop when your Claude plan usage hits 70%.
- 🙈 **Private by default.** `chats/`, `config/owner.yaml`, `config/memory.md`, `state/` and `explore/` are gitignored.

## ⚠️ Account safety

Automating a personal account through the Telegram API (MTProto) is a grey zone in Telegram's terms. Nobody can promise your account will never be limited; echo is built to behave like a slow, quiet human, and you should keep it that way.

What the engine enforces, with the defaults:

| limit | default | key |
|---|---|---|
| only chats you added, new ones start read-only | | `chats/<u>/chat.yaml` |
| random delay before a reply, counted from their message | 1–30 s | `delay_seconds` |
| "typing…" before every message, 1–3 messages per reply | | |
| bot messages before it stops and calls you | 6 | `max_messages` |
| openers a day, only after hours of silence | 1, after 6 h | `initiative_per_day`, `initiative_hours` |
| no double-texting after silence | 30 min | `silence_minutes` |
| quiet hours: nothing is sent to your chats (calls to your second account still arrive) | 0–9 | `quiet_hours` |
| chats are read (only read) every few seconds | 5 s | `poll_seconds` |

No files, forwards, edits, deletions, reactions or mass messages: the engine has no command for them, and the hook lets Claude only read. Links (other than the repo link in the disclosure) and group chats are kept out by Claude's rules, not blocked by the engine, so add only private chats.

Before you go live:

- [ ] `npm run demo` to see what echo does, then `npm run doctor` after setup
- [ ] test on your second account first (`test_mode: true`, see Quick start)
- [ ] start with one or two friendly chats that know about echo
- [ ] keep `max_messages` low and raise `poll_seconds` if you watch many chats
- [ ] if Telegram ever shows a flood or spam warning, `/chat-stop` and wait

## 🤝 Contributing

PRs welcome! Code lives in the repo, live testing happens in a separate install so your real chats never mix with your checkout:

```bash
npm test          # offline suite with a fake Telegram server
npm run demo      # the engine end to end, offline (--svg assets/demo.svg redraws the README demo)
npm run build     # copy the working tree to build/its-echo-not-me
cd build/its-echo-not-me && npm run setup && claude
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the details.

## 📄 License

[MIT](LICENSE). Built on [mcp-telegram](https://github.com/mcp-telegram/mcp-telegram) and [Claude Code](https://claude.com/claude-code).

<div align="center"><sub>made by a human. probably. 🫠</sub></div>
