import { test } from "node:test";
import assert from "node:assert/strict";
import { isBotQuestion } from "../lib/detect.mjs";

const hits = [
  "ты бот?", "Ты бот", "ты что, бот?", "ты случайно не бот?", "ты ии?", "ты ИИ или человек?", "вы бот?", "ты реально нейросеть?",
  "ты chatgpt?", "это бот?", "это бот отвечает?", "это правда ты?", "ты живой человек?", "ты человек?", "бот?", "ты робот 🤖",
  "ты агент?", "ты бот, признайся", "are you a bot?", "Are you an AI", "r u a bot?", "are you real?", "are you human?",
  "you a bot?", "is this a bot?", "is it really you?", "bot?", "ты бот или что",
];
const misses = [
  "ботинки купил", "ты в боте видел?", "ты Вании писал?", "Это агент по недвижимости звонил", "ты пользуешься claude?",
  "ты в Ai-школе учишься", "вы и ии", "Are you real estate agent?", "thanks for u", "привет как дела", "ты бот-фреймворк ставил?",
  "это ботаника, не моё", "робототехника сложная", "я бот сделал вчера", "is this a good idea?", "are you there?",
  "ты человек слова", "вы агентство?",
];
for (const t of hits) test(`hit: ${t}`, () => assert.equal(isBotQuestion(t), true));
for (const t of misses) test(`miss: ${t}`, () => assert.equal(isBotQuestion(t), false));
