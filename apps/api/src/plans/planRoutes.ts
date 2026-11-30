import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { isNarrationTimingMismatch, parsePlanDraft, parsePlanResource } from '@sketchtalk/contracts/planPolicy';
import { sceneSchemaVersion, type PlanScene } from '@sketchtalk/contracts/scenePolicy';
import type { ParsedPlanDraft, PlanResource } from '@sketchtalk/contracts/planPolicy';
import { requireAuthenticatedUser } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';
import { getPlanGenerator } from './planGeneratorProvider.js';
import type { PlanGenerationResult, PlanGenerator } from './PlanGenerator.js';
import { computePlanContentHash } from './planHash.js';
import { generateArtworkPlan, getArtworkMode, UnsupportedArtworkBrief } from '../artwork/provider.js';
import { saveArtwork, removeArtwork } from '../artwork/storage.js';
import { parseArtworkManifest } from '@sketchtalk/contracts/artworkPolicy';
import { artworkDigest } from '../artwork/imageFiles.js';
import { recordProductEvent } from '../analytics/productEvents.js';

const projectIdPattern = /^prj_[A-Za-z0-9_-]{16}$/u;
const briefVersionIdPattern = /^brf_[A-Za-z0-9_-]{16}$/u;
const reviewIdPattern = /^rev_[A-Za-z0-9_-]{16}$/u;
const planIdPattern = /^pln_[A-Za-z0-9_-]{16}$/u;

