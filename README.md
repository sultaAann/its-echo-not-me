<div align="center">

<img src="assets/hero.svg" alt="its-echo-not-me demo" width="760">

# its-echo-not-me

**Your Telegram, on autopilot. It talks like you, stays honest, and calls you when it matters.**

[![License: MIT](https://img.shields.io/badge/license-MIT-e8a33d.svg)](LICENSE)
![Node 22.13+](https://img.shields.io/badge/node-22.13%2B-2b5278.svg)
![Claude Code](https://img.shields.io/badge/built%20for-Claude%20Code-182533.svg)
![Telegram](https://img.shields.io/badge/telegram-MTProto-229ED9.svg)

[Quick start](#-quick-start) · [How it works](#-how-it-works) · [Per-chat config](#-per-chat-config) · [Safety](#-honesty--safety) · [Contributing](CONTRIBUTING.md)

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
| 🔔 **Calls you when it matters** | Bot questions, money, meetings, conflicts, photos and voice notes all go to your second account |
| 💸 **Cheap** | A deterministic engine does polling, delays, typing, limits and escalations. Claude only writes the text, so a quiet chat costs **0 tokens** |
| 🗄️ **Full log** | Every message echo sends or reads goes to SQLite (`state/bot.db`) |
| 🔭 **Explore** | Top 10 most active chats this week or the largest groups, with their last messages |

## 🚀 Quick start

You need [Node.js 22.13+](https://nodejs.org), [Claude Code](https://claude.com/claude-code) and a Telegram account.

```bash
git clone https://github.com/sultaAann/its-echo-not-me && cd its-echo-not-me
npm run setup   # API keys → QR login → your accounts → registers the MCP server for this folder
npm start       # opens Claude Code here
```

Then in Claude Code:

```text
/chat-add @friend              add a chat, read its history, build style.md
/chat-set @friend autonomy=auto max_messages=10
/chat-start                    echo is live 🎉
```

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

1. **`tg watch`** polls your configured chats every 20 s. No AI involved.
2. It handles the boring cases itself: quiet hours, message limit, media → call you, stickers, *"are you a bot?"* → honest disclosure.
3. Only when a real reply is needed does it wake Claude with `NEW @friend`.
4. Claude reads a compact `tg context` (style, memory, last 15 messages) and replies with `tg send`. The engine adds a random delay, shows typing, sends, and logs everything.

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

<details>
<summary><b>chat.yaml keys</b></summary>

| key | default | what it does |
|---|---|---|
| `mode` | `reply` | `reply` or `read` (style reference only) |
| `autonomy` | `careful` | `careful` / `auto` (see below) |
| `persona` | `normal` | `curious`: takes the lead, asks about them, revives the chat. Quick switch: `/chat-curious @friend on` |
| `max_messages` | `6` | bot messages since you last wrote in the chat yourself (or `resume`); then it stops and calls you |
| `delay_seconds` | `[1, 30]` | random delay before replying |
| `samples` | `100` | how many real messages to learn the style from |
| `style_from` | `[]` | other chats to borrow style from (read-only) |
| `silence_minutes` | `30` | never double-text after this |
| `initiative_hours` | `6` | start a conversation after this much silence (0 = never) |
| `small_talk` | `true` | answer "how are you" itself |
| `stickers` | `sometimes` | `sometimes` / `always` / `never` reply to stickers |
| `media` | `escalate` | photos, voice, video → call you |
| `notes` | `""` | free-form instructions for this chat |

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

> ⚠️ Automating a personal account is a grey zone in Telegram's terms. Keep it to friendly chats, keep limits low, and don't spam.

## 🤝 Contributing

Develop in the repo and test live in a separate install: `npm run build` copies your working tree to `build/its-echo-not-me`, where you run `npm run setup` and `claude`. Details, `test_mode` and `npm test` are in CONTRIBUTING.md.


PRs welcome! See [CONTRIBUTING.md](CONTRIBUTING.md).

## 📄 License

[MIT](LICENSE). Built on [mcp-telegram](https://github.com/mcp-telegram/mcp-telegram) and [Claude Code](https://claude.com/claude-code).

<div align="center"><sub>made by a human. probably. 🫠</sub></div>
