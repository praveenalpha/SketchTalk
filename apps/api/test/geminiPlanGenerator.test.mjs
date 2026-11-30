import { deepEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { parsePlanDraft } from '@sketchtalk/contracts/planPolicy';
import { crowActionIds, crowActionProps, elephantActionIds, elephantActionProps, storyActionIds } from '@sketchtalk/contracts/scenePolicy';
import { GeminiPlanGenerator } from '../src/plans/GeminiPlanGenerator.ts';
import { LocalMockPlanGenerator } from '../src/plans/LocalMockPlanGenerator.ts';
import { isCrowFable } from '../src/plans/crowFablePlan.ts';

const storyVisual = {
  type: 'story_scene',
  title: 'Pip helps the flowers',
  environment: 'garden',
  action: 'help',
  prop: 'flower',
  characters: [{ type: 'child', name: 'Pip', emotion: 'kind' }],
};

async function generateFromResponse(t, output, description, targetDurationSeconds = 30) {
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }],
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 200 },
  }));
  const generator = new GeminiPlanGenerator('mock-key');
  const result = await generator.generate({ description, targetDurationSeconds });
  equal(request.mock.callCount(), 1);
  return { generator, output: result.output, body: JSON.parse(request.mock.calls[0].arguments[1].body) };
}

function generateFromVisuals(t, visuals, targetDurationSeconds = 30) {
  const narrationText = 'Pip helps the thirsty flowers.';
  const scenes = visuals.map((visual) => ({
    durationSeconds: targetDurationSeconds / visuals.length, narrationText, captionText: 'Pip helps the flowers', visual,
  }));
  return generateFromResponse(t, { scenes }, narrationText, targetDurationSeconds);
}

test('Gemini action phrases keep their leading action', async (t) => {
  const phrases = [
    ['help the flowers', 'help'],
    ['  Helping a friend  ', 'help'],
    ['assist-the-robot', 'help'],
    ['walk to help the crow', 'walk'],
    ['pour water on the flowers', 'pour'],
    ['celebrate the garden growing', 'celebrate'],
  ];
  const visuals = phrases.map(([action]) => ({ ...storyVisual, action, nodes: [], unsupportedKey: 'discard' }));
  const { output } = await generateFromVisuals(t, visuals);
  const plan = parsePlanDraft(output, 30);
  deepEqual(plan.scenes.map((scene) => scene.visual), phrases.map(([, action]) => ({ ...storyVisual, action })));
});

test('Gemini uses the shared exact action enums and the new prompt version', async (t) => {
  const actions = storyActionIds.filter((action) => !Object.hasOwn(crowActionProps, action) && !Object.hasOwn(elephantActionProps, action));
  const visuals = actions.map((action) => ({ ...storyVisual, action }));
  const { generator, output, body } = await generateFromVisuals(t, visuals, 90);
  const plan = parsePlanDraft(output, 90);
  deepEqual(plan.scenes.map((scene) => scene.visual.action), actions);
  equal(generator.promptVersion, 'scene-plan-v6');
  const config = body.generationConfig;
  const story = config.responseSchema.properties.scenes.items.properties.visual.anyOf
    .find(({ properties }) => properties.type.enum.includes('story_scene'));
  deepEqual(story.properties.action.enum, storyActionIds);
  equal(story.required.includes('characters'), true);
  equal(config.maxOutputTokens, 8192);
  equal(body.systemInstruction.parts[0].text.includes('exact enum value'), true);
  equal(body.systemInstruction.parts[0].text.includes('one visible action or change'), true);
  equal(body.systemInstruction.parts[0].text.includes('8 to 10 for 90 seconds'), true);
});

test('Gemini crow storyboard uses the matching prop and motion for every shot', async (t) => {
  const visuals = crowActionIds.map((action) => ({
    ...storyVisual,
    action: action === 'pick_up' ? 'Picks up a pebble' : action,
    prop: crowActionProps[action],
    characters: [{ type: 'crow', name: 'Crow', emotion: 'curious' }],
  }));
  const { output } = await generateFromVisuals(t, visuals);
  deepEqual(parsePlanDraft(output, 30).scenes.map((scene) => scene.visual.action), crowActionIds);
});

test('the crow fable uses trusted shots even when Gemini returns only scene text', async (t) => {
  const description = 'The Thirsty Crow and the Pot of Water';
  const scenes = crowActionIds.map((action) => ({ narrationText: `Narration for ${action}.`, captionText: action }));
  const { output, body } = await generateFromResponse(t, { scenes }, description, 60);
  const plan = parsePlanDraft(output, 60);
  const mock = await new LocalMockPlanGenerator().generate({ description, targetDurationSeconds: 60 });
  deepEqual(plan.scenes.map(({ visual }) => visual), mock.output.scenes.map(({ visual }) => visual));
  deepEqual(plan.scenes.map(({ durationSeconds }) => durationSeconds), [8, 8, 10, 8, 16, 10]);
  deepEqual(plan.scenes.map(({ narrationText }) => narrationText), scenes.map(({ narrationText }) => narrationText));
  equal(plan.scriptText, scenes.map(({ narrationText }) => narrationText).join(' '));
  deepEqual(body.generationConfig.responseSchema.properties.scenes.items.required, ['narrationText', 'captionText']);
  equal(body.generationConfig.responseSchema.properties.scenes.maxItems, 6);
});

