import { crowActionIds, type CrowAction, type StorySceneVisual } from '@sketchtalk/contracts/scenePolicy';
import { crowBeakTip, renderCrowRig, type CrowPose } from './crowRig.js';

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;
function ease(time: number, start: number, end: number): number {
  const fraction = clamp((time - start) / (end - start));
  return fraction * fraction * (3 - 2 * fraction);
}

export function isCrowAction(action: StorySceneVisual['action']): action is CrowAction {
  return crowActionIds.some((candidate) => candidate === action);
}

const perched: CrowPose = { x: 700, y: 343, scale: 1, gaze: 0.7 };
const lowWater = 527;
const extendedHead = { headAngle: 49, reachX: 16, reachY: 84 };
const highWater = crowBeakTip({ ...perched, ...extendedHead }).y + 2;

function landscape(environment: StorySceneVisual['environment'], drift: number, dry: boolean): string {
  if (environment === 'classroom') return `<rect width="1280" height="720" fill="#fff0d0"/><path d="M0 478H1280V720H0Z" fill="#d4a476"/><path d="M0 492H1280M150 492L72 720M510 492L480 720M890 492L946 720" stroke="#bb8b63" stroke-width="6"/><rect x="100" y="92" width="430" height="264" rx="24" fill="#587d75" stroke="#9d745a" stroke-width="18"/><path d="M165 165H450M165 212H375" stroke="#e7ecca" stroke-width="8" stroke-linecap="round"/>`;
  if (environment === 'space') return `<rect width="1280" height="720" fill="#2c2b53"/><circle cx="1020" cy="182" r="86" fill="#f6bc83"/><path d="M0 512Q310 420 645 516T1280 484V720H0Z" fill="#797aa7"/><path d="M146 96v16m-8-8h16m213 68v16m-8-8h16m366-57v16m-8-8h16m380 135v16m-8-8h16" stroke="#fff0c6" stroke-width="4" stroke-linecap="round"/>`;
  const ground = dry ? '#e6b581' : environment === 'forest' ? '#8fa678' : '#c0bd79';
  const hills = dry ? '#d79876' : '#95a88a';
  return `<defs>
    <linearGradient id="crow-sky" x2="0" y2="1"><stop stop-color="#a4cada"/><stop offset="100%" stop-color="#f9dfae"/></linearGradient>
    <linearGradient id="crow-ground" x2="0" y2="1"><stop stop-color="${ground}"/><stop offset="100%" stop-color="#e4c89c"/></linearGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#crow-sky)"/>
  <circle cx="1010" cy="158" r="98" fill="#fff2be" opacity=".35"/><circle cx="1010" cy="158" r="61" fill="#ffe5a1"/>
  <g transform="translate(${-drift * .28} 0)" fill="#fff0d5" opacity=".72">
    <path d="M105 156q40-30 70-8q24-47 72-10q40-8 58 18Z"/><path d="M635 121q33-41 68-15q41-32 78 15Z"/>
  </g>
  <path d="M0 441Q163 234 383 394Q516 287 718 406Q990 263 1280 408V720H0Z" fill="#cfad95"/>
  <path d="M0 462Q171 362 342 442T653 447Q957 349 1280 442V720H0Z" fill="${hills}"/>
  <path d="M0 497Q305 451 602 509Q897 414 1280 476V720H0Z" fill="url(#crow-ground)"/>
  <path d="M0 657Q326 520 632 566Q975 517 1280 577V720H0Z" fill="#eed2a0" opacity=".78"/>
  ${dry ? '<path d="M334 542Q447 493 582 534Q525 574 334 542Z" fill="#bc896b"/><path d="M390 539l30-12 25 13 22-12 18 17m-65-18-12-7m37 20-11 12m51-7 22 8" fill="none" stroke="#875d57" stroke-width="4"/>' : ''}
  <g fill="none" stroke="#657c64" opacity=".55" stroke-width="5" stroke-linecap="round">
    <path d="M62 573l-9-19m9 19 11-22m178 42-9-19m9 19 11-22m844-21-9-19m9 19 11-22m88 66-9-19m9 19 11-22"/>
  </g>
  <g transform="translate(${-drift * .72} 0)">
    <path d="M187 519Q216 452 200 344L183 301 204 294 238 361 270 317 287 330Q251 373 245 451L252 520Z" fill="#9d6e63"/>
    <path d="M229 434Q221 383 213 359" fill="none" stroke="#c19073" stroke-width="9" stroke-linecap="round"/>
    <path d="M130 319C73 298 88 238 139 218C126 170 214 151 247 192C293 163 347 200 339 243C382 278 349 325 295 320C251 369 184 361 152 328Z" fill="#819978"/>
    <path d="M99 273Q148 216 206 259Q239 210 304 231Q331 245 331 258Q282 255 263 295Q214 269 182 306Q148 277 99 273Z" fill="#adba83"/>
  </g>`;
}

