const base = document.querySelector('meta[name="run-it-back-base"]').content;
const engine = await import(`${base}shared/engine.js`);
const art = await import(`${base}shared/scene.js`);
const { IMPACT_TICK, TICK_RATE, INPUT, canonicalStateAt, simulateAttempt, encodeRle, decodeRle, formatScore, step } = engine;
const { drawScene } = art;

const $ = (selector) => document.querySelector(selector);
const scene = $("#scene"), ctx = scene.getContext("2d");
const ui = {
  takeOver: $("#take-over"), composer: $("#composer-takeover"), rewind: $("#rewind-panel"), scrubber: $("#scrubber"), scrubTime: $("#scrub-time"),
  frameBack: $("#frame-back"), frameForward: $("#frame-forward"), start: $("#start-attempt"), steering: $("#steering"), left: $("#steer-left"), right: $("#steer-right"),
  result: $("#result"), resultTitle: $("#result-title"), resultDetail: $("#result-detail"), originalResult: $("#original-result"), attemptResult: $("#attempt-result"),
  publish: $("#publish-reply"), retryLater: $("#retry-later"), rewindAgain: $("#rewind-again"), submitStatus: $("#submit-status"), verdict: $("#verdict"),
  ready: $("#ready-cue"), pause: $("#pause"), resumeOverlay: $("#resume-overlay"), resume: $("#resume"), sceneMode: $("#scene-mode"), timeChip: $("#time-chip"),
  replyList: $("#reply-list"), replyCount: $("#reply-count"), emptyThread: $("#empty-thread"), leaderboard: $("#leaderboard-list"), announcer: $("#announcer"),
  mediaPanel: $("#media-panel"), mediaStatus: $("#media-status"), downloadClip: $("#download-clip"), sharePublished: $("#share-published"), toast: $("#toast"), watchAgain: $("#watch-again")
};

let displayState = canonicalStateAt(270);
let mode = "original";
let paused = false;
let attempt = null;
let attemptInputs = [];
let takeoverTick = 270;
let parentId = "original";
let held = new Set();
let lastFrame = performance.now();
let accumulator = 0;
let threadRuns = [];
let linkedRun = null;
let publishedRun = null;
let mediaPoll = 0;
let toastTimer = 0;
let replay = null;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

function logicalInput() {
  const left = held.has("left"), right = held.has("right");
  return left === right ? INPUT.NEUTRAL : left ? INPUT.LEFT : INPUT.RIGHT;
}

function renderMain() {
  drawScene(ctx, displayState, scene.width, scene.height, { reducedMotion });
  const remaining = Math.max(0, IMPACT_TICK - displayState.tick) / TICK_RATE;
  ui.timeChip.textContent = displayState.terminal ? "impact" : `−${remaining.toFixed(2)} s`;
}

function animationFrame(now) {
  const elapsed = Math.min(100, now - lastFrame); lastFrame = now;
  const running = !paused && (mode === "original" || mode === "attempt" || mode === "replay");
  if (running) {
    accumulator += elapsed;
    // A slow frame can owe several ticks; stop as soon as a run ends so leftover ticks
    // are not applied to whatever mode the ending switched to.
    while (accumulator >= 1000 / TICK_RATE && !paused) {
      accumulator -= 1000 / TICK_RATE;
      if (mode === "original") {
        displayState = step(displayState, INPUT.NEUTRAL);
        if (displayState.terminal) showOriginalMiss();
      } else if (mode === "replay") {
        replay.index = Math.min(replay.states.length - 1, replay.index + 1);
        displayState = replay.states[replay.index];
        if (replay.index === replay.takeoverIndex) ui.sceneMode.textContent = `Run ${replay.label} takes over`;
        if (displayState.terminal) finishReplay();
      } else if (mode === "attempt") {
        const input = logicalInput();
        attemptInputs.push(input);
        displayState = step(displayState, input);
        if (displayState.terminal) finishAttempt();
      } else {
        accumulator = 0;
      }
    }
  }
  // Draw only while time is moving; a still scene was already drawn when it last changed.
  if (running) renderMain();
  requestAnimationFrame(animationFrame);
}

function showOriginalMiss() {
  mode = "ended"; ui.pause.hidden = true;
  ui.verdict.hidden = false;
  ui.verdict.innerHTML = `Missed right<small>Take over and change the ending.</small>`;
  ui.takeOver.hidden = false;
  ui.announcer.textContent = "Original run missed to the right. Take over to change the ending.";
}

