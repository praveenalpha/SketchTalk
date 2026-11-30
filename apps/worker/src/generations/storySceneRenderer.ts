import type { StorySceneVisual } from '@sketchtalk/contracts/scenePolicy';
import { renderElephant } from './elephantRig.js';
import { renderCrowRig } from './crowRig.js';
import { blink, clampUnit, ease, mix, pulse, stageDepth, storyStage } from './storyStage.js';

type Character = StorySceneVisual['characters'][number];
type Action = StorySceneVisual['action'];
type Motion = { move: number; lift: number; tilt: number; gesture: number; step: number; glance: number; excitement: number };
type Point = { x: number; y: number };

const framing: Partial<Record<Action, { x: number; y: number; zoom: number }>> = {
  think: { x: 520, y: 405, zoom: 1.14 },
  discover: { x: 615, y: 456, zoom: 1.19 },
  pour: { x: 633, y: 472, zoom: 1.17 },
  grow: { x: 640, y: 501, zoom: 1.24 },
};

function motion(action: Action, t: number, time: number): Motion {
  const reach = pulse(t, .1, .47, .72, .97);
  const notice = pulse(t, .36, .51, .66, .94);
  const neutral = { move: 0, lift: 0, tilt: 0, gesture: 0, step: 0, glance: .65, excitement: 0 };
  switch (action) {
    case 'walk': {
      const pacing = pulse(t, 0, .16, .82, 1);
      const step = Math.sin(time * Math.PI * 3.1) * pacing;
      return { ...neutral, move: mix(-144, 126, ease(t, 0, 1)), step, lift: Math.abs(step) * 12, tilt: 7 * pacing, gesture: .25 };
    }
    case 'meet':
      return { ...neutral, move: mix(-97, 50, ease(t, 0, .62)), tilt: 5 * reach, gesture: pulse(t, .53, .64, .73, .96), excitement: .45 * notice };
    case 'share':
      return { ...neutral, move: ease(t, 0, .53) * 47, tilt: 9 * reach, gesture: pulse(t, .16, .41, .72, .96) };
    case 'help':
      return { ...neutral, move: ease(t, .06, .44) * 64, tilt: reach * 14, gesture: reach, glance: 1 };
    case 'pour':
      return { ...neutral, move: ease(t, 0, .29) * 33, tilt: reach * 11, gesture: pulse(t, .07, .34, .79, 1), glance: 1 };
    case 'celebrate': {
      const hop = Math.sin(Math.PI * clampUnit((t - .34) / .44));
      const anticipate = pulse(t, .12, .26, .31, .4);
      return { ...neutral, lift: hop * 91 - anticipate * 22, tilt: (hop - anticipate) * -12, step: hop * .52, gesture: hop, excitement: hop };
    }
    case 'grow':
      return { ...neutral, move: -notice * 29, tilt: -notice * 9, gesture: reach * .5, excitement: notice };
    case 'discover':
      return { ...neutral, move: ease(t, .06, .48) * 86 - notice * 22, lift: notice * 24, tilt: reach * 10 - notice * 15,
        gesture: reach * .71, glance: .5 + notice * .5, excitement: notice };
    case 'search':
      return { ...neutral, move: ease(t, .08, .81) * 97, step: Math.sin(time * Math.PI * 3) * reach,
        tilt: Math.sin(t * Math.PI * 2) * 16, glance: Math.sin(t * Math.PI * 2), gesture: reach * .6 };
    default:
      return { ...neutral, lift: -reach * 10, tilt: reach * 11 - notice * 21, glance: Math.cos(t * Math.PI * 2), gesture: reach * .44, excitement: notice * .36 };
  }
}

const ink = '#513e55';

