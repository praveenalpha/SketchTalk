import { deepEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { parsePlanDraft } from '@sketchtalk/contracts/planPolicy';
import { crowActionIds, crowActionProps, storyActionIds } from '@sketchtalk/contracts/scenePolicy';
import { GeminiPlanGenerator } from '../src/plans/GeminiPlanGenerator.ts';

const storyVisual = {
  type: 'story_scene',
  title: 'Pip helps the flowers',
  environment: 'garden',
  action: 'help',
  prop: 'flower',
  characters: [{ type: 'child', name: 'Pip', emotion: 'kind' }],
};

async function generateFromVisuals(t, visuals, targetDurationSeconds = 30) {
  const narrationText = 'Pip helps the thirsty flowers.';
  const output = {
    scriptText: narrationText,
    scenes: visuals.map((visual, index) => ({
      sceneId: `scene-${index + 1}`,
      order: index + 1,
      durationSeconds: targetDurationSeconds / visuals.length,
      narrationText,
      captionText: 'Pip helps the flowers',
      visual,
    })),
  };
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }],
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 200 },
  }));
  const generator = new GeminiPlanGenerator('mock-key');
  const result = await generator.generate({ description: narrationText, targetDurationSeconds });
  equal(request.mock.callCount(), 1);
  return { generator, output: result.output, body: JSON.parse(request.mock.calls[0].arguments[1].body) };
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
  const { output, body } = await generateFromVisuals(t, visuals);
  const plan = parsePlanDraft(output, 30);
  deepEqual(plan.scenes.map((scene) => scene.visual), phrases.map(([, action]) => ({ ...storyVisual, action })));
  equal(body.generationConfig.responseSchema.properties.scenes.maxItems, 6);
});

test('Gemini uses the shared exact action enums and the new prompt version', async (t) => {
  const actions = storyActionIds.filter((action) => !Object.hasOwn(crowActionProps, action));
  const visuals = actions.map((action) => ({ ...storyVisual, action }));
  const { generator, output, body } = await generateFromVisuals(t, visuals, 90);
  const plan = parsePlanDraft(output, 90);
  deepEqual(plan.scenes.map((scene) => scene.visual.action), actions);
  equal(generator.promptVersion, 'scene-plan-v3');
  const config = body.generationConfig;
  deepEqual(config.responseSchema.properties.scenes.items.properties.visual.properties.action.enum, storyActionIds);
  equal(config.responseSchema.properties.scenes.maxItems, 10);
  equal(config.maxOutputTokens, 8192);
  equal(body.systemInstruction.parts[0].text.includes('exact enum value'), true);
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