function openRewind(parent = "original", tick = takeoverTick) {
  parentId = parent;
  mode = "scrub"; setPaused(true); clearHeld(); ui.pause.hidden = true;
  ui.verdict.hidden = true; ui.result.hidden = true; ui.steering.hidden = true; ui.rewind.hidden = false;
  resetPublishState();
  ui.takeOver.hidden = true; ui.scrubber.value = String(Math.max(120, Math.min(355, tick)));
  previewScrub();
  ui.rewind.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "nearest" });
}

function previewScrub() {
  takeoverTick = Number(ui.scrubber.value);
  displayState = canonicalStateAt(takeoverTick);
  const frames = IMPACT_TICK - takeoverTick;
  ui.scrubTime.textContent = `${(frames / TICK_RATE).toFixed(2)} s before impact · frame ${takeoverTick}`;
  ui.sceneMode.textContent = "Choose takeover frame";
  renderMain();
}

async function startAttempt() {
  takeoverTick = Number(ui.scrubber.value);
  attemptInputs = [];
  displayState = canonicalStateAt(takeoverTick); renderMain();
  mode = "ready"; setPaused(true);
  ui.rewind.hidden = true; ui.steering.hidden = false; ui.ready.hidden = false; ui.ready.textContent = "Ready";
  // The takeover panel may have been opened from a reply far down the thread; the player has to see the booster to steer it.
  scene.closest(".game-frame").scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
  ui.sceneMode.textContent = parentId === "original" ? "Your run" : "Replying with a new run";
  await new Promise((resolve) => setTimeout(resolve, reducedMotion ? 150 : 650));
  ui.ready.textContent = "Go";
  await new Promise((resolve) => setTimeout(resolve, reducedMotion ? 100 : 240));
  ui.ready.hidden = true; mode = "attempt"; setPaused(false); ui.pause.hidden = false; accumulator = 0; lastFrame = performance.now();
  ui.left.focus({ preventScroll: true });
}

function finishAttempt() {
  mode = "ended"; setPaused(true); ui.pause.hidden = true; clearHeld(); ui.steering.hidden = true;
  attempt = simulateAttempt(takeoverTick, attemptInputs);
  const caught = attempt.outcome.caught;
  ui.verdict.hidden = false;
  ui.verdict.innerHTML = caught ? `Caught<small>${formatScore(attempt.scoreTicks)} left</small>` : `${reasonLabel(attempt.outcome.reason)}<small>Try a different takeover frame.</small>`;
  ui.result.hidden = false;
  ui.resultTitle.textContent = caught ? `Caught with ${formatScore(attempt.scoreTicks)} left` : reasonLabel(attempt.outcome.reason);
  ui.resultDetail.textContent = `You took control at frame ${takeoverTick}. The attached inputs reproduce this exact ending.`;
  drawScene(ui.originalResult.getContext("2d"), canonicalStateAt(IMPACT_TICK), ui.originalResult.width, ui.originalResult.height, { reducedMotion: true });
  drawScene(ui.attemptResult.getContext("2d"), attempt.states.at(-1), ui.attemptResult.width, ui.attemptResult.height, { reducedMotion: true });
  ui.announcer.textContent = ui.resultTitle.textContent;
  ui.result.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "nearest" });
}

function reasonLabel(reason) {
  return ({ "too-far-left": "Too far left", "too-far-right": "Too far right", "sliding-too-fast": "Sliding too fast", caught: "Caught" })[reason] || "Missed";
}

function clearHeld() { held.clear(); ui.left.classList.remove("held"); ui.right.classList.remove("held"); }
function setHeld(direction, active) {
  active ? held.add(direction) : held.delete(direction);
  ui[direction].classList.toggle("held", active);
}

for (const direction of ["left", "right"]) {
  const button = ui[direction];
  button.addEventListener("pointerdown", (event) => { event.preventDefault(); button.setPointerCapture(event.pointerId); setHeld(direction, true); });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture", "pointerleave"]) button.addEventListener(type, () => setHeld(direction, false));
  // Holding still for half a second is a long-press on Android; left alone, it swallows the release and the button sticks.
  button.addEventListener("contextmenu", (event) => event.preventDefault());
}
addEventListener("keydown", (event) => {
  const steering = mode === "attempt" || mode === "ready";
  if (steering && ["ArrowLeft", "a", "A"].includes(event.key)) { event.preventDefault(); setHeld("left", true); }
  if (steering && ["ArrowRight", "d", "D"].includes(event.key)) { event.preventDefault(); setHeld("right", true); }
  if (event.key === " " && !event.repeat && ["attempt", "original", "replay"].includes(mode)) { event.preventDefault(); togglePause(); }
});
addEventListener("keyup", (event) => {
  if (["ArrowLeft", "a", "A"].includes(event.key)) setHeld("left", false);
  if (["ArrowRight", "d", "D"].includes(event.key)) setHeld("right", false);
});

