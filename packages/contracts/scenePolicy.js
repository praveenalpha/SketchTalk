import { artworkBeats, artworkChecksumPattern, artworkSetIdPattern } from './artworkPolicy.js';

export const sceneSchemaVersion = 1;

export const sceneVisualTypes = Object.freeze([
  'title_card',
  'concept_map',
  'process_flow',
  'array_search',
  'story_scene',
  'artwork_scene',
]);

export const storyEnvironmentIds = Object.freeze(['forest', 'garden', 'pond', 'classroom', 'space', 'canyon']);
export const storyCharacterIds = Object.freeze(['squirrel', 'crow', 'firefly', 'child', 'robot', 'elephant']);
export const storyEmotionIds = Object.freeze(['curious', 'worried', 'happy', 'brave', 'kind']);
export const crowActionIds = Object.freeze(['fly', 'land', 'reach', 'pick_up', 'drop', 'drink']);
export const crowActionProps = Object.freeze({ fly: 'none', land: 'pot', reach: 'pot', pick_up: 'pebble', drop: 'pot', drink: 'pot' });
export const elephantActionIds = Object.freeze(['try_balloons', 'try_wings', 'notice_canyon', 'lift_log', 'cross_bridge']);
export const elephantActionProps = Object.freeze({ try_balloons: 'balloons', try_wings: 'wings', notice_canyon: 'none', lift_log: 'log', cross_bridge: 'bridge' });
export const storyActionIds = Object.freeze(['meet', 'think', 'walk', 'help', 'discover', 'celebrate', 'share', 'grow', 'search', 'pour', ...crowActionIds, ...elephantActionIds]);
export const storyPropIds = Object.freeze(['none', 'acorn', 'pot', 'pebble', 'book', 'flower', 'star', 'balloons', 'wings', 'log', 'bridge']);

export const sceneVisualLimits = Object.freeze({
  titleCodePoints: 80,
  subtitleCodePoints: 160,
  labelCodePoints: 48,
  nodeCount: 8,
  connectionCount: 10,
  flowStepCount: 6,
  arrayItemCount: 12,
  pointerCount: 3,
  storyCharacterCount: 2,
  sceneCount: 12,
  sceneNarrationCodePoints: 1600,
  captionCodePoints: 300,
  scriptCodePoints: 12_000,
});

export class SceneSchemaError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SceneSchemaError';
  }
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value, allowed) {
  return Object.keys(value).every((key) => allowed.has(key));
}

function text(value, field, maxCodePoints) {
  if (typeof value !== 'string') throw new SceneSchemaError(`${field} must be text.`);
  const normalized = value.trim();
  const count = Array.from(normalized).length;
  if (count < 1 || count > maxCodePoints) {
    throw new SceneSchemaError(`${field} must contain 1–${maxCodePoints} characters.`);
  }
  return normalized;
}

function id(value, field) {
  const normalized = text(value, field, 24);
  if (!/^[A-Za-z0-9_-]+$/u.test(normalized)) throw new SceneSchemaError(`${field} contains unsupported characters.`);
  return normalized;
}

