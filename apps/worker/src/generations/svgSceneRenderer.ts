import { Resvg } from '@resvg/resvg-js';
import { parseSceneVisual } from '@sketchtalk/contracts/scenePolicy';
import type { PlanScene, SceneVisual, StorySceneVisual } from '@sketchtalk/contracts/scenePolicy';
import { renderCrowRig } from './crowRig.js';
import { isCrowAction, renderCrowStoryShot } from './crowStoryShots.js';

const width = 1280;
const height = 720;
const escapeXml = (value: string) => value.replace(/[&<>"']/gu, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]!);

function wrapText(value: string, max = 28): string[] {
  const words = value.split(/\s+/u).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (Array.from(candidate).length > max && line) { lines.push(line); line = word; }
    else line = candidate;
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

function svgText(value: string, x: number, y: number, size: number, fill = '#182447', weight = 600, anchor = 'middle'): string {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="DejaVu Sans, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}">${escapeXml(value)}</text>`;
}

function clamp01(value: number): number { return Math.max(0, Math.min(1, value)); }
function easeOut(value: number): number { const t = clamp01(value); return 1 - (1 - t) ** 3; }
function reveal(progress: number, start: number, duration = 0.22): number { return easeOut((progress - start) / duration); }

function storyProp(visual: StorySceneVisual, progress: number): string {
  if (visual.prop === 'none') return '';
  const bounce = visual.action === 'celebrate' ? Math.sin(progress * Math.PI * 4) * 13 : Math.sin(progress * Math.PI * 2) * 4;
  const grow = visual.action === 'grow' ? 0.65 + easeOut(progress) * 0.45 : 1;
  const y = 450 + bounce;
  if (visual.prop === 'acorn') return `<g transform="translate(640 ${y}) scale(${grow})"><path d="M-28 3Q-26 34 0 36Q26 34 28 3Z" fill="#b76a32"/><path d="M-33 1Q-27-18 0-17Q27-18 33 1Z" fill="#70421f"/><path d="M0-17v-13" stroke="#70421f" stroke-width="7" stroke-linecap="round"/></g>`;
  if (visual.prop === 'pot') {
    const waterY = visual.action === 'pour' ? 9 - easeOut(progress) * 18 : 5;
    const fallingPebble = visual.action === 'pour'
      ? `<ellipse cx="${-130 + easeOut(progress) * 130}" cy="${-72 + easeOut(progress) * 52}" rx="13" ry="10" fill="#a8b4c6" stroke="#7e8ba2" stroke-width="3"/>`
      : '';
    return `<g transform="translate(640 ${y}) scale(${grow})"><path d="M-42-20H42L32 34H-32Z" fill="#cf7351" stroke="#8e493c" stroke-width="5"/><path d="M-35 ${waterY}Q0 ${waterY - 5} 35 ${waterY}" fill="none" stroke="#74d5e9" stroke-width="9" stroke-linecap="round"/><path d="M-50-25H50" stroke="#8e493c" stroke-width="8" stroke-linecap="round"/>${fallingPebble}</g>`;
  }
  if (visual.prop === 'pebble') return `<g transform="translate(640 ${y}) scale(${grow})"><ellipse cx="-22" cy="12" rx="20" ry="14" fill="#a8b4c6"/><ellipse cx="14" cy="8" rx="23" ry="17" fill="#7e8ba2"/><ellipse cx="0" cy="-12" rx="17" ry="14" fill="#cad2df"/></g>`;
  if (visual.prop === 'book') return `<g transform="translate(640 ${y}) scale(${grow})"><path d="M-5-25Q-40-35-52-18V28Q-32 14-5 25ZM5-25Q40-35 52-18V28Q32 14 5 25Z" fill="#fff5c5" stroke="#bf8350" stroke-width="5"/><path d="M0-25V27" stroke="#bf8350" stroke-width="4"/></g>`;
  if (visual.prop === 'flower') return `<g transform="translate(640 ${y}) scale(${grow})"><path d="M0 5V46M0 27Q-22 8-31 20M0 33Q20 14 30 24" fill="none" stroke="#438d66" stroke-width="7" stroke-linecap="round"/><circle cx="0" cy="-8" r="12" fill="#ffd66e"/><circle cx="-14" cy="-9" r="10" fill="#ff91b3"/><circle cx="14" cy="-9" r="10" fill="#ff91b3"/><circle cx="0" cy="-23" r="10" fill="#ff91b3"/></g>`;
  return `<g transform="translate(640 ${y}) scale(${grow})"><path d="M0-31L9-10 31-8 15 7 19 29 0 18-19 29-15 7-31-8-9-10Z" fill="#ffdc70" stroke="#f2aa48" stroke-width="4"/></g>`;
}

function storyCharacter(character: StorySceneVisual['characters'][number], index: number, visual: StorySceneVisual, progress: number): string {
  const side = index === 0 ? -1 : 1;
  const centerPull = ['meet', 'help', 'share'].includes(visual.action) ? easeOut(progress) * 55 : 0;
  const walk = visual.action === 'walk' ? Math.sin(progress * Math.PI * 2 + index) * 30 : 0;
  const bounce = visual.action === 'celebrate' ? Math.abs(Math.sin(progress * Math.PI * 4 + index)) * 28 : Math.sin(progress * Math.PI * 2 + index) * 7;
  const entrance = (1 - easeOut(progress / 0.3)) * 105;
  const x = 640 + side * (220 - centerPull + walk + entrance);
  const y = 382 - bounce;
  const revealAmount = reveal(progress, index * 0.12, 0.24);
  if (character.type === 'crow') {
    const rig = renderCrowRig({ x, y, scale: .95, headAngle: Math.sin(progress * Math.PI * 2) * 12, gaze: .65, mood: character.emotion });
    return `<g opacity="${revealAmount}">${rig}${svgText(character.name, x, y + 125, 22, '#27344d', 750)}</g>`;
  }
  const happy = ['happy', 'kind', 'brave'].includes(character.emotion);
  const face = `<ellipse cx="-12" cy="-5" rx="7" ry="9" fill="#fffaf0"/><ellipse cx="12" cy="-5" rx="7" ry="9" fill="#fffaf0"/><circle cx="-12" cy="-4" r="3.5" fill="#26334d"/><circle cx="12" cy="-4" r="3.5" fill="#26334d"/><path d="${happy ? 'M-11 12Q0 24 11 12' : character.emotion === 'worried' ? 'M-10 19Q0 10 10 19' : 'M-8 15H8'}" fill="none" stroke="#714b52" stroke-width="4" stroke-linecap="round"/>`;
  let body: string;
  if (character.type === 'firefly') body = `<circle cx="0" cy="10" r="62" fill="#fbe879" opacity=".24"/><ellipse cx="-35" cy="-2" rx="26" ry="15" fill="#fff" opacity=".72"/><ellipse cx="35" cy="-2" rx="26" ry="15" fill="#fff" opacity=".72"/><ellipse cx="0" cy="16" rx="30" ry="43" fill="#55bb88" stroke="#35825f" stroke-width="5"/><circle cx="0" cy="-22" r="29" fill="#ffd774" stroke="#d29a42" stroke-width="5"/><path d="M-10-48Q-22-70-30-64M10-48Q22-70 30-64" fill="none" stroke="#684e73" stroke-width="4" stroke-linecap="round"/>${face}`;
  else if (character.type === 'squirrel') body = `<ellipse cx="-48" cy="25" rx="40" ry="52" fill="#cf814b" stroke="#96562f" stroke-width="6"/><path d="M-67 30Q-72-8-45-9Q-24-6-34 20Q-44 43-60 53" fill="none" stroke="#f3c08a" stroke-width="9"/><ellipse cx="0" cy="32" rx="34" ry="49" fill="#d98b51" stroke="#96562f" stroke-width="5"/><circle cx="0" cy="-20" r="37" fill="#e29a5f" stroke="#96562f" stroke-width="5"/><path d="M-28-42L-21-71-4-48M9-48L27-70 31-35" fill="#d98b51" stroke="#96562f" stroke-width="5"/><ellipse cx="0" cy="-6" rx="22" ry="16" fill="#ffe0b6"/>${face}`;
  else if (character.type === 'child') body = `<rect x="-34" y="4" width="68" height="78" rx="26" fill="#73a7e7" stroke="#5079b0" stroke-width="5"/><path d="M-28 15L-55 39M28 15L55 39M-18 76L-25 99M18 76L25 99" stroke="#d78e6b" stroke-width="12" stroke-linecap="round"/><circle cx="0" cy="-27" r="36" fill="#f1ba91" stroke="#bd805e" stroke-width="5"/><path d="M-35-31Q-28-75 8-63Q33-57 34-26Q12-42-8-37Q-20-33-35-31Z" fill="#563c42"/>${face}`;
  else body = `<rect x="-42" y="-48" width="84" height="100" rx="24" fill="#77cbd0" stroke="#428c9a" stroke-width="6"/><rect x="-29" y="-31" width="58" height="40" rx="14" fill="#f5fcff"/><circle cx="-13" cy="-11" r="5" fill="#293b56"/><circle cx="13" cy="-11" r="5" fill="#293b56"/><path d="M-11 2H11" stroke="#418998" stroke-width="4" stroke-linecap="round"/><path d="M0-48V-66M-8-66H8" stroke="#428c9a" stroke-width="5" stroke-linecap="round"/><path d="M-32 52L-44 75M32 52L44 75" stroke="#428c9a" stroke-width="9" stroke-linecap="round"/>`;
  return `<g opacity="${revealAmount}" transform="translate(${x} ${y + (1 - revealAmount) * 34})">${body}${svgText(character.name, 0, 125, 22, '#27344d', 750)}</g>`;
}

function storyScene(visual: StorySceneVisual, progress: number): string {
  const nightSky = visual.environment === 'space' || (visual.environment === 'garden' && visual.characters.some((character) => character.type === 'firefly'));
  const sky: Record<StorySceneVisual['environment'], [string, string, string]> = {
    forest: ['#b9e9cc', '#e4f7ce', '#6fbd87'], garden: ['#334b83', '#7588ba', '#476a73'], pond: ['#80cde5', '#d8f3ec', '#4bafad'], classroom: ['#ffd6a3', '#fff0ce', '#e9a96b'], space: ['#263465', '#795bab', '#343b78'],
  };
  const colors = visual.environment === 'garden' && !nightSky ? ['#a9dcfa', '#fff4c4', '#72c879'] : sky[visual.environment];
  const stars = nightSky
    ? Array.from({ length: 16 }, (_, index) => `<circle cx="${130 + ((index * 173) % 1020)}" cy="${105 + ((index * 71) % 180)}" r="${2 + (index % 3)}" fill="#fff4bc" opacity="${0.55 + ((index % 4) * 0.1)}"/>`).join('') : '';
  const hill = `<path d="M80 480Q260 ${420 + Math.sin(progress * Math.PI * 2) * 8} 430 470T820 470T1200 450V620H80Z" fill="${colors[2]}"/><path d="M80 530Q300 475 510 520T920 510T1200 500V620H80Z" fill="#4c936f" opacity=".48"/>`;
  const celestial = nightSky
    ? '<circle cx="1060" cy="140" r="45" fill="#fff0a5" opacity=".8"/><circle cx="1080" cy="132" r="42" fill="#334b83" opacity=".72"/>'
    : '<circle cx="1060" cy="140" r="42" fill="#ffd875" opacity=".9"/>';
  const storyTitleColor = nightSky ? '#fff8d8' : '#304966';
  const storyTitle = svgText(visual.title, 640, 130, 34, storyTitleColor, 800);
  return `<defs><linearGradient id="storybg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${colors[0]}"/><stop offset="100%" stop-color="${colors[1]}"/></linearGradient></defs><rect x="80" y="52" width="1120" height="568" rx="36" fill="url(#storybg)"/>${stars}${hill}<path d="M170 528Q400 503 570 540T930 530" fill="none" stroke="#bee7d1" stroke-width="9" stroke-linecap="round" opacity=".65"/>${storyTitle}${storyProp(visual, progress)}${visual.characters.map((character, index) => storyCharacter(character, index, visual, progress)).join('')}${celestial}`;
}

function renderVisual(parsed: SceneVisual, progress: number): string {
  if (parsed.type === 'story_scene') return storyScene(parsed, progress);
  if (parsed.type === 'title_card') {
    const titleLines = wrapText(parsed.title, 24);
    const shown = reveal(progress, 0.05, 0.35);
    const title = titleLines.map((line, index) => svgText(line, 640, 250 + index * 72 + (1 - shown) * 50, 56, '#14234b', 750)).join('');
    const subtitleShown = reveal(progress, 0.35, 0.3);
    const subtitle = parsed.subtitle ? `<g opacity="${subtitleShown}">${svgText(parsed.subtitle, 640, 475 + (1 - subtitleShown) * 20, 28, '#536487', 500)}</g>` : '';
    return `<g opacity="${shown}">${title}<circle cx="640" cy="126" r="${38 + Math.sin(progress * Math.PI * 2) * 3}" fill="#ffbf5b"/><path d="M624 126h32M640 110v32" stroke="#fff" stroke-width="8" stroke-linecap="round"/></g>${subtitle}`;
  }
  if (parsed.type === 'concept_map') {
    const positions = parsed.nodes.map((_, index) => ({ x: 220 + ((index % 4) * 280), y: 330 + (Math.floor(index / 4) * 150) }));
    const lines = parsed.connections.map((connection, index) => {
      const fromIndex = parsed.nodes.findIndex((node) => node.id === connection.from);
      const toIndex = parsed.nodes.findIndex((node) => node.id === connection.to);
      const from = positions[fromIndex]!;
      const to = positions[toIndex]!;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const amount = reveal(progress, 0.12 + index * 0.08, 0.3);
      return `<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="#96a6c9" stroke-width="6" stroke-dasharray="${length}" stroke-dashoffset="${length * (1 - amount)}"/>`;
    }).join('');
    const nodes = parsed.nodes.map((node, index) => {
      const position = positions[index]!;
      const active = parsed.highlightNodeIds?.includes(node.id) ?? false;
      const amount = reveal(progress, 0.06 + index * 0.12, 0.28);
      const scale = 0.82 + amount * 0.18 + (active ? Math.sin(progress * Math.PI * 2) * 0.025 : 0);
      return `<g opacity="${amount}" transform="translate(${position.x} ${position.y + (1 - amount) * 36}) scale(${scale}) translate(${-position.x} ${-position.y})"><rect x="${position.x - 100}" y="${position.y - 43}" width="200" height="86" rx="25" fill="${active ? '#ffd779' : '#fff'}" stroke="#879bd0" stroke-width="4"/>${svgText(wrapText(node.label, 17)[0] ?? node.label, position.x, position.y + 9, 22, '#182447', 650)}</g>`;
    }).join('');
    return `${lines}${nodes}`;
  }
  if (parsed.type === 'process_flow') {
    const stepWidth = Math.min(205, 840 / parsed.steps.length);
    const startX = 640 - ((parsed.steps.length - 1) * (stepWidth + 25)) / 2;
    return parsed.steps.map((step, index) => {
      const x = startX + index * (stepWidth + 25);
      const active = index === parsed.activeStepIndex;
      const amount = reveal(progress, 0.05 + index * 0.13, 0.28);
      const text = wrapText(step, 14).map((line, lineIndex) => svgText(line, x + stepWidth / 2, 345 + lineIndex * 30, 20, active ? '#17254b' : '#596888', 600)).join('');
      const arrow = index < parsed.steps.length - 1 ? `<path d="M${x + stepWidth + 5} 330h18l-9 -9m9 9l-9 9" fill="none" stroke="#8293bc" stroke-width="5" stroke-linecap="round" opacity="${reveal(progress, 0.12 + index * 0.14, 0.2)}"/>` : '';
      const pulse = active ? 1 + Math.sin(progress * Math.PI * 2) * 0.025 : 1;
      return `<g opacity="${amount}" transform="translate(0 ${(1 - amount) * 34})"><g transform="translate(${x + stepWidth / 2} 345) scale(${pulse}) translate(${-x - stepWidth / 2} -345)"><rect x="${x}" y="280" width="${stepWidth}" height="130" rx="20" fill="${active ? '#ffd779' : '#fff'}" stroke="#879bd0" stroke-width="4"/>${text}</g>${arrow}</g>`;
    }).join('');
  }
  if (parsed.type === 'array_search') {
    const cellWidth = Math.min(92, 920 / parsed.items.length);
    const startX = (width - cellWidth * parsed.items.length) / 2;
    const cells = parsed.items.map((item, index) => {
      const x = startX + index * cellWidth;
      const highlighted = parsed.highlightIndexes.includes(index);
      const amount = reveal(progress, 0.04 + index * 0.06, 0.2);
      const pulse = highlighted ? 1 + Math.sin(progress * Math.PI * 2) * 0.04 : 1;
      return `<g opacity="${amount}" transform="translate(0 ${(1 - amount) * 34})"><g transform="translate(${x + cellWidth / 2} 355) scale(${pulse}) translate(${-x - cellWidth / 2} -355)"><rect x="${x}" y="310" width="${cellWidth - 4}" height="90" rx="12" fill="${highlighted ? '#ffd779' : '#fff'}" stroke="#879bd0" stroke-width="4"/>${svgText(wrapText(item, 8)[0] ?? item, x + cellWidth / 2, 366, 25, '#182447', 700)}${svgText(String(index), x + cellWidth / 2, 435, 15, '#657391', 400)}</g></g>`;
    }).join('');
    const pointers = parsed.pointers.map((pointer) => {
      const x = startX + pointer.index * cellWidth + cellWidth / 2;
      const amount = reveal(progress, 0.35, 0.3);
      return `<g opacity="${amount}" transform="translate(0 ${(1 - amount) * -35})">${svgText(pointer.label, x, 270, 18, '#485d97', 700)}<path d="M${x} 282v16l-8 -8m8 8l8 -8" fill="none" stroke="#485d97" stroke-width="4" stroke-linecap="round"/></g>`;
    }).join('');
    return `${pointers}${cells}`;
  }
  return '';
}

export function renderSceneSvg(scene: PlanScene, progress = 1, elapsedSeconds = progress * scene.durationSeconds): string {
  const visual = parseSceneVisual(scene.visual);
  const sceneProgress = clamp01(progress);
  if (visual.type === 'story_scene' && isCrowAction(visual.action)) {
    const shot = renderCrowStoryShot(visual.action, visual, sceneProgress, elapsedSeconds);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shot}</svg>`;
  }
  const titleLines = wrapText(visual.title, 30);
  const title = visual.type === 'title_card' || visual.type === 'story_scene' ? ''
    : titleLines.map((line, index) => svgText(line, 640, 100 + index * 43, 33, '#14234b', 750)).join('');
  const story = visual.type === 'story_scene';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f8fbff"/><stop offset="100%" stop-color="#eaf0ff"/></linearGradient><filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="8" stdDeviation="12" flood-color="#223c76" flood-opacity=".13"/></filter></defs>
    <rect width="1280" height="720" fill="url(#bg)"/><circle cx="${1120 + Math.sin(sceneProgress * Math.PI * 2) * 12}" cy="90" r="95" fill="#f7d8fb" opacity=".65"/><circle cx="150" cy="620" r="120" fill="#c7f5e7" opacity=".5"/>
    ${story ? '' : '<g filter="url(#shadow)"><rect x="80" y="52" width="1120" height="568" rx="36" fill="#fff" opacity=".94"/></g>'}
    ${title}<g>${renderVisual(visual, sceneProgress)}</g>
    <text x="1120" y="695" text-anchor="end" font-family="DejaVu Sans, sans-serif" font-size="13" fill="#7180a2">SKETCHTALK · LOCAL DEMO</text>
  </svg>`;
}

export function renderScenePng(scene: PlanScene, progress = 1, elapsedSeconds?: number): Uint8Array {
  return new Resvg(renderSceneSvg(scene, progress, elapsedSeconds), { fitTo: { mode: 'width', value: width }, background: '#ffffff' }).render().asPng();
}
