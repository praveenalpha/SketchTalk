import type { StorySceneVisual } from '@sketchtalk/contracts/scenePolicy';

export const storyFrameWidth = 1280;
export const storyFrameHeight = 720;
export const clampUnit = (value: number) => Math.min(1, Math.max(0, value));
export const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;

export function ease(time: number, start: number, end: number): number {
  const amount = clampUnit((time - start) / (end - start));
  return amount * amount * (3 - 2 * amount);
}

export function pulse(time: number, start: number, peak: number, hold: number, end: number): number {
  return ease(time, start, peak) * (1 - ease(time, hold, end));
}

export function blink(time: number, offset = 0): number {
  const phase = (time + offset) % 3.7;
  return Math.max(0, 1 - Math.abs(phase - 2.85) / .12);
}

type Environment = StorySceneVisual['environment'];

const canyonSky = `<defs><linearGradient id="canyon-sky" x2="0" y2="1"><stop stop-color="#8fced4"/><stop offset="1" stop-color="#fff0ca"/></linearGradient>
<linearGradient id="canyon-rock" x2="0" y2="1"><stop stop-color="#d79373"/><stop offset="1" stop-color="#a76d70"/></linearGradient></defs>
<rect width="1280" height="720" fill="url(#canyon-sky)"/>
<circle cx="1035" cy="143" r="66" fill="#ffe6a4"/><path d="M48 133q34-26 61-9q41-40 92 13H48Zm722 55q32-36 66-14q40-27 87 14Z" fill="#fff2d7" opacity=".76"/>
<path d="M0 405Q194 237 376 383Q556 234 711 384Q875 272 1048 375Q1164 260 1280 355V720H0Z" fill="#9fb2a4"/>
<path d="M470 462L563 414L633 433L680 387L759 400L815 455L885 390L970 413L1053 506V720H470Z" fill="#c09288"/>
<path d="M511 548Q642 501 740 550T885 543L900 720H538Z" fill="#81aaa9"/><path d="M688 692q56-23 108-8m-129 24q70-9 116 5" stroke="#c0d7bd" stroke-width="5" fill="none" stroke-linecap="round"/>
<path d="M0 465Q217 423 442 465L566 496L531 590L583 720H0Zm1280 8Q1058 433 922 463L904 498L923 590L856 720H1280Z" fill="url(#canyon-rock)" stroke="#976773" stroke-width="5"/>
<path d="M0 456Q181 426 366 449Q461 447 568 488L560 506Q459 484 362 483Q155 482 0 491Zm1280 1Q1082 431 923 455L904 489L914 505Q1095 466 1280 493Z" fill="#b9b279"/>
<path d="M0 533q218-27 388-14l155 23M0 594q257-34 529 0M930 546q168-40 350-8M919 600q175-30 361-15" stroke="#e5a785" stroke-width="7" fill="none" opacity=".65"/>
<path d="M61 461q-16-27-40-33q39 0 51 14q10-28 30-35q-9 24-6 42m286 6q-17-20-43-20q24-13 47 5m714 17q16-37 48-48q-14 20-18 41q24-17 55-9" fill="#729173"/>
<path d="M118 492q12 22 25 24m120-24 31 8m877 6 22-10" stroke="#935f67" stroke-width="5" fill="none" opacity=".6" stroke-linecap="round"/>`;

const daylight: Record<'garden' | 'forest' | 'pond', readonly string[]> = {
  garden: ['#a1d9d2', '#e5edc4', '#9fb79c', '#859b78', '#edc288', '#e8ae7f'],
  forest: ['#93c8b6', '#e3ebbd', '#87ad95', '#688e77', '#c7bb89', '#a6ad7b'],
  pond: ['#98d2de', '#e4efd4', '#a7c1ad', '#7ca393', '#e0c99c', '#c7ad86'],
};

const soilFlecks = Array.from({ length: 34 }, (_, index) =>
  `<ellipse cx="${(index * 211 + 29) % 1280}" cy="${546 + (index * 71) % 171}" rx="${2 + index % 5}" ry="${1 + index % 2}" fill="${index % 3 ? '#b6866e' : '#fff0ae'}" opacity=".45"/>`).join('');
const stars = Array.from({ length: 24 }, (_, index) =>
  `<circle cx="${(index * 173 + 29) % 1280}" cy="${38 + (index * 71) % 250}" r="${1.5 + index % 3}" fill="#fff0bf" opacity="${.45 + index % 4 / 8}"/>`).join('');

export function stageDepth(x: number, y: number, width: number, opacity = .18): string {
  return `<ellipse cx="${x}" cy="${y}" rx="${width}" ry="${width / 7}" fill="#754d5b" opacity="${opacity}"/>`;
}

