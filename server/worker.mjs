import { statements,rowToRun } from "./db.mjs";
import { exportRun } from "./exporter.mjs";

// One worker owns the queue, so any job still marked running at startup was interrupted.
const recovered=statements.recoverAllJobs.run().changes;
console.log(JSON.stringify({level:"info",event:"worker_ready",recoveredJobs:recovered}));
let stopping=false;process.on("SIGTERM",()=>stopping=true);process.on("SIGINT",()=>stopping=true);
let lastStaleCheck=0;
while(!stopping){
  if(Date.now()-lastStaleCheck>60000){statements.recoverJobs.run();lastStaleCheck=Date.now();}
  const job=statements.claimJob.get();
  if(!job){await new Promise(r=>setTimeout(r,1000));continue;}
  if(statements.lockJob.run(job.run_id).changes!==1)continue;
  try{const run=rowToRun(statements.getRun.get(job.run_id));await exportRun(run);statements.completeJob.run(run.id);statements.setMedia.run("ready",null,run.id);console.log(JSON.stringify({level:"info",event:"media_ready",runId:run.id}));}
  catch(error){
    const message=String(error.message).slice(0,500);statements.failJob.run(message,job.run_id);
    const final=statements.getJob.get(job.run_id)?.status==="failed";
    statements.setMedia.run(final?"failed":"pending",message,job.run_id);
    console.error(JSON.stringify({level:"error",event:final?"media_failed":"media_retry",runId:job.run_id,message}));
  }
}
