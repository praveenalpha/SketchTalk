import { crowActionIds, type CrowAction, type StorySceneVisual } from '@sketchtalk/contracts/scenePolicy';
import { crowBeakTip, renderCrowRig, type CrowPose } from './crowRig.js';
import { blink, clampUnit, ease, mix, pulse, stageDepth, storyStage } from './storyStage.js';

export function isCrowAction(action: StorySceneVisual['action']): action is CrowAction {
  return crowActionIds.some((candidate) => candidate === action);
}

const lowWater = 490;
const highWater = 374;
const pebbleCount = 3;
const crowBesidePot = { x: 443, y: 454, scale: 2.3, gaze: .85, reachX: 21, reachY: -6 };
const crowAtRim = { x: 466, y: 429, scale: 2.32, tilt: 11, headAngle: 6, reachX: 43, reachY: -19, gaze: 1 };
const pebblePosition = { x: 810, y: 527 };
const pebbleBeds = [[741, 546, -18], [777, 552, 25], [854, 545, 41]] as const;

function pebble(x: number, y: number, size = 1, rotation = 0): string {
  return `<g transform="translate(${x} ${y}) rotate(${rotation}) scale(${size})">
    <path d="M-16 4Q-19-6-7-12Q4-16 16-5Q21 2 13 11Q-2 16-16 4Z" fill="#9a879e" stroke="#5f526f" stroke-width="3"/>
    <path d="M-10-4Q-5-9 2-8" fill="none" stroke="#d2c4d5" stroke-width="3" stroke-linecap="round"/>
  </g>`;
}

function ripple(x: number, y: number, progress: number): string {
  return `<ellipse cx="${x}" cy="${y}" rx="${13 + 58 * progress}" ry="${2 + 6 * progress}" fill="none"
    stroke="#e3f6d7" stroke-width="3" opacity="${Math.sin(Math.PI * clampUnit(progress))}"/>`;
}

function pot(waterY: number, stones: number, cutaway: boolean, waterMotion = 0, inside = ''): string {
  const submerged = pebbleBeds.slice(0, stones).map(([x, y, angle], index) => pebble(x, y, 1.65, angle + index * 4)).join('');
  const wave = `M637 ${waterY}Q714 ${waterY - 6 + waterMotion} 805 ${waterY + waterMotion}T987 ${waterY}`;
  return `${stageDepth(807, 584, 201)}
    <path d="M629 363Q630 488 690 556Q800 610 922 558Q988 516 996 363Z" fill="#bd755d" stroke="#824c54" stroke-width="7"/>
    <ellipse cx="813" cy="359" rx="184" ry="29" fill="#85525e"/><ellipse cx="813" cy="356" rx="164" ry="18" fill="#684958"/>
    ${cutaway ? `<defs><clipPath id="pot-interior"><path d="M652 371Q806 398 976 371Q968 515 915 557Q800 597 711 555Q661 495 652 371Z"/></clipPath></defs>
    <g clip-path="url(#pot-interior)">
      <rect x="643" y="358" width="350" height="244" fill="#75566b"/>
      <path d="${wave}V608H637Z" fill="#499fa7"/><path d="${wave}" fill="none" stroke="#c1edcf" stroke-width="5"/>
      <path d="M688 ${waterY + 18}q36-4 65 2m86-2q47-4 77 1m-193 27q31-2 52 2" fill="none" stroke="#83c9c1" stroke-width="3.5" stroke-linecap="round"/>
      ${submerged}${inside}
    </g><path d="M653 379Q663 504 711 553Q801 592 916 553Q967 508 976 377" fill="none" stroke="#f0b488" stroke-width="9"/>`
    : '<path d="M657 413Q724 450 842 440Q924 434 970 411M675 475Q819 528 949 466" fill="none" stroke="#e5a07a" stroke-width="8" opacity=".8"/>'}
    <path d="M629 359Q805 408 996 359" fill="none" stroke="#eaaa84" stroke-width="11" stroke-linecap="round"/>
    <path d="M642 353Q671 345 715 343M892 343Q961 347 984 354" fill="none" stroke="#d99b7d" stroke-width="6" stroke-linecap="round"/>`;
}

