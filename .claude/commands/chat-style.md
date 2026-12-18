---
description: Export real messages and (re)build a chat's style.md
argument-hint: @username [N] [from @other]
---
Arguments: $ARGUMENTS
1. `node bin/tg.mjs export <@username> --limit <N or the chat's samples>` and, for each "from @other", `node bin/tg.mjs export <@username> --from <@other> --limit <N>` (adds it to style_from).
2. Read every file in `chats/<username>/samples/`.
3. Rewrite `chats/<username>/style.md` by the rules in CLAUDE.md "Building style". Keep the user's own edits marked "manual:".
4. Report: how many messages were read and 3-5 key traits.
