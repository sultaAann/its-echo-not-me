# Changelog

## 0.1.0 (2026-12-19)

First public release.

- Engine `bin/tg.mjs`: polling, human delays and typing, message limit, quiet hours, media and sticker escalation, state and SQLite log; Claude only writes the text.
- Per-chat `chat.yaml`, `style.md` built from real messages, per-chat and shared memory saved only after the owner's «да».
- Autonomy modes `careful` / `auto`, personas `normal` / `curious` (`/chat-curious`).
- Honest disclosure on "are you a bot?" with a repo link, then the owner is called and the chat paused.
- `test_mode` for trying it with two accounts, `npm run build` for a separate test install.
- `npm run demo`: offline walkthrough on a fake Telegram server.
- `npm run doctor`: environment and config check, also run at the end of setup.
