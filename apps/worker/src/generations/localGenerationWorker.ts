import { pathToFileURL } from 'node:url';
import { runLocalGenerationWorker } from './processGeneration.js';

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  void runLocalGenerationWorker().catch(() => {
    process.stderr.write('Local generation worker stopped unexpectedly.\n');
    process.exitCode = 1;
  });
}
