import { backup } from "node:sqlite";
import { mkdir } from "node:fs/promises";
import { resolve,dirname } from "node:path";
import { db,dbPath } from "../server/db.mjs";
const destination=resolve(process.argv[2]||`runtime/backups/run-it-back-${new Date().toISOString().replaceAll(":","-")}.sqlite`);await mkdir(dirname(destination),{recursive:true});await backup(db,destination);console.log(`Backed up ${dbPath} to ${destination}`);
