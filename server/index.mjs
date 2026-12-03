import { isIP } from "node:net";
import { createServer } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.mjs";
import { db, statements, rowToRun, transaction } from "./db.mjs";
import { SIM_VERSION, CHALLENGE_VERSION, IMPACT_TICK, decodeRle, simulateAttempt } from "../shared/engine.js";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const publicDir = join(root, "public");
const indexTemplate = await readFile(join(publicDir, "index.html"), "utf8");
const rateBuckets = new Map();
const mime = { ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8", ".json":"application/json; charset=utf-8", ".png":"image/png", ".mp4":"video/mp4", ".svg":"image/svg+xml" };

function json(res, status, value, headers={}) { res.writeHead(status, { "content-type": mime[".json"], "cache-control":"no-store", ...headers }); res.end(JSON.stringify(value)); }
function cleanPath(path) { return path.replace(/\/+$/, "") || "/"; }
function localPath(url) { const pathname = new URL(url, "http://local").pathname; return pathname.startsWith(config.basePath) ? `/${pathname.slice(config.basePath.length)}` : null; }
function absolute(path) { return `${config.publicOrigin}${config.basePath}${path.replace(/^\//,"")}`; }

const proxyAddress = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd][0-9a-f]{2}:)/i;
function unmap(address) { return String(address||"").replace(/^::ffff:/i,""); }

// Trust X-Forwarded-For only on connections from a local or private proxy, and only the hop it appended.
function clientAddress(req) {
  const peer = unmap(req.socket.remoteAddress);
  if (config.trustProxy && proxyAddress.test(peer)) { const hop=unmap(String(req.headers["x-forwarded-for"]||"").split(",").at(-1).trim()); if (isIP(hop)) return hop; }
  return peer || "local";
}

function ipv6Groups(address) {
  const [head,tail=""] = address.split("::"), left=head?head.split(":"):[], right=tail?tail.split(":"):[];
  return [...left,...Array(Math.max(0,8-left.length-right.length)).fill("0"),...right].map(g=>parseInt(g||"0",16).toString(16));
}

// One IPv6 holder controls at least a /64, and often a /48: limit both.
function rateKeys(address) {
  if (isIP(address)!==6) return [address];
  const groups=ipv6Groups(address);
  return [`${groups.slice(0,4).join(":")}::/64`, `${groups.slice(0,3).join(":")}::/48`];
}

// New stored submissions per minute: per client, per IPv6 /48, and for the whole service.
// The body is read first under a deadline; reserve, validate, insert and refund then run in one
// synchronous block, so no slot is held across an await and concurrent requests cannot race.
// Buckets exist only for reserved slots, so the global ceiling bounds the table and media queue.
let bucketMinute = 0, globalCount = 0;
function rollMinute() {
  const minute = Math.floor(Date.now()/60000);
  if (minute !== bucketMinute) { rateBuckets.clear(); bucketMinute = minute; globalCount = 0; }
  return minute;
}
function rateLimited(req) {
  rollMinute();
  const keys = rateKeys(clientAddress(req)).map((value,i)=>createHash("sha256").update(value).digest("hex").slice(0,16)+(i?":48":""));
  const limits = keys.map((key,i)=>i ? config.rateLimitPerMinute*4 : config.rateLimitPerMinute);
  return { keys, full: globalCount >= config.globalRateLimitPerMinute || keys.some((key,i)=>(rateBuckets.get(key)||0) >= limits[i]) };
}
function rateReserve(req) {
  const minute = rollMinute(), { keys, full } = rateLimited(req);
  if (full) return null;
  for (const key of keys) rateBuckets.set(key,(rateBuckets.get(key)||0)+1);
  globalCount++;
  return { keys, minute };
}
function rateRefund(slot) {
  if (rollMinute() !== slot.minute) return;
  for (const key of slot.keys) { const next=(rateBuckets.get(key)||1)-1; next>0 ? rateBuckets.set(key,next) : rateBuckets.delete(key); }
  globalCount = Math.max(0, globalCount-1);
}