function eyes(y: number, gaze: number, close: number, emotion: Character['emotion'], excited: number): string {
  const eyeHeight = mix(13 + excited * 3, 1.5, close);
  const look = gaze * 3.6;
  const smile = emotion === 'happy' || emotion === 'kind' || emotion === 'brave';
  const brow = emotion === 'worried' ? 'M-25-11q7-9 16-8M5-19q8-1 16 6' : 'M-25-13q8-7 16-3M5-16q8-6 16 0';
  return `<g transform="translate(0 ${y})">
    <path d="${brow}" fill="none" stroke="${ink}" stroke-width="3.5" stroke-linecap="round" transform="translate(0 ${-excited * 4})"/>
    <ellipse cx="-15" cy="0" rx="10" ry="${eyeHeight}" fill="#fff5df"/><ellipse cx="11" cy="0" rx="10" ry="${eyeHeight}" fill="#fff5df"/>
    <ellipse cx="${-15 + look}" cy="1" rx="4" ry="${Math.min(6, eyeHeight)}" fill="#29293f"/><ellipse cx="${11 + look}" cy="1" rx="4" ry="${Math.min(6, eyeHeight)}" fill="#29293f"/>
    ${excited > .57 ? `<ellipse cx="4" cy="24" rx="9" ry="${6 + excited * 4}" fill="${ink}"/>` :
    `<path d="${smile ? 'M-8 20Q3 32 15 19' : emotion === 'worried' ? 'M-7 26Q3 17 13 24' : 'M-5 23q9 3 17-3'}" fill="none" stroke="${ink}" stroke-width="3.8" stroke-linecap="round"/>`}
    </g>`;
}

function limbs(character: 'child' | 'robot' | 'squirrel', pose: Motion, liftingBoth: boolean): string {
  const color = character === 'child' ? '#c98267' : character === 'robot' ? '#48858d' : '#a15f3e';
  return `<g fill="none" stroke="${color}" stroke-width="${character === 'squirrel' ? 13 : 12}" stroke-linecap="round" stroke-linejoin="round">
    <path d="M-32 18q-15 14-21 32" transform="rotate(${(liftingBoth ? 95 * pose.gesture : 0) + 19 * pose.step} -32 18)"/>
    <path d="M29 17q14 15 24 29" transform="rotate(${-61 * pose.gesture + (1 - pose.gesture) * 19 * pose.step} 29 17)"/>
    <path d="M-17 64q1 19-10 35h13" transform="rotate(${pose.step * 32} -17 64)"/>
    <path d="M16 63q-3 19 5 35h14" transform="rotate(${-pose.step * 32} 16 63)"/>
    </g>`;
}