function setPaused(value) {
  paused = value; ui.pause.textContent = paused ? "Play" : "Pause"; ui.pause.setAttribute("aria-label", paused ? "Resume animation" : "Pause animation");
}
function togglePause() {
  if (!["original", "attempt", "replay"].includes(mode)) return;
  clearHeld(); setPaused(!paused);
}
ui.pause.addEventListener("click", togglePause);
document.addEventListener("visibilitychange", () => {
  if (document.hidden && mode === "attempt") { setPaused(true); clearHeld(); ui.resumeOverlay.hidden = false; }
});
ui.resume.addEventListener("click", () => { ui.resumeOverlay.hidden = true; setPaused(false); lastFrame = performance.now(); });

const replyToShownRun = () => linkedRun ? openRewind(linkedRun.id, takeoverTick) : openRewind("original");
ui.takeOver.addEventListener("click", replyToShownRun);
ui.composer.addEventListener("click", () => openRewind("original"));
ui.scrubber.addEventListener("input", previewScrub);
ui.frameBack.addEventListener("click", () => { ui.scrubber.value = String(Math.max(Number(ui.scrubber.min), Number(ui.scrubber.value) - 1)); previewScrub(); });
ui.frameForward.addEventListener("click", () => { ui.scrubber.value = String(Math.min(Number(ui.scrubber.max), Number(ui.scrubber.value) + 1)); previewScrub(); });
ui.start.addEventListener("click", startAttempt);
ui.rewindAgain.addEventListener("click", () => openRewind(parentId, takeoverTick));
ui.retryLater.addEventListener("click", () => openRewind(parentId, Math.min(355, takeoverTick + 1)));

