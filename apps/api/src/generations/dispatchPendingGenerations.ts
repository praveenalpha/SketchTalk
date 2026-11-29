import { pathToFileURL } from 'node:url';
import { dispatchPendingGenerationOutbox } from './outboxDispatcher.js';

export async function runGenerationOutboxDispatcher(): Promise<void> {
  const result = await dispatchPendingGenerationOutbox();
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (!result.configured || result.failed > 0) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  void runGenerationOutboxDispatcher().catch(() => {
    process.stderr.write('Generation outbox dispatch failed.\n');
    process.exitCode = 1;
  });
}
