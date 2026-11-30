import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { generationErrorMessages, parseGenerationResource } from '@sketchtalk/contracts/generationPolicy';
import type { GenerationResource } from '@sketchtalk/contracts/generationPolicy';
import { estimateTtsCostMicros, usdAmountToMicros } from '@sketchtalk/contracts/generationCost';
import { parsePlanDraft } from '@sketchtalk/contracts/planPolicy';
import { requireAuthenticatedUser } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';
import { computePlanContentHash } from '../plans/planHash.js';
import { dispatchGenerationTaskNow, isCloudTasksGenerationDispatchConfigured } from './outboxDispatcher.js';

const projectIdPattern = /^prj_[A-Za-z0-9_-]{16}$/u;
const planIdPattern = /^pln_[A-Za-z0-9_-]{16}$/u;
const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,128}$/u;
const generationLimit = 10;
const outputProfile = Object.freeze({ format: 'mp4', width: 1280, height: 720, frameRate: 24 });

function spendAlertThreshold(): number {
  const value = Number(process.env.GENERATION_SPEND_ALERT_THRESHOLD_PERCENT ?? 80);
  return Number.isSafeInteger(value) && value >= 50 && value <= 100 ? value : 80;
}

function notFound(): ApiError { return new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.'); }
function validation(detail: string): ApiError { return new ApiError(422, 'validation_failed', 'Validation failed', detail); }
function unavailable(): ApiError { return new ApiError(503, 'generation_unavailable', 'Generation unavailable', 'The generation service could not be reached. Please try again.'); }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function createId(): string { return `gen_${randomBytes(12).toString('base64url')}`; }
function sha256(value: string): string { return createHash('sha256').update(value).digest('hex'); }
function monthKey(): string { return new Date().toISOString().slice(0, 7); }

function parseCreateBody(input: unknown): { planId: string; planHash: string } {
  if (!isRecord(input) || Object.keys(input).some((key) => !['planId', 'planHash', 'output'].includes(key))) {
    throw validation('planId, planHash, and the supported output profile are required.');
  }
  if (typeof input.planId !== 'string' || !planIdPattern.test(input.planId)
    || typeof input.planHash !== 'string' || !/^sha256:[a-f0-9]{64}$/u.test(input.planHash)) {
    throw validation('planId or planHash is invalid.');
  }
  const output = input.output;
  if (!isRecord(output) || Object.keys(output).some((key) => !['format', 'width', 'height', 'frameRate'].includes(key))
    || output.format !== outputProfile.format || output.width !== outputProfile.width
    || output.height !== outputProfile.height || output.frameRate !== outputProfile.frameRate) {
    throw validation('Only the supported MP4 output profile is available.');
  }
  return { planId: input.planId, planHash: input.planHash };
}

function getGenerationMode(): 'local_demo' | 'provider' {
  if (process.env.GENERATION_MODE === 'provider') {
    if (process.env.NODE_ENV === 'production' && !isCloudTasksGenerationDispatchConfigured()) {
      throw new ApiError(503, 'generation_unavailable', 'Generation unavailable', 'The generation service is not configured.');
    }
    return 'provider';
  }
  if (process.env.NODE_ENV !== 'production' && (process.env.GENERATION_MODE === undefined || process.env.GENERATION_MODE === 'local-fake')) return 'local_demo';
  throw new ApiError(503, 'generation_unavailable', 'Generation unavailable', 'The generation service is not configured.');
}

function getSpendPolicy(mode: 'local_demo' | 'provider') {
  if (mode === 'local_demo') return { provider: 'local-fake', rateMicrosPerThousandCharacters: 0, perUserMonthlyCapMicros: Number.MAX_SAFE_INTEGER, globalMonthlyCapMicros: Number.MAX_SAFE_INTEGER, maxGenerationCostMicros: Number.MAX_SAFE_INTEGER };
  try {
    if (process.env.GENERATION_PAID_SERVICES_CONFIRMED !== 'true') throw new Error('paid_services_not_confirmed');
    const provider = process.env.GENERATION_TTS_PROVIDER;
    if (provider !== 'google' && provider !== 'elevenlabs') throw new Error('provider_not_supported');
    return {
      provider,
      rateMicrosPerThousandCharacters: usdAmountToMicros(process.env.GENERATION_TTS_COST_PER_1000_CHARS_USD ?? ''),
      perUserMonthlyCapMicros: usdAmountToMicros(process.env.GENERATION_PER_USER_MONTHLY_SPEND_CAP_USD ?? ''),
      globalMonthlyCapMicros: usdAmountToMicros(process.env.GENERATION_GLOBAL_MONTHLY_SPEND_CAP_USD ?? ''),
      maxGenerationCostMicros: usdAmountToMicros(process.env.GENERATION_MAX_ESTIMATED_COST_PER_VIDEO_USD ?? ''),
    };
  } catch {
    throw new ApiError(503, 'generation_unavailable', 'Generation unavailable', 'The generation budget is not configured.');
  }
}

function resource(id: string, data: Record<string, unknown>): GenerationResource {
  const timestamp = (value: unknown) => value instanceof Timestamp ? value.toDate().toISOString() : null;
  const createdAt = timestamp(data.createdAt);
  const updatedAt = timestamp(data.updatedAt);
  const completedAt = data.completedAt === null ? null : timestamp(data.completedAt);
  const storedArtifact = isRecord(data.artifact) ? data.artifact : null;
  const artifact = storedArtifact === null ? null : {
    fileName: storedArtifact.fileName,
    mimeType: storedArtifact.mimeType,
    byteSize: storedArtifact.byteSize,
    durationSeconds: storedArtifact.durationSeconds,
    width: storedArtifact.width,
    height: storedArtifact.height,
    checksumSha256: storedArtifact.checksumSha256,
    captions: isRecord(storedArtifact.captions) ? {
      fileName: storedArtifact.captions.fileName,
      mimeType: storedArtifact.captions.mimeType,
      byteSize: storedArtifact.captions.byteSize,
      checksumSha256: storedArtifact.captions.checksumSha256,
    } : null,
  };
  const storedError = isRecord(data.error) ? data.error : null;
  const error = storedError === null ? null : {
    code: storedError.code,
    message: typeof storedError.code === 'string' && storedError.code in generationErrorMessages
      ? generationErrorMessages[storedError.code as keyof typeof generationErrorMessages]
      : '',
    failedStage: storedError.failedStage,
    retryable: storedError.retryable,
  };
  try {
    return parseGenerationResource({
      id,
      planId: data.planId,
      planHash: data.planHash,
      status: data.status,
      stage: data.stage,
      progressPercent: data.progressPercent,
      attemptCount: data.attemptCount,
      retryable: data.retryable,
      demoMode: data.demoMode,
      ...(data.demoMode === true && data.ttsProvider === 'macos' ? { localNarration: 'macos' } : {}),
      artifact,
      error,
      createdAt,
      updatedAt,
      completedAt,
    });
  } catch {
    throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The generation status could not be read.');
  }
}

export function registerGenerationRoutes(app: FastifyInstance): void {
  app.post<{ Params: { projectId: string } }>('/v1/projects/:projectId/generations', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId } = request.params;
    if (!projectIdPattern.test(projectId)) throw notFound();
    const idempotencyKey = request.headers['idempotency-key'];
    if (typeof idempotencyKey !== 'string' || !idempotencyKeyPattern.test(idempotencyKey)) {
      throw validation('A valid Idempotency-Key header is required.');
    }
    const input = parseCreateBody(request.body);
    const outputMode = getGenerationMode();
    const spendPolicy = getSpendPolicy(outputMode);
    const db = getFirebaseAdminFirestore();
    const userRef = db.collection('users').doc(user.uid);
    const projectRef = userRef.collection('projects').doc(projectId);
    const planRef = projectRef.collection('plans').doc(input.planId);
    const generationId = createId();
    const generationRef = projectRef.collection('generations').doc(generationId);
    const queueRef = db.collection('generationQueue').doc(generationId);
    const lookupRef = db.collection('generationLookup').doc(generationId);
    const keyHash = sha256(idempotencyKey);
    const idempotencyRef = projectRef.collection('generationIdempotency').doc(keyHash);
    const requestHash = sha256(JSON.stringify([input.planId, input.planHash, outputProfile]));
    const usageMonth = monthKey();
    const usageRef = userRef.collection('generationMonthlyUsage').doc(usageMonth);
    const globalUsageRef = db.collection('generationGlobalMonthlyUsage').doc(usageMonth);

    try {
      const result = await db.runTransaction(async (transaction) => {
        const [projectSnapshot, idempotencySnapshot] = await Promise.all([
          transaction.get(projectRef), transaction.get(idempotencyRef),
        ]);
        if (idempotencySnapshot.exists) {
          const saved = idempotencySnapshot.data()!;
          if (saved.requestHash !== requestHash || typeof saved.generationId !== 'string') {
            throw new ApiError(409, 'idempotency_key_conflict', 'Idempotency key conflict', 'Use a new idempotency key for a different generation request.');
          }
          const existingRef = projectRef.collection('generations').doc(saved.generationId);
          const existingSnapshot = await transaction.get(existingRef);
          if (!existingSnapshot.exists) throw unavailable();
          return { id: saved.generationId, data: existingSnapshot.data()!, cached: true };
        }

        const [planSnapshot, usageSnapshot, globalUsageSnapshot] = await Promise.all([
          transaction.get(planRef), transaction.get(usageRef), transaction.get(globalUsageRef),
        ]);
        if (!projectSnapshot.exists || !planSnapshot.exists) throw notFound();
        const project = projectSnapshot.data()!;
        const plan = planSnapshot.data()!;
        if (project.ownerUid !== user.uid || project.isDeleted !== false || plan.createdBy !== user.uid) throw notFound();
        if (project.currentBriefVersionId !== plan.briefVersionId || project.latestPlanId !== input.planId
          || project.approvedPlanId !== input.planId || plan.status !== 'approved') {
          throw new ApiError(409, 'plan_not_approved', 'Plan approval required', 'Approve the current plan before generating a video.');
        }
        if (typeof project.visualStyleId !== 'string' || typeof project.targetDurationSeconds !== 'number'
          || typeof plan.scriptText !== 'string' || !Array.isArray(plan.scenes)) throw unavailable();
        let parsedPlan;
        try {
          parsedPlan = parsePlanDraft({ scriptText: plan.scriptText, scenes: plan.scenes }, project.targetDurationSeconds);
        } catch {
          throw new ApiError(409, 'plan_hash_mismatch', 'Plan changed', 'The approved plan is invalid. Create and approve a new plan before generating.');
        }
        const currentHash = computePlanContentHash(plan.briefVersionId, project.visualStyleId, parsedPlan.scriptText, parsedPlan.scenes);
        if (currentHash !== plan.contentHash || currentHash !== input.planHash) {
          throw new ApiError(409, 'plan_hash_mismatch', 'Plan changed', 'The approved plan changed. Review and approve the current plan before generating.');
        }

        const narrationCharacterCount = parsedPlan.scenes.reduce((total, scene) => total + Array.from(scene.narrationText).length, 0);
        const reservedCostMicrosUsd = estimateTtsCostMicros(narrationCharacterCount, spendPolicy.rateMicrosPerThousandCharacters);
        if (reservedCostMicrosUsd > spendPolicy.maxGenerationCostMicros) {
          throw new ApiError(429, 'generation_cost_limit', 'Generation cost limit reached', 'This video exceeds the configured per-video spending limit.');
        }

        if (typeof project.currentGenerationId === 'string') {
          const activeRef = projectRef.collection('generations').doc(project.currentGenerationId);
          const activeSnapshot = await transaction.get(activeRef);
          const activeStatus = activeSnapshot.get('status');
          if (activeStatus === 'queued' || activeStatus === 'running') {
            throw new ApiError(409, 'generation_in_progress', 'Generation in progress', 'A video is already being generated for this project.');
          }
        }

        const reservedCount = usageSnapshot.exists && Number.isSafeInteger(usageSnapshot.get('reservedCount')) ? usageSnapshot.get('reservedCount') as number : 0;
        const completedCount = usageSnapshot.exists && Number.isSafeInteger(usageSnapshot.get('completedCount')) ? usageSnapshot.get('completedCount') as number : 0;
        const failedCount = usageSnapshot.exists && Number.isSafeInteger(usageSnapshot.get('failedCount')) ? usageSnapshot.get('failedCount') as number : 0;
        const userReservedCost = usageSnapshot.exists && Number.isSafeInteger(usageSnapshot.get('reservedCostMicrosUsd')) ? usageSnapshot.get('reservedCostMicrosUsd') as number : 0;
        const userCommittedCost = usageSnapshot.exists && Number.isSafeInteger(usageSnapshot.get('committedEstimatedCostMicrosUsd')) ? usageSnapshot.get('committedEstimatedCostMicrosUsd') as number : 0;
        const globalReservedCost = globalUsageSnapshot.exists && Number.isSafeInteger(globalUsageSnapshot.get('reservedCostMicrosUsd')) ? globalUsageSnapshot.get('reservedCostMicrosUsd') as number : 0;
        const globalCommittedCost = globalUsageSnapshot.exists && Number.isSafeInteger(globalUsageSnapshot.get('committedEstimatedCostMicrosUsd')) ? globalUsageSnapshot.get('committedEstimatedCostMicrosUsd') as number : 0;
        if (reservedCount + completedCount + failedCount >= generationLimit) {
          throw new ApiError(429, 'quota_exceeded', 'Generation limit reached', 'You have reached this month’s video generation limit. Try again next month.');
        }
        if (userReservedCost + userCommittedCost + reservedCostMicrosUsd > spendPolicy.perUserMonthlyCapMicros
          || globalReservedCost + globalCommittedCost + reservedCostMicrosUsd > spendPolicy.globalMonthlyCapMicros) {
          throw new ApiError(429, 'spend_limit_exceeded', 'Spending limit reached', 'The configured monthly video budget has been reached. Try again next month.');
        }

        const now = FieldValue.serverTimestamp();
        const generationData = {
          ownerUid: user.uid,
          projectId,
          planId: input.planId,
          planHash: currentHash,
          demoMode: outputMode === 'local_demo',
          ttsProvider: spendPolicy.provider,
          ttsModelOrVoiceId: spendPolicy.provider === 'google'
            ? process.env.GENERATION_GOOGLE_VOICE_ID ?? project.voiceId ?? null
            : spendPolicy.provider === 'elevenlabs'
              ? process.env.GENERATION_ELEVENLABS_VOICE_ID ?? null
              : 'silent-placeholder',
          ttsRateMicrosPerThousandCharacters: spendPolicy.rateMicrosPerThousandCharacters,
          reservedCostMicrosUsd,
          voiceId: typeof project.voiceId === 'string' ? project.voiceId : null,
          briefVersionId: plan.briefVersionId,
          status: 'queued',
          stage: 'queued',
          progressPercent: 0,
          attemptCount: 0,
          retryable: false,
          artifact: null,
          error: null,
          outputProfile,
          usageMonth,
          usageSummary: { narrationCharacterCount: 0, narrationDurationSeconds: 0, renderDurationMs: 0 },
          createdAt: now,
          updatedAt: now,
          completedAt: null,
        };
        transaction.create(generationRef, generationData);
        transaction.create(idempotencyRef, { requestHash, generationId, createdAt: now });
        transaction.create(lookupRef, { ownerUid: user.uid, projectId, generationId, createdAt: now });
        transaction.create(queueRef, { projectId, generationId, dispatchState: 'pending', nextAttemptAt: Timestamp.now(), createdAt: now });
        transaction.set(usageRef, {
          month: usageMonth,
          reservedCount: reservedCount + 1,
          completedCount,
          failedCount,
          reservedCostMicrosUsd: userReservedCost + reservedCostMicrosUsd,
          updatedAt: now,
        }, { merge: true });
        transaction.set(globalUsageRef, {
          month: usageMonth,
          reservedCostMicrosUsd: globalReservedCost + reservedCostMicrosUsd,
          committedEstimatedCostMicrosUsd: globalCommittedCost,
          updatedAt: now,
        }, { merge: true });
        transaction.update(projectRef, { currentGenerationId: generationId, workflowStage: 'generating', updatedAt: now });
        const projectedGlobalCostMicros = globalReservedCost + globalCommittedCost + reservedCostMicrosUsd;
        return {
          id: generationId, data: generationData as Record<string, unknown>, cached: false,
          globalSpendRatioPercent: spendPolicy.globalMonthlyCapMicros === Number.MAX_SAFE_INTEGER
            ? 0 : Math.floor(projectedGlobalCostMicros / spendPolicy.globalMonthlyCapMicros * 100),
          projectedGlobalCostMicros,
        };
      });

      if (result.globalSpendRatioPercent !== undefined && outputMode === 'provider' && result.globalSpendRatioPercent >= spendAlertThreshold()) {
        request.log.warn({
          event: 'generation_spend_threshold', severity: 'WARNING', scope: 'global_month',
          month: usageMonth, projectedCostUsd: result.projectedGlobalCostMicros / 1_000_000,
          capUsd: spendPolicy.globalMonthlyCapMicros / 1_000_000,
          utilizationPercent: result.globalSpendRatioPercent,
        }, 'Generation spending is near the configured global cap.');
      }

      await dispatchGenerationTaskNow(projectId, result.id);
      const generationSnapshot = await projectRef.collection('generations').doc(result.id).get();
      if (!generationSnapshot.exists) throw unavailable();
      const generation = resource(result.id, generationSnapshot.data()!);
      return reply.code(result.cached ? 200 : 202).send({ generation, statusUrl: `/v1/projects/${projectId}/generations/${result.id}` });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'generation_create_failed' }, 'Generation could not be created');
      throw unavailable();
    }
  });

  app.get<{ Params: { projectId: string; generationId: string } }>('/v1/projects/:projectId/generations/:generationId', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId, generationId } = request.params;
    if (!projectIdPattern.test(projectId) || !/^gen_[A-Za-z0-9_-]{16}$/u.test(generationId)) throw notFound();
    const generationRef = getFirebaseAdminFirestore().collection('users').doc(user.uid).collection('projects').doc(projectId).collection('generations').doc(generationId);
    try {
      const snapshot = await generationRef.get();
      if (!snapshot.exists || snapshot.get('ownerUid') !== user.uid || snapshot.get('projectId') !== projectId) throw notFound();
      const status = snapshot.get('status');
      const leaseUntil = snapshot.get('leaseUntil');
      // Retryable failures clear the lease while leaving status=running so Cloud Tasks can retry.
      // If delivery attempts are exhausted, polling must be able to dispatch the pending outbox row again.
      const expiredLease = status === 'running' && (!(leaseUntil instanceof Timestamp) || leaseUntil.toMillis() <= Date.now());
      const queueRef = getFirebaseAdminFirestore().collection('generationQueue').doc(generationId);
      const queueSnapshot = await queueRef.get();
      if (expiredLease) await queueRef.set({ dispatchState: 'pending', nextAttemptAt: Timestamp.now() }, { merge: true });
      const dispatchState = expiredLease ? 'pending' : queueSnapshot.get('dispatchState');
      const nextAttemptAt = expiredLease ? Timestamp.now() : queueSnapshot.get('nextAttemptAt');
      if ((status === 'queued' || expiredLease) && dispatchState === 'pending'
        && (!(nextAttemptAt instanceof Timestamp) || nextAttemptAt.toMillis() <= Date.now())) {
        await dispatchGenerationTaskNow(projectId, generationId);
      }
      return reply.code(200).send({ generation: resource(generationId, snapshot.data()!) });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'generation_load_failed' }, 'Generation status could not be loaded');
      throw unavailable();
    }
  });
}
