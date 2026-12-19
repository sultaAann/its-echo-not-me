#!/usr/bin/env node
// Copies the working tree (tracked and new files, uncommitted edits included) into a separate install
// for live testing, so real chats, configs and the Telegram session never live in the dev checkout.
// Private data in the install (config/owner.yaml, config/memory.md, chats/<u>/, state/, explore/) is gitignored
// here, so it is never copied over or deleted.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(process.argv[2] ?? join(ROOT, "build", "its-echo-not-me"));
const MANIFEST = join(OUT, ".build-files");
if (ROOT === OUT || ROOT.startsWith(OUT + "/") || (OUT.startsWith(ROOT + "/") && !OUT.startsWith(join(ROOT, "build") + "/"))) {
  console.error(`refusing to build into ${OUT}: use a path under build/ or outside the repo`);
  process.exit(1);
}

const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" })
  .split("\0").filter((f) => f && existsSync(join(ROOT, f)));
const read = (f) => (existsSync(f) ? readFileSync(f, "utf8") : "");
const lockBefore = read(join(OUT, "package-lock.json"));
const previous = read(MANIFEST).split("\n").filter(Boolean);

mkdirSync(OUT, { recursive: true });
for (const f of files) {
  mkdirSync(dirname(join(OUT, f)), { recursive: true });
  cpSync(join(ROOT, f), join(OUT, f));
}
const current = new Set(files);
const removed = previous.filter((f) => !current.has(f));
for (const f of removed) rmSync(join(OUT, f), { force: true });
writeFileSync(MANIFEST, files.join("\n") + "\n");

const lockChanged = lockBefore !== read(join(OUT, "package-lock.json"));
if (lockChanged || !existsSync(join(OUT, "node_modules"))) {
  console.log("installing dependencies…");
  const r = spawnSync("npm", ["ci", "--no-audit", "--no-fund"], { cwd: OUT, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const configured = existsSync(join(OUT, "config", "owner.yaml"));
console.log(`✓ ${files.length} files → ${OUT}${removed.length ? ` (${removed.length} removed)` : ""}
  cd ${OUT}
  ${configured ? "claude                    then /chat-start (stop the old monitor first: /chat-stop)" : "npm run setup             first time: login and config/owner.yaml\n  claude"}`);