function characterArt(character: Character, pose: Motion, position: Point, scale: number, facing: number, time: number, index: number, action: Action): string {
  const close = blink(time, index * 1.12);
  const looking = eyes(-18, pose.glance, close, character.emotion, pose.excitement);
  const bob = character.type === 'firefly' ? -36 + Math.sin(time * 5 + index * 2) * 14 : 0;
  if (character.type === 'crow') {
    const art = renderCrowRig({ ...position, y: position.y + 57, scale, tilt: pose.tilt,
      wingAngle: pose.gesture * 42 - pose.step * 21, headAngle: pose.tilt + pose.glance * 8,
      reachX: pose.gesture * 18, tuckedFeet: pose.excitement * .44, gaze: pose.glance, beakOpen: pose.excitement * .75, blink: close, mood: character.emotion });
    return facing === 1 ? art : `<g transform="translate(${position.x * 2} 0) scale(-1 1)">${art}</g>`;
  }

  if (character.type === 'elephant') {
    const art = renderElephant({ ...position, y: position.y + 32, scale: scale * .85, tilt: pose.tilt, trunkX: 167 + pose.gesture * 17,
      trunkY: 62 - pose.gesture * 94, ear: pose.gesture * -23, step: pose.step, blink: close,
      smile: character.emotion === 'happy' || character.emotion === 'kind' });
    return facing === 1 ? art : `<g transform="translate(${position.x * 2} 0) scale(-1 1)">${art}</g>`;
  }
  let body: string;
  if (character.type === 'firefly') {
    const wing = Math.sin(time * 24) * 31;
    const light = .46 + .22 * Math.sin(time * 4 + index) + .25 * pose.gesture;
    const color = index ? '#90d8b7' : '#f7d370';
    body = `<circle cy="53" r="${55 + 19 * light}" fill="${color}" opacity="${light * .36}"/>
      <circle cy="55" r="35" fill="${color}" opacity="${light * .6}"/>
      <ellipse cx="-32" cy="21" rx="31" ry="15" transform="rotate(${wing} -11 21)" fill="#e3fff0" opacity=".82"/>
      <ellipse cx="32" cy="21" rx="31" ry="15" transform="rotate(${-wing} 11 21)" fill="#e3fff0" opacity=".82"/>
      <path d="M-26 12Q0-6 26 12Q45 73 0 87Q-42 72-26 12Z" fill="${color}" stroke="#4c8179" stroke-width="5"/>
      <path d="M-19 31q19 10 39 0m-37 18q16 11 34 0" fill="none" stroke="#567e73" stroke-width="5"/>
      <circle cy="-19" r="33" fill="#ffdf9d" stroke="#9d7352" stroke-width="5"/>
      <path d="M-14-47q-9-22-27-17m54 17q9-22 27-17" fill="none" stroke="#ffdf9d" stroke-width="4" stroke-linecap="round"/>${looking}`;
  } else {
    const arm = limbs(character.type, pose, action === 'celebrate');
    if (character.type === 'squirrel') {
      body = `<g transform="rotate(${pose.step * 15 + pose.gesture * 10} -30 45)">
        <path d="M-20 67Q-85 98-102 37Q-127-20-73-40Q-28-49-34-2Q-41 20-62 11Q-83 4-70-6Q-90 5-79 31Q-61 67-27 40Z" fill="#cc834b" stroke="#985a3b" stroke-width="5"/>
        <path d="M-92 34Q-109-5-86-24Q-66-39-54-27" fill="none" stroke="#eeaf70" stroke-width="7" stroke-linecap="round"/></g>
        ${arm}<ellipse cy="39" rx="38" ry="43" fill="#d99458" stroke="#975a3b" stroke-width="5"/>
        <ellipse cx="13" cy="47" rx="22" ry="29" fill="#f0bb85"/>
        <g transform="rotate(${pose.tilt * .65} 0 10)">
          <path d="M-29-39q-6-29 4-32l22 22q11-3 23 0l17-18q6 15 2 32Q56-11 29 11Q2 33-26 12Q-45-2-29-39Z" fill="#e6a46b" stroke="#975a3b" stroke-width="5"/>
          <ellipse cx="6" cy="3" rx="25" ry="15" fill="#ffe0b6"/>${looking}</g>`;
    } else if (character.type === 'child') {
      body = `${arm}<path d="M-28 11Q0-2 29 11Q41 38 34 72Q0 88-36 72Q-40 41-28 11Z" fill="#6294bd" stroke="#486e8e" stroke-width="5"/>
        <path d="M-25 54q20 12 39 1" fill="none" stroke="#83b2cd" stroke-width="6" stroke-linecap="round"/>
        <g transform="rotate(${pose.tilt * .52} 0 7)"><circle cy="-25" r="37" fill="#eab58d" stroke="#a76f61" stroke-width="5"/>
          <path d="M-36-23Q-47-59-17-66Q11-78 32-55Q39-47 35-25Q19-41 7-49Q-5-36-23-42Q-26-30-36-23Z" fill="#624855"/>${looking}</g>`;
    } else {
      body = `${arm}<rect x="-34" y="9" width="68" height="69" rx="20" fill="#78bfc0" stroke="#45848b" stroke-width="5"/>
        <circle cy="46" r="13" fill="#f4cd83"/><path d="M0 39v14m-7-7H7" stroke="#93695e" stroke-width="3" stroke-linecap="round"/>
        <g transform="rotate(${pose.tilt * .7} 0 12)"><path d="M0-50v-17m-8-1h16" stroke="#45848b" stroke-width="6" stroke-linecap="round"/>
          <rect x="-40" y="-51" width="80" height="63" rx="21" fill="#7dcbcb" stroke="#45848b" stroke-width="5"/>
          <rect x="-30" y="-39" width="60" height="45" rx="15" fill="#dfeee3"/>${looking}</g>`;
    }
  }
  return `<g transform="translate(${position.x} ${position.y + bob}) scale(${scale * facing} ${scale}) rotate(${pose.tilt * .6})">${body}</g>`;
}

