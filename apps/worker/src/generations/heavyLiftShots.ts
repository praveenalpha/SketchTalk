import { elephantActionIds, type ElephantAction, type StorySceneVisual } from '@sketchtalk/contracts/scenePolicy';
import { renderElephant, trunkTip, type ElephantPose } from './elephantRig.js';
import { blink, ease, mix, pulse, stageDepth } from './storyStage.js';

export function isElephantAction(action: StorySceneVisual['action']): action is ElephantAction {
  return elephantActionIds.some((known) => known === action);
}

const barnaby = { x: 314, y: 368, scale: 1.12, tilt: 0, trunkX: 171, trunkY: 60, ear: 0, step: 0, blink: 0, smile: false };

function logAt(x: number, y: number, angle: number): string {
  return `<g transform="translate(${x} ${y}) rotate(${angle})">
    <path d="M0-14L350-17Q375-10 373 0Q375 12 350 17L0 14Z" fill="#aa6b52" stroke="#704b51" stroke-width="6"/>
    <path d="M18-6q71-8 165 0t164-3M61 7q90-7 127 0m26-1q83-5 113 2" fill="none" stroke="#e4a77c" stroke-width="5" stroke-linecap="round"/>
    <ellipse rx="14" ry="15" fill="#e3aa7f" stroke="#764e52" stroke-width="5"/><ellipse rx="6" ry="8" fill="none" stroke="#a66e59" stroke-width="3"/>
  </g>`;
}

function friend(kind: StorySceneVisual['characters'][number]['type'], x: number, y: number, time: number, moving = false): string {
  if (kind === 'elephant') {
    return `<g transform="translate(${x * 2} 0) scale(-1 1)">${renderElephant({ ...barnaby, x, y: y - 59, scale: .59, smile: true, blink: blink(time, 1.5) })}</g>`;
  }
  const bob = moving ? Math.abs(Math.sin(time * 9)) * 9 : 0;
  if (kind !== 'squirrel') return `<g transform="translate(${x} ${y - bob})">${friendBody(kind)}</g>`;
  return `<g transform="translate(${x} ${y - bob})">
    <path d="M4-25Q53-3 54-45Q47-76 30-64Q22-58 33-48Q41-27 10-29" fill="#da9460" stroke="#86563f" stroke-width="5"/>
    <ellipse cy="-18" rx="23" ry="22" fill="#d7945d" stroke="#86563f" stroke-width="4"/>
    <path d="M-15-43l-4-20 18 11 12-10 2 18Q20-28 3-26Q-18-24-20-39Z" fill="#ebaf7b" stroke="#86563f" stroke-width="4"/>
    <ellipse cx="-9" cy="-42" rx="5" ry="7" fill="#fff0d7"/><circle cx="-10" cy="-41" r="2.7" fill="#493d4d"/>
    <path d="M-6-10l-14 8m28-8 14 8" fill="none" stroke="#86563f" stroke-width="4" stroke-linecap="round" transform="rotate(${moving ? Math.sin(time * 9) * 17 : 0} 0 -9)"/>
  </g>`;
}

// Small, distant supporting actors keep the canyon's foreground composition readable.
function friendBody(kind: Exclude<StorySceneVisual['characters'][number]['type'], 'elephant' | 'squirrel'>): string {
  if (kind === 'crow') return '<ellipse cy="-23" rx="23" ry="18" fill="#494361"/><circle cx="-18" cy="-42" r="16" fill="#50456c"/><path d="M-28-43h-20l17 10Z" fill="#f0b66d"/><circle cx="-22" cy="-45" r="3" fill="#fff4d9"/>';
  if (kind === 'firefly') return '<circle cy="-44" r="32" fill="#f8d686" opacity=".25"/><ellipse cy="-43" rx="12" ry="23" fill="#91cba2"/><ellipse cx="16" cy="-45" rx="12" ry="7" fill="#e8fff1"/><circle cy="-57" r="13" fill="#f8d686"/><circle cx="-4" cy="-59" r="2.6" fill="#51455a"/>';
  if (kind === 'robot') return '<rect x="-13" y="-33" width="28" height="33" rx="7" fill="#76b5b5" stroke="#507783" stroke-width="4"/><rect x="-17" y="-56" width="34" height="29" rx="9" fill="#8ecac5" stroke="#507783" stroke-width="4"/><path d="M-8-45h1m13 0h1" stroke="#54495d" stroke-width="4" stroke-linecap="round"/>';
  return '<path d="M-10-5v-17m19 17v-17" stroke="#81616c" stroke-width="6" stroke-linecap="round"/><rect x="-15" y="-48" width="30" height="31" rx="9" fill="#619cbd"/><circle cy="-51" r="17" fill="#e4ad88" stroke="#8f5e60" stroke-width="4"/><path d="M-16-54q5-22 28-12l5 11q-17-8-33 1Z" fill="#624955"/><circle cx="-6" cy="-51" r="2.6" fill="#51455a"/>';
}

