import { randomBytes } from 'node:crypto';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import type { FastifyBaseLogger } from 'fastify';

export type ProductEventName = 'project_created' | 'review_completed' | 'plan_approved' | 'video_generated' | 'video_downloaded' | 'video_feedback_submitted';
export type ProductEventProperties = Record<string, string | number | boolean | null>;

export async function recordProductEvent(
  firestore: Firestore,
  logger: FastifyBaseLogger,
  event: ProductEventName,
  ownerUid: string,
  projectId: string,
  properties: ProductEventProperties = {},
  generationId: string | null = null,
): Promise<void> {
  try {
    await firestore.collection('productEvents').doc(randomBytes(18).toString('base64url')).create({
      event, ownerUid, projectId, generationId, properties,
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 90 * 24 * 60 * 60_000),
    });
  } catch {
    // Funnel measurement is best-effort; never fail a user action because analytics is unavailable.
    logger.warn({ event: 'product_event_write_failed', code: 'analytics_write_failed', productEvent: event }, 'Product event could not be recorded.');
  }
}
