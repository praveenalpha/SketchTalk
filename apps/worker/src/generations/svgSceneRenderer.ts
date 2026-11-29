import { Resvg } from '@resvg/resvg-js';
import { parseSceneVisual } from '@sketchtalk/contracts/scenePolicy';
import type { PlanScene, SceneVisual } from '@sketchtalk/contracts/scenePolicy';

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

function renderVisual(visual: SceneVisual): string {
  const parsed = parseSceneVisual(visual);
  if (parsed.type === 'title_card') {
    const titleLines = wrapText(parsed.title, 24);
    const title = titleLines.map((line, index) => svgText(line, 640, 250 + index * 72, 56, '#14234b', 750)).join('');
    const subtitle = parsed.subtitle ? svgText(parsed.subtitle, 640, 475, 28, '#536487', 500) : '';
    return `${title}${subtitle}<circle cx="640" cy="126" r="38" fill="#ffbf5b"/><path d="M624 126h32M640 110v32" stroke="#fff" stroke-width="8" stroke-linecap="round"/>`;
  }
  if (parsed.type === 'concept_map') {
    const positions = parsed.nodes.map((_, index) => ({ x: 220 + ((index % 4) * 280), y: 330 + (Math.floor(index / 4) * 150) }));
    const lines = parsed.connections.map((connection) => {
      const fromIndex = parsed.nodes.findIndex((node) => node.id === connection.from);
      const toIndex = parsed.nodes.findIndex((node) => node.id === connection.to);
      const from = positions[fromIndex]!;
      const to = positions[toIndex]!;
      return `<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="#96a6c9" stroke-width="6"/>`;
    }).join('');
    const nodes = parsed.nodes.map((node, index) => {
      const position = positions[index]!;
      const active = parsed.highlightNodeIds?.includes(node.id) ?? false;
      return `<rect x="${position.x - 100}" y="${position.y - 43}" width="200" height="86" rx="25" fill="${active ? '#ffd779' : '#fff'}" stroke="#879bd0" stroke-width="4"/>${svgText(wrapText(node.label, 17)[0] ?? node.label, position.x, position.y + 9, 22, '#182447', 650)}`;
    }).join('');
    return `${lines}${nodes}`;
  }
  if (parsed.type === 'process_flow') {
    const stepWidth = Math.min(205, 840 / parsed.steps.length);
    const startX = 640 - ((parsed.steps.length - 1) * (stepWidth + 25)) / 2;
    return parsed.steps.map((step, index) => {
      const x = startX + index * (stepWidth + 25);
      const active = index === parsed.activeStepIndex;
      const text = wrapText(step, 14).map((line, lineIndex) => svgText(line, x + stepWidth / 2, 345 + lineIndex * 30, 20, active ? '#17254b' : '#596888', 600)).join('');
      const arrow = index < parsed.steps.length - 1 ? `<path d="M${x + stepWidth + 5} 330h18l-9 -9m9 9l-9 9" fill="none" stroke="#8293bc" stroke-width="5" stroke-linecap="round"/>` : '';
      return `<rect x="${x}" y="280" width="${stepWidth}" height="130" rx="20" fill="${active ? '#ffd779' : '#fff'}" stroke="#879bd0" stroke-width="4"/>${text}${arrow}`;
    }).join('');
  }
  if (parsed.type === 'array_search') {
    const cellWidth = Math.min(92, 920 / parsed.items.length);
    const startX = (width - cellWidth * parsed.items.length) / 2;
    const cells = parsed.items.map((item, index) => {
      const x = startX + index * cellWidth;
      const highlighted = parsed.highlightIndexes.includes(index);
      return `<rect x="${x}" y="310" width="${cellWidth - 4}" height="90" rx="12" fill="${highlighted ? '#ffd779' : '#fff'}" stroke="#879bd0" stroke-width="4"/>${svgText(wrapText(item, 8)[0] ?? item, x + cellWidth / 2, 366, 25, '#182447', 700)}${svgText(String(index), x + cellWidth / 2, 435, 15, '#657391', 400)}`;
    }).join('');
    const pointers = parsed.pointers.map((pointer) => {
      const x = startX + pointer.index * cellWidth + cellWidth / 2;
      return `${svgText(pointer.label, x, 270, 18, '#485d97', 700)}<path d="M${x} 282v16l-8 -8m8 8l8 -8" fill="none" stroke="#485d97" stroke-width="4" stroke-linecap="round"/>`;
    }).join('');
    return `${pointers}${cells}`;
  }
  return '';
}

export function renderSceneSvg(scene: PlanScene): string {
  const titleLines = wrapText(scene.visual.title, 30);
  const title = scene.visual.type === 'title_card' ? ''
    : titleLines.map((line, index) => svgText(line, 640, 100 + index * 43, 33, '#14234b', 750)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f8fbff"/><stop offset="100%" stop-color="#eaf0ff"/></linearGradient><filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="8" stdDeviation="12" flood-color="#223c76" flood-opacity=".13"/></filter></defs>
    <rect width="1280" height="720" fill="url(#bg)"/><circle cx="1120" cy="90" r="95" fill="#f7d8fb" opacity=".65"/><circle cx="150" cy="620" r="120" fill="#c7f5e7" opacity=".5"/>
    <g filter="url(#shadow)"><rect x="80" y="52" width="1120" height="568" rx="36" fill="#fff" opacity=".94"/></g>
    ${title}<g>${renderVisual(scene.visual)}</g>
    <text x="1120" y="695" text-anchor="end" font-family="DejaVu Sans, sans-serif" font-size="13" fill="#7180a2">SKETCHTALK · LOCAL DEMO</text>
  </svg>`;
}

export function renderScenePng(scene: PlanScene): Uint8Array {
  return new Resvg(renderSceneSvg(scene), { fitTo: { mode: 'width', value: width }, background: '#ffffff' }).render().asPng();
}