function integer(value, field, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new SceneSchemaError(`${field} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function optionalSubtitle(value) {
  return value === undefined ? undefined : text(value, 'subtitle', sceneVisualLimits.subtitleCodePoints);
}

function parseTitleCard(input) {
  if (!hasOnlyKeys(input, new Set(['type', 'title', 'subtitle']))) throw new SceneSchemaError('Title card contains an unsupported field.');
  const title = text(input.title, 'title', sceneVisualLimits.titleCodePoints);
  const subtitle = optionalSubtitle(input.subtitle);
  return { type: 'title_card', title, ...(subtitle === undefined ? {} : { subtitle }) };
}

function parseConceptMap(input) {
  if (!hasOnlyKeys(input, new Set(['type', 'title', 'nodes', 'connections', 'highlightNodeIds']))) {
    throw new SceneSchemaError('Concept map contains an unsupported field.');
  }
  const title = text(input.title, 'title', sceneVisualLimits.titleCodePoints);
  if (!Array.isArray(input.nodes) || input.nodes.length < 2 || input.nodes.length > sceneVisualLimits.nodeCount) {
    throw new SceneSchemaError(`nodes must contain 2–${sceneVisualLimits.nodeCount} items.`);
  }
  const nodes = input.nodes.map((node) => {
    if (!isRecord(node) || !hasOnlyKeys(node, new Set(['id', 'label']))) throw new SceneSchemaError('Each concept-map node must contain only id and label.');
    return { id: id(node.id, 'node id'), label: text(node.label, 'node label', sceneVisualLimits.labelCodePoints) };
  });
  const nodeIds = new Set(nodes.map((node) => node.id));
  if (nodeIds.size !== nodes.length) throw new SceneSchemaError('Concept-map node IDs must be unique.');
  if (!Array.isArray(input.connections) || input.connections.length < 1 || input.connections.length > sceneVisualLimits.connectionCount) {
    throw new SceneSchemaError(`connections must contain 1–${sceneVisualLimits.connectionCount} items.`);
  }
  const connections = input.connections.map((connection) => {
    if (!isRecord(connection) || !hasOnlyKeys(connection, new Set(['from', 'to', 'label']))) {
      throw new SceneSchemaError('Each concept-map connection contains an unsupported field.');
    }
    const from = id(connection.from, 'connection from');
    const to = id(connection.to, 'connection to');
    if (!nodeIds.has(from) || !nodeIds.has(to) || from === to) throw new SceneSchemaError('Connections must link two different existing nodes.');
    const label = connection.label === undefined ? undefined : text(connection.label, 'connection label', sceneVisualLimits.labelCodePoints);
    return { from, to, ...(label === undefined ? {} : { label }) };
  });
  let highlightNodeIds;
  if (input.highlightNodeIds !== undefined) {
    if (!Array.isArray(input.highlightNodeIds) || input.highlightNodeIds.length > nodes.length) {
      throw new SceneSchemaError('highlightNodeIds must be an array of existing node IDs.');
    }
    highlightNodeIds = input.highlightNodeIds.map((value) => id(value, 'highlight node ID'));
    if (new Set(highlightNodeIds).size !== highlightNodeIds.length || highlightNodeIds.some((value) => !nodeIds.has(value))) {
      throw new SceneSchemaError('highlightNodeIds must contain unique existing node IDs.');
    }
  }
  return {
    type: 'concept_map', title, nodes, connections,
    ...(highlightNodeIds === undefined ? {} : { highlightNodeIds }),
  };
}

function parseProcessFlow(input) {
  if (!hasOnlyKeys(input, new Set(['type', 'title', 'steps', 'activeStepIndex']))) {
    throw new SceneSchemaError('Process flow contains an unsupported field.');
  }
  const title = text(input.title, 'title', sceneVisualLimits.titleCodePoints);
  if (!Array.isArray(input.steps) || input.steps.length < 2 || input.steps.length > sceneVisualLimits.flowStepCount) {
    throw new SceneSchemaError(`steps must contain 2–${sceneVisualLimits.flowStepCount} items.`);
  }
  const steps = input.steps.map((step) => text(step, 'step', sceneVisualLimits.labelCodePoints));
  const activeStepIndex = integer(input.activeStepIndex, 'activeStepIndex', 0, steps.length - 1);
  return { type: 'process_flow', title, steps, activeStepIndex };
}

function parseArraySearch(input) {
  if (!hasOnlyKeys(input, new Set(['type', 'title', 'items', 'highlightIndexes', 'pointers']))) {
    throw new SceneSchemaError('Array search contains an unsupported field.');
  }
  const title = text(input.title, 'title', sceneVisualLimits.titleCodePoints);
  if (!Array.isArray(input.items) || input.items.length < 2 || input.items.length > sceneVisualLimits.arrayItemCount) {
    throw new SceneSchemaError(`items must contain 2–${sceneVisualLimits.arrayItemCount} values.`);
  }
  const items = input.items.map((item) => text(item, 'array item', sceneVisualLimits.labelCodePoints));
  if (!Array.isArray(input.highlightIndexes) || input.highlightIndexes.length > items.length) {
    throw new SceneSchemaError('highlightIndexes must be an array of item indexes.');
  }
  const highlightIndexes = input.highlightIndexes.map((value) => integer(value, 'highlight index', 0, items.length - 1));
  if (new Set(highlightIndexes).size !== highlightIndexes.length) throw new SceneSchemaError('highlightIndexes must be unique.');
  if (!Array.isArray(input.pointers) || input.pointers.length > sceneVisualLimits.pointerCount) {
    throw new SceneSchemaError(`pointers must contain at most ${sceneVisualLimits.pointerCount} items.`);
  }
  const pointers = input.pointers.map((pointer) => {
    if (!isRecord(pointer) || !hasOnlyKeys(pointer, new Set(['index', 'label']))) {
      throw new SceneSchemaError('Each pointer must contain only index and label.');
    }
    return {
      index: integer(pointer.index, 'pointer index', 0, items.length - 1),
      label: text(pointer.label, 'pointer label', sceneVisualLimits.labelCodePoints),
    };
  });
  return { type: 'array_search', title, items, highlightIndexes, pointers };
}

function parseStoryScene(input) {
  const allowed = new Set(['type', 'title', 'environment', 'action', 'prop', 'characters']);
  if (!hasOnlyKeys(input, allowed)) throw new SceneSchemaError('Story scene contains an unsupported field.');
  const title = text(input.title, 'title', sceneVisualLimits.titleCodePoints);
  if (!storyEnvironmentIds.includes(input.environment)) throw new SceneSchemaError('Story environment is unsupported.');
  if (!storyActionIds.includes(input.action)) throw new SceneSchemaError('Story action is unsupported.');
  if (!storyPropIds.includes(input.prop)) throw new SceneSchemaError('Story prop is unsupported.');
  if (!Array.isArray(input.characters) || input.characters.length < 1 || input.characters.length > sceneVisualLimits.storyCharacterCount) {
    throw new SceneSchemaError(`characters must contain 1–${sceneVisualLimits.storyCharacterCount} items.`);
  }
  const characters = input.characters.map((character) => {
    if (!isRecord(character) || !hasOnlyKeys(character, new Set(['type', 'name', 'emotion']))) {
      throw new SceneSchemaError('Each story character contains an unsupported field.');
    }
    if (!storyCharacterIds.includes(character.type)) throw new SceneSchemaError('Story character type is unsupported.');
    if (!storyEmotionIds.includes(character.emotion)) throw new SceneSchemaError('Story emotion is unsupported.');
    return { type: character.type, name: text(character.name, 'character name', 24), emotion: character.emotion };
  });
  if (crowActionIds.includes(input.action)) {
    if (characters.length !== 1 || characters[0].type !== 'crow') {
      throw new SceneSchemaError('This action requires a single crow.');
    }
    if (input.prop !== crowActionProps[input.action]) {
      throw new SceneSchemaError('This crow action requires its matching prop.');
    }
  }
  if (elephantActionIds.includes(input.action)) {
    if (characters[0].type !== 'elephant' || input.environment !== 'canyon' || input.prop !== elephantActionProps[input.action]) {
      throw new SceneSchemaError('This shot requires a lead elephant, the canyon setting, and its matching object.');
    }
  }
  return { type: 'story_scene', title, environment: input.environment, action: input.action, prop: input.prop, characters };
}

function parseArtworkScene(input) {
  if (!hasOnlyKeys(input, new Set(['type', 'title', 'artworkSetId', 'artworkHash', 'beat']))
    || typeof input.artworkSetId !== 'string' || !artworkSetIdPattern.test(input.artworkSetId)
    || typeof input.artworkHash !== 'string' || !artworkChecksumPattern.test(input.artworkHash)
    || !artworkBeats.includes(input.beat)) throw new SceneSchemaError('Artwork scene references are invalid.');
  return { type: 'artwork_scene', title: text(input.title, 'title', sceneVisualLimits.titleCodePoints),
    artworkSetId: input.artworkSetId, artworkHash: input.artworkHash, beat: input.beat };
}

/** Validate and normalize an untrusted version-1 declarative scene visual. */
export function parseSceneVisual(input) {
  if (!isRecord(input) || typeof input.type !== 'string' || !sceneVisualTypes.includes(input.type)) {
    throw new SceneSchemaError('Scene visual type is unsupported.');
  }
  if (input.type === 'title_card') return parseTitleCard(input);
  if (input.type === 'concept_map') return parseConceptMap(input);
  if (input.type === 'process_flow') return parseProcessFlow(input);
  if (input.type === 'array_search') return parseArraySearch(input);
  if (input.type === 'artwork_scene') return parseArtworkScene(input);
  return parseStoryScene(input);
}

/** Validate one ordered scene record; scene durations are whole seconds. */
export function parseScene(input) {
  if (!isRecord(input) || !hasOnlyKeys(input, new Set([
    'sceneId', 'order', 'durationSeconds', 'narrationText', 'captionText', 'visual',
  ]))) throw new SceneSchemaError('Scene contains an unsupported field.');
  const sceneId = id(input.sceneId, 'sceneId');
  const order = integer(input.order, 'order', 1, sceneVisualLimits.sceneCount);
  const durationSeconds = integer(input.durationSeconds, 'durationSeconds', 1, 90);
  const narrationText = text(input.narrationText, 'narrationText', sceneVisualLimits.sceneNarrationCodePoints);
  const captionText = text(input.captionText, 'captionText', sceneVisualLimits.captionCodePoints);
  const visual = parseSceneVisual(input.visual);
  return { sceneId, order, durationSeconds, narrationText, captionText, visual };
}