function propArt(prop: StorySceneVisual['prop'], x: number, y: number, scale: number, angle = 0): string {
  const art = {
    none: '',
    balloons: '<path d="M-21-22q13 44 21 56M19-28Q22 1 0 34" fill="none" stroke="#7a5d70" stroke-width="4"/><ellipse cx="-22" cy="-44" rx="24" ry="28" fill="#e691a4"/><ellipse cx="20" cy="-53" rx="24" ry="27" fill="#79c5bd"/>',
    wings: '<path d="M0 19Q-27-44-71-51q4 40 24 53Q-23 21 0 19Zm0 0q26-64 71-70Q65-8 47 2Q24 21 0 19Z" fill="#fff3d2" stroke="#a4746b" stroke-width="5"/>',
    log: '<path d="M-52-13H53Q74 0 53 14H-52Z" fill="#ac775a" stroke="#744e52" stroke-width="5"/><ellipse cx="-52" rx="12" ry="13" fill="#e3b484" stroke="#744e52" stroke-width="4"/>',
    bridge: '<path d="M-58 23V-32M58 23V-32M-59-15Q0 12 59-15M-70 21H70" fill="none" stroke="#976250" stroke-width="8" stroke-linecap="round"/>',
    acorn: '<path d="M-28 3Q-26 34 0 40Q26 34 28 3Z" fill="#b97748" stroke="#885442" stroke-width="4"/><path d="M-34 2Q-25-21 0-18Q28-20 35 2Q0 15-34 2ZM0-18q6-10 3-15" fill="#895b50" stroke="#624649" stroke-width="5"/>',
    pot: '<path d="M-42-20Q-39 39 0 41Q39 39 42-20Z" fill="#bb765e" stroke="#875663" stroke-width="5"/><ellipse cy="-19" rx="43" ry="11" fill="#855b65"/><path d="M-33-17q29-14 63-1" fill="none" stroke="#9cdbca" stroke-width="5"/><path d="M-40-17Q0 3 40-17M-33 15Q0 28 34 15" fill="none" stroke="#e4a07c" stroke-width="6" stroke-linecap="round"/>',
    pebble: '<path d="M-30 12Q-34-8-13-15Q13-25 28-8Q47 15 19 22Q-13 29-30 12Z" fill="#a592a9" stroke="#796778" stroke-width="4"/><path d="M-19-5q15-9 27-7" fill="none" stroke="#d8c6d1" stroke-width="4"/>',
    book: '<path d="M0-24Q-27-40-53-22V22Q-30 15 0 31Q27 15 53 24V-22Q27-37 0-24Z" fill="#fff0cc" stroke="#a77861" stroke-width="5"/><path d="M0-24v52m-41-39q13-3 28 3m26-3q13-5 26-2" fill="none" stroke="#c39679" stroke-width="4"/>',
    flower: '<path d="M0 6V56M0 40q-20-29-34-22 5 19 34 24m0-7q22-24 33-15-11 16-32 26" fill="#82a46e" stroke="#547e64" stroke-width="6" stroke-linecap="round"/><path d="M0-5Q-37 3-30-20Q-24-32-8-21Q-17-54 2-49Q24-50 13-22Q37-34 39-14Q40 8 9 2Q27 18 8 25Q-11 30-12 8Z" fill="#e7989f" stroke="#a65878" stroke-width="4"/><circle cy="-8" r="11" fill="#ffda87"/>',
    star: '<path d="M0-38 12-13 41-9 20 12 25 40 0 25-25 40-20 12-41-9-12-13Z" fill="#ffd581" stroke="#ba8064" stroke-width="5" stroke-linejoin="round"/><path d="M-5-19l-6 15-15 2" fill="none" stroke="#fff0ba" stroke-width="5" stroke-linecap="round"/>',
  };
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})">${art[prop]}</g>`;
}