function balloons(tip: {x: number; y: number}, release: number, time: number): string {
  const colors = ['#dc859e', '#f4c36c', '#78bcb0'];
  const draw = (index: number) => {
    const x = tip.x - 117 + index * 67 + release * 79 + Math.sin(time * 3 + index) * 10;
    const y = 161 - (index % 2) * 53 - release * 226;
    const tiedX = mix(tip.x, x + 14, release);
    const tiedY = mix(tip.y, y + 103, release);
    return `<path d="M${x} ${y + 36}Q${x + 18} ${(y + tiedY) / 2} ${tiedX} ${tiedY}" fill="none" stroke="#785b6c" stroke-width="3"/>
      <ellipse cx="${x}" cy="${y}" rx="34" ry="42" fill="${colors[index]}" stroke="#875f73" stroke-width="4"/>
      <path d="M${x - 18} ${y - 16}q5-10 12-13" fill="none" stroke="#fff4d9" stroke-width="5" stroke-linecap="round"/>`;
  };
  return colors.map((_, index) => draw(index)).join('');
}

function wing(x: number, y: number, angle: number, flip: number): string {
  return `<g transform="translate(${x} ${y}) scale(${flip} 1) rotate(${angle})">
    <path d="M0 0Q-25-106-128-113Q-107-75-99-68L-124-80Q-113-46-78-37L-92-47Q-70-11 0 14Z" fill="#fff0ca" stroke="#9f7569" stroke-width="5"/>
    <path d="M-10 2Q-41-27-94-70M-34-20l-30 4" fill="none" stroke="#c79b78" stroke-width="4" stroke-linecap="round"/>
  </g>`;
}

export function renderHeavyLiftShot(action: ElephantAction, visual: StorySceneVisual, t: number, time: number): string {
  const pose: ElephantPose = { ...barnaby, blink: blink(time), smile: visual.characters[0]?.emotion === 'happy' || visual.characters[0]?.emotion === 'kind' };
  const other = visual.characters[1];
  const buddy = (x: number, y: number, moving = false) => other ? friend(other.type, x, y, time, moving) : '';
  if (action === 'try_balloons') {
    const tug = pulse(t, .08, .37, .55, .77);
    const release = ease(t, .6, .99);
    const move = { ...pose, y: pose.y - 5 * tug, tilt: -13 * tug, trunkX: 162 - 15 * tug,
      trunkY: mix(60, -98, tug), ear: -18 * tug, smile: t < .41 };
    const anchor = trunkTip(move);
    return stageDepth(314, 486, 117) + balloons(anchor, release, time) + renderElephant(move);
  }
  if (action === 'try_wings') {
    const flap = Math.sin(time * 17) * pulse(t, .03, .22, .65, .83);
    const hop = pulse(t, .28, .48, .54, .7);
    const squash = pulse(t, .65, .75, .77, .9);
    const move = { ...pose, x: pose.x + 57 * ease(t, .24, .71), y: pose.y - hop * 66 + squash * 11, tilt: -11 * hop + squash * 8,
      trunkY: 60 - hop * 79, ear: flap * 16, step: hop * .6 };
    return stageDepth(move.x, 487, mix(115, 73, hop))
      + wing(move.x + 33, move.y - 34, -flap * 42, -1) + renderElephant(move)
      + wing(move.x - 15, move.y - 11, flap * 49, 1)
      + `<ellipse cx="${move.x + 21}" cy="487" rx="${70 + squash * 37}" ry="10" fill="#f3d3a4" opacity="${squash * .6}"/>`;
  }
  if (action === 'notice_canyon') {
    const pause = pulse(t, .18, .5, .74, 1);
    const stride = Math.sin(time * 8) * (1 - ease(t, .26, .55));
    const move = { ...pose, x: mix(296, 355, ease(t, .04, .56)), y: pose.y - Math.abs(stride) * 7,
      step: stride, ear: -pause * 16, tilt: 5 * pause, trunkY: 68 + pause * 11 };
    return stageDepth(move.x, 487, 115) + buddy(999, 478 - pause * 12) + renderElephant(move)
      + `<path d="M1031 404l13-17m-2 31 21-5m-45-16 3-19" fill="none" stroke="#fff2bc" stroke-width="6" stroke-linecap="round" opacity="${pause}"/>`;
  }
  if (action === 'lift_log') {
    const bend = ease(t, .04, .26);
    const lift = ease(t, .29, .62);
    const settle = ease(t, .65, .87);
    const grip = t >= .26 && t < .88;
    const move = { ...pose, x: mix(322, 365, bend), y: pose.y + bend * (1 - lift) * 6, tilt: bend * (1 - lift) * 6 - lift * (1 - settle) * 13,
      trunkX: 169 + bend * 10, trunkY: mix(60, 85, bend) - 73 * lift + 70 * settle, ear: 16 * lift * (1 - settle), smile: settle > .82 };
    const tip = trunkTip(move);
    const logX = grip ? mix(tip.x, 555, settle) : t < .26 ? 551 : 555;
    const logY = grip ? mix(tip.y, 486, settle) : t < .26 ? 490 : 486;
    const angle = 180 + 162 * lift + 18 * settle;
    return stageDepth(move.x, 487, 119) + buddy(999, 479) + logAt(logX, logY, angle) + renderElephant(move);
  }
  const cross = ease(t, .07, .77);
  const move = { ...pose, x: 348 - cross * 32, tilt: -5 * cross, ear: -8 * cross,
    trunkY: 60 - 97 * pulse(t, .65, .82, .9, 1), smile: true };
  return logAt(555, 486, 0) + stageDepth(move.x, 487, 113) + renderElephant(move)
    + buddy(mix(1000, 444, cross), 477, t > .07 && t < .77);
}
