import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { config } from "./config.mjs";

mkdirSync(config.dataDir, { recursive: true });
export const dbPath = join(config.dataDir, "run-it-back.sqlite");
export const db = new DatabaseSync(dbPath);
db.exec("PRAGMA busy_timeout=5000;");
db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;");
db.exec(`
  CREATE TABLE IF NOT EXISTS migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS runs(
    id TEXT PRIMARY KEY,
    content_hash TEXT NOT NULL UNIQUE,
    parent_id TEXT NOT NULL,
    challenge_version TEXT NOT NULL,
    simulation_version TEXT NOT NULL,
    takeover_tick INTEGER NOT NULL,
    inputs_json TEXT NOT NULL,
    caught INTEGER NOT NULL,
    reason TEXT NOT NULL,
    first_effective_tick INTEGER,
    score_ticks INTEGER,
    terminal_tick INTEGER NOT NULL,
    terminal_x INTEGER NOT NULL,
    terminal_vx INTEGER NOT NULL,
    media_status TEXT NOT NULL DEFAULT 'pending',
    media_error TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS runs_thread_idx ON runs(created_at, id);
  CREATE INDEX IF NOT EXISTS runs_rank_idx ON runs(challenge_version, caught, first_effective_tick DESC, created_at, id);
  CREATE TABLE IF NOT EXISTS media_jobs(
    run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'queued',
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT NOT NULL,
    locked_at TEXT,
    last_error TEXT
  );
  INSERT OR IGNORE INTO migrations(version, applied_at) VALUES(1, datetime('now'));
`);

export function rowToRun(row) {
  if (!row) return null;
  return {
    id: row.id, parentId: row.parent_id, challengeVersion: row.challenge_version, simulationVersion: row.simulation_version,
    takeoverTick: row.takeover_tick, inputs: JSON.parse(row.inputs_json), caught: Boolean(row.caught), reason: row.reason,
    firstEffectiveTick: row.first_effective_tick, scoreTicks: row.score_ticks, terminalTick: row.terminal_tick,
    terminal: { x: row.terminal_x, vx: row.terminal_vx }, mediaStatus: row.media_status, createdAt: row.created_at
  };
}

export const statements = Object.freeze({
  getRun: db.prepare("SELECT * FROM runs WHERE id=?"),
  thread: db.prepare("SELECT * FROM runs ORDER BY created_at ASC, id ASC LIMIT ?"),
  board: db.prepare("SELECT * FROM runs WHERE caught=1 ORDER BY first_effective_tick DESC, created_at ASC, id ASC LIMIT ? OFFSET ?"),
  insertRun: db.prepare(`INSERT OR IGNORE INTO runs(id,content_hash,parent_id,challenge_version,simulation_version,takeover_tick,inputs_json,caught,reason,first_effective_tick,score_ticks,terminal_tick,terminal_x,terminal_vx,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`),
  getByHash: db.prepare("SELECT * FROM runs WHERE content_hash=?"),
  insertJob: db.prepare("INSERT OR IGNORE INTO media_jobs(run_id,status,next_attempt_at) VALUES(?,'queued',datetime('now'))"),
  claimJob: db.prepare("SELECT * FROM media_jobs WHERE status IN ('queued','retry') AND next_attempt_at<=datetime('now') AND attempts<3 ORDER BY next_attempt_at LIMIT 1"),
  lockJob: db.prepare("UPDATE media_jobs SET status='running',locked_at=datetime('now'),attempts=attempts+1 WHERE run_id=? AND status IN ('queued','retry')"),
  completeJob: db.prepare("UPDATE media_jobs SET status='done',locked_at=NULL,last_error=NULL WHERE run_id=?"),
  failJob: db.prepare("UPDATE media_jobs SET status=CASE WHEN attempts>=3 THEN 'failed' ELSE 'retry' END,locked_at=NULL,last_error=?,next_attempt_at=datetime('now','+1 minute') WHERE run_id=?"),
  setMedia: db.prepare("UPDATE runs SET media_status=?,media_error=? WHERE id=?"),
  getJob: db.prepare("SELECT * FROM media_jobs WHERE run_id=?"),
  recoverAllJobs: db.prepare("UPDATE media_jobs SET status='retry',locked_at=NULL,next_attempt_at=datetime('now') WHERE status='running'"),
  recoverJobs: db.prepare("UPDATE media_jobs SET status='retry',locked_at=NULL,next_attempt_at=datetime('now') WHERE status='running' AND locked_at<datetime('now','-10 minutes')")
});

export function transaction(fn) { db.exec("BEGIN IMMEDIATE"); try { const result = fn(); db.exec("COMMIT"); return result; } catch (error) { db.exec("ROLLBACK"); throw error; } }
