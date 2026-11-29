import { pathToFileURL } from 'node:url';
import { dispatchPendingGenerationOutbox } from './outboxDispatcher.js';

export async function runGenerationOutboxDispatcher(): Promise<void> {
  const result = await dispatchPendingGenerationOutbox();
  const severity = !result.configured || result.failed > 0 ? 'ERROR'
    : result.queueAgeThresholdExceeded ? 'WARNING' : 'INFO';
  process.stdout.write(`${JSON.stringify({ event: 'generation_outbox_dispatch', severity, ...result })}\n`);
  if (!result.configured || result.failed > 0 || result.queueAgeThresholdExceeded) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  void runGenerationOutboxDispatcher().catch(() => {
    process.stderr.write(`${JSON.stringify({ event: 'generation_outbox_dispatch', severity: 'ERROR', code: 'outbox_dispatcher_failed' })}\n`);
    process.exitCode = 1;
  });
}
