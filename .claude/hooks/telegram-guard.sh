#!/bin/bash
# Delegates to lib/guard.mjs (allowlist from chats/*/chat.yaml). Fails closed.
exec node "$(cd "$(dirname "$0")/../.." && pwd)/lib/guard.mjs" || exit 2