test('incomplete crow narration uses the built-in fable script', async (t) => {
  const description = 'The Thirsty Crow';
  const { output } = await generateFromResponse(t, { scenes: [{ narrationText: 'An incomplete response.' }] }, description);
  const mock = await new LocalMockPlanGenerator().generate({ description, targetDurationSeconds: 30 });
  deepEqual(output, mock.output);
});

test('The Heavy Lift keeps its elephant and five animated beats with either planner', async (t) => {
  const description = 'An elephant tries balloons and wings to fly, then uses his trunk to build a bridge over a canyon.';
  const scenes = elephantActionIds.map((action) => ({ narrationText: `Narration for ${action}.`, captionText: action }));
  const { output, body } = await generateFromResponse(t, { scenes }, description);
  const mock = await new LocalMockPlanGenerator().generate({ description, targetDurationSeconds: 30 });
  const plan = parsePlanDraft(output, 30);
  deepEqual(plan.scenes.map(({ visual }) => visual), mock.output.scenes.map(({ visual }) => visual));
  deepEqual(plan.scenes.map(({ durationSeconds }) => durationSeconds), [5, 5, 5, 8, 7]);
  deepEqual(plan.scenes.map(({ visual }) => visual.characters[0].type), Array(5).fill('elephant'));
  deepEqual(plan.scenes.map(({ visual }) => visual.prop), elephantActionIds.map((action) => elephantActionProps[action]));
  equal(body.generationConfig.responseSchema.properties.scenes.maxItems, 5);
  plan.scenes[3].visual.characters[0].type = 'child';
  throws(() => parsePlanDraft({ scriptText: plan.scriptText, scenes: plan.scenes }, 30), /lead elephant/u);
});

test('an unrelated owl story stays on the general planner', async (t) => {
  const description = 'A young owl in the forest cannot hoot. The owl learns to hum instead.';
  const narrationText = 'An owl finds its voice by humming.';
  const scenes = [{ durationSeconds: 30, narrationText, captionText: 'The owl learns to hum', visual: storyVisual }];
  const { output, body } = await generateFromResponse(t, { scenes }, description);
  equal(JSON.parse(body.contents[0].parts[0].text).shots, undefined);
  equal(parsePlanDraft(output, 30).scriptText, narrationText);
  equal(isCrowFable('An owl and a crow collect pebbles near a garden.'), false);
  equal(isCrowFable('A clever crow discovers a pot of jam.'), false);
  equal(isCrowFable('A thirsty crow tips a pot to drink the water. No pebbles are used.'), false);
  equal(isCrowFable('A thirsty crow drops pebbles into a pot. The water rises.'), true);
});

test('an array diagram without annotations uses empty highlight and pointer lists', async (t) => {
  const visual = { type: 'array_search', title: 'A sorted list', items: ['1', '3', '5'] };
  const { output } = await generateFromVisuals(t, [visual]);
  deepEqual(parsePlanDraft(output, 30).scenes[0].visual, { ...visual, highlightIndexes: [], pointers: [] });
});

test('process diagrams accept a missing highlight or a one-based final step', async (t) => {
  const first = { type: 'process_flow', title: 'Search loop', steps: ['Check', 'Narrow', 'Repeat'] };
  const last = { ...first, activeStepIndex: 3 };
  const { output } = await generateFromVisuals(t, [first, last], 90);
  deepEqual(parsePlanDraft(output, 90).scenes.map(({ visual }) => visual), [
    { ...first, activeStepIndex: 0 }, { ...last, activeStepIndex: 2 },
  ]);
});

test('unsupported and missing story values reach the strict plan validator', async (t) => {
  const cases = [
    [{ action: 'hover' }, /Story action is unsupported/u],
    [{ action: 'hover to help the flowers' }, /Story action is unsupported/u],
    [{ action: 'fly', prop: 'none' }, /requires a single crow/u],
    [{ action: 'drop', characters: [{ type: 'crow', name: 'Crow', emotion: 'curious' }] }, /requires its matching prop/u],
    [{ action: 'being helpful' }, /Story action is unsupported/u],
    [{ action: undefined }, /Story action is unsupported/u],
    [{ prop: 'twig' }, /Story prop is unsupported/u],
    [{ environment: 'mountain' }, /Story environment is unsupported/u],
    [{ characters: [] }, /characters must contain/u],
    [{ characters: [{ type: 'dragon', name: 'Pip', emotion: 'kind' }] }, /Story character type is unsupported/u],
  ];
  for (const [overrides, message] of cases) {
    await t.test(JSON.stringify(overrides), async (scenario) => {
      const { output } = await generateFromVisuals(scenario, [{ ...storyVisual, ...overrides }]);
      throws(() => parsePlanDraft(output, 30), message);
    });
  }
});
