#!/bin/bash
# Saves plan usage from the statusLine JSON so the /loop can stop at 70%.
dir="$(cd "$(dirname "$0")/.." && pwd)"
input="$(cat)"
rl="$(jq -c '.rate_limits // empty' <<<"$input" 2>/dev/null)"
if [ -n "$rl" ]; then
  jq -n --argjson rl "$rl" --arg ts "$(date +%s)" '{updated_at: ($ts|tonumber), rate_limits: $rl}' > "$dir/state/usage.json.tmp" && mv "$dir/state/usage.json.tmp" "$dir/state/usage.json"
fi
five="$(jq -r '.rate_limits.five_hour.used_percentage // "?"' <<<"$input" 2>/dev/null)"
week="$(jq -r '.rate_limits.seven_day.used_percentage // "?"' <<<"$input" 2>/dev/null)"
printf '5h: %s%% · 7d: %s%%' "${five%.*}" "${week%.*}"
