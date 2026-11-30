import { execFile } from 'node:child_process';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import type { StorySceneVisual } from '@sketchtalk/contracts/scenePolicy';
import { renderStoryLayerPng, renderStoryLayers } from './svgSceneRenderer.js';
import { storyFrameHeight, storyFrameWidth } from './storyStage.js';

const execute = promisify(execFile);
type Exposure = { start: number; length: number; drawing: number };
type FrameLayer = { name: string; artwork: string };

export type OpenToonzConfig = { composer: string; stuff: string };

export function getOpenToonzConfig(): OpenToonzConfig | null {
  const composer = process.env.OPENTOONZ_TCOMPOSER?.trim();
  const stuff = process.env.OPENTOONZ_STUFF_DIR?.trim();
  if (!composer && !stuff) return null;
  if (!composer || !stuff || !isAbsolute(composer) || !isAbsolute(stuff)) throw new Error('opentoonz_configuration_invalid');
  return { composer, stuff };
}

const drawingNumber = (number: number) => String(number).padStart(4, '0');
const levelReference = (index: number) => `<level id='${index + 1}'/>`;
const stageObject = (id: string, parent: string, camera = '') => `<pegbar id="${id}"${camera ? ' activeboth="yes"' : ''}>
  <parent id="${parent}" handle="B" parentHandle="B"></parent><center>0 0 0 0 </center><status>0 </status>
  <sx><default>1 </default></sx><sy><default>1 </default></sy><sc><default>1 </default></sc>${camera}
</pegbar>`;
const effect = (type: string, id: number, name: string, ports = '') => `<Toonz_${type}Fx id='${id}'>
  <params></params><ports>${ports}</ports><numberId>0 </numberId><name>${name} </name><fxId>"" </fxId><opened>0 </opened>
</Toonz_${type}Fx>`;
const exposure = (row: Exposure, index: number) => `<cell>${row.start} ${row.length} ${levelReference(index)}${drawingNumber(row.drawing)} 0 </cell>`;

function shotTimeline(layerNames: string[], columns: Exposure[][], frameCount: number, fps: number): string {
  // Resvg PNGs omit DPI metadata. OpenToonz's raster fallback uses 54 dpi.
  const camera = `<camera><cameraSize>${storyFrameWidth / 54} ${storyFrameHeight / 54} </cameraSize><cameraRes>${storyFrameWidth} ${storyFrameHeight} </cameraRes>
  <cameraXPrevalence>1 </cameraXPrevalence><interestRect>0 0 -1 -1 </interestRect></camera>`;
  const output = (type: string) => `<output name="${type}"><range>0 -1 </range><step>1 </step><shrink>1 </shrink><fps>${fps} </fps><bpp>32 </bpp></output>`;
  const columnFxId = (index: number) => 1 + layerNames.length * 2 + index;
  const xsheetId = columnFxId(layerNames.length);
  return `<tnz framecount="${frameCount}" version="71.0">
  <properties><cameras>${camera}</cameras><outputs>${output('main')}${output('preview')}</outputs>
  <bgColor>255 255 255 0 </bgColor><subsampling>1 1 </subsampling></properties>
  <levelSet><levels>
  ${layerNames.map((name, index) => `<level id='${index + 1}'>"${name}" <info dpiType="image"/><path>"+drawings/Layer${index + 1}..png" </path></level>`).join('\n')}
  </levels><folder name="Cast" type="default"><levels>${layerNames.map((_, index) => levelReference(index)).join('')}</levels></folder></levelSet>
  <xsheet><columns>
  ${columns.map((rows, index) => `<levelColumn id='${layerNames.length + 1 + index}'><status>0 </status><cells>${rows.map((row) => exposure(row, index)).join('\n')}</cells><fx>${effect('column', columnFxId(index), 'LevelColumn')}</fx></levelColumn>`).join('\n')}
  </columns><pegbars>${stageObject('Camera1', 'None', camera)}${stageObject('Table', 'None')}${layerNames.map((_, index) => stageObject(`Col${index + 1}`, 'Table')).join('')}<grid_dimension>1 </grid_dimension></pegbars>
  <fxnodes><terminal>${layerNames.map((_, index) => `<fxnode><Toonz_columnFx id='${columnFxId(index)}'/></fxnode>`).join('')}</terminal>
  <xsheet>${effect('xsheet', xsheetId, 'Xsheet')}</xsheet>
  <output>${effect('output', xsheetId + 1, 'Output', `<source><Toonz_xsheetFx id='${xsheetId}'/></source>`)}</output><grid_dimension>1 </grid_dimension></fxnodes>
  </xsheet><history></history></tnz>\n`.replaceAll('><', '>\n<');
}

