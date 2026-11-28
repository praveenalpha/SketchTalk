import { defineConfig } from 'vite';
import motionCanvasPackage from '@motion-canvas/vite-plugin';
import ffmpegPackage from '@motion-canvas/ffmpeg';

// These CommonJS packages expose `default` from their entry point; unwrap it
// explicitly for Vite's ESM config loader.
const motionCanvas = (motionCanvasPackage as unknown as { default: typeof motionCanvasPackage }).default;
const ffmpeg = (ffmpegPackage as unknown as { default: typeof ffmpegPackage }).default;

export default defineConfig({
  plugins: [
    motionCanvas({ project: ['./src/love-story.ts', './src/technical-explainer.ts'] }),
    ffmpeg(),
  ],
  server: { host: '127.0.0.1', port: 9100, strictPort: true },
});
