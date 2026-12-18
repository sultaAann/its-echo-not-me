// Account overview: most active chats in the last N days and the largest groups/channels.
// Read-only; results go to explore/<timestamp>/ (gitignored).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ensureDir, loadOwner } from "./config.mjs";

const slug = (s) => s.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40) || "chat";

function dump(dir, rank, d, msgs, self) {
  const f = join(dir, `${String(rank).padStart(2, "0")}-${slug(d.name)}.txt`);
  const lines = msgs.map((m) => `[${m.date.slice(0, 16).replace("T", " ")}] ${m.username === self ? "me" : m.username ? "@" + m.username : m.name}: ${m.text.replace(/\n/g, " / ")}`);
  writeFileSync(f, `# ${d.name} (${d.type}, id ${d.id}${d.username ? ", @" + d.username : ""})\n${lines.join("\n")}\n`);
  return f.replace(ROOT + "/", "");
}

export async function explore(tg, what, opt = {}) {
  const top = Number(opt.top ?? 10);
  const messages = Number(opt.messages ?? 100);
  const days = Number(opt.days ?? 7);
  const scan = Number(opt.scan ?? 100);
  const cap = Number(opt.cap ?? 1000);
  const types = String(opt.types ?? (what === "largest" ? "group,channel" : "private,group")).split(",");
  let self = "";
  try { self = loadOwner().self_username; } catch {}

  const dialogs = (await tg.listDialogs(scan)).filter((d) => types.includes(d.type) && (opt.bots || !d.bot));
  const ranked = [];
  if (what === "active") {
    const since = Math.floor(Date.now() / 1000) - days * 86400;
    for (const d of dialogs) {
      const msgs = await tg.readRawAll(d.id, cap, { minDate: since });
      if (msgs.length) ranked.push({ ...d, score: msgs.length, mine: msgs.filter((m) => m.username === self).length });
    }
  } else if (what === "largest") {
    for (const d of dialogs) {
      const info = await tg.chatInfo(d.id);
      ranked.push({ ...d, ...info, score: info.members });
    }
  } else throw new Error("explore active|largest");

  ranked.sort((a, b) => b.score - a.score);
  const dir = join(ROOT, "explore", `${new Date().toISOString().replace(/[:.]/g, "-")}-${what}`);
  ensureDir(dir);
  const result = [];
  for (const [i, d] of ranked.slice(0, top).entries()) {
    const msgs = messages > 0 ? await tg.readRawAll(d.id, messages) : [];
    result.push({ rank: i + 1, name: d.name, type: d.type, id: d.id, [what === "active" ? `messages_${days}d` : "members"]: d.score,
      ...(d.mine != null ? { mine: d.mine } : {}), exported: msgs.length, file: messages > 0 ? dump(dir, i + 1, d, msgs, self) : null });
  }
  writeFileSync(join(dir, "summary.json"), JSON.stringify({ what, days, scanned: dialogs.length, top: result }, null, 2) + "\n");
  return { what, scanned: dialogs.length, dir: dir.replace(ROOT + "/", ""), top: result };
}