function notFound(): ApiError { return new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.'); }
function unavailable(): ApiError { return new ApiError(503, 'firestore_unavailable', 'Database unavailable', 'The plan could not be saved or loaded right now.'); }
function validation(detail: string): ApiError { return new ApiError(422, 'validation_failed', 'Validation failed', detail); }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function id(prefix: 'pln' | 'use'): string { return `${prefix}_${randomBytes(12).toString('base64url')}`; }

function toResource(planId: string, data: Record<string, unknown>): PlanResource {
  const createdAt = data.createdAt instanceof Timestamp ? data.createdAt.toDate().toISOString() : null;
  const approvedAt = data.approvedAt === null ? null : data.approvedAt instanceof Timestamp ? data.approvedAt.toDate().toISOString() : null;
  try {
    return parsePlanResource({
      id: planId,
      version: data.version,
      briefVersionId: data.briefVersionId,
      reviewId: data.reviewId,
      status: data.status,
      scriptText: data.scriptText,
      estimatedDurationSeconds: data.estimatedDurationSeconds,
      scenes: data.scenes,
      sceneSchemaVersion: data.sceneSchemaVersion,
      contentHash: data.contentHash,
      createdAt,
      approvedAt,
      modelProvider: data.modelProvider,
      modelId: data.modelId,
    });
  } catch {
    throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The saved plan could not be read.');
  }
}

function parseCreateBody(input: unknown): { briefVersionId?: string; reviewId?: string; force: boolean; artwork: boolean } {
  if (input === undefined) return { force: false, artwork: false };
  if (!isRecord(input) || Object.keys(input).some((key) => !['briefVersionId', 'reviewId', 'force', 'artwork'].includes(key))) {
    throw validation('Only briefVersionId, reviewId, force, and artwork are allowed.');
  }
  if (input.briefVersionId !== undefined && (typeof input.briefVersionId !== 'string' || !briefVersionIdPattern.test(input.briefVersionId))) throw validation('briefVersionId is invalid.');
  if (input.reviewId !== undefined && (typeof input.reviewId !== 'string' || !reviewIdPattern.test(input.reviewId))) throw validation('reviewId is invalid.');
  if (input.force !== undefined && typeof input.force !== 'boolean') throw validation('force must be true or false.');
  if (input.artwork !== undefined && typeof input.artwork !== 'boolean') throw validation('artwork must be true or false.');
  return {
    artwork: input.artwork === true,
    ...(typeof input.briefVersionId === 'string' ? { briefVersionId: input.briefVersionId } : {}),
    ...(typeof input.reviewId === 'string' ? { reviewId: input.reviewId } : {}),
    force: input.force === true,
  };
}

async function reserveLivePlan(
  projectRef: FirebaseFirestore.DocumentReference,
  versionId: string,
  uid: string,
  force: boolean,
  artworkMode: 'fixture' | 'gemini' | null,
): Promise<{ requestRef: FirebaseFirestore.DocumentReference; usageRef: FirebaseFirestore.DocumentReference; requestId: string; cachedPlanId: string | null }> {
  const db = getFirebaseAdminFirestore();
  const day = new Date().toISOString().slice(0, 10);
  const requestRef = projectRef.collection('planRequests').doc(artworkMode ? `${versionId}_artwork` : versionId);
  const usageRef = db.collection('users').doc(uid).collection(artworkMode ? 'artworkDailyUsage' : 'planDailyUsage').doc(day);
  const globalArtworkRef = artworkMode === 'gemini' ? db.collection('artworkDailyUsage').doc(day) : null;
  const requestId = randomBytes(12).toString('base64url');
  const cachedPlanId = await db.runTransaction(async (transaction): Promise<string | null> => {
    const [requestSnapshot, usageSnapshot] = await Promise.all([transaction.get(requestRef), transaction.get(usageRef)]);
    const global = globalArtworkRef ? await transaction.get(globalArtworkRef) : null;
    const current = requestSnapshot.data();
    const leaseActive = current?.status === 'running' && current.leaseUntil instanceof Timestamp && current.leaseUntil.toMillis() > Date.now();
    if (leaseActive) {
      throw new ApiError(409, 'plan_in_progress', 'Plan generation in progress', 'A plan for this brief is already being created. Try again shortly.');
    }
    if (!force && current?.status === 'completed' && typeof current.planId === 'string') return current.planId;
    const usage = usageSnapshot.data();
    const successes = typeof usage?.successes === 'number' && Number.isSafeInteger(usage.successes) && usage.successes >= 0 ? usage.successes : 0;
    const storedInFlight = typeof usage?.inFlight === 'number' && Number.isSafeInteger(usage.inFlight) && usage.inFlight >= 0 ? usage.inFlight : 0;
    const previousExpiredReservation = current?.status === 'running' && !leaseActive;
    const inFlight = Math.max(0, storedInFlight - (previousExpiredReservation ? 1 : 0));
    const attempts = typeof usage?.attempts === 'number' && Number.isSafeInteger(usage.attempts) && usage.attempts >= 0 ? usage.attempts : 0;
    if (successes + inFlight >= 5) throw new ApiError(429, 'plan_daily_limit', 'Daily plan limit reached', 'You have reached today’s live plan generation limit. Try again tomorrow.');
    if (globalArtworkRef && (attempts >= 1 || (Number(global?.get('attempts')) || 0) >= 6)) {
      throw new ApiError(429, 'artwork_daily_limit', 'Daily artwork limit reached', 'Generated artwork has reached its daily request limit. Try again tomorrow.');
    }
    if (globalArtworkRef) transaction.set(globalArtworkRef, { attempts: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    if (attempts >= 20) throw new ApiError(429, 'plan_daily_attempt_limit', 'Daily attempt limit reached', 'Live plan generation is temporarily limited after repeated attempts. Try again tomorrow.');
    transaction.set(usageRef, { successes, inFlight: inFlight + 1, attempts: attempts + 1, updatedAt: FieldValue.serverTimestamp() });
    transaction.set(requestRef, {
      status: 'running', requestId, briefVersionId: versionId,
      leaseUntil: Timestamp.fromMillis(Date.now() + (artworkMode ? 240_000 : 60_000)),
      startedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
    return null;
  });
  return { requestRef, usageRef, requestId, cachedPlanId };
}

async function releaseLivePlan(
  reservation: { requestRef: FirebaseFirestore.DocumentReference; usageRef: FirebaseFirestore.DocumentReference; requestId: string },
): Promise<void> {
  const db = getFirebaseAdminFirestore();
  await db.runTransaction(async (transaction) => {
    const [requestSnapshot, usageSnapshot] = await Promise.all([
      transaction.get(reservation.requestRef), transaction.get(reservation.usageRef),
    ]);
    if (requestSnapshot.data()?.requestId !== reservation.requestId || requestSnapshot.data()?.status !== 'running') return;
    const data = usageSnapshot.data();
    const inFlight = typeof data?.inFlight === 'number' ? data.inFlight : 0;
    transaction.update(reservation.requestRef, { status: 'failed', safeErrorCode: 'provider_failed', updatedAt: FieldValue.serverTimestamp() });
    transaction.update(reservation.usageRef, { inFlight: Math.max(0, inFlight - 1), updatedAt: FieldValue.serverTimestamp() });
  });
}

function artworkIdentity(scenes: readonly PlanScene[]): string {
  return JSON.stringify(scenes.flatMap(({ sceneId, visual }) => visual.type === 'artwork_scene'
    ? [[sceneId, visual.artworkSetId, visual.artworkHash, visual.beat]] : []));
}

export function registerPlanRoutes(app: FastifyInstance): void {
  app.post<{ Params: { projectId: string } }>('/v1/projects/:projectId/plans', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const projectId = request.params.projectId;
    if (!projectIdPattern.test(projectId)) throw notFound();
    const body = parseCreateBody(request.body);
    const artworkMode = body.artwork ? getArtworkMode() : null;
    if (body.artwork && !artworkMode) throw new ApiError(503, 'artwork_unavailable', 'Artwork unavailable', 'Generated artwork is not enabled on this server.');
    const setId = artworkMode ? `art_${randomBytes(12).toString('base64url')}` : null;
    const db = getFirebaseAdminFirestore();
    const projectRef = db.collection('users').doc(user.uid).collection('projects').doc(projectId);
    let projectData: FirebaseFirestore.DocumentData;
    let briefVersionId: string;
    let duration: 30 | 60 | 90;
    let description: string;
    let reviewContext: string | undefined;
    let expectedLatestPlanId: string | null;
    try {
      const snapshot = await projectRef.get();
      if (!snapshot.exists) throw notFound();
      projectData = snapshot.data()!;
      if (projectData.ownerUid !== user.uid || projectData.isDeleted !== false) throw notFound();
      expectedLatestPlanId = typeof projectData.latestPlanId === 'string' ? projectData.latestPlanId : null;
      briefVersionId = projectData.currentBriefVersionId;
      if (body.briefVersionId && body.briefVersionId !== briefVersionId) throw new ApiError(409, 'stale_brief', 'Brief changed', 'Reopen the current brief before creating a plan.');
      if (typeof briefVersionId !== 'string' || !briefVersionIdPattern.test(briefVersionId)) throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The current brief could not be read.');
      if (projectData.targetDurationSeconds !== 30 && projectData.targetDurationSeconds !== 60 && projectData.targetDurationSeconds !== 90) throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The project settings could not be read.');
      duration = projectData.targetDurationSeconds;
      if (artworkMode && duration !== 30) throw validation('Generated artwork is available for 30-second projects.');
      const briefSnapshot = await projectRef.collection('briefVersions').doc(briefVersionId).get();
      if (!briefSnapshot.exists || briefSnapshot.get('revision') !== projectData.currentBriefRevision) throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The current brief could not be read.');
      description = briefSnapshot.get('description');
      if (typeof description !== 'string') throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The current brief could not be read.');
      if (body.reviewId) {
        const reviewSnapshot = await projectRef.collection('reviews').doc(body.reviewId).get();
        const review = reviewSnapshot.data();
        if (!reviewSnapshot.exists || !review || review.createdBy !== user.uid) throw notFound();
        if (review.briefVersionId !== briefVersionId) throw new ApiError(409, 'stale_brief', 'Review is stale', 'Choose a review for the current brief version.');
        reviewContext = typeof review.summary === 'string' ? review.summary : undefined;
      }
      if (!body.force && expectedLatestPlanId) {
        const cachedSnapshot = await projectRef.collection('plans').doc(expectedLatestPlanId).get();
        if (cachedSnapshot.exists && cachedSnapshot.get('briefVersionId') === briefVersionId) {
          const cachedPlan = toResource(cachedSnapshot.id, cachedSnapshot.data()!);
          if (cachedPlan.scenes.some(({ visual }) => visual.type === 'artwork_scene') === body.artwork) {
            return reply.code(200).send({ plan: cachedPlan, cached: true, isCurrent: true });
          }
        }
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'plan_context_load_failed' }, 'Plan context could not be loaded');
      throw unavailable();
    }

    let generator: PlanGenerator | null = null;
    try { if (!artworkMode) generator = getPlanGenerator(); } catch {
      throw new ApiError(503, 'plan_provider_unavailable', 'Plan generation unavailable', 'The plan generation service is not configured.');
    }
    const reservation = artworkMode || generator?.provider === 'google-gemini'
      ? await reserveLivePlan(projectRef, briefVersionId, user.uid, body.force || Boolean(expectedLatestPlanId), artworkMode).catch((error: unknown) => {
        if (error instanceof ApiError) throw error;
        request.log.error({ code: 'plan_quota_reservation_failed' }, 'Plan usage could not be reserved');
        throw unavailable();
      })
      : null;
    if (reservation?.cachedPlanId) {
      try {
        const cachedSnapshot = await projectRef.collection('plans').doc(reservation.cachedPlanId).get();
        if (cachedSnapshot.exists && cachedSnapshot.get('briefVersionId') === briefVersionId) {
          return reply.code(200).send({ plan: toResource(cachedSnapshot.id, cachedSnapshot.data()!), cached: true, isCurrent: true });
        }
        throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The cached plan could not be read.');
      } catch (error) {
        if (error instanceof ApiError) throw error;
        request.log.error({ code: 'plan_cache_load_failed' }, 'Cached plan could not be loaded');
        throw unavailable();
      }
    }
    let generated: PlanGenerationResult;
    let artwork: Awaited<ReturnType<typeof generateArtworkPlan>> | undefined;
    const provider = artworkMode ? artworkMode === 'gemini' ? 'google-gemini-artwork' : 'fixture-artwork' : generator!.provider;
    try {
      if (artworkMode && setId) {
        artwork = await generateArtworkPlan(artworkMode, description, setId, reviewContext);
        generated = { output: artwork.output, usage: { inputTokens: null, outputTokens: null } };
      } else {
        generated = await generator!.generate({ description, targetDurationSeconds: duration, ...(reviewContext ? { reviewContext } : {}) });
      }
    } catch (error) {
      if (reservation) await releaseLivePlan(reservation).catch(() => undefined);
      if (error instanceof UnsupportedArtworkBrief) {
        throw new ApiError(422, 'artwork_brief_unsupported', 'Artwork needs a focused brief',
          artworkMode === 'fixture' ? 'Local artwork testing uses the Mina and the Lantern brief.' : 'Use one scene with a character who notices, reaches for, and lifts one handheld object.');
      }
      request.log.error({ code: 'plan_provider_failed', provider }, 'Plan generation failed');
      if (artworkMode) throw new ApiError(502, 'artwork_output_invalid', 'Artwork could not be prepared', 'The artwork did not produce usable pose and grip layers. Your saved plan is still available.');
      throw new ApiError(503, 'plan_provider_unavailable', 'Plan generation unavailable', 'We could not create a plan right now. Please try again.');
    }
    const modelId = artwork?.modelId ?? generator!.modelId;
    const promptVersion = artwork ? 'artwork-plan-v1' : generator!.promptVersion;
    let parsed: ParsedPlanDraft;
    try { parsed = parsePlanDraft(generated.output, duration); } catch {
      if (reservation) await releaseLivePlan(reservation).catch(() => undefined);
      request.log.error({ code: 'plan_output_invalid', provider, modelId }, 'Plan provider output failed schema validation');
      throw new ApiError(502, 'plan_output_invalid', 'Plan could not be created', 'The generated plan did not meet the required format. Please try again.');
    }

    const planId = id('pln');
    const planRef = projectRef.collection('plans').doc(planId);
    const usageRef = reservation ? projectRef.collection('usageEvents').doc(id('use')) : null;
    const estimatedCostUsd = generated.usage.inputTokens !== null && generated.usage.outputTokens !== null
      ? (generated.usage.inputTokens * 0.3 + generated.usage.outputTokens * 2.5) / 1_000_000
      : 0;
    let isCurrent = false;
    let saved = false;
    try {
      if (artwork && setId) await saveArtwork(user.uid, projectId, setId, artwork.files);
      await db.runTransaction(async (transaction) => {
        const freshProject = await transaction.get(projectRef);
        const requestSnapshot = reservation ? await transaction.get(reservation.requestRef) : null;
        const quotaSnapshot = reservation ? await transaction.get(reservation.usageRef) : null;
        if (!freshProject.exists || freshProject.get('isDeleted') !== false || freshProject.get('ownerUid') !== user.uid) throw notFound();
        const data = freshProject.data()!;
        const counterRef = projectRef.collection('planVersionCounters').doc(briefVersionId);
        const counterSnapshot = await transaction.get(counterRef);
        const expectedPlanRef = expectedLatestPlanId ? projectRef.collection('plans').doc(expectedLatestPlanId) : null;
        const expectedPlanSnapshot = expectedPlanRef ? await transaction.get(expectedPlanRef) : null;
        isCurrent = data.currentBriefVersionId === briefVersionId
          && (typeof data.latestPlanId === 'string' ? data.latestPlanId : null) === expectedLatestPlanId;
        if (reservation && (!requestSnapshot || requestSnapshot.get('requestId') !== reservation.requestId || requestSnapshot.get('status') !== 'running')) {
          throw new ApiError(409, 'plan_reservation_lost', 'Plan reservation changed', 'The plan request expired. Please try again.');
        }
        const counterVersion = counterSnapshot.get('lastVersion');
        const legacyPlanVersion = expectedPlanSnapshot?.exists && expectedPlanSnapshot.get('briefVersionId') === briefVersionId
          && typeof expectedPlanSnapshot.get('version') === 'number'
          ? expectedPlanSnapshot.get('version') as number : 0;
        const lastVersion = typeof counterVersion === 'number' && Number.isSafeInteger(counterVersion) && counterVersion >= 0
          ? Math.max(counterVersion, legacyPlanVersion) : legacyPlanVersion;
        const version = lastVersion + 1;
        const contentHash = computePlanContentHash(briefVersionId, data.visualStyleId, parsed.scriptText, parsed.scenes);
        const oldPlanRef = typeof data.latestPlanId === 'string' ? projectRef.collection('plans').doc(data.latestPlanId) : null;
        const oldPlanSnapshot = oldPlanRef && isCurrent ? await transaction.get(oldPlanRef) : null;
        transaction.create(planRef, {
          version,
          briefVersionId,
          reviewId: body.reviewId ?? null,
          status: 'draft',
          scriptText: parsed.scriptText,
          estimatedDurationSeconds: parsed.estimatedDurationSeconds,
          scenes: parsed.scenes,
          sceneSchemaVersion,
          contentHash,
          modelProvider: provider,
          modelId,
          promptVersion,
          approvedAt: null,
          approvedBy: null,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: user.uid,
        });
        if (artwork && setId) transaction.create(projectRef.collection('artworkSets').doc(setId), {
          briefVersionId, artworkHash: artwork.artworkHash, manifest: artwork.manifest, createdAt: FieldValue.serverTimestamp(),
        });
        transaction.set(counterRef, { briefVersionId, lastVersion: version, updatedAt: FieldValue.serverTimestamp() });
        if (isCurrent) {
          if (oldPlanRef && oldPlanSnapshot?.exists) transaction.update(oldPlanRef, { status: 'superseded' });
          transaction.update(projectRef, {
            latestPlanId: planId,
            approvedPlanId: null,
            currentGenerationId: null,
            workflowStage: 'plan_ready',
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        if (reservation && quotaSnapshot?.exists) {
          const quota = quotaSnapshot.data()!;
          transaction.update(reservation.requestRef, { status: 'completed', planId, updatedAt: FieldValue.serverTimestamp() });
          transaction.update(reservation.usageRef, {
            successes: (typeof quota.successes === 'number' ? quota.successes : 0) + 1,
            inFlight: Math.max(0, (typeof quota.inFlight === 'number' ? quota.inFlight : 0) - 1),
            updatedAt: FieldValue.serverTimestamp(),
          });
          if (usageRef) transaction.create(usageRef, {
            generationId: null,
            operation: artwork ? 'artwork_generation' : 'plan_generation',
            provider,
            modelOrVoiceId: modelId,
            inputTokens: generated.usage.inputTokens,
            outputTokens: generated.usage.outputTokens,
            characters: null,
            computeMillis: null,
            estimatedCostUsd: artworkMode === 'gemini' ? null : estimatedCostUsd,
            ...(artworkMode ? { imageRequests: artworkMode === 'gemini' ? 3 : 0 } : {}),
            actualCostUsd: null,
            currency: 'USD',
            status: 'succeeded',
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      });
      saved = true;
      const snapshot = await planRef.get();
      const resource = toResource(planId, snapshot.data()!);
      return reply.code(201).send({ plan: resource, cached: false, isCurrent });
    } catch (error) {
      if (reservation) await releaseLivePlan(reservation).catch(() => undefined);
      if (artwork && setId && !saved) {
        // A lost transaction response may hide a successful commit. Check before removing private art.
        const persisted = await planRef.get().catch(() => null);
        if (persisted && !persisted.exists) await removeArtwork(user.uid, projectId, setId).catch(() => undefined);
      }
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'plan_save_failed' }, 'Generated plan could not be saved');
      throw unavailable();
    }
  });

  app.get<{ Params: { projectId: string; planId: string } }>('/v1/projects/:projectId/plans/:planId', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId, planId } = request.params;
    if (!projectIdPattern.test(projectId) || !planIdPattern.test(planId)) throw notFound();
    const projectRef = getFirebaseAdminFirestore().collection('users').doc(user.uid).collection('projects').doc(projectId);
    try {
      const [project, plan] = await Promise.all([projectRef.get(), projectRef.collection('plans').doc(planId).get()]);
      if (!project.exists || project.get('ownerUid') !== user.uid || project.get('isDeleted') !== false || !plan.exists || plan.get('createdBy') !== user.uid) throw notFound();
      return reply.code(200).send({ plan: toResource(planId, plan.data()!), isCurrent: project.get('currentBriefVersionId') === plan.get('briefVersionId') });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'plan_load_failed' }, 'Plan could not be loaded');
      throw unavailable();
    }
  });

  app.post<{ Params: { projectId: string; planId: string } }>('/v1/projects/:projectId/plans/:planId/revisions', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId, planId } = request.params;
    if (!projectIdPattern.test(projectId) || !planIdPattern.test(planId)) throw notFound();
    const body = request.body;
    if (!isRecord(body) || Object.keys(body).some((key) => !['expectedVersion', 'scriptText', 'scenes'].includes(key))
      || typeof body.expectedVersion !== 'number' || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1) throw validation('expectedVersion, scriptText, and scenes are required.');
    const projectRef = getFirebaseAdminFirestore().collection('users').doc(user.uid).collection('projects').doc(projectId);
    const newPlanId = id('pln');
    const newPlanRef = projectRef.collection('plans').doc(newPlanId);
    try {
      await getFirebaseAdminFirestore().runTransaction(async (transaction) => {
        const projectSnapshot = await transaction.get(projectRef);
        const oldPlanRef = projectRef.collection('plans').doc(planId);
        const oldPlanSnapshot = await transaction.get(oldPlanRef);
        if (!projectSnapshot.exists || !oldPlanSnapshot.exists) throw notFound();
        const project = projectSnapshot.data()!;
        const old = oldPlanSnapshot.data()!;
        const counterRef = projectRef.collection('planVersionCounters').doc(old.briefVersionId);
        const counterSnapshot = await transaction.get(counterRef);
        if (project.ownerUid !== user.uid || project.isDeleted !== false || old.createdBy !== user.uid) throw notFound();
        if (project.latestPlanId !== planId || old.briefVersionId !== project.currentBriefVersionId) throw new ApiError(409, 'stale_plan', 'Plan changed', 'Reload the current plan before saving edits.');
        if (body.expectedVersion !== old.version) throw new ApiError(409, 'stale_plan', 'Plan changed', 'This plan was updated elsewhere. Reload it and apply your edits to the current version.');
        let parsed: ParsedPlanDraft;
        try { parsed = parsePlanDraft({ scriptText: body.scriptText, scenes: body.scenes }, project.targetDurationSeconds); }
        catch (error) { throw validation(error instanceof Error ? error.message : 'The plan is invalid.'); }
        if (artworkIdentity(parsed.scenes) !== artworkIdentity(old.scenes as PlanScene[])) throw validation('Artwork references can only be set by creating an artwork draft.');
        const storedVersion = typeof counterSnapshot.get('lastVersion') === 'number' && Number.isSafeInteger(counterSnapshot.get('lastVersion'))
          ? counterSnapshot.get('lastVersion') as number : 0;
        const version = Math.max(old.version, storedVersion) + 1;
        const contentHash = computePlanContentHash(old.briefVersionId, project.visualStyleId, parsed.scriptText, parsed.scenes);
        transaction.update(oldPlanRef, { status: 'superseded' });
        transaction.create(newPlanRef, {
          version, briefVersionId: old.briefVersionId, reviewId: old.reviewId ?? null, status: 'draft',
          scriptText: parsed.scriptText, estimatedDurationSeconds: parsed.estimatedDurationSeconds,
          scenes: parsed.scenes, sceneSchemaVersion, contentHash,
          modelProvider: null, modelId: null, promptVersion: null,
          approvedAt: null, approvedBy: null, createdAt: FieldValue.serverTimestamp(), createdBy: user.uid,
        });
        transaction.set(counterRef, { briefVersionId: old.briefVersionId, lastVersion: version, updatedAt: FieldValue.serverTimestamp() });
        transaction.update(projectRef, {
          latestPlanId: newPlanId,
          approvedPlanId: null,
          currentGenerationId: null,
          workflowStage: 'plan_ready',
          updatedAt: FieldValue.serverTimestamp(),
        });
        return null;
      });
      const snapshot = await newPlanRef.get();
      return reply.code(201).send({ plan: toResource(newPlanId, snapshot.data()!), isCurrent: true });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'plan_revision_save_failed' }, 'Plan revision could not be saved');
      throw unavailable();
    }
  });

  app.post<{ Params: { projectId: string; planId: string } }>('/v1/projects/:projectId/plans/:planId/approve', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId, planId } = request.params;
    if (!projectIdPattern.test(projectId) || !planIdPattern.test(planId)) throw notFound();
    const body = request.body;
    if (!isRecord(body) || Object.keys(body).some((key) => !['contentHash', 'acknowledgeNarrationTimingMismatch'].includes(key))
      || typeof body.contentHash !== 'string' || !/^sha256:[a-f0-9]{64}$/u.test(body.contentHash)
      || (body.acknowledgeNarrationTimingMismatch !== undefined && typeof body.acknowledgeNarrationTimingMismatch !== 'boolean')) {
      throw validation('contentHash is required; acknowledgeNarrationTimingMismatch must be true or false when supplied.');
    }
    const projectRef = getFirebaseAdminFirestore().collection('users').doc(user.uid).collection('projects').doc(projectId);
    const planRef = projectRef.collection('plans').doc(planId);
    try {
      await getFirebaseAdminFirestore().runTransaction(async (transaction) => {
        const [projectSnapshot, planSnapshot] = await Promise.all([transaction.get(projectRef), transaction.get(planRef)]);
        if (!projectSnapshot.exists || projectSnapshot.get('ownerUid') !== user.uid || projectSnapshot.get('isDeleted') !== false || !planSnapshot.exists || planSnapshot.get('createdBy') !== user.uid) throw notFound();
        if (projectSnapshot.get('latestPlanId') !== planId || projectSnapshot.get('currentBriefVersionId') !== planSnapshot.get('briefVersionId')) throw new ApiError(409, 'stale_plan', 'Plan changed', 'Only the current plan for the current brief can be approved.');
        const project = projectSnapshot.data()!;
        const plan = planSnapshot.data()!;
        let validatedDraft: ParsedPlanDraft;
        try {
          if (plan.sceneSchemaVersion !== sceneSchemaVersion || typeof project.visualStyleId !== 'string') throw new Error('Plan version is invalid.');
          validatedDraft = parsePlanDraft({ scriptText: plan.scriptText, scenes: plan.scenes }, project.targetDurationSeconds);
        } catch {
          throw new ApiError(409, 'plan_hash_mismatch', 'Plan changed', 'The saved plan no longer matches its integrity hash. Create or save a new plan version.');
        }
        const firstVisual = validatedDraft.scenes[0]?.visual;
        if (firstVisual?.type === 'artwork_scene') {
          const artwork = await transaction.get(projectRef.collection('artworkSets').doc(firstVisual.artworkSetId));
          try {
            if (artwork.get('briefVersionId') !== plan.briefVersionId || artwork.get('artworkHash') !== firstVisual.artworkHash
              || artworkDigest(JSON.stringify(parseArtworkManifest(artwork.get('manifest')))) !== firstVisual.artworkHash) throw new Error();
          } catch {
            throw new ApiError(409, 'artwork_changed', 'Artwork unavailable', 'Create a new artwork draft before approving the plan.');
          }
        }
        const recomputedHash = computePlanContentHash(plan.briefVersionId, project.visualStyleId, validatedDraft.scriptText, validatedDraft.scenes);
        if (plan.contentHash !== recomputedHash || body.contentHash !== recomputedHash) throw new ApiError(409, 'plan_hash_mismatch', 'Plan changed', 'This plan changed. Reload it before approving.');
        if (isNarrationTimingMismatch(validatedDraft.estimatedDurationSeconds, project.targetDurationSeconds)
          && body.acknowledgeNarrationTimingMismatch !== true) {
          throw new ApiError(422, 'narration_timing_acknowledgement_required', 'Narration timing needs review', 'The estimated narration is far from the selected video length. Adjust the script or scenes, or explicitly acknowledge the timing difference before approval.');
        }
        if (planSnapshot.get('status') !== 'draft') throw new ApiError(409, 'plan_not_draft', 'Plan cannot be approved', 'Only a draft plan can be approved.');
        transaction.update(planRef, { status: 'approved', approvedAt: FieldValue.serverTimestamp(), approvedBy: user.uid });
        transaction.update(projectRef, { approvedPlanId: planId, workflowStage: 'approved', updatedAt: FieldValue.serverTimestamp() });
      });
      const snapshot = await planRef.get();
      const resource = toResource(planId, snapshot.data()!);
      await recordProductEvent(getFirebaseAdminFirestore(), request.log, 'plan_approved', user.uid, projectId, {
        planVersion: resource.version,
        acknowledgeNarrationTimingMismatch: body.acknowledgeNarrationTimingMismatch === true,
      });
      return reply.code(200).send({ plan: resource, approvedAt: resource.approvedAt });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'plan_approval_failed' }, 'Plan approval failed');
      throw unavailable();
    }
  });
}
