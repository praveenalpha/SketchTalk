export declare const sceneSchemaVersion: 1;

export declare const sceneVisualTypes: readonly ['title_card', 'concept_map', 'process_flow', 'array_search'];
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

export type SceneVisual = TitleCardVisual | ConceptMapVisual | ProcessFlowVisual | ArraySearchVisual;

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
