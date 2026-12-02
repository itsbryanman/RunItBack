import { spawn } from "node:child_process";
const api=spawn(process.execPath,["server/index.mjs"],{stdio:["inherit","pipe","inherit"]});
api.stdout.pipe(process.stdout);
await new Promise((resolve,reject)=>{api.stdout.once("data",resolve);api.once("exit",code=>reject(new Error(`API exited during startup (${code})`)));});
const children=[api,spawn(process.execPath,["server/worker.mjs"],{stdio:"inherit"})];
for(const signal of ["SIGINT","SIGTERM"])process.on(signal,()=>{for(const child of children)child.kill(signal);});
const [code]=await Promise.race(children.map(child=>new Promise(resolve=>child.on("exit",code=>resolve([code])))));for(const child of children)child.kill("SIGTERM");process.exit(code??0);
