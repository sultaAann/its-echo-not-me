---
description: Add a chat, export samples and build its style
argument-hint: @username [reply|read] [samples]
---
Arguments: $ARGUMENTS
1. `node bin/tg.mjs add <@username>` (always read-only first).
2. If a samples count was given: `node bin/tg.mjs set <@username> samples=<N>`.
3. Run /chat-style for it (export + style.md).
4. If the user asked for reply mode (the default) and style.md is built: `node bin/tg.mjs set <@username> mode=reply`.
5. Show the resulting chat.yaml and ask what to change (limit, delays, notes, facts). Do not start the monitor.
