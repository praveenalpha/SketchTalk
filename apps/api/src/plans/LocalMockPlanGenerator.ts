import type { PlanDraftInput } from '@sketchtalk/contracts/planPolicy';
import type { PlanGenerationInput, PlanGenerator } from './PlanGenerator.js';

function sceneDurations(target: number): number[] {
  const base = Math.floor(target / 6);
  return Array.from({ length: 6 }, (_, index) => base + (index < target % 6 ? 1 : 0));
}

function makeScenes(input: PlanGenerationInput, scriptParts: string[], visuals: PlanDraftInput['scenes'][number]['visual'][]): PlanDraftInput {
  const durations = sceneDurations(input.targetDurationSeconds);
  const scenes = scriptParts.map((narrationText, index) => ({
    sceneId: `scene-${String(index + 1).padStart(2, '0')}`,
    order: index + 1,
    durationSeconds: durations[index]!,
    narrationText,
    captionText: Array.from(narrationText.split(/[.!?]/u)[0]!).slice(0, 100).join(''),
    visual: visuals[index]!,
  }));
  return { scriptText: scriptParts.join(' '), scenes };
}

export class LocalMockPlanGenerator implements PlanGenerator {
  readonly provider = 'local-mock';
  readonly modelId = 'deterministic-plan-v1';
  readonly promptVersion = 'mock-plan-v1';