async function bodyJson(req) {
  let size=0, chunks=[];
  const deadline=setTimeout(()=>req.destroy(Object.assign(new Error("Upload timed out"),{status:408})),config.bodyTimeoutMs);
  try {
  for await (const chunk of req) { size += chunk.length; if (size>config.maxBodyBytes) throw Object.assign(new Error("Attempt is too large"),{status:413}); chunks.push(chunk); }
  } catch (error) { throw error.status ? error : Object.assign(new Error("Upload interrupted"),{status:400}); } finally { clearTimeout(deadline); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw Object.assign(new Error("Malformed JSON"),{status:400}); }
}

function validateAttempt(payload) {
  if (!payload || typeof payload!=="object") throw Object.assign(new Error("Attempt body required"),{status:400});
  if (payload.simulationVersion!==SIM_VERSION || payload.challengeVersion!==CHALLENGE_VERSION) throw Object.assign(new Error("This replay version is not supported"),{status:409});
  if (!Number.isInteger(payload.takeoverTick) || payload.takeoverTick<0 || payload.takeoverTick>=IMPACT_TICK) throw Object.assign(new Error("Invalid takeover frame"),{status:422});
  let inputs; try { inputs=decodeRle(payload.inputs, IMPACT_TICK-payload.takeoverTick); } catch (error) { throw Object.assign(new Error(error.message),{status:422}); }
  if (!inputs.length) throw Object.assign(new Error("Input log is empty"),{status:422});
  const parentId = typeof payload.parentId==="string" && payload.parentId.length<80 ? payload.parentId : "original";
  if (parentId!=="original" && !statements.getRun.get(parentId)) throw Object.assign(new Error("Parent reply not found"),{status:422});
  return { inputs,parentId };
}

function tooMany(res) { return json(res,429,{error:"Too many replies. Try again in a minute."},{"retry-after":"60"}); }

async function submit(req,res) {
  if (rateLimited(req).full) return tooMany(res);
  const payload=await bodyJson(req);
  // Everything below is synchronous: the slot cannot be raced or held by a stalled request.
  const slot=rateReserve(req);
  if (!slot) return tooMany(res);
  let created=false;
  try {
    const {inputs,parentId}=validateAttempt(payload);
    const normalized={challengeVersion:CHALLENGE_VERSION,simulationVersion:SIM_VERSION,takeoverTick:payload.takeoverTick,inputs};
    const contentHash=createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
    const existing=statements.getByHash.get(contentHash);
    if (existing) { const run=rowToRun(existing); return json(res,201,{run,url:`${config.basePath}r/${run.id}`}); }
    const simulation=simulateAttempt(payload.takeoverTick,inputs), terminal=simulation.states.at(-1), id=createHash("sha256").update(contentHash).digest("base64url").slice(0,14);
    const createdAt=new Date().toISOString();
    const result=transaction(()=>{
      const inserted=statements.insertRun.run(id,contentHash,parentId,CHALLENGE_VERSION,SIM_VERSION,payload.takeoverTick,JSON.stringify(payload.inputs),simulation.outcome.caught?1:0,simulation.outcome.reason,simulation.firstEffectiveTick,simulation.scoreTicks,simulation.terminalTick,terminal.x,terminal.vx,createdAt);
      const stored=statements.getByHash.get(contentHash); statements.insertJob.run(stored.id); return {run:rowToRun(stored),created:inserted.changes===1};
    });
    created=result.created;
    return json(res,201,{run:result.run,url:`${config.basePath}r/${result.run.id}`});
  } finally { if (!created) rateRefund(slot); }
}


function mediaInfo(id) {
  const row=statements.getRun.get(id); if(!row) return null;
  const ready=row.media_status==="ready";
  return { id, status:row.media_status, error:row.media_status==="failed"?"Clip could not be prepared. The reply is still playable.":null,
    posterUrl:ready?`${config.basePath}media/${id}/poster.png`:null, clipUrl:ready?`${config.basePath}media/${id}/comparison.mp4`:null };
}

function renderPage(run=null) {
  const title=run ? `${run.caught?"Caught":"Attempt"} · Run It Back` : "Run It Back — Playable replies";
  const description=run ? (run.caught?`Caught with ${(run.scoreTicks/60).toFixed(2)} seconds left. Reply with a later save.`:`${run.reason.replaceAll("-"," ")}. Take over and change the ending.`) : "Take over a moment, change the outcome, and reply with your run.";
  const canonical=run?absolute(`r/${run.id}`):absolute("p/original");
  const poster=run&&run.mediaStatus==="ready"?absolute(`media/${run.id}/poster.png`):absolute("assets/original-poster.png");
  return indexTemplate.replaceAll("__BASE_PATH__",config.basePath).replace("<title>Run It Back — Playable replies</title>",`<title>${title}</title>`).replace("</head>",`<link rel="canonical" href="${canonical}"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:type" content="website"><meta property="og:url" content="${canonical}"><meta property="og:image" content="${poster}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${poster}"></head>`);
}

