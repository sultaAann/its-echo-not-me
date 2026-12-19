// "Are you a bot?" detection. Precision over recall: a false hit sends the disclosure and pauses the chat,
// a miss still reaches Claude, whose rules say to run `disclose`.
const BOT_RU = "(?:бот|робот|ии|ai|нейросет[ьи]|нейронка|автоответчик|chat ?gpt|gpt|claude|агент|ai-?агент|программа)";
const FILL_RU = "(?:(?:что|случайно|вообще|реально|правда|не|точно|сейчас|тут|там|часом|ли|чтоли|что-?ли|типа|какой-?то|просто|настоящий|живой)[\\s,]+){0,3}";
const END = "(?=\\s*(?:$|\\?|[!.,)]|или(?!\\p{L})|or\\b|\\p{Extended_Pictographic}))";
const RULES = [
  new RegExp(`(?:^|[^\\p{L}])(?:ты|вы)[\\s,]+${FILL_RU}${BOT_RU}(?![\\p{L}-])${END}`, "iu"),
  new RegExp(`(?:^|[^\\p{L}])(?:ты|вы)[\\s,]+${FILL_RU}(?:живой\\s+)?человек(?!\\p{L})${END}`, "iu"),
  new RegExp(`(?:^|[^\\p{L}])это\\s+${FILL_RU}${BOT_RU}(?![\\p{L}-])[^?]{0,20}\\?`, "iu"),
  new RegExp(`(?:^|[^\\p{L}])это\\s+(?:точно|правда|реально|вообще|действительно)\\s+(?:ты|вы)(?!\\p{L})[^?]{0,10}\\?`, "iu"),
  new RegExp(`^\\s*${BOT_RU}\\s*\\?+\\s*$`, "iu"),
  /\b(?:are|r)\s+(?:you|u)\s+(?:(?:a|an|really|actually|even|just|like|some|real)\s+){0,3}(?:bot|ai|robot|agent|gpt|chatgpt|claude|human|person)\b(?=\s*(?:$|\?|[!.,)]|or\b|\p{Extended_Pictographic}))/iu,
  /\b(?:are|r)\s+(?:you|u)\s+(?:even\s+)?real\b(?=\s*(?:$|\?|[!.,)]|or\b))/iu,
  /^\s*(?:you|u)\s+(?:a\s+|an\s+)?(?:bot|ai|robot|human)\s*\?/iu,
  /\bis\s+(?:this|it)\s+(?:a\s+|an\s+|really\s+)?(?:bot|ai|robot|agent|you)\b(?=\s*(?:$|\?|[!.,)]|or\b))/iu,
  /^\s*(?:bot|ai|robot)\s*\?+\s*$/iu,
];

export function isBotQuestion(text) {
  const t = String(text ?? "").replace(/ё/gi, "е");
  return RULES.some((r) => r.test(t));
}