ui.publish.addEventListener("click", async () => {
  if (!attempt) return;
  ui.publish.disabled = true; ui.submitStatus.className = "status"; ui.submitStatus.textContent = "Verifying attached inputs…";
  try {
    const response = await fetch(`${base}api/attempts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ parentId, takeoverTick, simulationVersion: engine.SIM_VERSION, challengeVersion: engine.CHALLENGE_VERSION, inputs: encodeRle(attempt.inputs) }) });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Reply could not be published");
    ui.submitStatus.className = "status success"; ui.submitStatus.textContent = "Published as a playable reply.";
    ui.publish.textContent = "Reply published";
    publishedRun = payload.run;
    await loadThread();
    history.pushState({}, "", payload.url);
    document.title = `${payload.run.caught ? "Caught" : "Attempt"} · Run It Back`;
    ui.mediaPanel.hidden = false; ui.sharePublished.hidden = false;
    watchMedia(payload.run.id);
    const card = document.querySelector(`[data-run-id="${payload.run.id}"]`); card?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
  } catch (error) {
    ui.submitStatus.textContent = `Not published: ${error.message}. Your result is still playable here.`;
    ui.publish.disabled = false;
  }
});

function resetPublishState() {
  clearTimeout(mediaPoll); publishedRun = null;
  ui.publish.disabled = false; ui.publish.textContent = "Reply with this run";
  ui.submitStatus.className = "status"; ui.submitStatus.textContent = "";
  ui.mediaPanel.hidden = true; ui.downloadClip.hidden = true; ui.sharePublished.hidden = true; ui.mediaStatus.textContent = "";
}

async function fetchMedia(id) {
  const response = await fetch(`${base}api/replays/${id}/media`);
  if (!response.ok) throw new Error("Clip status unavailable");
  return response.json();
}

function clipName(id) { return `run-it-back-${id}.mp4`; }

function showCardMedia(media) {
  const link = document.querySelector(`[data-run-id="${media.id}"] [data-download]`);
  if (link && media.clipUrl) { link.href = media.clipUrl; link.download = clipName(media.id); link.hidden = false; }
}

async function watchMedia(id, attempt = 0) {
  clearTimeout(mediaPoll);
  if (publishedRun?.id !== id) return;
  let media = null;
  try { media = await fetchMedia(id); } catch {}
  if (publishedRun?.id !== id) return;
  if (media?.status === "ready") {
    ui.mediaStatus.className = "status success"; ui.mediaStatus.textContent = "Comparison clip ready.";
    ui.downloadClip.href = media.clipUrl; ui.downloadClip.download = clipName(id); ui.downloadClip.hidden = false;
    showCardMedia(media); return;
  }
  if (media?.status === "failed") { ui.mediaStatus.className = "status"; ui.mediaStatus.textContent = "The clip could not be prepared. Your reply is still live and playable."; return; }
  ui.mediaStatus.className = "status";
  if (attempt >= 60) { ui.mediaStatus.textContent = "The clip is taking longer than usual. Your reply is already live; check back later for the download."; return; }
  ui.mediaStatus.textContent = "Preparing comparison clip… Your reply is already live.";
  mediaPoll = setTimeout(() => watchMedia(id, attempt + 1), 2000);
}

function showToast(message) {
  clearTimeout(toastTimer); ui.toast.textContent = message; ui.toast.hidden = false; ui.announcer.textContent = message;
  toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 6500);
}

function runStates(run) {
  const inputs = decodeRle(run.inputs);
  return simulateAttempt(run.takeoverTick, inputs);
}

const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" });
function timeAgo(iso) {
  const seconds = Math.round((Date.parse(iso) - Date.now()) / 1000);
  for (const [unit, size] of [["day", 86400], ["hour", 3600], ["minute", 60]]) if (Math.abs(seconds) >= size) return relativeTime.format(Math.round(seconds / size), unit);
  return "just now";
}

function renderRun(run) {
  const template = $("#reply-template").content.cloneNode(true);
  const article = template.querySelector("article"); article.dataset.runId = run.id;
  const time = template.querySelector("[data-time]"); time.dateTime = run.createdAt; time.textContent = timeAgo(run.createdAt); time.title = new Date(run.createdAt).toLocaleString();
  template.querySelector("[data-run-name]").textContent = run.id.slice(0, 6).toUpperCase();
  const parent = template.querySelector("[data-parent-link]"); parent.textContent = run.parentId === "original" ? "the original post" : `run ${run.parentId.slice(0, 6).toUpperCase()}`; parent.href = run.parentId === "original" ? `${base}p/original` : `${base}r/${run.parentId}`;
  template.querySelector("[data-outcome]").textContent = run.caught ? "Changed the ending: tower catch." : `Tried a new line: ${reasonLabel(run.reason).toLowerCase()}.`;
  const replayLink = template.querySelector("[data-replay-link]"); replayLink.href = `${base}r/${run.id}`;
  const simulation = runStates(run); const canvas = replayLink.querySelector("canvas"); drawScene(canvas.getContext("2d"), simulation.states.at(-1), canvas.width, canvas.height, { reducedMotion: true });
  template.querySelector("[data-takeover-label]").textContent = `Took over ${(IMPACT_TICK - run.takeoverTick) / TICK_RATE < 1 ? "late · " : "· "}frame ${run.takeoverTick}`;
  template.querySelector("[data-score]").textContent = run.caught ? `${formatScore(run.scoreTicks)} left` : reasonLabel(run.reason);
  template.querySelector("[data-beat]").addEventListener("click", () => openRewind(run.id, Math.min(355, (run.firstEffectiveTick ?? run.takeoverTick) + 1)));
  template.querySelector("[data-share]").addEventListener("click", () => shareRun(run));
  if (run.mediaStatus === "ready") { const link = template.querySelector("[data-download]"); link.href = `${base}media/${run.id}/comparison.mp4`; link.download = clipName(run.id); link.hidden = false; }
  return template;
}

function canShareFiles() {
  try { return Boolean(navigator.canShare?.({ files: [new File([""], "clip.mp4", { type: "video/mp4" })] })); } catch { return false; }
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// Share on X never posts on the player's behalf: it hands over the clip and link, and the player posts from X.
async function shareRun(run) {
  const original = run.id === "original";
  const url = new URL(original ? `${base}p/original` : `${base}r/${run.id}`, location.origin).href;
  const text = original ? "Take over this run and change the ending." : run.caught ? `I caught this booster with ${formatScore(run.scoreTicks)} left. Reply with a later save.` : "I tried to save this run. Take over and change the ending.";
  if (canShareFiles() && !original) {
    try {
      const media = await fetchMedia(run.id);
      if (media.status === "ready") {
        const blob = await (await fetch(media.clipUrl)).blob();
        const file = new File([blob], clipName(run.id), { type: "video/mp4" });
        if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: `${text} ${url}` }); showToast("Pick X in the share sheet, then post it from there."); return; }
      }
      await navigator.share({ title: "Run It Back", text, url }); showToast("Share sheet opened. Nothing is posted until you post it."); return;
    } catch (error) { if (error.name === "AbortError") return; }
  }
  const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  window.open(intent, "_blank", "noopener");
  const copied = await copyText(url);
  let clip = false;
  if (!original) {
    try { const media = await fetchMedia(run.id); if (media.status === "ready") { const a = document.createElement("a"); a.href = media.clipUrl; a.download = clipName(run.id); document.body.append(a); a.click(); a.remove(); clip = true; } } catch {}
  }
  showToast(`${copied ? "Link copied." : `Link: ${url}`} ${clip ? "Clip downloaded — attach it in the X composer, then post it yourself." : "Finish the post in the X composer."}`);
}

async function loadThread() {
  try {
    const [threadResponse, boardResponse] = await Promise.all([fetch(`${base}api/thread`), fetch(`${base}api/leaderboard?limit=10`)]);
    const thread = await threadResponse.json(), board = await boardResponse.json();
    threadRuns = thread.runs || [];
    ui.replyList.replaceChildren(...threadRuns.map(renderRun));
    ui.emptyThread.hidden = threadRuns.length > 0; ui.replyCount.textContent = `${threadRuns.length} ${threadRuns.length === 1 ? "reply" : "replies"}`;
    ui.leaderboard.replaceChildren(...(board.runs || []).map((run) => { const li = document.createElement("li"); const a = document.createElement("a"); a.href = `${base}r/${run.id}`; a.textContent = `${formatScore(run.scoreTicks)} left · ${run.id.slice(0, 6).toUpperCase()}`; li.append(a); return li; }));
  } catch { ui.replyCount.textContent = "Thread offline"; }
}

async function openLinkedReplay() {
  const match = location.pathname.match(/\/r\/([A-Za-z0-9_-]+)\/?$/);
  if (!match) return;
  try {
    const response = await fetch(`${base}api/replays/${match[1]}`);
    if (response.status === 404) { history.replaceState({}, "", `${base}p/original`); showToast("That replay link doesn't match any reply. Showing the original post."); return; }
    if (!response.ok) throw new Error(`Replay request failed (${response.status})`);
    const run = await response.json(); const simulation = runStates(run);
    linkedRun = run; parentId = run.id; takeoverTick = Math.min(355, (run.firstEffectiveTick ?? run.takeoverTick) + 1);
    ui.takeOver.innerHTML = `<span aria-hidden="true">↶</span> Reply with a new run`;
    // Play from a moment before the takeover so the change in line is visible.
    const lead = Math.max(0, run.takeoverTick - 90);
    const before = Array.from({ length: run.takeoverTick - lead }, (_, index) => canonicalStateAt(lead + index));
    replay = { run, states: [...before, ...simulation.states], takeoverIndex: before.length, index: 0, label: run.id.slice(0, 6).toUpperCase() };
    ui.watchAgain.hidden = true;
    playReplay();
  } catch { ui.sceneMode.textContent = "Replay unavailable"; }
}

function playReplay() {
  if (!replay) return;
  replay.index = 0; displayState = replay.states[0];
  mode = "replay"; setPaused(false); ui.pause.hidden = false; accumulator = 0; lastFrame = performance.now();
  ui.verdict.hidden = true; ui.watchAgain.hidden = true; ui.sceneMode.textContent = "Replaying the original";
}

function finishReplay() {
  const { run } = replay;
  mode = "ended"; ui.pause.hidden = true; ui.watchAgain.hidden = false;
  ui.sceneMode.textContent = `Run ${replay.label}`; ui.verdict.hidden = false;
  ui.verdict.innerHTML = run.caught ? `Caught<small>${formatScore(run.scoreTicks)} left · frame ${run.firstEffectiveTick}</small>` : `${reasonLabel(run.reason)}<small>Take over and reply with your own run.</small>`;
  ui.announcer.textContent = run.caught ? `Run ${replay.label} caught the booster with ${formatScore(run.scoreTicks)} left.` : `Run ${replay.label}: ${reasonLabel(run.reason)}.`;
}

$("#share-original").addEventListener("click", () => shareRun({ id: "original", caught: false }));
$("#reply-original").addEventListener("click", replyToShownRun);
ui.watchAgain.addEventListener("click", playReplay);
// Publishing pushes the replay URL; going back or forward should show the page that URL describes.
addEventListener("popstate", () => location.reload());
ui.sharePublished.addEventListener("click", () => publishedRun && shareRun(publishedRun));
await loadThread();
await openLinkedReplay();
renderMain();
requestAnimationFrame(animationFrame);