// App code and the shared engine are not versioned in their URLs, so browsers must revalidate them;
// otherwise a phone could run a stale engine against a newer server for up to an hour after a deploy.
async function serveFile(res,baseDir,relativePath,cacheControl="no-cache") {
  const base=resolve(baseDir),target=resolve(base,`.${normalize(`/${relativePath}`)}`); if(!target.startsWith(`${base}/`)||!existsSync(target)) return false;
  const info=await stat(target); if(!info.isFile()) return false;
  res.writeHead(200,{"content-type":mime[extname(target)]||"application/octet-stream","content-length":info.size,"cache-control":cacheControl}); createReadStream(target).pipe(res); return true;
}

export const server=createServer(async(req,res)=>{
  try {
    const path=localPath(req.url); if(path===null) return json(res,404,{error:"Not found"}); const route=cleanPath(path); const url=new URL(req.url,"http://local");
    if(route==="/health") return json(res,200,{ok:true,simulationVersion:SIM_VERSION,challengeVersion:CHALLENGE_VERSION});
    if(req.method==="GET"&&route==="/api/challenge") return json(res,200,{id:CHALLENGE_VERSION,simulationVersion:SIM_VERSION,impactTick:IMPACT_TICK,tickRate:60,rootUrl:`${config.basePath}p/original`});
    if(req.method==="POST"&&route==="/api/attempts") return await submit(req,res);
    if(req.method==="GET"&&route==="/api/thread") return json(res,200,{root:"original",runs:statements.thread.all(250).map(rowToRun)});
    if(req.method==="GET"&&route==="/api/leaderboard") { const limit=Math.max(1,Math.min(50,Number(url.searchParams.get("limit"))||20)),offset=Math.max(0,Number(url.searchParams.get("offset"))||0); return json(res,200,{runs:statements.board.all(limit,offset).map(rowToRun),limit,offset}); }
    const media=route.match(/^\/api\/replays\/([A-Za-z0-9_-]+)\/media$/); if(req.method==="GET"&&media){const info=mediaInfo(media[1]);return info?json(res,200,info):json(res,404,{error:"Replay not found"});}
    const replay=route.match(/^\/api\/replays\/([A-Za-z0-9_-]+)$/); if(req.method==="GET"&&replay){const run=rowToRun(statements.getRun.get(replay[1]));return run?json(res,200,{...run,media:mediaInfo(run.id)}):json(res,404,{error:"Replay not found"});}
    const page=route.match(/^\/r\/([A-Za-z0-9_-]+)$/); if(req.method==="GET"&&page){const run=rowToRun(statements.getRun.get(page[1]));res.writeHead(run?200:404,{"content-type":mime[".html"],"cache-control":"no-store"});return res.end(renderPage(run));}
    if(req.method==="GET"&&(route==="/"||route==="/p/original")){res.writeHead(200,{"content-type":mime[".html"],"cache-control":"no-store"});return res.end(renderPage());}
    if(req.method==="GET"&&route.startsWith("/assets/")) if(await serveFile(res,publicDir,route))return;
    if(req.method==="GET"&&route.startsWith("/shared/")) if(await serveFile(res,join(root,"shared"),route.slice(8)))return;
    if(req.method==="GET"&&route.startsWith("/media/")) if(await serveFile(res,config.mediaDir,route.slice(7),"public, max-age=3600"))return;
    return json(res,404,{error:"Not found"});
  }catch(error){console.error(JSON.stringify({level:"error",message:error.message,path:req.url}));return json(res,error.status||500,{error:error.status?error.message:"Internal server error"});}
});

server.headersTimeout=10000; server.requestTimeout=15000;
if(process.argv[1]===fileURLToPath(import.meta.url)) server.listen(config.port,"0.0.0.0",()=>console.log(`Run It Back listening on http://0.0.0.0:${config.port}${config.basePath}`));
