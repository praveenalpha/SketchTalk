import type { StorySceneVisual } from '@sketchtalk/contracts/scenePolicy';

export type CrowPose = {
  x: number;
  y: number;
  scale: number;
  tilt?: number;
  wingAngle?: number;
  headAngle?: number;
  reachX?: number;
  reachY?: number;
  gaze?: number;
  beakOpen?: number;
  tuckedFeet?: number;
  blink?: number;
  mood?: StorySceneVisual['characters'][number]['emotion'];
};

const headX = 36;
const headY = -38;
const beakX = 67;
const beakY = -5;

function rotate(x: number, y: number, angle: number) {
  const radians = angle * Math.PI / 180;
  return { x: x * Math.cos(radians) - y * Math.sin(radians), y: x * Math.sin(radians) + y * Math.cos(radians) };
}

/** Attachment point shared by the rig and props such as the pebble and water. */
export function crowBeakTip(pose: CrowPose) {
  const tip = rotate(beakX, beakY, pose.headAngle ?? 0);
  const local = rotate(headX + (pose.reachX ?? 0) + tip.x, headY + (pose.reachY ?? 0) + tip.y, pose.tilt ?? 0);
  return { x: pose.x + local.x * pose.scale, y: pose.y + local.y * pose.scale };
}

/** Layered side profile. Every story shot poses the same body, wings, head and beak. */
export function renderCrowRig(pose: CrowPose): string {
  const { x, y, scale, tilt = 0, wingAngle = 0, headAngle = 0, reachX = 0, reachY = 0,
    gaze = 0, beakOpen = 0, tuckedFeet = 0, blink = 0, mood = 'curious' } = pose;
  const eyeHeight = 14 - blink * 12;
  const brow = mood === 'worried' ? 'M10-26Q17-36 27-33'
    : mood === 'brave' ? 'M10-32Q18-32 28-26' : 'M10-29Q18-35 27-29';
  return `<g transform="translate(${x} ${y}) rotate(${tilt}) scale(${scale})">
    <path d="M-35 9Q-71 9-115 32L-93 35-111 50Q-74 49-33 33Z" fill="#242540" stroke="#1b1a30" stroke-width="4" stroke-linejoin="round"/>
    <g transform="rotate(${wingAngle * .74} -10 -7)">
      <path d="M-12-12Q-48-42-104-41Q-92-26-71-18Q-91-23-102-21Q-68 3-18 17Z" fill="#35334f" stroke="#24223d" stroke-width="4"/>
    </g>
    <g transform="rotate(${tuckedFeet * 67} -4 24)" fill="none" stroke="#bb784f" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M-14 24l-5 21 15 11m-15-11-10 8M13 24l-3 21 20 10m-20-10-9 9"/>
    </g>
    <path d="M-56 1C-48-29-8-42 27-27C48-17 59 10 31 32C6 52-37 41-59 24Q-62 13-56 1Z" fill="#423e63" stroke="#26243e" stroke-width="4"/>
    <path d="M-39 33Q2 35 28 11Q40 1 39-20Q57 3 38 28Q15 53-39 33Z" fill="#544e77"/>
    <path d="M16 7Q23-20 ${headX + reachX} ${headY + reachY + 10}" fill="none" stroke="#423e63" stroke-width="34" stroke-linecap="round"/>
    <g transform="rotate(${wingAngle} -9 -7)">
      <path d="M7-15C-16-29-49-18-85 3Q-81 13-60 13L-77 22Q-60 31-33 20Q-21 33 0 14Q14 4 7-15Z" fill="#34314f" stroke="#27243f" stroke-width="4"/>
      <path d="M-1-13Q-30-21-61 0M-5-3Q-28-5-48 10" fill="none" stroke="#635c82" stroke-width="3" stroke-linecap="round"/>
    </g>
    <g transform="translate(${headX + reachX} ${headY + reachY}) rotate(${headAngle})">
      <path d="M-26 1C-34-22-17-38 8-36Q31-36 39-15Q50 12 23 26Q-8 38-26 14Z" fill="#50496f" stroke="#27243f" stroke-width="4"/>
      <path d="M-17-24Q-5-37 6-35L1-44Q14-41 19-33Q29-33 35-24" fill="#50496f" stroke="#27243f" stroke-width="4" stroke-linecap="round"/>
      <path d="M31-5Q50-17 ${beakX} ${beakY}Q53 4 34 6Z" fill="#eeb65e" stroke="#704650" stroke-width="3" stroke-linejoin="round"/>
      <path d="M33 4Q49 5 ${beakX} ${beakY}Q53 10 34 11Z" fill="#cf8757" stroke="#704650" stroke-width="2.5" stroke-linejoin="round" transform="rotate(${beakOpen * 26} 33 4)"/>
      <ellipse cx="20" cy="-13" rx="12" ry="${eyeHeight}" fill="#fff5dc"/>
      <ellipse cx="${22 + gaze * 3}" cy="${-12 + gaze * 2}" rx="4.4" ry="${Math.min(6, eyeHeight * .65)}" fill="#231f37"/>
      ${blink < .5 ? `<circle cx="${23 + gaze * 3}" cy="${-14 + gaze * 2}" r="1.4" fill="#fff"/>` : ''}
      <path d="${brow}" fill="none" stroke="#29243f" stroke-width="3" stroke-linecap="round"/>
    </g>
  </g>`;
}