/** The action reads at the same ground height across sets and in a tighter camera shot. */
export function storyStage(environment: Environment, drift = 0, night = false): string {
  if (environment === 'canyon') return canyonSky;
  if (environment === 'classroom') {
    return `<rect width="1280" height="720" fill="#ffeccf"/><path d="M0 483H1280V720H0Z" fill="#e1b07e"/>
    <path d="M0 483H1280M0 565H1280M0 667H1280M227 484L130 720M617 484L617 720M1007 484L1110 720" fill="none" stroke="#bd8b69" stroke-width="6" opacity=".5"/>
    <rect x="112" y="88" width="485" height="268" rx="18" fill="#54857a" stroke="#a97c59" stroke-width="16"/>
    <path d="M167 159h288m-288 45h217" stroke="#bdd7b4" stroke-width="8" stroke-linecap="round" opacity=".55"/>
    <rect x="889" y="89" width="237" height="260" rx="23" fill="#bde1d7" stroke="#daa884" stroke-width="16"/><path d="M1008 97v245m-111-123h221" stroke="#fff2d9" stroke-width="9"/>`;
  }
  if (environment === 'space') {
    return `<rect width="1280" height="720" fill="#302c58"/>${stars}
    <ellipse cx="1035" cy="161" rx="94" ry="78" fill="#efb879"/><ellipse cx="1035" cy="161" rx="144" ry="20" fill="none" stroke="#f9d7a0" stroke-width="7" transform="rotate(-16 1035 161)"/>
    <path d="M0 461Q230 363 450 483Q660 460 823 496Q1100 382 1280 460V720H0Z" fill="#74799c"/>
    <path d="M0 535Q240 487 456 532T877 526T1280 536V720H0Z" fill="#9b94b2"/>${soilFlecks}`;
  }
  const [sky, horizon, hills, near, soil, ground] = night
    ? ['#252d59', '#6478a0', '#516979', '#3f5b62', '#6f8082', '#4f6b76']
    : daylight[environment];
  return `<defs>
    <linearGradient id="story-sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${horizon}"/></linearGradient>
    <linearGradient id="story-soil" x2="0" y2="1"><stop stop-color="${soil}"/><stop offset="1" stop-color="${ground}"/></linearGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#story-sky)"/>
  <circle cx="1000" cy="143" r="${night ? 51 : 78}" fill="#fff0b3" opacity=".84"/>
  ${night ? stars : `<g fill="#edf0d7" transform="translate(${-drift} 0)"><path d="M85 182Q129 147 183 168Q226 120 293 163Q343 160 365 192H78Z"/><path d="M760 175Q787 150 822 165Q860 135 927 176Z M1040 208Q1090 179 1140 203Q1174 180 1230 208Z"/></g>`}
  <path d="M0 351Q216 142 486 370Q707 179 943 367Q1091 253 1280 275V548H0Z" fill="${hills}"/>
  <path d="M0 385Q203 302 423 401Q671 276 849 411Q1129 279 1280 382V548H0Z" fill="${near}"/>
  ${environment === 'forest' ? '<path d="M105 504q26-123 9-224l-42-72 20-12 42 54 44-63 22 13-48 95 13 208Zm982 6 15-202-48-62 17-16 43 41 29-60 18 7-32 88 20 204Z" fill="#886b60"/><path d="M0 251Q58 154 151 194Q249 149 305 235Q243 273 153 250Q72 280 0 251ZM994 231Q1049 164 1141 181Q1230 150 1280 213V254Q1197 270 1137 244Q1065 273 994 231Z" fill="#648e73"/>' : ''}
  <path d="M0 514Q277 412 528 510Q755 493 943 536Q1105 504 1280 519V720H0Z" fill="url(#story-soil)"/>
  ${environment === 'pond' ? '<path d="M607 541Q806 462 1280 496V612Q958 603 780 565Q711 554 607 541Z" fill="#78b7ba"/><path d="M796 525q63-8 116 1m72 26q114 11 174 6" fill="none" stroke="#c0dfd6" stroke-width="5" stroke-linecap="round"/>' : ''}
  <path d="M0 503Q43 477 113 482Q62 474 16 435Q83 458 126 465Q103 436 85 413Q136 439 159 483Q170 455 198 448Q172 484 173 504Z M1137 518Q1122 464 1098 444Q1135 454 1157 477Q1167 423 1197 398Q1193 446 1188 470Q1229 431 1280 437Q1236 462 1226 479Q1241 474 1280 470V532Z" fill="${near}"/>
  ${soilFlecks}
  <path d="M0 690Q51 660 84 687Q72 660 63 651Q111 664 127 687Q170 653 208 660Q167 678 158 700Q228 671 267 701L273 720H0Z M1280 649q-47 6-76 46q-11-31-31-40q8 22 3 44q-35-27-70-22l33 43h141Z" fill="${near}"/>`;
}
