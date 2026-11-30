import type { PlanDraftInput } from '@sketchtalk/contracts/planPolicy';
import { elephantActionProps, type ElephantAction, type StorySceneVisual } from '@sketchtalk/contracts/scenePolicy';
import type { PlanGenerationInput } from './PlanGenerator.js';

type SceneCopy = Pick<PlanDraftInput['scenes'][number], 'narrationText' | 'captionText'>;
type Emotion = StorySceneVisual['characters'][number]['emotion'];

const shots: readonly (SceneCopy & { action: ElephantAction; title: string; seconds: number; emotion: Emotion })[] = [
  { action: 'try_balloons', title: 'Up, up… or not', seconds: 5, emotion: 'curious',
    narrationText: 'Barnaby held tight to three balloons. They floated up. Barnaby stayed down.',
    captionText: 'The balloons lift, but Barnaby stays down.' },
  { action: 'try_wings', title: 'The wing experiment', seconds: 5, emotion: 'worried',
    narrationText: 'He tried wings next. Flap, flap, hop. Back down he came!',
    captionText: 'Flap, hop, and back down!' },
  { action: 'notice_canyon', title: 'A friend across the gap', seconds: 5, emotion: 'worried',
    narrationText: 'Then he heard Pip calling. A wide canyon stood between them.',
    captionText: 'Pip needs a way across.' },
  { action: 'lift_log', title: 'The heavy lift', seconds: 8, emotion: 'brave',
    narrationText: 'Barnaby curled his trunk around a fallen log. He lifted it and laid it across the gap.',
    captionText: 'Barnaby lifts a log and makes a bridge.' },
  { action: 'cross_bridge', title: 'Strong enough to help', seconds: 7, emotion: 'happy',
    narrationText: 'Pip scampered across. Barnaby grinned. Helping his friends was his real superpower.',
    captionText: 'His real superpower was helping.' },
];

export function isHeavyLift(description: string): boolean {
  return /^\s*the heavy lift[.!]?\s*$/iu.test(description)
    || (/\belephant\b/iu.test(description) && /\btrunk\b/iu.test(description) && /\bballoons?\b/iu.test(description) && /\bwings?\b/iu.test(description)
      && /\bbridge\b/iu.test(description) && /\b(?:canyon|gorge|ravine)\b/iu.test(description));
}

export const heavyLiftShotNotes = Object.freeze(shots.map(({ narrationText }) => narrationText));

export function heavyLiftPlan(duration: PlanGenerationInput['targetDurationSeconds'], copy?: readonly SceneCopy[]): PlanDraftInput {
  const scenes: PlanDraftInput['scenes'] = shots.map((shot, index) => ({
    sceneId: `scene-${String(index + 1).padStart(2, '0')}`,
    order: index + 1,
    durationSeconds: shot.seconds * duration / 30,
    narrationText: copy?.[index]?.narrationText ?? shot.narrationText,
    captionText: copy?.[index]?.captionText ?? shot.captionText,
    visual: {
      type: 'story_scene', title: shot.title, environment: 'canyon', action: shot.action,
      prop: elephantActionProps[shot.action],
      characters: [
        { type: 'elephant', name: 'Barnaby', emotion: shot.emotion },
        ...(index >= 2 ? [{ type: 'squirrel' as const, name: 'Pip', emotion: index === 4 ? 'happy' as const : 'worried' as const }] : []),
      ],
    },
  }));
  return { scriptText: scenes.map(({ narrationText }) => narrationText).join(' '), scenes };
}