function pebble(x: number, y: number, size = 1): string {
  return `<g transform="translate(${x} ${y}) scale(${size})"><path d="M-14 3Q-15-7-5-10Q10-13 15-1Q19 9 3 11Q-10 12-14 3Z" fill="#91819c" stroke="#5f526f" stroke-width="3"/><path d="M-8-3Q-2-7 5-6" fill="none" stroke="#d2baca" stroke-width="2.5" stroke-linecap="round"/></g>`;
}

function waterRipples(x: number, y: number, amount: number): string {
  const opacity = Math.sin(Math.PI * clamp(amount));
  return `<ellipse cx="${x}" cy="${y}" rx="${8 + 47 * amount}" ry="${2 + 10 * amount}" fill="none" stroke="#d9f6ec" stroke-width="3" opacity="${opacity}"/>`;
}

function pot(water: number, cutaway: boolean, stones: number, inside = ''): string {
  const submerged = Array.from({ length: stones }, (_, index) => pebble(779 + index * 34, 555 - (index % 2) * 7, .75)).join('');
  return `<ellipse cx="824" cy="582" rx="187" ry="28" fill="#5f535f" opacity=".17"/>
  <path d="M661 395Q663 515 711 563Q821 606 932 563Q980 510 984 395Z" fill="#bd735b" stroke="#8c4b50" stroke-width="7"/>
  <ellipse cx="822" cy="395" rx="161" ry="31" fill="#795060" stroke="#e2a17b" stroke-width="12"/>
  ${cutaway ? `<defs><clipPath id="crow-pot-interior"><path d="M675 398Q824 432 970 398Q965 505 923 552Q818 586 721 552Q677 506 675 398Z"/></clipPath></defs>
    <g clip-path="url(#crow-pot-interior)">
      <rect x="663" y="396" width="321" height="192" fill="#754c62"/>
      <path d="M661 ${water}Q819 ${water - 12} 989 ${water}V590H661Z" fill="#4c9da9"/>
      <path d="M669 ${water}Q816 ${water - 12} 984 ${water}" fill="none" stroke="#b7e1dc" stroke-width="5"/>
      <path d="M711 ${water + 24}q51-10 96-5m35 24q46-7 78-20" fill="none" stroke="#87c5c6" stroke-width="4" stroke-linecap="round" opacity=".85"/>
      ${submerged}${inside}
    </g>
    <path d="M674 412Q683 515 717 554Q823 590 924 554Q963 519 970 413" fill="none" stroke="#e4a37b" stroke-width="9"/>`
    : '<path d="M694 447q86 38 254 5M708 485q107 31 221 4" fill="none" stroke="#e8a380" stroke-width="7" opacity=".65"/><path d="M714 515q49 36 111 35" fill="none" stroke="#a65f56" stroke-width="7" stroke-linecap="round"/>'}
  <path d="M661 396Q826 444 984 396" fill="none" stroke="#edaf86" stroke-width="10" stroke-linecap="round"/>`;
}

function blink(time: number) {
  return Math.max(0, 1 - Math.abs((time % 2.7) - 2.35) / .085);
}

function flight(time: number, progress: number): CrowPose {
  return {
    x: mix(218, 1050, progress), y: 279 + Math.sin(progress * Math.PI * 2) * 38 + Math.sin(time * 7) * 6,
    scale: 1.22, tilt: Math.sin(progress * Math.PI * 2) * 9,
    wingAngle: Math.sin(time * Math.PI * 5) * 45, tuckedFeet: .85,
    headAngle: 14 + Math.sin(time * 3) * 13, gaze: 1, beakOpen: .25, blink: blink(time),
  };
}

