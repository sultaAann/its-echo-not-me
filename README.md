# tg-chat-agent

Per-chat Telegram autoresponder for Claude Code. It writes in your manner, keeps the conversation going and calls you when it should not answer itself.

## Quick start
Requires Node.js 22.13+, [Claude Code](https://claude.com/claude-code), a Telegram account. Optional: `jq` (stop at the Claude usage limit).

```bash
git clone <this repo> tg-chat-agent && cd tg-chat-agent
npm run setup      # API keys, QR login, your accounts, registers the MCP server for this folder
npm start          # opens Claude Code here
```
In Claude Code:
```
/chat-add @friend          add a chat, read its history, build style.md
/chat-set @friend max_messages=10
/chat-start                start answering
/chat-explore active       top 10 active chats this week + their last 100 messages
/chat-explore largest      top 10 largest groups/channels + their last messages
```
Keys go only into Claude Code's local config (`~/.claude.json`), never into this repo.

## How it works
- **Deterministic engine** (`bin/tg.mjs`): polling, random delays, typing indicator, message limit, quiet hours, media/sticker handling, escalations, state. No AI tokens while the chat is quiet.
- **Claude** only writes reply text and builds a per-chat `style.md` from real history.
- **Per-chat config**: `chats/<username>/chat.yaml` (all keys documented in `chats/_example/chat.yaml`), `style.md`, `facts.md`; `style_from` reuses another chat's history as a style reference.
- **Autonomy** per chat: `careful` (default) calls you on any specific question about you; `auto` answers from memory (`config/memory.md` shared + `chats/<u>/facts.md`) and calls you only when memory has no answer. When you answer a question yourself, the bot asks "[бот] запомнить?" and saves it after your «да».
- **Log**: every message the bot sends or processes is stored in SQLite (`state/bot.db`, built-in `node:sqlite`, no native deps): text, chat, Telegram id, type (reply, initiative, escalation, memory, incoming, owner), trigger messages, delay, autonomy. `node bin/tg.mjs db stats`.
- The engine talks to Telegram through the running MCP server (mcp-telegram IPC client mode): one Telegram connection.

## CLI
`node bin/tg.mjs status | list | db stats | db sql "…" | explore active|largest | add @u | set @u key=value | pause @u | resume @u | export @u [--limit N] [--from @other] | context @u | send @u -- "text" | escalate @u -- "text" | watch`

## Safety
- The bot never claims to be human; a sincere "are you a bot?" is escalated to you.
- Only chats in `chats/` with `mode: reply` and your escalation chat can be written to; `style_from` chats are read-only.
- `.claude/hooks/telegram-guard.sh` lets Claude only read configured chats; sending goes through the engine's limits.
- Private data (`chats/`, `config/owner.yaml`, `config/memory.md`, `state/`, `explore/`) is gitignored.
