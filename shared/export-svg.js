import { sceneGeometry, PALETTE } from "./scene.js";

const esc = (value) => String(value).replace(/[&<>"']/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[char]);

export function comparisonSvg(original, attempt, width=1280, height=720, meta={}) {
  const gap=8, panelW=(width-gap)/2;
  const verdict=meta.verdict||"PLAYABLE REPLY";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${PALETTE.sky}"/><stop offset=".68" stop-color="${PALETTE.haze}"/><stop offset="1" stop-color="${PALETTE.ground}"/></linearGradient></defs>
  <rect width="${width}" height="${height}" fill="#000"/>${sceneGroup(original,0,0,panelW,height)}${sceneGroup(attempt,panelW+gap,0,panelW,height)}
  <g font-family="Arial, sans-serif" font-weight="700" fill="#fff"><rect x="24" y="22" width="122" height="38" rx="19" fill="#000" fill-opacity=".72"/><text x="85" y="47" text-anchor="middle" font-size="19">ORIGINAL</text><rect x="${panelW+gap+24}" y="22" width="132" height="38" rx="19" fill="#000" fill-opacity=".72"/><text x="${panelW+gap+90}" y="47" text-anchor="middle" font-size="19">YOUR RUN</text>
  <rect x="${width/2-160}" y="${height-70}" width="320" height="48" rx="24" fill="#000" fill-opacity=".78"/><text x="${width/2}" y="${height-39}" text-anchor="middle" font-size="21">${esc(verdict)}</text></g></svg>`;
}

function sceneGroup(state,x0,y0,width,height){
  const g=sceneGeometry(state,width,height), s=g.scale, caught=state.outcome?.caught;
  const tx=x0+g.targetX, bx=x0+g.x, by=y0+g.y, w=g.boosterW,h=g.boosterH;
  const leftEnd=tx-g.armGap+g.armClose,rightEnd=tx+g.armGap-g.armClose;
  return `<g><rect x="${x0}" y="${y0}" width="${width}" height="${height}" fill="url(#sky)"/>
  <g stroke="${PALETTE.tower}" stroke-width="${11*s}" fill="none"><path d="M ${tx-115*s} ${height} L ${tx-88*s} ${g.catchY-220*s} L ${tx-72*s} ${g.catchY+10*s}"/><path d="M ${tx+115*s} ${height} L ${tx+88*s} ${g.catchY-220*s} L ${tx+72*s} ${g.catchY+10*s}"/></g>
  <g stroke="#8b94a2" stroke-width="${8*s}"><path d="M ${tx-92*s} ${g.catchY-15*s} L ${leftEnd} ${g.catchY}"/><path d="M ${tx+92*s} ${g.catchY-15*s} L ${rightEnd} ${g.catchY}"/></g>
  <line x1="${x0}" x2="${x0+width}" y1="${g.catchY}" y2="${g.catchY}" stroke="${PALETTE.signal}" stroke-width="${2*s}" stroke-dasharray="${8*s} ${8*s}"/>
  <g transform="translate(${bx} ${by}) rotate(${g.bank*57.2958})"><path d="M 0 ${-h*.55} L ${w*.47} ${-h*.38} L ${w*.42} ${h*.46} L ${-w*.42} ${h*.46} L ${-w*.47} ${-h*.38} Z" fill="${caught?PALETTE.success:PALETTE.booster}"/><rect x="${-w*.3}" y="${-h*.18}" width="${w*.6}" height="${h*.08}" fill="#242b3a"/><rect x="${-w*.32}" y="${h*.12}" width="${w*.64}" height="${h*.09}" fill="#242b3a"/><rect x="${-w*.42}" y="${-h*.02}" width="${w*.84}" height="${h*.045}" fill="${PALETTE.signal}"/>${state.terminal?"":`<path d="M ${-w*.24} ${h*.45} L 0 ${h*.7} L ${w*.24} ${h*.45} Z" fill="#ffb35a"/>`}</g></g>`;
}
