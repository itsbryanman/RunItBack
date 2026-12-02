import { IMPACT_TICK, RULES } from "./engine.js";

export const PALETTE = Object.freeze({ sky: "#151b2f", haze: "#303955", ground: "#090c13", tower: "#525c6d", light: "#ffd36a", booster: "#f2eee2", signal: "#ff6047", ghost: "#7e94a8", success: "#74e0aa" });

export function sceneGeometry(state, width, height, options = {}) {
  const scale = width / 720;
  const catchY = height * 0.72;
  const progress = Math.min(1, state.tick / IMPACT_TICK);
  const y = height * 0.08 + (catchY - height * 0.08) * (progress * progress * .72 + progress * .28);
  const x = width * .5 + state.x * .34 * scale;
  const targetX = width * .5;
  const boosterW = 42 * scale, boosterH = 146 * scale;
  const armGap = 58 * scale;
  const armClose = state.terminal && state.outcome?.caught ? 34 * scale : 0;
  return { width, height, scale, catchY, x, y, targetX, boosterW, boosterH, armGap, armClose, bank: Math.max(-.18, Math.min(.18, state.vx / 70)), ghost: options.ghost || false };
}

export function drawScene(ctx, state, width, height, options = {}) {
  const g = sceneGeometry(state, width, height, options);
  const { scale } = g;
  ctx.clearRect(0, 0, width, height);
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, PALETTE.sky); gradient.addColorStop(.68, PALETTE.haze); gradient.addColorStop(1, PALETTE.ground);
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = options.reducedMotion ? .15 : .28;
  for (let i = 0; i < 13; i++) { ctx.fillStyle = i % 2 ? "#9aa7bd" : "#d8a36f"; ctx.fillRect((i * 97 + state.tick * (i % 3)) % width, height * (.18 + (i % 5) * .08), 2 * scale, 2 * scale); }
  ctx.globalAlpha = 1;
  drawTower(ctx, g, state);
  if (options.ghostState) { ctx.save(); ctx.globalAlpha = .3; drawBooster(ctx, sceneGeometry(options.ghostState, width, height), options.ghostState, PALETTE.ghost); ctx.restore(); }
  drawBooster(ctx, g, state, state.outcome?.caught ? PALETTE.success : PALETTE.booster);
  ctx.strokeStyle = PALETTE.signal; ctx.lineWidth = 2 * scale; ctx.setLineDash([8 * scale, 8 * scale]); ctx.beginPath(); ctx.moveTo(0, g.catchY); ctx.lineTo(width, g.catchY); ctx.stroke(); ctx.setLineDash([]);
}

function drawTower(ctx, g, state) {
  const { width, height, targetX, catchY, armGap, armClose, scale } = g;
  ctx.strokeStyle = PALETTE.tower; ctx.lineWidth = 11 * scale;
  ctx.beginPath(); ctx.moveTo(targetX - 115 * scale, height); ctx.lineTo(targetX - 88 * scale, catchY - 220 * scale); ctx.lineTo(targetX - 72 * scale, catchY + 10 * scale); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(targetX + 115 * scale, height); ctx.lineTo(targetX + 88 * scale, catchY - 220 * scale); ctx.lineTo(targetX + 72 * scale, catchY + 10 * scale); ctx.stroke();
  ctx.strokeStyle = "#8b94a2"; ctx.lineWidth = 8 * scale;
  const leftEnd = targetX - armGap + armClose, rightEnd = targetX + armGap - armClose;
  ctx.beginPath(); ctx.moveTo(targetX - 92 * scale, catchY - 15 * scale); ctx.lineTo(leftEnd, catchY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(targetX + 92 * scale, catchY - 15 * scale); ctx.lineTo(rightEnd, catchY); ctx.stroke();
  ctx.fillStyle = PALETTE.light; for (const x of [-92, 92]) { ctx.beginPath(); ctx.arc(targetX + x * scale, catchY - 30 * scale, 5 * scale, 0, Math.PI * 2); ctx.fill(); }
}

function drawBooster(ctx, g, state, color) {
  const { x, y, boosterW: w, boosterH: h, bank, scale } = g;
  ctx.save(); ctx.translate(x, y); ctx.rotate(bank);
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, -h * .55); ctx.lineTo(w * .47, -h * .38); ctx.lineTo(w * .42, h * .46); ctx.lineTo(-w * .42, h * .46); ctx.lineTo(-w * .47, -h * .38); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#242b3a"; ctx.fillRect(-w * .3, -h * .18, w * .6, h * .08); ctx.fillRect(-w * .32, h * .12, w * .64, h * .09);
  ctx.fillStyle = PALETTE.signal; ctx.fillRect(-w * .42, -h * .02, w * .84, h * .045);
  if (!state.terminal) { ctx.fillStyle = "#ffb35a"; ctx.beginPath(); ctx.moveTo(-w * .24, h * .45); ctx.lineTo(0, h * (.72 + (state.tick % 3) * .035)); ctx.lineTo(w * .24, h * .45); ctx.fill(); }
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,.32)"; ctx.lineWidth = 3 * scale; ctx.beginPath(); ctx.moveTo(x, y - 100 * scale); ctx.lineTo(x - state.vx * 6 * scale, y - 155 * scale); ctx.stroke();
}