  async generate(input: PlanGenerationInput) {
    const text = input.description.toLowerCase();
    if (/\bpip\b/u.test(text) && /thirsty|garden|water|flower/u.test(text)) {
      const parts = [
        'One warm morning, Pip sees the garden flowers drooping in the bright sun.',
        'Pip finds a little pot and fills it with water from the garden stream.',
        'Carefully, Pip carries the water across the garden to the thirsty flowers.',
        'Pip pours a little water around each flower and waits patiently.',
        'Slowly, the petals lift and the colorful garden begins to bloom again.',
        'Pip smiles as butterflies return. Caring for small things helps them grow.',
      ];
      return { output: makeScenes(input, parts, [
        { type: 'story_scene', title: 'Pip and the thirsty garden', environment: 'garden', action: 'think', prop: 'flower', characters: [{ type: 'child', name: 'Pip', emotion: 'worried' }] },
        { type: 'story_scene', title: 'A little pot of water', environment: 'garden', action: 'discover', prop: 'pot', characters: [{ type: 'child', name: 'Pip', emotion: 'curious' }] },
        { type: 'story_scene', title: 'Across the garden', environment: 'garden', action: 'walk', prop: 'pot', characters: [{ type: 'child', name: 'Pip', emotion: 'brave' }] },
        { type: 'story_scene', title: 'A drink for every flower', environment: 'garden', action: 'help', prop: 'flower', characters: [{ type: 'child', name: 'Pip', emotion: 'kind' }] },
        { type: 'story_scene', title: 'The garden wakes up', environment: 'garden', action: 'grow', prop: 'flower', characters: [{ type: 'child', name: 'Pip', emotion: 'happy' }] },
        { type: 'story_scene', title: 'Little things can bloom', environment: 'garden', action: 'celebrate', prop: 'flower', characters: [{ type: 'child', name: 'Pip', emotion: 'happy' }] },
      ]), usage: { inputTokens: null, outputTokens: null } };
    }
    if (!/crow|pebble|water pot|thirsty bird/u.test(text) && /firefl|love stor|romance|garden/u.test(text)) {
      const parts = [
        'At night, in a quiet garden, Lumi the firefly worries that her little light is too shy to be seen.',
        'Milo appears nearby, and the two fireflies discover that the garden feels warmer when they glow together.',
        'They follow a silver stream between the flowers, sharing stories as tiny stars shimmer above them.',
        'A sudden storm sweeps across the garden and the wind scatters the stars, leaving Lumi in darkness.',
        'Milo stays close and shares his steady glow until Lumi finds her own light again.',
        'Together they brighten the garden, learning that kindness can help two small lights shine farther.',
      ];
      return { output: makeScenes(input, parts, [
        { type: 'story_scene', title: 'Two Little Sparks', environment: 'garden', action: 'meet', prop: 'star', characters: [{ type: 'firefly', name: 'Lumi', emotion: 'worried' }, { type: 'firefly', name: 'Milo', emotion: 'kind' }] },
        { type: 'story_scene', title: 'A new friend', environment: 'garden', action: 'meet', prop: 'flower', characters: [{ type: 'firefly', name: 'Lumi', emotion: 'curious' }, { type: 'firefly', name: 'Milo', emotion: 'happy' }] },
        { type: 'story_scene', title: 'Explore together', environment: 'pond', action: 'walk', prop: 'star', characters: [{ type: 'firefly', name: 'Lumi', emotion: 'happy' }, { type: 'firefly', name: 'Milo', emotion: 'happy' }] },
        { type: 'story_scene', title: 'The storm arrives', environment: 'garden', action: 'think', prop: 'star', characters: [{ type: 'firefly', name: 'Lumi', emotion: 'worried' }, { type: 'firefly', name: 'Milo', emotion: 'brave' }] },
        { type: 'story_scene', title: 'A shared glow', environment: 'garden', action: 'help', prop: 'flower', characters: [{ type: 'firefly', name: 'Lumi', emotion: 'brave' }, { type: 'firefly', name: 'Milo', emotion: 'kind' }] },
        { type: 'story_scene', title: 'Small lights, brighter together', environment: 'garden', action: 'celebrate', prop: 'star', characters: [{ type: 'firefly', name: 'Lumi', emotion: 'happy' }, { type: 'firefly', name: 'Milo', emotion: 'happy' }] },
      ]), usage: { inputTokens: null, outputTokens: null } };
    }
    if (/crow|pebble|water pot|thirsty bird/u.test(text)) {
      const parts = [
        'On a hot afternoon, a thirsty crow finds a pot with a little water at the bottom.',
        'The crow stretches its beak, but the water is too low to reach.',
        'Then the clever crow notices small pebbles scattered nearby.',
        'One by one, the crow drops pebbles into the pot and the water slowly rises.',
        'At last, the crow can reach the water and take a refreshing drink.',
        'The crow flies away, reminding us to pause, look around, and try a clever idea.',
      ];
      return { output: makeScenes(input, parts, [
        { type: 'story_scene', title: 'The thirsty crow', environment: 'garden', action: 'search', prop: 'pot', characters: [{ type: 'crow', name: 'Clever Crow', emotion: 'worried' }] },
        { type: 'story_scene', title: 'The water is too low', environment: 'garden', action: 'think', prop: 'pot', characters: [{ type: 'crow', name: 'Clever Crow', emotion: 'curious' }] },
        { type: 'story_scene', title: 'A clever idea', environment: 'garden', action: 'discover', prop: 'pebble', characters: [{ type: 'crow', name: 'Clever Crow', emotion: 'happy' }] },
        { type: 'story_scene', title: 'Pebbles raise the water', environment: 'garden', action: 'pour', prop: 'pot', characters: [{ type: 'crow', name: 'Clever Crow', emotion: 'brave' }] },
        { type: 'story_scene', title: 'A refreshing drink', environment: 'garden', action: 'celebrate', prop: 'pot', characters: [{ type: 'crow', name: 'Clever Crow', emotion: 'happy' }] },
        { type: 'story_scene', title: 'Think, then try', environment: 'forest', action: 'celebrate', prop: 'star', characters: [{ type: 'crow', name: 'Clever Crow', emotion: 'happy' }] },
      ]), usage: { inputTokens: null, outputTokens: null } };
    }
    if (/binary search|sorted array|sorted list/u.test(text)) {
      const parts = [
        'Binary search works on a sorted list by checking the value in the middle first.',
        'If the middle value is smaller than the target, the target can only be in the right half.',
        'If the middle value is larger, keep the left half and discard the rest.',
        'Repeat the same check on the remaining half until the target is found or no values remain.',
        'Each step cuts the search area in half, so even a large list becomes much smaller quickly.',
        'For example, searching for thirteen in four, nine, thirteen, twenty-one, and twenty-eight finds it at the center.',
      ];
      return { output: makeScenes(input, parts, [
        { type: 'title_card', title: 'Binary search', subtitle: 'Find a value in a sorted list' },
        { type: 'array_search', title: 'Start with sorted values', items: ['4', '9', '13', '21', '28'], highlightIndexes: [], pointers: [{ index: 2, label: 'middle' }] },
        { type: 'array_search', title: 'Keep the possible half', items: ['4', '9', '13', '21', '28'], highlightIndexes: [3, 4], pointers: [{ index: 2, label: 'middle' }, { index: 4, label: 'right' }] },
        { type: 'process_flow', title: 'Repeat until found', steps: ['Check middle', 'Keep one half', 'Check again'], activeStepIndex: 1 },
        { type: 'concept_map', title: 'Why it is efficient', nodes: [{ id: 'list', label: 'Sorted list' }, { id: 'half', label: 'Half remains' }, { id: 'small', label: 'Smaller search' }], connections: [{ from: 'list', to: 'half', label: 'discard half' }, { from: 'half', to: 'small', label: 'repeat' }] },
        { type: 'array_search', title: 'The target is found', items: ['4', '9', '13', '21', '28'], highlightIndexes: [2], pointers: [{ index: 2, label: 'target' }] },
      ]), usage: { inputTokens: null, outputTokens: null } };
    }

    const words = input.description.trim().split(/\s+/u).slice(0, 45).join(' ');
    const parts = [
      `Start with the main idea: ${words}.`,
      'Break the idea into a few clear parts and notice how each part connects to the next.',
      'Use a simple example to make the first important detail easier to picture.',
      'Look at what changes when the next step happens, and explain why that change matters.',
      'Bring the parts together and restate the central lesson in plain language.',
      'End with one useful takeaway the viewer can remember and apply.',
    ];
    return { output: makeScenes(input, parts, [
      { type: 'title_card', title: 'A clear explanation', subtitle: 'From idea to takeaway' },
      { type: 'concept_map', title: 'The main parts', nodes: [{ id: 'idea', label: 'Main idea' }, { id: 'part-a', label: 'Part one' }, { id: 'part-b', label: 'Part two' }], connections: [{ from: 'idea', to: 'part-a' }, { from: 'part-a', to: 'part-b' }], highlightNodeIds: ['idea'] },
      { type: 'process_flow', title: 'Make it concrete', steps: ['Introduce', 'Show an example', 'Explain'], activeStepIndex: 1 },
      { type: 'concept_map', title: 'Notice the change', nodes: [{ id: 'before', label: 'Before' }, { id: 'change', label: 'Change' }, { id: 'after', label: 'After' }], connections: [{ from: 'before', to: 'change' }, { from: 'change', to: 'after' }], highlightNodeIds: ['change'] },
      { type: 'process_flow', title: 'Connect each part', steps: ['Idea', 'Example', 'Meaning'], activeStepIndex: 2 },
      { type: 'title_card', title: 'One useful takeaway', subtitle: 'Remember the central lesson' },
    ]), usage: { inputTokens: null, outputTokens: null } };
  }
}

export const localMockPlanGenerator = new LocalMockPlanGenerator();
