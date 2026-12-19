import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, cpSync, mkdirSync, symlinkSync, writeFileSync, rmSync, chmodSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const run = (cwd, ...args) => spawnSync(process.execPath, args, { cwd, encoding: "utf8", env: { PATH: join(cwd, "fakebin") + ":" + process.env.PATH, HOME: cwd } });

test("demo runs offline and shows reply, call, memory and disclosure", () => {
  const r = run(REPO, "scripts/demo.mjs", "--fast");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /NEW @alex_demo/);
  assert.match(r.stdout, /echo → @alex_demo +привет, нормально/);
  assert.match(r.stdout, /запомнить #1/);
  assert.match(r.stdout, /saved to config\/memory\.md: .*ездил за город/);
  assert.match(r.stdout, /its-echo-not-me/);
});

test("doctor reports config problems and passes on a valid install", () => {
  const dir = mkdtempSync(join(tmpdir(), "echo-doctor-"));
  try {
    for (const p of ["bin", "lib", "scripts", "test", join("chats", "_example")]) cpSync(join(REPO, p), join(dir, p), { recursive: true });
    symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"));
    mkdirSync(join(dir, "fakebin"));
    writeFileSync(join(dir, "fakebin", "claude"), "#!/bin/sh\necho '9.9.9 (Claude Code)'\n");
    chmodSync(join(dir, "fakebin", "claude"), 0o755);
    let r = run(dir, "scripts/doctor.mjs", "--offline");
    assert.equal(r.status, 1);
    assert.match(r.stdout, /✓ claude code 9\.9\.9/);
    assert.match(r.stdout, /✗ config\/owner\.yaml: missing/);
    mkdirSync(join(dir, "config"));
    writeFileSync(join(dir, "config", "owner.yaml"), "self_username: owner_acc\nescalation_chat: owner_acc\n");
    r = run(dir, "scripts/doctor.mjs", "--offline");
    assert.equal(r.status, 1);
    assert.match(r.stdout, /must be a different account/);
    writeFileSync(join(dir, "config", "owner.yaml"), "self_username: owner_acc\n");
    assert.match(run(dir, "scripts/doctor.mjs", "--offline").stdout, /self_username and escalation_chat are required/);
    writeFileSync(join(dir, "config", "owner.yaml"), "self_username: owner_acc\nescalation_chat: owner_call\nserver: test/fake-telegram.mjs\n");
    mkdirSync(join(dir, "state"));
    writeFileSync(join(dir, "state", "usage.json"), "{broken");
    r = run(dir, "scripts/doctor.mjs");
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /! claude usage: state\/usage\.json is unreadable/);
    assert.match(r.stdout, /✓ config\/owner\.yaml/);
    assert.match(r.stdout, /✓ telegram: Connected as/);
    assert.match(r.stdout, /! chats: none yet/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
