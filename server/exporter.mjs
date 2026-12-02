import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { config } from "./config.mjs";
import { decodeRle, simulateAttempt, canonicalStateAt, IMPACT_TICK } from "../shared/engine.js";
import { comparisonSvg } from "../shared/export-svg.js";

function runProcess(command,args){
  return new Promise((resolve,reject)=>{const child=spawn(command,args,{stdio:["ignore","ignore","pipe"]});let error="";child.stderr.on("data",d=>error+=d.toString());child.on("error",reject);child.on("exit",code=>code===0?resolve():reject(new Error(`${command} exited ${code}: ${error.slice(-800)}`)));});
}

export async function exportRun(run){
  const dir=join(config.mediaDir,run.id),tmp=join(config.mediaDir,`.tmp-${run.id}-${process.pid}`);await rm(tmp,{recursive:true,force:true});await mkdir(tmp,{recursive:true});await mkdir(dir,{recursive:true});
  try{
  const simulation=simulateAttempt(run.takeoverTick,decodeRle(run.inputs));
  const finalSvg=comparisonSvg(canonicalStateAt(IMPACT_TICK),simulation.states.at(-1),1200,630,{verdict:run.caught?`CAUGHT · ${(run.scoreTicks/60).toFixed(2)} S LEFT`:run.reason.replaceAll("-"," ").toUpperCase()});
  const posterSvg=join(tmp,"poster.svg"),posterTmp=join(tmp,"poster.png"),videoTmp=join(tmp,"comparison.mp4");await writeFile(posterSvg,finalSvg);
  await runProcess("ffmpeg",["-hide_banner","-loglevel","error","-y","-i",posterSvg,"-frames:v","1",posterTmp]);
  const start=Math.max(0,run.takeoverTick-120),end=IMPACT_TICK+45,totalFrames=Math.ceil((end-start)/2);
  for(let frame=0;frame<totalFrames;frame++){
    const tick=Math.min(IMPACT_TICK,start+frame*2),attempt=tick<=run.takeoverTick?canonicalStateAt(tick):simulation.states[Math.min(simulation.states.length-1,tick-run.takeoverTick)];
    const label=tick<run.takeoverTick?"BEFORE TAKEOVER":tick===run.takeoverTick?"TAKEOVER":tick>=IMPACT_TICK?(run.caught?`CAUGHT · ${(run.scoreTicks/60).toFixed(2)} S LEFT`:run.reason.replaceAll("-"," ").toUpperCase()):"RUN IT BACK";
    await writeFile(join(tmp,`frame-${String(frame).padStart(4,"0")}.svg`),comparisonSvg(canonicalStateAt(tick),attempt,1280,720,{verdict:label}));
  }
  await runProcess("ffmpeg",["-hide_banner","-loglevel","error","-y","-framerate","30","-i",join(tmp,"frame-%04d.svg"),"-an","-c:v","libx264","-pix_fmt","yuv420p","-movflags","+faststart","-preset","veryfast",videoTmp]);
  await rename(posterTmp,join(dir,"poster.png"));await rename(videoTmp,join(dir,"comparison.mp4"));
  }finally{await rm(tmp,{recursive:true,force:true});}
  return {poster:join(dir,"poster.png"),video:join(dir,"comparison.mp4")};
}