function actionProp(visual: StorySceneVisual, pose: Motion, lead: Point, t: number, time: number): string {
  if (visual.prop === 'none') return '';
  if (visual.action === 'pour' && visual.prop === 'pot') {
    const tipped = pulse(t, .28, .43, .66, .81);
    const x = lead.x + 117, y = lead.y + 46 - pose.gesture * 21;
    const target = { x: 725, y: 579 };
    const drops = Array.from({ length: 6 }, (_, index) => {
      const fall = (time * 3.2 + index / 6) % 1;
      return `<ellipse cx="${mix(x + 40, target.x, fall)}" cy="${mix(y + 5, target.y, fall ** 1.45)}" rx="5" ry="9" fill="#84cfd6" opacity="${tipped * (1 - fall * .55)}"/>`;
    }).join('');
    return stageDepth(target.x, target.y + 8, 67, .15)
      + `<ellipse cx="${target.x}" cy="${target.y + 6}" rx="${19 + ease(t, .47, .8) * 51}" ry="${3 + tipped * 3}" fill="#85c2b5" opacity="${ease(t, .43, .75) * .6}"/>`
      + (visual.environment === 'garden' ? propArt('flower', 756, 511, 1.24, -10 * tipped) : '')
      + drops + propArt('pot', x, y, 1.08, 55 * tipped);
  }
  if (visual.action === 'walk' && visual.prop !== 'flower') return propArt(visual.prop, lead.x + 84, lead.y + 60, .97, pose.step * 8);
  if (visual.action === 'share' && visual.characters.length === 2) {
    const pass = ease(t, .36, .62);
    return propArt(visual.prop, mix(lead.x + 108, 747, pass), 436 - Math.sin(pass * Math.PI) * 21, 1.03);
  }
  const growing = visual.action === 'grow' && visual.prop === 'flower';
  const size = growing ? mix(.65, 1.56, ease(t, .18, .8)) : 1.3;
  const y = visual.prop === 'flower' ? 588 - size * 56 : 536;
  return stageDepth(650, 582, 69, .15) + propArt(visual.prop, 650, y, size, growing ? 14 * (1 - ease(t, .12, .55)) : 0);
}

function accents(x: number, y: number, activity: number): string {
  if (activity < .05) return '';
  return `<g stroke="#ffe4a0" stroke-width="5" stroke-linecap="round" opacity="${activity}">
  <path d="M${x - 104} ${y - 47}l-12-10m20-9-6-17M${x + 89} ${y - 65}l11-14m6 35 16-6"/></g>`;
}

export function renderStoryScene(visual: StorySceneVisual, progress: number, time: number): { stage: string; action: string } {
  const night = visual.environment !== 'classroom' && visual.characters.some(({ type }) => type === 'firefly');
  const pose = motion(visual.action, progress, time);
  const walking = visual.action === 'walk';
  const movingTogether = walking || (visual.characters.length === 2 && visual.action === 'search');
  const lead = { x: 457 + pose.move, y: 421 - pose.lift };
  const characters = visual.characters.map((character, index) => {
    const facing = index === 0 || movingTogether ? 1 : -1;
    const x = index === 0 ? lead.x : (movingTogether ? 797 + pose.move : 860 - pose.move);
    const actor = index === 0 ? pose : { ...pose, step: -pose.step, lift: pose.lift * .78,
      gesture: visual.action === 'share' ? pose.gesture * ease(progress, .28, .56) : pose.gesture * .85 };
    const position = { x, y: 421 - actor.lift };
    const shadow = stageDepth(x, 579, mix(99, 66, clampUnit(actor.lift / 91)), character.type === 'firefly' ? .09 : .18);
    return shadow + characterArt(character, actor, position, 1.58, facing, time, index, visual.action)
      + accents(x, position.y - 80, actor.excitement);
  }).join('');
  const focus = framing[visual.action];
  const x = focus && visual.characters.length === 1 ? focus.x : 640;
  const y = focus?.y ?? 410;
  const zoom = walking ? 1 : (focus?.zoom ?? 1) + ease(progress, .04, .92) * .035;
  const frame = (layer: string) => `<g transform="translate(${x} ${y}) scale(${zoom}) translate(${-x} ${-y})">${layer}</g>`;
  return {
    stage: frame(storyStage(visual.environment, walking ? progress * 71 : 0, night)),
    action: frame(characters + actionProp(visual, pose, lead, progress, time)),
  };
}
