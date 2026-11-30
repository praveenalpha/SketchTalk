import type { ArtworkBeat } from './artworkPolicy.js';

export declare const sceneSchemaVersion: 1;

export declare const sceneVisualTypes: readonly ['title_card', 'concept_map', 'process_flow', 'array_search', 'story_scene', 'artwork_scene'];
export declare const storyEnvironmentIds: readonly ['forest', 'garden', 'pond', 'classroom', 'space', 'canyon'];
export declare const storyCharacterIds: readonly ['squirrel', 'crow', 'firefly', 'child', 'robot', 'elephant'];
export declare const storyEmotionIds: readonly ['curious', 'worried', 'happy', 'brave', 'kind'];
export declare const crowActionIds: readonly ['fly', 'land', 'reach', 'pick_up', 'drop', 'drink'];
export type CrowAction = (typeof crowActionIds)[number];
export declare const crowActionProps: Readonly<Record<CrowAction, 'none' | 'pot' | 'pebble'>>;
export declare const elephantActionIds: readonly ['try_balloons', 'try_wings', 'notice_canyon', 'lift_log', 'cross_bridge'];
export type ElephantAction = (typeof elephantActionIds)[number];
export declare const elephantActionProps: Readonly<Record<ElephantAction, 'balloons' | 'wings' | 'none' | 'log' | 'bridge'>>;
export declare const storyActionIds: readonly ['meet', 'think', 'walk', 'help', 'discover', 'celebrate', 'share', 'grow', 'search', 'pour', ...typeof crowActionIds, ...typeof elephantActionIds];
export declare const storyPropIds: readonly ['none', 'acorn', 'pot', 'pebble', 'book', 'flower', 'star', 'balloons', 'wings', 'log', 'bridge'];
export type SceneVisualType = (typeof sceneVisualTypes)[number];

export declare const sceneVisualLimits: Readonly<{
  titleCodePoints: 80;
  subtitleCodePoints: 160;
  labelCodePoints: 48;
  nodeCount: 8;
  connectionCount: 10;
  flowStepCount: 6;
  arrayItemCount: 12;
  pointerCount: 3;
  storyCharacterCount: 2;
  sceneCount: 12;
  sceneNarrationCodePoints: 1600;
  captionCodePoints: 300;
  scriptCodePoints: 12000;
}>;

export interface TitleCardVisual {
  type: 'title_card';
  title: string;
  subtitle?: string;
}

export interface ConceptMapVisual {
  type: 'concept_map';
  title: string;
  nodes: Array<{ id: string; label: string }>;
  connections: Array<{ from: string; to: string; label?: string }>;
  highlightNodeIds?: string[];
}

export interface ProcessFlowVisual {
  type: 'process_flow';
  title: string;
  steps: string[];
  activeStepIndex: number;
}

export interface ArraySearchVisual {
  type: 'array_search';
  title: string;
  items: string[];
  highlightIndexes: number[];
  pointers: Array<{ index: number; label: string }>;
}

export interface StorySceneVisual {
  type: 'story_scene';
  title: string;
  environment: (typeof storyEnvironmentIds)[number];
  action: (typeof storyActionIds)[number];
  prop: (typeof storyPropIds)[number];
  characters: Array<{ type: (typeof storyCharacterIds)[number]; name: string; emotion: (typeof storyEmotionIds)[number] }>;
}

export interface ArtworkSceneVisual {
  type: 'artwork_scene';
  title: string;
  artworkSetId: string;
  artworkHash: string;
  beat: ArtworkBeat;
}

export type SceneVisual = TitleCardVisual | ConceptMapVisual | ProcessFlowVisual | ArraySearchVisual | StorySceneVisual | ArtworkSceneVisual;

export interface PlanScene {
  sceneId: string;
  order: number;
  durationSeconds: number;
  narrationText: string;
  captionText: string;
  visual: SceneVisual;
}

export declare class SceneSchemaError extends Error {}
export declare function parseSceneVisual(input: unknown): SceneVisual;
export declare function parseScene(input: unknown): PlanScene;