/** Write independent artwork levels and let OpenToonz composite the exposure sheet. */
export async function renderOpenToonzLayers(directory: string, scenePrefix: string, frameCount: number, fps: number, config: OpenToonzConfig, renderFrame: (frame: number) => FrameLayer[]): Promise<string> {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/u.test(scenePrefix) || !Number.isSafeInteger(frameCount) || frameCount < 2
    || !Number.isSafeInteger(fps) || fps < 1) {
    throw new Error('opentoonz_shot_invalid');
  }
  const root = join(directory, scenePrefix + '-opentoonz');
  const drawings = join(root, 'drawings');
  const scenes = join(root, 'scenes');
  const outputs = join(root, 'outputs');
  await Promise.all([drawings, scenes, outputs].map((path) => mkdir(path, { recursive: true })));
  const columns: Exposure[][] = [];
  const layerNames: string[] = [];
  const previousArt: string[] = [];
  for (let frame = 0; frame < frameCount; frame += 1) {
    const layers = renderFrame(frame);
    if (frame === 0) {
      if (!layers.length || new Set(layers.map(({ name }) => name)).size !== layers.length
        || layers.some(({ name }) => !/^[A-Za-z][A-Za-z0-9 ]{0,39}$/u.test(name))) {
        throw new Error('opentoonz_layers_invalid');
      }
      for (const { name } of layers) {
        layerNames.push(name);
        columns.push([]);
      }
    }
    if (layers.length !== layerNames.length || layers.some(({ name }, index) => name !== layerNames[index])) {
      throw new Error('opentoonz_layers_changed');
    }
    for (const [index, { artwork: art }] of layers.entries()) {
      const column = columns[index]!;
      if (art === previousArt[index] && column.length) {
        column[column.length - 1]!.length += 1;
        continue;
      }
      const drawing = column.length + 1;
      column.push({ start: frame, length: 1, drawing });
      previousArt[index] = art;
      await writeFile(join(drawings, `Layer${index + 1}.${drawingNumber(drawing)}.png`), renderStoryLayerPng(art));
    }
  }
  const sceneFile = join(scenes, 'Shot.tnz');
  const project = `<project><version>70 1 </version><folders>
<folder name="scenes" path="scenes"/><folder name="drawings" path="drawings"/><folder name="outputs" path="outputs"/>
</folders></project>\n`;
  await Promise.all([
    writeFile(join(root, basename(root) + '_otprj.xml'), project),
    writeFile(join(scenes, 'scenes.xml'), '<parentProject type="projectFolder">\n".."\n</parentProject>\n'),
    writeFile(sceneFile, shotTimeline(layerNames, columns, frameCount, fps)),
  ]);
  try {
    await execute(config.composer, [sceneFile, '-o', join(outputs, 'Frame..png'), '-range', '1', String(frameCount),
      '-nthreads', '4', '-TOONZROOT', config.stuff], { timeout: 150_000, killSignal: 'SIGKILL', maxBuffer: 512_000 });
  } catch {
    throw new Error('opentoonz_frame_export_failed');
  }
  const files = new Set(await readdir(outputs));
  for (let frame = 1; frame <= frameCount; frame += 1) {
    if (!files.has(`Frame.${drawingNumber(frame)}.png`)) throw new Error('opentoonz_frames_incomplete');
  }
  return join(outputs, 'Frame.%04d.png');
}

export function renderOpenToonzShot(directory: string, scenePrefix: string, visual: StorySceneVisual, frameCount: number, fps: number, config: OpenToonzConfig): Promise<string> {
  return renderOpenToonzLayers(directory, scenePrefix, frameCount, fps, config, (frame) => {
    const { stage, action } = renderStoryLayers(visual, frame / (frameCount - 1), frame / fps);
    return [{ name: 'Setting', artwork: stage }, { name: 'Characters and props', artwork: action }];
  });
}
