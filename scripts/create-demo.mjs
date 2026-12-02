import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
process.env.MEDIA_DIR=process.env.MEDIA_DIR||resolve("runtime/media");
const [{exportRun},{decodeRle,simulateAttempt}]=await Promise.all([import("../server/exporter.mjs"),import("../shared/engine.js")]);
const fixtures=JSON.parse(await readFile(new URL("../fixtures/traces.json",import.meta.url),"utf8")),f=fixtures.lateCatch,inputs=decodeRle(f.runs),result=simulateAttempt(f.takeoverTick,inputs);
const run={id:"fixture-late-catch",parentId:"original",takeoverTick:f.takeoverTick,inputs:f.runs,caught:result.outcome.caught,reason:result.outcome.reason,scoreTicks:result.scoreTicks};
const files=await exportRun(run);console.log(JSON.stringify({origin:fixtures.origin,scoreTicks:result.scoreTicks,seconds:(result.scoreTicks/60).toFixed(2),...files},null,2));
