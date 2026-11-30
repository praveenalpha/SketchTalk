export type ElephantPose = {
  x: number; y: number; scale: number; tilt: number; trunkX: number; trunkY: number;
  ear: number; step: number; blink: number; smile: boolean;
};

export function trunkTip(pose: ElephantPose) {
  const x = pose.trunkX * pose.scale;
  const y = pose.trunkY * pose.scale;
  const angle = pose.tilt * Math.PI / 180;
  return { x: pose.x + x * Math.cos(angle) - y * Math.sin(angle), y: pose.y + x * Math.sin(angle) + y * Math.cos(angle) };
}

export function renderElephant(pose: ElephantPose): string {
  const { x, y, scale, tilt, trunkX, trunkY, ear, step, blink, smile } = pose;
  const eye = 15 - blink * 13;
  return `<g transform="translate(${x} ${y}) rotate(${tilt}) scale(${scale})" stroke-linejoin="round" stroke-linecap="round">
    <path d="M-84 8Q-118 11-121 42" fill="none" stroke="#62577c" stroke-width="7"/><path d="M-121 38q-14 3-7 20q12-1 12-13Z" fill="#574965"/>
    <path d="M-43 30q20 1 24 30v36h-31l-2-46Zm91 3q25 7 22 31l-2 33H39l-4-46Z" fill="#807395" stroke="#655879" stroke-width="4" transform="rotate(${-step * 16} 10 39)"/>
    <path d="M-96 3Q-85-49-14-51Q59-51 73-10Q91 41 54 64Q-31 86-76 54Q-99 39-96 3Z" fill="#a193b7" stroke="#62577c" stroke-width="5"/>
    <path d="M-81 28Q-35 66 32 52Q-5 77-61 59Q-76 51-81 28Z" fill="#bbabcd"/>
    <path d="M-68 40Q-55 37-46 49Q-43 70-48 100H-81Q-87 73-77 49Zm96 5Q44 37 53 55l-2 45H19Q13 76 22 53Z" fill="#a697ba" stroke="#62577c" stroke-width="5" transform="rotate(${step * 17} -12 50)"/>
    <path d="M-71 98v-8m11 8v-8m87 8v-9m12 9v-9" stroke="#dfcce6" stroke-width="4"/>
    <path d="M37-31Q52-78 106-75Q154-72 162-31Q170 18 133 39Q91 61 53 30Q33 11 37-31Z" fill="#aa9ac0" stroke="#62577c" stroke-width="5"/>
    <g transform="rotate(${ear} 63 -32)">
      <path d="M70-53Q33-86 10-43Q-13 1 30 27Q61 47 80 8Q92-21 70-53Z" fill="#ad9cc1" stroke="#62577c" stroke-width="5"/>
      <path d="M60-44Q29-65 19-36Q8-4 34 12Q57 26 69-5Q75-22 60-44Z" fill="#d8a8c2"/>
    </g>
    <path d="M126 4Q149-7 161 4Q149 22 127 21Z" fill="#fff0d9" stroke="#907674" stroke-width="3"/>
    <path d="M143-10Q162 15 ${trunkX} ${trunkY}" fill="none" stroke="#62577c" stroke-width="29"/>
    <path d="M143-10Q162 15 ${trunkX} ${trunkY}" fill="none" stroke="#ad9dc3" stroke-width="20"/>
    <path d="M149 3l10-3m-6 15 10-4" stroke="#8e7fa5" stroke-width="3"/>
    <ellipse cx="117" cy="-34" rx="14" ry="${eye}" fill="#fff4dc"/>
    <ellipse cx="121" cy="-33" rx="5" ry="${Math.min(8, eye)}" fill="#3c344c"/>
    ${blink < .5 ? '<circle cx="122" cy="-37" r="2" fill="#fff"/>' : ''}
    <path d="${smile ? 'M101-55q12-11 24-3M102 9q13 12 27 0' : 'M103-52q10-11 23-7M106 12q9-4 17-1'}" fill="none" stroke="#665579" stroke-width="4"/>
    <ellipse cx="101" cy="-4" rx="11" ry="6" fill="#d997b4" opacity=".78"/>
  </g>`;
}
