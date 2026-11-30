import type { PlanDraftInput } from '@sketchtalk/contracts/planPolicy';
import { crowActionProps, type CrowAction, type StorySceneVisual } from '@sketchtalk/contracts/scenePolicy';
import type { PlanGenerationInput } from './PlanGenerator.js';

type SceneCopy = Pick<PlanDraftInput['scenes'][number], 'narrationText' | 'captionText'>;
type CrowBeat = SceneCopy & {
  action: CrowAction;
  title: string;
  seconds: number;
  emotion: StorySceneVisual['characters'][number]['emotion'];
};

const beats: readonly CrowBeat[] = [
  { action: 'fly', title: 'Searching for water', seconds: 4, emotion: 'worried',
    narrationText: 'A thirsty crow flies over dry fields, looking for water.', captionText: 'A thirsty crow looks for water.' },
  { action: 'land', title: 'A clay pot', seconds: 4, emotion: 'curious',
    narrationText: 'Under a tree, it spots a clay pot and lands.', captionText: 'It lands on a clay pot.' },
  { action: 'reach', title: 'The water is too low', seconds: 5, emotion: 'worried',
    narrationText: 'The crow reaches down, but the water is too low.', captionText: 'The water is too low.' },
  { action: 'pick_up', title: 'A clever idea', seconds: 4, emotion: 'curious',
    narrationText: 'Then it spots a pebble and picks it up.', captionText: 'The crow picks up a pebble.' },
  { action: 'drop', title: 'Pebbles raise the water', seconds: 8, emotion: 'brave',
    narrationText: 'Plop, plop, plop! Each pebble brings the water a little higher.', captionText: 'Each pebble makes the water rise.' },
  { action: 'drink', title: 'A refreshing drink', seconds: 5, emotion: 'happy',
    narrationText: 'Now the crow can reach the water. It takes a long drink.', captionText: 'The crow finally drinks.' },
];

export function isCrowFable(description: string): boolean {
  if (/^\s*(?:the )?(?:thirsty crow(?: and (?:the )?(?:pot|pitcher|jug)(?: of water)?)?|crow and (?:the )?pitcher)[.!]?\s*$/iu.test(description)) return true;
  return /\bcrow\b/iu.test(description) && /\bwater\b/iu.test(description)
    && /\b(?:pot|pitcher|jug|jar)\b/iu.test(description)
    && /\b(?:pebbles?|stones?)\b/iu.test(description)
    && /\b(?:drop\w*|rais\w*|ris\w*|pour\w*|lift\w*)\b/iu.test(description);
}

export const crowFableShotNotes = Object.freeze(beats.map(({ narrationText }) => narrationText));

export function crowFablePlan(duration: PlanGenerationInput['targetDurationSeconds'], copy?: readonly SceneCopy[]): PlanDraftInput {
  const scenes: PlanDraftInput['scenes'] = beats.map((beat, index) => ({
    sceneId: `scene-${String(index + 1).padStart(2, '0')}`,
    order: index + 1,
    durationSeconds: beat.seconds * duration / 30,
    narrationText: copy?.[index]?.narrationText ?? beat.narrationText,
    captionText: copy?.[index]?.captionText ?? beat.captionText,
    visual: {
      type: 'story_scene', title: beat.title, environment: 'garden',
      action: beat.action, prop: crowActionProps[beat.action],
      characters: [{ type: 'crow', name: 'Clever Crow', emotion: beat.emotion }],
    },
  }));
  return { scriptText: scenes.map(({ narrationText }) => narrationText).join(' '), scenes };
}