function splash(x: number, y: number, time: number): string {
  return Array.from({ length: 7 }, (_, index) => {
    const dx = (index - 3) * 38 * time;
    const dy = (96 + index % 3 * 75) * time * (1 - time);
    return `<ellipse cx="${x + dx}" cy="${y - dy}" rx="${7 - time * 4}" ry="${10 - time * 7}" fill="${index % 2 ? '#82cdcc' : '#d4f8dd'}" opacity="${Math.sin(Math.PI * time)}"/>`;
  }).join('');
}

function reactionMarks(pose: CrowPose, opacity: number): string {
  return `<path d="M${pose.x + 28} ${pose.y - 171}l-13-19m34 10 1-23m20 30 13-17"
    fill="none" stroke="#fff1b8" stroke-width="6" stroke-linecap="round" opacity="${opacity}"/>`;
}

function flight(time: number, progress: number): CrowPose {
  return { x: mix(164, 1136, progress), y: 270 - Math.sin(progress * Math.PI) * 68 + Math.sin(time * 9) * 9,
    scale: mix(1.34, 1.65, ease(progress, 0, 1)), tilt: Math.sin(progress * Math.PI * 2) * 10,
    wingAngle: Math.sin(time * Math.PI * 5) * 51, tuckedFeet: .9,
    headAngle: 9 + Math.sin(time * 3) * 10, gaze: 1, beakOpen: .19, blink: blink(time) };
}

function dropShot(progress: number, time: number, mood: CrowPose['mood']): string {
  const beats = progress * pebbleCount;
  const completed = Math.min(pebbleCount - 1, Math.floor(beats));
  const phase = beats - completed;
  const release = .29;
  const impact = .53;
  const approach = pulse(phase, 0, .21, release, .5);
  const reaction = pulse(phase, impact, .65, .73, 1);
  const surprise = completed === pebbleCount - 1 ? reaction : reaction * .43;
  const pose: CrowPose = {
    ...crowBesidePot,
    x: crowBesidePot.x + approach * 20 - surprise * 37,
    y: crowBesidePot.y - approach * 27 - surprise * 54,
    scale: crowBesidePot.scale + surprise * .15,
    tilt: approach - surprise * 17,
    wingAngle: -23 * approach + surprise * 67,
    headAngle: approach * 7 - surprise * 15,
    reachX: crowBesidePot.reachX + approach * 6 - surprise * 9,
    beakOpen: pulse(phase, .21, release, .38, .49) * .8 + surprise * .88,
    tuckedFeet: surprise * .55, blink: blink(time) * (1 - surprise), mood: surprise > .23 ? 'curious' : mood,
  };
  const releaseTip = crowBeakTip({ ...crowBesidePot, x: crowBesidePot.x + 20, y: crowBesidePot.y - 27,
    tilt: 1, headAngle: 7, reachX: crowBesidePot.reachX + 6 });
  const currentTip = crowBeakTip(pose);
  const fall = clampUnit((phase - release) / (impact - release));
  const waterY = mix(lowWater, highWater, (completed + ease(phase, impact, .91)) / pebbleCount);
  const wave = Math.sin((phase - impact) * 26) * pulse(phase, impact, .59, .7, .99) * 8;
  const splashTime = clampUnit((phase - impact) / .36);
  const rockPath = phase < release
    ? pebble(currentTip.x + 4, currentTip.y + 4, 1.05, 10)
    : phase < impact ? pebble(mix(releaseTip.x + 4, pebblePosition.x, fall), mix(releaseTip.y + 4, waterY, fall ** 1.65), 1.05, mix(10, 125, fall))
    : '';
  const sinking = phase >= impact && phase < .8
    ? pebble(mix(pebblePosition.x, pebbleBeds[completed][0], ease(phase, impact, .8)), mix(waterY, pebbleBeds[completed][1], ease(phase, impact, .8)), 1.65)
    : '';
  return stageDepth(crowBesidePot.x, 579, 123) + pot(waterY, completed + Number(phase >= .8), true, wave, sinking + ripple(pebblePosition.x, waterY + 3, splashTime))
    + renderCrowRig(pose) + rockPath + splash(pebblePosition.x, waterY, splashTime) + reactionMarks(pose, surprise);
}

