---
description: Overview of the account: most active chats this week or the largest groups, with their last messages
argument-hint: active|largest [top=10] [messages=100] [days=7]
---
Arguments: $ARGUMENTS
Run `node bin/tg.mjs explore <active|largest> --top <N> --messages <M> --days <D>` (defaults 10 / 100 / 7; "largest" ranks groups and channels by members).
Show the summary as a table (rank, name, type, count, exported). Read the exported files only if the user asks for analysis, and do not quote private messages beyond what they ask for. Suggest /chat-add for chats worth configuring.
