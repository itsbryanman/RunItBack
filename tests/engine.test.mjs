import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { decodeRle,encodeRle,simulateAttempt,canonicalStateAt,IMPACT_TICK,step,INPUT } from "../shared/engine.js";
const fixtures=JSON.parse(await readFile(new URL("../fixtures/traces.json",import.meta.url),"utf8"));

test("canonical run always misses right",()=>{const result=simulateAttempt(fixtures.canonicalMiss.takeoverTick,decodeRle(fixtures.canonicalMiss.runs));assert.equal(result.outcome.caught,false);assert.equal(result.outcome.reason,"too-far-right");});
test("early and late fixture catches are deterministic",()=>{for(const name of ["earlyCatch","lateCatch"]){const fixture=fixtures[name],values=decodeRle(fixture.runs),a=simulateAttempt(fixture.takeoverTick,values),b=simulateAttempt(fixture.takeoverTick,values);assert.equal(a.outcome.caught,true,name);assert.deepEqual(a.outcome,b.outcome);assert.equal(a.scoreTicks,b.scoreTicks);assert.deepEqual(encodeRle(values),fixture.runs);}});
test("late fixture scores by first effective intervention",()=>{const f=fixtures.lateCatch,r=simulateAttempt(f.takeoverTick,decodeRle(f.runs));assert.equal(r.firstEffectiveTick,323);assert.equal(r.scoreTicks,37);});
test("neutral waiting does not create an effective intervention",()=>{const r=simulateAttempt(200,Array(160).fill(0));assert.equal(r.firstEffectiveTick,null);assert.equal(r.outcome.caught,false);});
test("hopeless late takeover remains playable but misses",()=>{const f=fixtures.hopelessLate,r=simulateAttempt(f.takeoverTick,decodeRle(f.runs));assert.equal(r.outcome.caught,false);});
test("render cadence cannot alter fixed-tick result",()=>{const f=fixtures.lateCatch,inputs=decodeRle(f.runs),reference=simulateAttempt(f.takeoverTick,inputs);let state=canonicalStateAt(f.takeoverTick),index=0;for(const batch of [3,1,7,2,9,15]){for(let n=0;n<batch&&state.tick<IMPACT_TICK;n++){state=step(state,inputs[index++]??INPUT.NEUTRAL);}}while(state.tick<IMPACT_TICK)state=step(state,inputs[index++]??0);assert.deepEqual(state.outcome,reference.outcome);});
test("invalid and oversized logs are rejected before simulation",()=>{assert.throws(()=>decodeRle([[9,1]]),/Invalid/);assert.throws(()=>decodeRle([[0,500]],10),/Invalid|long/);assert.throws(()=>simulateAttempt(IMPACT_TICK,[]),/Invalid/);});