/** A reusable shot for each supported action. Shot cuts and prop positions are explicit. */
export function renderCrowStoryShot(action: CrowAction, visual: StorySceneVisual, progress: number, seconds: number): string {
  const { environment } = visual;
  const mood = visual.characters[0]?.emotion;
  const background = landscape(environment, action === 'fly' ? progress * 220 : 0, action === 'fly');
  if (action === 'fly') return background + renderCrowRig({ ...flight(seconds, progress), mood });
  if (action === 'land') {
    const approach = ease(progress, 0, .78);
    const pose = { ...perched, x: mix(230, perched.x, approach), y: mix(194, perched.y, approach),
      scale: mix(.8, 1, approach), tilt: mix(13, 0, approach), wingAngle: Math.sin(seconds * Math.PI * 5) * 45 * (1 - approach),
      tuckedFeet: 1 - ease(progress, .42, .73), headAngle: (1 - approach) * 19, blink: blink(seconds), mood };
    return background + pot(lowWater, false, 0) + renderCrowRig(pose);
  }
  if (action === 'pick_up') {
    const scoop = ease(progress, .12, .45) * (1 - ease(progress, .49, .84));
    const pose = { x: 480, y: 488, scale: 1.27, headAngle: scoop * 52, reachX: scoop * 20, reachY: scoop * 54,
      beakOpen: scoop * .85, gaze: 1, blink: blink(seconds), mood };
    const tip = crowBeakTip(pose);
    const pickup = crowBeakTip({ ...pose, headAngle: 52, reachX: 20, reachY: 54 });
    const held = progress >= .45;
    return `<g transform="translate(-126 -110) scale(1.17)">${background}<g transform="translate(0 -100)">
      ${pebble(pickup.x + 48, pickup.y + 20)}${pebble(pickup.x + 87, pickup.y + 2, .8)}
      ${renderCrowRig(pose)}${pebble(held ? tip.x : pickup.x, (held ? tip.y : pickup.y) + 5)}</g></g>`;
  }

  const pose = { ...perched, blink: blink(seconds), mood };
  if (action === 'reach' || action === 'drink') {
    const dip = ease(progress, .13, .49) * (1 - ease(progress, .72, .94));
    const head = { ...pose, headAngle: extendedHead.headAngle * dip, reachX: extendedHead.reachX * dip,
      reachY: extendedHead.reachY * dip, beakOpen: dip * .6 };
    const waterY = action === 'drink' ? highWater : lowWater;
    const ripple = action === 'drink' && dip > .99
      ? waterRipples(crowBeakTip(head).x, highWater + 2, ((progress - .49) * 9 + 1) % 1) : '';
    return `<g transform="translate(-364 -102) scale(1.35)">${background}<g transform="translate(0 -76)">${pot(waterY, true, action === 'drink' ? 3 : 0, ripple)}${renderCrowRig(head)}</g></g>`;
  }

  // Each pebble reaches the surface before its share of the water rise starts.
  const cycles = clamp(progress) * 3;
  const completed = Math.min(2, Math.floor(cycles));
  const phase = cycles - completed;
  const lowerHead = ease(phase, 0, .29) * (1 - ease(phase, .4, .77));
  const head = { ...pose, headAngle: lowerHead * 24, reachX: lowerHead * 16, reachY: lowerHead * 16,
    beakOpen: ease(phase, .29, .38) * (1 - ease(phase, .41, .54)) };
  const release = .34;
  const impact = .62;
  const priorWater = mix(lowWater, highWater, completed / 3);
  const waterY = mix(priorWater, highWater, ease(phase, impact, .94) / (3 - completed));
  const tip = crowBeakTip(head);
  const releaseTip = crowBeakTip({ ...pose, headAngle: 24, reachX: 16, reachY: 16 });
  const fall = clamp((phase - release) / (impact - release));
  const stone = phase < release ? pebble(tip.x, tip.y + 7, .83) : '';
  const falling = phase >= release && phase < impact ? pebble(releaseTip.x, mix(releaseTip.y + 7, priorWater, fall ** 1.65), .83) : '';
  const ripple = phase >= impact ? waterRipples(releaseTip.x, waterY + 5, clamp((phase - impact) / .32)) : '';
  const splash = phase >= impact && phase < .85
    ? `<path d="M${releaseTip.x - 17} ${waterY - 9}l-8-13m22 10v-20m14 24 11-11" stroke="#bce7df" stroke-width="5" stroke-linecap="round" opacity="${1 - (phase - impact) / .23}"/>`
    : '';
  return `<g transform="translate(-191 -59) scale(1.18)">${background}<g transform="translate(0 -77)">${pot(waterY, true, completed + Number(phase >= impact), ripple)}${renderCrowRig(head)}${stone}${falling}${splash}</g></g>`;
}
