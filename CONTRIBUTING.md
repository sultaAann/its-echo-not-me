# Contributing to its-echo-not-me

Thanks for helping! 🙌 Bug reports, ideas and PRs are all welcome.

## Ground rules

1. **Honesty is not configurable.** echo must never claim to be human or deny being a bot. PRs that weaken disclosure or the "call the owner" rules will be closed.
2. **Privacy first.** Never commit real chats, exported samples, `config/owner.yaml`, `config/memory.md`, `state/` or `explore/`. Use made-up usernames (`@friend_example`) in tests, docs and issues.
3. **Deterministic first.** If something can be decided without AI (timing, limits, routing), put it in the engine (`bin/tg.mjs`, `lib/`), not in prompts. Claude should only write text and style.
4. **No new runtime dependencies without a good reason.** We rely on Node built-ins (`node:sqlite`, `readline`) on purpose.

## Setup

```bash
git clone https://github.com/sultaAann/its-echo-not-me && cd its-echo-not-me
npm install
```

You can work on most of the code without a Telegram account:

- `npm test` runs the whole suite offline: `test/detect.test.mjs` (the "are you a bot?" phrases) and `test/engine.test.mjs`, which copies the engine to a temp dir and drives the real CLI (`watch --once`, `send`, `escalate`, memory replies) against `test/fake-telegram.mjs`, a stand-in MCP server set via `server:` in owner.yaml.
- `lib/telegram.mjs` → `parseMessages()` is pure; test it with sample text.
- `lib/explore.mjs` accepts a fake `Telegram` object whose `call(name, args)` returns canned tool output.
- Set `TG_AGENT_DB=/tmp/test.db` to keep the SQLite log away from your real one.

For end-to-end testing use a **second Telegram account** as both the "friend" and the escalation chat.

## Project layout

| path | what |
|---|---|
| `bin/tg.mjs` | CLI + engine (`watch`, `send`, `escalate`, `disclose`, `memory`, `db`, `explore`) |
| `lib/config.mjs` | owner/chat config, state, memory files, quiet hours |
| `lib/telegram.mjs` | MCP client for mcp-telegram (IPC client mode), message parser |
| `lib/detect.mjs` | "are you a bot?" detection |
| `lib/db.mjs` | SQLite log |
| `lib/explore.mjs` | account overview |
| `lib/guard.mjs` | PreToolUse hook logic: Claude may only read configured chats |
| `.claude/commands/` | `/chat-*` slash commands |
| `CLAUDE.md` | rules Claude follows when replying |
| `scripts/setup.mjs` | interactive setup |

## Pull requests

- One topic per PR; keep diffs small.
- Commit messages: short, lowercase, imperative (`add sticker cooldown`, `fix quiet hours across midnight`).
- Run `npm test`, add a case for the bug you fix, and describe how you tested (fake server, second account, …).
- Changes to `lib/guard.mjs`, `.claude/settings.json` or disclosure logic need a clear explanation of the security impact.
- Update `README.md` / `chats/_example/chat.yaml` when you add a setting.

## Reporting issues

Include your Node version, OS, the command you ran and the error. **Redact** usernames, phone numbers and message text. Never paste `api_hash`, session files or tokens.

## Code of conduct

Be kind. No harassment, no spam tooling, no "make it pretend to be human" requests. 🙂
