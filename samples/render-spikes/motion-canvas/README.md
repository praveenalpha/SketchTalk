# Motion Canvas renderer spike

An isolated Motion Canvas 3.17.2 prototype for comparing an animated story and a technical explainer. It does not change or connect the app's worker pipeline. Each project is authored as one declarative 2D scene with a 30-second timeline and can be exported as MP4 through the Motion Canvas FFmpeg exporter.

## Run locally

```sh
npm ci
npm run typecheck
npm run build
npm run serve
```

Open `http://127.0.0.1:9100/`, select `love-story` or `technical-explainer`, preview the timeline, and use the editor's video export panel. For a fair comparison with the existing sample, set 1280×720, 24fps, H.264/AAC, and a 30-second range. The initial Motion Canvas export default is not treated as the product decision; record the selected settings in the scorecard.

The export plugin bundles FFmpeg/ffprobe for this spike. This avoids requiring a system FFmpeg installation, but export still requires the editor UI and needs a user-accessible browser. The development environment in this task has local browser use disabled, so the projects were typechecked/built but no MP4 was exported here.

## Contents

- `src/scenes/love-story.tsx`: six beats for Lumi and Milo's story.
- `src/scenes/technical-explainer.tsx`: visual walkthrough of binary search on a sorted array.
- `src/love-story.ts` and `src/technical-explainer.ts`: editor project entries.
- `vite.config.ts`: Motion Canvas editor and FFmpeg export plugin.

The prototype uses hand-authored typed scene code as a renderer study. It is not yet an adapter from SketchTalk's validated `PlanResource` scene schema.

## Dependency review

The initial Vite 5 dependency tree had moderate/high advisories. Updating to Vite 6.4.6 cleared the current npm audit (zero vulnerabilities). Motion Canvas's Vite plugin 3.17.2 declares a peer range of Vite 4 or 5, so this spike pins Vite 6 with `legacy-peer-deps=true`; the production bundle builds, but the editor preview/export still needs a browser check. Do not adopt this combination in the product until that interaction is verified or the plugin publishes Vite 6 support.