/** The approved story plan selects a shot. Every track is drawn locally and bound to that scene's duration. */
export function renderCrowStoryShot(action: CrowAction, visual: StorySceneVisual, progress: number, time: number): string {
  const mood = visual.characters[0]?.emotion;
  const background = storyStage(visual.environment, action === 'fly' ? progress * 65 : 0);
  if (action === 'fly') return background + renderCrowRig({ ...flight(time, progress), mood });
  if (action === 'land') {
    const approach = ease(progress, 0, .67);
    const settle = pulse(progress, .64, .73, .76, .93);
    const pose: CrowPose = {
      ...crowBesidePot, x: mix(219, 676, approach), y: mix(182, 300, approach) + settle * 10,
      scale: mix(1.28, 1.35, approach), tilt: mix(14, 0, approach) + settle * 7,
      wingAngle: Math.sin(time * Math.PI * 5) * 50 * (1 - approach) - settle * 26,
      tuckedFeet: 1 - ease(progress, .39, .67), headAngle: (1 - approach) * 18, blink: blink(time), mood,
    };
    return background + pot(lowWater, 0, false) + renderCrowRig(pose);
  }
  if (action === 'pick_up') {
    const scoop = pulse(progress, .11, .47, .53, .91);
    const pose = { ...crowBesidePot, x: 404, y: 455, tilt: scoop * 11, headAngle: scoop * 55,
      reachX: 17 + scoop * 15, reachY: scoop * 42, wingAngle: -scoop * 23, beakOpen: scoop * .65,
      blink: blink(time), mood };
    const tip = crowBeakTip(pose);
    const ground = crowBeakTip({ ...pose, tilt: 11, headAngle: 55, reachX: 32, reachY: 42 });
    const held = progress >= .47;
    return background + stageDepth(404, 579, 123) + pebble(ground.x + 43, ground.y + 13) + pebble(ground.x + 84, ground.y - 6, .73)
      + renderCrowRig(pose) + pebble(held ? tip.x + 4 : ground.x + 4, (held ? tip.y : ground.y) + 4, 1.05);
  }
  if (action === 'drop') return background + dropShot(progress, time, mood);

  const drink = action === 'drink';
  const sip = pulse(progress, .15, .57, drink ? .81 : .62, .97);
  const gulp = drink ? Math.sin(time * 14) * sip : 0;
  const pose: CrowPose = { ...crowBesidePot,
    x: mix(crowBesidePot.x, crowAtRim.x, sip), y: mix(crowBesidePot.y, crowAtRim.y, sip),
    tilt: crowAtRim.tilt * sip, headAngle: crowAtRim.headAngle * sip + gulp * 1.8,
    reachX: mix(crowBesidePot.reachX, crowAtRim.reachX, sip), reachY: mix(crowBesidePot.reachY, crowAtRim.reachY, sip),
    wingAngle: -26 * sip + (drink ? pulse(progress, .82, .91, .94, 1) * 34 : 0),
    beakOpen: .39 * sip + gulp * .1, blink: blink(time) * (1 - sip) + sip * (drink ? .72 : .08), mood,
  };
  const waterY = drink ? highWater : lowWater;
  const ripples = drink && sip > .96 ? ripple(crowBeakTip(pose).x, waterY + 3, (time * 2) % 1) : '';
  return background + stageDepth(crowBesidePot.x, 579, 123) + pot(waterY, drink ? pebbleCount : 0, true, gulp * 2, ripples) + renderCrowRig(pose);
}
