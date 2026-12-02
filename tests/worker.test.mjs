import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";

const cwd = new URL("..", import.meta.url);
const fixture = { parentId: "original", takeoverTick: 323, simulationVersion: "catch-v1", challengeVersion: "tower-01", inputs: [[-1, 30], [1, 5], [0, 2]] };
let dir, api, origin, env;

function spawnNode(script, extraEnv = {}) {
  return spawn(process.execPath, [script], { cwd, env: { ...env, ...extraEnv }, stdio: ["ignore", "pipe", "pipe"] });
}
async function stopChild(child) { if (child && child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); } }
async function waitFor(check, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) { const value = await check(); if (value) return value; await new Promise((r) => setTimeout(r, 250)); }
  throw new Error("Timed out waiting for condition");
}
const media = async (id) => (await fetch(`${origin}api/replays/${id}/media`)).json();
const submit = async (body) => (await (await fetch(`${origin}api/attempts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json()).run;
const sql = (query, ...params) => { const db = new DatabaseSync(join(dir, "data", "run-it-back.sqlite")); try { return db.prepare(query).all(...params); } finally { db.close(); } };

test.before(async () => {
  dir = await mkdtemp(join(tmpdir(), "run-it-back-worker-"));
  const port = 21000 + Math.floor(Math.random() * 2000);
  origin = `http://127.0.0.1:${port}/RunItBack/`;
  env = { ...process.env, PORT: String(port), DATA_DIR: join(dir, "data"), MEDIA_DIR: join(dir, "media"), PUBLIC_ORIGIN: `http://127.0.0.1:${port}` };
  api = spawnNode("server/index.mjs");
  await once(api.stdout, "data");
});
test.after(async () => { await stopChild(api); await rm(dir, { recursive: true, force: true }); });

test("published run is pending until the worker publishes its clip and poster", async () => {
  const run = await submit(fixture);
  assert.equal((await media(run.id)).status, "pending");
  assert.equal((await media(run.id)).clipUrl, null);
  const worker = spawnNode("server/worker.mjs");
  try {
    const ready = await waitFor(async () => { const m = await media(run.id); return m.status === "ready" && m; });
    const host = origin.replace(/\/RunItBack\/$/, "");
    const clip = await fetch(host + ready.clipUrl), poster = await fetch(host + ready.posterUrl);
    assert.equal(clip.status, 200); assert.equal(clip.headers.get("content-type"), "video/mp4");
    assert.equal(poster.status, 200); assert.equal(poster.headers.get("content-type"), "image/png");
    const html = await (await fetch(`${origin}r/${run.id}`)).text();
    assert.match(html, new RegExp(`media/${run.id}/poster.png`));
  } finally { await stopChild(worker); }
});

test("a failed export is retried, keeps the reply playable, and never leaves temp files", async () => {
  const run = await submit({ ...fixture, inputs: [[-1, 29], [1, 6], [0, 2]] });
  const worker = spawnNode("server/worker.mjs", { PATH: "/nonexistent" });
  try {
    await waitFor(() => sql("SELECT status FROM media_jobs WHERE run_id=?", run.id)[0]?.status === "retry");
  } finally { await stopChild(worker); }
  const info = await media(run.id);
  assert.equal(info.status, "pending");
  assert.equal(info.clipUrl, null);
  assert.equal((await fetch(`${origin}api/replays/${run.id}`)).status, 200);
  const job = sql("SELECT attempts,last_error FROM media_jobs WHERE run_id=?", run.id)[0];
  assert.equal(job.attempts, 1); assert.match(job.last_error, /ffmpeg|ENOENT/);
  const leftovers = execFileSync("find", [join(dir, "media"), "-name", ".tmp-*"], { encoding: "utf8" }).trim();
  assert.equal(leftovers, "");
  // Final failure after the retry cap is surfaced as failed, not pending forever.
  sql("UPDATE media_jobs SET attempts=2,next_attempt_at=datetime('now') WHERE run_id=?", run.id);
  const second = spawnNode("server/worker.mjs", { PATH: "/nonexistent" });
  try { await waitFor(async () => (await media(run.id)).status === "failed"); } finally { await stopChild(second); }
  assert.equal(sql("SELECT status FROM media_jobs WHERE run_id=?", run.id)[0].status, "failed");
});

test("a job interrupted mid-export is recovered when the worker restarts", async () => {
  const run = await submit({ ...fixture, inputs: [[-1, 31], [1, 4], [0, 2]] });
  sql("UPDATE media_jobs SET status='running',locked_at=datetime('now'),attempts=1 WHERE run_id=?", run.id);
  const worker = spawnNode("server/worker.mjs");
  try { await waitFor(async () => (await media(run.id)).status === "ready"); } finally { await stopChild(worker); }
  assert.equal(sql("SELECT status FROM media_jobs WHERE run_id=?", run.id)[0].status, "done");
});

test("online backup restores into a fresh data directory", async () => {
  const run = await submit({ ...fixture, inputs: [[-1, 28], [1, 7], [0, 2]] });
  const backupFile = join(dir, "backup", "copy.sqlite");
  execFileSync(process.execPath, ["scripts/backup.mjs", backupFile], { cwd, env });
  const restoredData = join(dir, "restored");
  execFileSync("mkdir", ["-p", restoredData]);
  execFileSync("cp", [backupFile, join(restoredData, "run-it-back.sqlite")]);
  const port = Number(new URL(origin).port) + 1;
  const restored = spawn(process.execPath, ["server/index.mjs"], { cwd, env: { ...env, PORT: String(port), DATA_DIR: restoredData }, stdio: ["ignore", "pipe", "pipe"] });
  try {
    await once(restored.stdout, "data");
    const response = await fetch(`http://127.0.0.1:${port}/RunItBack/api/replays/${run.id}`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).id, run.id);
  } finally { await stopChild(restored); }
});
