import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { generationErrorMessages, generationLimits } from '@sketchtalk/contracts/generationPolicy';
import { estimateTtsCostMicros, microsToUsd } from '@sketchtalk/contracts/generationCost';
import { parsePlanDraft } from '@sketchtalk/contracts/planPolicy';
import type { PlanScene } from '@sketchtalk/contracts/scenePolicy';
import { computePlanContentHash } from '@sketchtalk/contracts/planHash';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import ffprobeInstaller from '@ffprobe-installer/ffprobe';
import { GoogleAuth } from 'google-auth-library';
import { GoogleCloudTtsProvider } from '../narration/GoogleCloudTtsProvider.js';
import { ElevenLabsTtsProvider } from '../narration/ElevenLabsTtsProvider.js';
import { MacOsTtsProvider, macOsNarrationVoice } from '../narration/MacOsTtsProvider.js';
import { TtsProviderError, type TtsProvider } from '../narration/TtsProvider.js';
import { createCaptionCues, toWebVtt } from './captions.js';
import { getPrivateArtifactStorage } from './artifactStorage.js';
import { renderScenePng } from './svgSceneRenderer.js';
import { isCrowAction } from './crowStoryShots.js';
import { isElephantAction } from './heavyLiftShots.js';
import { getOpenToonzConfig, renderOpenToonzLayers, renderOpenToonzShot } from './openToonzRenderer.js';
import { artworkShot, loadArtwork, type ArtworkImages } from './artworkSceneRenderer.js';

const projectId = process.env.FIREBASE_PROJECT_ID;
if (!projectId) throw new Error('FIREBASE_PROJECT_ID is required by the generation worker.');
if (getApps().length === 0) initializeApp({ projectId, ...(process.env.FIRESTORE_EMULATOR_HOST ? {} : { credential: applicationDefault() }) });
const firestore = getFirestore();
const outputWidth = 1280;
const outputHeight = 720;
const outputFrameRate = 24;
const sceneAnimationFrameRate = 12;
const leaseDurationMs = 20 * 60_000;

export type GenerationTask = { projectId: string; generationId: string };

export class RetryableGenerationError extends Error {
  constructor() { super('Generation will be retried.'); this.name = 'RetryableGenerationError'; }
}

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function safeId(value: unknown, prefix: string): value is string { return typeof value === 'string' && new RegExp(`^${prefix}_[A-Za-z0-9_-]{16}$`, 'u').test(value); }
function sleep(ms: number): Promise<void> { return new Promise((resolveSleep) => setTimeout(resolveSleep, ms)); }
function sha256(bytes: Uint8Array | string): string { return createHash('sha256').update(bytes).digest('hex'); }
function keyFor(ownerUid: string, projectIdValue: string, generationId: string, file: string): string {
  return `private/${ownerUid}/${projectIdValue}/${generationId}/${file}`;
}

async function runProcess(binary: string, args: string[]): Promise<void> {
  await chmod(binary, 0o755).catch(() => undefined);
  return new Promise((resolveProcess, rejectProcess) => {
    const process = spawn(binary, args, { stdio: ['ignore', 'ignore', 'ignore'] });
    process.once('error', () => rejectProcess(new Error('media_process_unavailable')));
    process.once('close', (code) => code === 0 ? resolveProcess() : rejectProcess(new Error('media_process_failed')));
  });
}

async function probeMedia(filePath: string): Promise<{ durationSeconds: number; videoCodec: string; audioCodec: string; width: number; height: number }> {
  await chmod(ffprobeInstaller.path, 0o755).catch(() => undefined);
  return new Promise((resolveProbe, rejectProbe) => {
    const process = spawn(ffprobeInstaller.path, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height', '-of', 'json', filePath], { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    process.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    process.once('error', () => rejectProbe(new Error('media_probe_unavailable')));
    process.once('close', (code) => {
      if (code !== 0) { rejectProbe(new Error('media_probe_failed')); return; }
      try {
        const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!isRecord(value) || !Array.isArray(value.streams) || !isRecord(value.format)) throw new Error('invalid_probe');
        const video = value.streams.find((stream) => isRecord(stream) && stream.codec_type === 'video');
        const audio = value.streams.find((stream) => isRecord(stream) && stream.codec_type === 'audio');
        const durationSeconds = Number(value.format.duration);
        if (!isRecord(video) || !isRecord(audio) || typeof video.codec_name !== 'string' || typeof audio.codec_name !== 'string'
          || typeof video.width !== 'number' || typeof video.height !== 'number' || !Number.isFinite(durationSeconds)) throw new Error('invalid_probe');
        resolveProbe({ durationSeconds, videoCodec: video.codec_name, audioCodec: audio.codec_name, width: video.width, height: video.height });
      } catch { rejectProbe(new Error('media_probe_invalid')); }
    });
  });
}

function canUseMacOsNarration(): boolean {
  return process.platform === 'darwin' && process.env.NODE_ENV !== 'production'
    && process.env.GENERATION_MODE === 'local-fake' && Boolean(process.env.FIRESTORE_EMULATOR_HOST);
}

function getConfiguredTts(generation: FirebaseFirestore.DocumentData): { provider: TtsProvider; voiceId: string; modelId: string } | null {
  if (generation.demoMode) {
    if (generation.ttsProvider !== 'macos') return null;
    if (!canUseMacOsNarration()) throw new Error('macos_narration_requires_local_mac_worker');
    return { provider: new MacOsTtsProvider(), voiceId: generation.ttsModelOrVoiceId, modelId: 'macos-say' };
  }
  if (process.env.GENERATION_MODE !== 'provider') throw new Error('worker_generation_mode_mismatch');
  if (process.env.GENERATION_PAID_SERVICES_CONFIRMED !== 'true') throw new Error('paid_services_not_confirmed');
  const selectedProvider = process.env.GENERATION_TTS_PROVIDER;
  if (selectedProvider === 'elevenlabs') {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    const voiceId = process.env.GENERATION_ELEVENLABS_VOICE_ID;
    if (!apiKey || !voiceId) throw new Error('tts_configuration_missing');
    return { provider: new ElevenLabsTtsProvider(apiKey), voiceId, modelId: process.env.GENERATION_ELEVENLABS_MODEL_ID ?? 'eleven_multilingual_v2' };
  }
  if (selectedProvider === 'google') {
    const googleAuth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
    return {
      provider: new GoogleCloudTtsProvider(async () => {
        const client = await googleAuth.getClient();
        let token;
        try { token = await client.getAccessToken(); }
        catch { throw new TtsProviderError('tts_provider_unavailable', 'Google Cloud TTS credentials are temporarily unavailable.', 'safe', 'none'); }
        if (!token.token) throw new Error('Google Cloud TTS access token is unavailable.');
        return token.token;
      }),
      voiceId: '',
      modelId: 'google-cloud-tts',
    };
  }
  throw new Error('tts_configuration_missing');
}

async function makeMockAudio(directory: string, durationSeconds: number): Promise<string> {
  const filePath = join(directory, `mock-audio-${randomUUID()}.mp3`);
  await runProcess(ffmpegInstaller.path, [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
    '-t', String(durationSeconds), '-codec:a', 'libmp3lame', '-b:a', '96k', '-y', filePath,
  ]);
  return filePath;
}

async function getAudioForScene(
  scene: PlanScene,
  sceneIndex: number,
  configuredTts: ReturnType<typeof getConfiguredTts>,
  directory: string,
  projectVoiceId: string,
  ownerUid: string,
  task: GenerationTask,
): Promise<{ path: string; durationSeconds: number; characterCount: number }> {
  const storage = getPrivateArtifactStorage();
  const audioKey = keyFor(ownerUid, task.projectId, task.generationId, `stages/audio-${String(sceneIndex + 1).padStart(2, '0')}.mp3`);
  let audio = await storage.get(audioKey);
  let characterCount = configuredTts ? Array.from(scene.narrationText).length : 0;
  if (!audio) {
    if (!configuredTts) {
      const mockAudio = await makeMockAudio(directory, scene.durationSeconds);
      audio = await import('node:fs/promises').then(({ readFile }) => readFile(mockAudio));
    } else {
      const voiceId = configuredTts.voiceId || projectVoiceId || process.env.GENERATION_GOOGLE_VOICE_ID;
      if (!voiceId) throw new Error('tts_voice_missing');
      const result = await configuredTts.provider.synthesize({ text: scene.narrationText, voiceId, modelId: configuredTts.modelId });
      audio = result.audio;
      characterCount = result.characterCount;
    }
    if (!audio) throw new Error('narration_audio_missing');
    await storage.put(audioKey, audio, 'audio/mpeg');
  }
  if (!audio) throw new Error('narration_audio_missing');
  const audioPath = join(directory, `scene-${String(sceneIndex + 1).padStart(2, '0')}.mp3`);
  await writeFile(audioPath, audio);
  const probed = await probeAudio(audioPath);
  return { path: audioPath, durationSeconds: probed, characterCount };
}

async function probeAudio(filePath: string): Promise<number> {
  await chmod(ffprobeInstaller.path, 0o755).catch(() => undefined);
  return new Promise((resolveProbe, rejectProbe) => {
    const process = spawn(ffprobeInstaller.path, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath], { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    process.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    process.once('error', () => rejectProbe(new Error('audio_probe_unavailable')));
    process.once('close', (code) => {
      const duration = Number(Buffer.concat(chunks).toString('utf8').trim());
      if (code !== 0 || !Number.isFinite(duration) || duration <= 0) rejectProbe(new Error('audio_probe_invalid'));
      else resolveProbe(duration);
    });
  });
}

async function updateStage(
  generationRef: FirebaseFirestore.DocumentReference,
  leaseId: string,
  stage: string,
  progressPercent: number,
  usageSummary?: Record<string, number>,
): Promise<void> {
  await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(generationRef);
    if (!snapshot.exists || snapshot.get('status') !== 'running' || snapshot.get('workerLeaseId') !== leaseId) throw new Error('generation_lease_lost');
    transaction.update(generationRef, {
      stage,
      progressPercent,
      updatedAt: FieldValue.serverTimestamp(),
      ...(usageSummary ? { usageSummary: { ...snapshot.get('usageSummary'), ...usageSummary } } : {}),
    });
  });
}

function writeGenerationUsageEvents(
  transaction: FirebaseFirestore.Transaction,
  projectRef: FirebaseFirestore.DocumentReference,
  generationId: string,
  generationData: FirebaseFirestore.DocumentData,
  outcome: 'completed' | 'failed',
  usageSummary: Record<string, unknown>,
  artifact: Record<string, unknown> | null = null,
): void {
  const provider = typeof generationData.ttsProvider === 'string' ? generationData.ttsProvider : 'unknown';
  const characterCount = Number.isSafeInteger(usageSummary.narrationCharacterCount) ? usageSummary.narrationCharacterCount as number : 0;
  const rate = Number.isSafeInteger(generationData.ttsRateMicrosPerThousandCharacters) ? generationData.ttsRateMicrosPerThousandCharacters as number : 0;
  const reservation = Number.isSafeInteger(generationData.reservedCostMicrosUsd) ? generationData.reservedCostMicrosUsd as number : 0;
  const localNarration = generationData.demoMode === true || provider === 'local-fake';
  const estimatedTtsMicros = outcome === 'failed' && !localNarration
    ? reservation
    : estimateTtsCostMicros(characterCount, rate);
  const ttsEventRef = projectRef.collection('usageEvents').doc(`${generationId}_tts`);
  transaction.set(ttsEventRef, {
    generationId,
    operation: 'tts',
    stage: 'narrating',
    provider,
    modelOrVoiceId: typeof generationData.ttsModelOrVoiceId === 'string' ? generationData.ttsModelOrVoiceId : null,
    units: { characters: characterCount, audioSeconds: Number(usageSummary.narrationDurationSeconds) || 0 },
    estimatedCostUsd: microsToUsd(estimatedTtsMicros),
    actualCostUsd: null,
    billingRisk: localNarration ? 'none' : outcome === 'failed' ? 'possible' : 'estimated',
    outcome,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });

  const renderMs = Number.isSafeInteger(usageSummary.renderDurationMs) ? usageSummary.renderDurationMs as number : 0;
  if (renderMs > 0) {
    transaction.set(projectRef.collection('usageEvents').doc(`${generationId}_render`), {
      generationId, operation: 'render', stage: 'rendering',
      provider: Number(usageSummary.openToonzScenes) > 0 ? 'opentoonz-ffmpeg' : 'ffmpeg-resvg', modelOrVoiceId: null,
      units: { milliseconds: renderMs }, estimatedCostUsd: null, actualCostUsd: null, billingRisk: 'none', outcome,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }
  if (artifact) {
    transaction.set(projectRef.collection('usageEvents').doc(`${generationId}_storage`), {
      generationId, operation: 'storage', stage: 'uploading', provider: process.env.R2_BUCKET ? 'r2' : 'private-local-filesystem',
      modelOrVoiceId: null, units: { bytes: Number(artifact.byteSize) || 0 }, estimatedCostUsd: null, actualCostUsd: null,
      billingRisk: 'none', outcome, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }
}

function settleQuotaInTransaction(
  transaction: FirebaseFirestore.Transaction,
  userUsageRef: FirebaseFirestore.DocumentReference,
  userUsage: FirebaseFirestore.DocumentSnapshot,
  globalUsageRef: FirebaseFirestore.DocumentReference,
  globalUsage: FirebaseFirestore.DocumentSnapshot,
  generationData: FirebaseFirestore.DocumentData,
  outcome: 'completed' | 'failed',
): void {
  const reservedCount = Number.isSafeInteger(userUsage.get('reservedCount')) ? userUsage.get('reservedCount') as number : 0;
  if (reservedCount < 1) throw new Error('generation_quota_reservation_missing');
  const completedCount = Number.isSafeInteger(userUsage.get('completedCount')) ? userUsage.get('completedCount') as number : 0;
  const failedCount = Number.isSafeInteger(userUsage.get('failedCount')) ? userUsage.get('failedCount') as number : 0;
  const reservation = Number.isSafeInteger(generationData.reservedCostMicrosUsd) ? generationData.reservedCostMicrosUsd as number : 0;
  const userReserved = Number.isSafeInteger(userUsage.get('reservedCostMicrosUsd')) ? userUsage.get('reservedCostMicrosUsd') as number : 0;
  const userCommitted = Number.isSafeInteger(userUsage.get('committedEstimatedCostMicrosUsd')) ? userUsage.get('committedEstimatedCostMicrosUsd') as number : 0;
  const globalReserved = Number.isSafeInteger(globalUsage.get('reservedCostMicrosUsd')) ? globalUsage.get('reservedCostMicrosUsd') as number : 0;
  const globalCommitted = Number.isSafeInteger(globalUsage.get('committedEstimatedCostMicrosUsd')) ? globalUsage.get('committedEstimatedCostMicrosUsd') as number : 0;
  transaction.set(userUsageRef, {
    reservedCount: reservedCount - 1,
    completedCount: completedCount + (outcome === 'completed' ? 1 : 0),
    failedCount: failedCount + (outcome === 'failed' ? 1 : 0),
    reservedCostMicrosUsd: Math.max(0, userReserved - reservation),
    committedEstimatedCostMicrosUsd: userCommitted + reservation,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  transaction.set(globalUsageRef, {
    month: generationData.usageMonth,
    reservedCostMicrosUsd: Math.max(0, globalReserved - reservation),
    committedEstimatedCostMicrosUsd: globalCommitted + reservation,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}

async function failGeneration(
  task: GenerationTask,
  ownerUid: string,
  leaseId: string,
  generationData: FirebaseFirestore.DocumentData,
  code: keyof typeof generationErrorMessages,
  failedStage: string,
  retryable: boolean,
): Promise<void> {
  const projectRef = firestore.collection('users').doc(ownerUid).collection('projects').doc(task.projectId);
  const generationRef = projectRef.collection('generations').doc(task.generationId);
  const month = typeof generationData.usageMonth === 'string' ? generationData.usageMonth : new Date().toISOString().slice(0, 7);
  const userUsageRef = firestore.collection('users').doc(ownerUid).collection('generationMonthlyUsage').doc(month);
  const globalUsageRef = firestore.collection('generationGlobalMonthlyUsage').doc(month);
  const shouldAutoRetry = retryable && generationData.attemptCount < generationLimits.maxAttempts;
  const didUpdate = await firestore.runTransaction(async (transaction) => {
    const [generationSnapshot, projectSnapshot, userUsage, globalUsage] = await Promise.all([
      transaction.get(generationRef),
      transaction.get(projectRef), transaction.get(userUsageRef), transaction.get(globalUsageRef),
    ]);
    if (!generationSnapshot.exists || generationSnapshot.get('workerLeaseId') !== leaseId) return false;
    transaction.update(generationRef, {
      status: shouldAutoRetry ? 'running' : 'failed',
      stage: failedStage,
      retryable: shouldAutoRetry ? false : retryable,
      error: shouldAutoRetry ? null : { code, failedStage, retryable },
      completedAt: shouldAutoRetry ? null : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      workerLeaseId: FieldValue.delete(),
      leaseUntil: FieldValue.delete(),
      terminalFailure: !shouldAutoRetry,
    });
    if (projectSnapshot.exists && projectSnapshot.get('currentGenerationId') === task.generationId && !shouldAutoRetry) {
      transaction.update(projectSnapshot.ref, { workflowStage: 'failed', updatedAt: FieldValue.serverTimestamp() });
    }
    if (!shouldAutoRetry) {
      const currentGenerationData = generationSnapshot.data()!;
      const usageSummary = isRecord(currentGenerationData.usageSummary) ? currentGenerationData.usageSummary : {};
      settleQuotaInTransaction(transaction, userUsageRef, userUsage, globalUsageRef, globalUsage, currentGenerationData, 'failed');
      writeGenerationUsageEvents(transaction, projectRef, task.generationId, currentGenerationData, 'failed', usageSummary);
    }
    return true;
  });
  if (!didUpdate) return;
  const queueRef = firestore.collection('generationQueue').doc(task.generationId);
  if (shouldAutoRetry) {
    const backoffMs = Math.min(60_000, 2_000 * 2 ** Math.max(0, generationData.attemptCount - 1));
    await queueRef.set({ dispatchState: 'pending', nextAttemptAt: Timestamp.fromMillis(Date.now() + backoffMs) }, { merge: true });
    throw new RetryableGenerationError();
  }
  await queueRef.set({ dispatchState: 'completed', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}

type Claim = { ownerUid: string; generationData: FirebaseFirestore.DocumentData; planScenes: PlanScene[]; leaseId: string; targetDuration: number; voiceId: string };

async function claimTask(task: GenerationTask): Promise<Claim | null> {
  const lookupRef = firestore.collection('generationLookup').doc(task.generationId);
  const lookup = await lookupRef.get();
  if (!lookup.exists || lookup.get('projectId') !== task.projectId || typeof lookup.get('ownerUid') !== 'string'
    || lookup.get('ownerUid').length < 1 || lookup.get('ownerUid').length > 128) throw new Error('generation_task_not_found');
  const ownerUid = lookup.get('ownerUid') as string;
  const projectRef = firestore.collection('users').doc(ownerUid).collection('projects').doc(task.projectId);
  const generationRef = projectRef.collection('generations').doc(task.generationId);
  const generationSnapshotInitial = await generationRef.get();
  const planId = generationSnapshotInitial.get('planId');
  if (typeof planId !== 'string') throw new Error('generation_plan_missing');
  const planRef = projectRef.collection('plans').doc(planId);
  const usageMonth = typeof generationSnapshotInitial.get('usageMonth') === 'string' ? generationSnapshotInitial.get('usageMonth') as string : new Date().toISOString().slice(0, 7);
  const usageRef = firestore.collection('users').doc(ownerUid).collection('generationMonthlyUsage').doc(usageMonth);
  const globalUsageRef = firestore.collection('generationGlobalMonthlyUsage').doc(usageMonth);
  const leaseId = randomUUID();
  const result = await firestore.runTransaction(async (transaction): Promise<{ claim: Claim | null; stale: boolean }> => {
    const [projectSnapshot, generationSnapshot, planSnapshot, usageSnapshot, globalUsageSnapshot] = await Promise.all([
      transaction.get(projectRef), transaction.get(generationRef), transaction.get(planRef), transaction.get(usageRef), transaction.get(globalUsageRef),
    ]);
    if (!projectSnapshot.exists || !generationSnapshot.exists || !planSnapshot.exists) throw new Error('generation_task_not_found');
    const project = projectSnapshot.data()!;
    const generation = generationSnapshot.data()!;
    const plan = planSnapshot.data()!;
    if (generation.projectId !== task.projectId || generation.ownerUid !== ownerUid) throw new Error('generation_task_mismatch');
    if (generation.status === 'ready' || generation.status === 'artifact_deleted' || (generation.status === 'failed' && !generation.retryable)) return { claim: null, stale: false };
    if (generation.status === 'running' && generation.leaseUntil instanceof Timestamp && generation.leaseUntil.toMillis() > Date.now()) return { claim: null, stale: false };
    if (generation.attemptCount >= generationLimits.maxAttempts) return { claim: null, stale: false };
    let parsed: ReturnType<typeof parsePlanDraft>;
    try { parsed = parsePlanDraft({ scriptText: plan.scriptText, scenes: plan.scenes }, project.targetDurationSeconds); }
    catch {
      transaction.update(generationRef, {
        status: 'failed', stage: 'queued', retryable: false,
        error: { code: 'plan_changed', failedStage: 'queued', retryable: false },
        completedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
        terminalFailure: true, workerLeaseId: FieldValue.delete(), leaseUntil: FieldValue.delete(),
      });
      const reserved = Number.isSafeInteger(usageSnapshot.get('reservedCount')) ? usageSnapshot.get('reservedCount') as number : 0;
      const failedCount = Number.isSafeInteger(usageSnapshot.get('failedCount')) ? usageSnapshot.get('failedCount') as number : 0;
      if (usageSnapshot.exists && reserved > 0) {
        const reservation = Number.isSafeInteger(generation.reservedCostMicrosUsd) ? generation.reservedCostMicrosUsd as number : 0;
        transaction.set(usageRef, {
          reservedCount: reserved - 1, failedCount: failedCount + 1,
          reservedCostMicrosUsd: Math.max(0, (Number(usageSnapshot.get('reservedCostMicrosUsd')) || 0) - reservation),
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        transaction.set(globalUsageRef, {
          month: usageMonth,
          reservedCostMicrosUsd: Math.max(0, (Number(globalUsageSnapshot.get('reservedCostMicrosUsd')) || 0) - reservation),
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      if (projectSnapshot.get('currentGenerationId') === task.generationId) transaction.update(projectRef, { workflowStage: 'failed', updatedAt: FieldValue.serverTimestamp() });
      return { claim: null, stale: true };
    }
    const hash = typeof project.visualStyleId === 'string'
      ? computePlanContentHash(plan.briefVersionId, project.visualStyleId, parsed.scriptText, parsed.scenes)
      : '';
    if (project.isDeleted !== false || project.approvedPlanId !== planId || project.latestPlanId !== planId
      || project.currentBriefVersionId !== plan.briefVersionId || plan.status !== 'approved'
      || hash !== plan.contentHash || hash !== generation.planHash) {
      transaction.update(generationRef, {
        status: 'failed', stage: 'queued', retryable: false,
        error: { code: 'plan_changed', failedStage: 'queued', retryable: false },
        completedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
        terminalFailure: true, workerLeaseId: FieldValue.delete(), leaseUntil: FieldValue.delete(),
      });
      const reserved = Number.isSafeInteger(usageSnapshot.get('reservedCount')) ? usageSnapshot.get('reservedCount') as number : 0;
      const failedCount = Number.isSafeInteger(usageSnapshot.get('failedCount')) ? usageSnapshot.get('failedCount') as number : 0;
      if (usageSnapshot.exists && reserved > 0) {
        const reservation = Number.isSafeInteger(generation.reservedCostMicrosUsd) ? generation.reservedCostMicrosUsd as number : 0;
        transaction.set(usageRef, {
          reservedCount: reserved - 1, failedCount: failedCount + 1,
          reservedCostMicrosUsd: Math.max(0, (Number(usageSnapshot.get('reservedCostMicrosUsd')) || 0) - reservation),
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        transaction.set(globalUsageRef, {
          month: usageMonth,
          reservedCostMicrosUsd: Math.max(0, (Number(globalUsageSnapshot.get('reservedCostMicrosUsd')) || 0) - reservation),
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      if (projectSnapshot.get('currentGenerationId') === task.generationId) transaction.update(projectRef, { workflowStage: 'failed', updatedAt: FieldValue.serverTimestamp() });
      return { claim: null, stale: true };
    }
    const attemptCount = (Number.isSafeInteger(generation.attemptCount) ? generation.attemptCount as number : 0) + 1;
    // Pin the source and voice at the first claim so retries can reuse the same audio.
    const narration = generation.demoMode === true && attemptCount === 1
      && canUseMacOsNarration() && process.env.GENERATION_LOCAL_NARRATION === 'macos'
      ? { ttsProvider: 'macos', ttsModelOrVoiceId: macOsNarrationVoice(generation.voiceId ?? project.voiceId) }
      : {};
    transaction.update(generationRef, {
      status: 'running', stage: 'narrating', progressPercent: 5, attemptCount,
      ...narration,
      retryable: false, error: null, completedAt: null,
      workerLeaseId: leaseId, leaseUntil: Timestamp.fromMillis(Date.now() + leaseDurationMs),
      workerStartedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
    return { claim: { ownerUid, generationData: { ...generation, ...narration, attemptCount }, planScenes: parsed.scenes, leaseId, targetDuration: project.targetDurationSeconds, voiceId: typeof project.voiceId === 'string' ? project.voiceId : '' }, stale: false };
  });
  if (result.stale) {
    await firestore.collection('generationQueue').doc(task.generationId).set({ dispatchState: 'completed', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return null;
  }
  return result.claim;
}

async function buildVideo(
  directory: string,
  scenes: PlanScene[],
  audioPaths: string[],
  durations: number[],
  captionsPath: string,
  outputPath: string,
  artwork: ArtworkImages | null,
  onSceneRendered: (completedScenes: number) => Promise<void>,
): Promise<number> {
  const filterParts: string[] = [];
  const concatInputs: string[] = [];
  const args: string[] = ['-hide_banner', '-loglevel', 'error'];
  const openToonz = artwork || scenes.some(({ visual }) => visual.type === 'story_scene') ? getOpenToonzConfig() : null;
  let openToonzScenes = 0;
  for (let index = 0; index < scenes.length; index += 1) {
    const scene = scenes[index]!;
    const visual = scene.visual;
    const fps = visual.type === 'story_scene' && (isCrowAction(visual.action) || isElephantAction(visual.action)) ? outputFrameRate : sceneAnimationFrameRate;
    const frameCount = Math.max(2, Math.ceil(durations[index]! * fps));
    if (frameCount > generationLimits.maxArtifactDurationSeconds * fps) throw new Error('render_duration_invalid');
    const scenePrefix = `scene-${String(index + 1).padStart(2, '0')}`;
    let scenePattern = join(directory, `${scenePrefix}-%04d.png`);
    if (visual.type === 'artwork_scene') {
      if (!openToonz || !artwork) throw new Error('artwork_unavailable');
      scenePattern = await renderOpenToonzLayers(directory, scenePrefix, frameCount, fps, openToonz, artworkShot(visual, artwork, frameCount));
      openToonzScenes += 1;
    } else if (openToonz && visual.type === 'story_scene') {
      scenePattern = await renderOpenToonzShot(directory, scenePrefix, visual, frameCount, fps, openToonz);
      openToonzScenes += 1;
    } else {
      for (let frame = 0; frame < frameCount; frame += 1) {
        const progress = frame / (frameCount - 1);
        const framePath = join(directory, `${scenePrefix}-${String(frame + 1).padStart(4, '0')}.png`);
        await writeFile(framePath, renderScenePng(scene, progress, frame / fps));
      }
    }
    args.push('-framerate', String(fps), '-start_number', '1', '-i', scenePattern, '-i', audioPaths[index]!);
    filterParts.push(`[${index * 2}:v]fps=${outputFrameRate},setsar=1,format=yuv420p[v${index}]`);
    filterParts.push(`[${index * 2 + 1}:a]apad,atrim=duration=${durations[index]}[a${index}]`);
    concatInputs.push(`[v${index}][a${index}]`);
    await onSceneRendered(index + 1);
  }
  const captionFilterPath = captionsPath.replace(/\\/gu, '\\\\').replace(/:/gu, '\\:').replace(/'/gu, "\\'");
  filterParts.push(`${concatInputs.join('')}concat=n=${scenes.length}:v=1:a=1[v][a]`);
  const fontSize = artwork ? 19 : 23;
  const bottomMargin = artwork ? 9 : 45;
  filterParts.push(`[v]subtitles=filename='${captionFilterPath}':force_style='FontName=DejaVu Sans,FontSize=${fontSize},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=3,BackColour=&HCC34446D,Alignment=2,MarginV=${bottomMargin}'[vc]`);
  args.push('-filter_complex', filterParts.join(';'), '-map', '[vc]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart');
  if (openToonzScenes > 0) args.push('-metadata', `comment=Story shots composited in OpenToonz: ${openToonzScenes}`);
  args.push('-y', outputPath);
  await runProcess(ffmpegInstaller.path, args);
  return openToonzScenes;
}

async function settleSuccess(
  task: GenerationTask,
  claim: Claim,
  leaseId: string,
  artifact: Record<string, unknown>,
  usageSummary: Record<string, number>,
): Promise<boolean> {
  const projectRef = firestore.collection('users').doc(claim.ownerUid).collection('projects').doc(task.projectId);
  const generationRef = projectRef.collection('generations').doc(task.generationId);
  const planRef = projectRef.collection('plans').doc(String(claim.generationData.planId));
  const usageMonth = typeof claim.generationData.usageMonth === 'string' ? claim.generationData.usageMonth : new Date().toISOString().slice(0, 7);
  const usageRef = firestore.collection('users').doc(claim.ownerUid).collection('generationMonthlyUsage').doc(usageMonth);
  const globalUsageRef = firestore.collection('generationGlobalMonthlyUsage').doc(usageMonth);
  const isCurrent = await firestore.runTransaction(async (transaction) => {
    const [generationSnapshot, projectSnapshot, usageSnapshot, globalUsageSnapshot, planSnapshot] = await Promise.all([
      transaction.get(generationRef), transaction.get(projectRef), transaction.get(usageRef), transaction.get(globalUsageRef), transaction.get(planRef),
    ]);
    if (!generationSnapshot.exists || generationSnapshot.get('workerLeaseId') !== leaseId) throw new Error('generation_lease_lost');
    let unchanged = false;
    if (projectSnapshot.exists && planSnapshot.exists) {
      const project = projectSnapshot.data()!;
      const plan = planSnapshot.data()!;
      try {
        const parsed = parsePlanDraft({ scriptText: plan.scriptText, scenes: plan.scenes }, project.targetDurationSeconds);
        const currentHash = computePlanContentHash(plan.briefVersionId, project.visualStyleId, parsed.scriptText, parsed.scenes);
        unchanged = project.isDeleted === false && project.approvedPlanId === claim.generationData.planId
          && project.latestPlanId === claim.generationData.planId && project.currentBriefVersionId === claim.generationData.briefVersionId
          && plan.status === 'approved' && plan.contentHash === currentHash && currentHash === claim.generationData.planHash;
      } catch { unchanged = false; }
    }
    if (!unchanged) {
      transaction.update(generationRef, {
        status: 'failed', stage: 'verifying', progressPercent: 92, retryable: false,
        error: { code: 'plan_changed', failedStage: 'verifying', retryable: false },
        artifact: null, completedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
        workerLeaseId: FieldValue.delete(), leaseUntil: FieldValue.delete(), terminalFailure: true,
      });
      settleQuotaInTransaction(transaction, usageRef, usageSnapshot, globalUsageRef, globalUsageSnapshot, claim.generationData, 'failed');
      writeGenerationUsageEvents(transaction, projectRef, task.generationId, claim.generationData, 'failed', usageSummary, artifact);
      if (projectSnapshot.exists && projectSnapshot.get('currentGenerationId') === task.generationId) {
        transaction.update(projectRef, { workflowStage: 'failed', updatedAt: FieldValue.serverTimestamp() });
      }
      return false;
    }
    transaction.update(generationRef, {
      status: 'ready', stage: 'complete', progressPercent: 100, retryable: false,
      artifact, artifactExpiresAt: artifact.expiresAt, usageSummary, completedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      workerLeaseId: FieldValue.delete(), leaseUntil: FieldValue.delete(), error: null,
    });
    settleQuotaInTransaction(transaction, usageRef, usageSnapshot, globalUsageRef, globalUsageSnapshot, claim.generationData, 'completed');
    writeGenerationUsageEvents(transaction, projectRef, task.generationId, claim.generationData, 'completed', usageSummary, artifact);
    transaction.create(firestore.collection('productEvents').doc(`video_generated_${task.generationId}`), {
      event: 'video_generated', ownerUid: claim.ownerUid, projectId: task.projectId, generationId: task.generationId,
      properties: {
        demoMode: claim.generationData.demoMode === true,
        durationSeconds: artifact.durationSeconds,
        artifactBytes: artifact.byteSize,
        narrationCharacterCount: usageSummary.narrationCharacterCount,
        renderDurationMs: usageSummary.renderDurationMs,
        estimatedTtsCostUsd: microsToUsd(Number.isSafeInteger(claim.generationData.reservedCostMicrosUsd) ? claim.generationData.reservedCostMicrosUsd as number : 0),
      },
      createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 90 * 24 * 60 * 60_000),
    });
    if (projectSnapshot.exists && projectSnapshot.get('currentGenerationId') === task.generationId) {
      transaction.update(projectRef, { workflowStage: 'ready', updatedAt: FieldValue.serverTimestamp() });
    }
    return true;
  });
  if (!isCurrent) {
    const storage = getPrivateArtifactStorage();
    await storage.deletePrefix(keyFor(claim.ownerUid, task.projectId, task.generationId, ''));
    return false;
  }
  return true;
}

export async function processGenerationTask(task: GenerationTask): Promise<'processed' | 'duplicate' | 'finished'> {
  const startedAt = Date.now();
  if (!safeId(task.projectId, 'prj') || !safeId(task.generationId, 'gen')) throw new Error('generation_task_invalid');
  const lookup = await firestore.collection('generationLookup').doc(task.generationId).get();
  if (!lookup.exists || lookup.get('projectId') !== task.projectId || typeof lookup.get('ownerUid') !== 'string') throw new Error('generation_task_not_found');
  const ownerUid = lookup.get('ownerUid') as string;
  const claim = await claimTask(task);
  if (!claim) {
    const generationRef = firestore.collection('users').doc(ownerUid).collection('projects').doc(task.projectId).collection('generations').doc(task.generationId);
    const generationSnapshot = await generationRef.get();
    if (generationSnapshot.get('status') === 'running') {
      const leaseUntil = generationSnapshot.get('leaseUntil');
      await firestore.collection('generationQueue').doc(task.generationId).set({
        dispatchState: 'pending',
        nextAttemptAt: leaseUntil instanceof Timestamp && leaseUntil.toMillis() > Date.now()
          ? leaseUntil : Timestamp.fromMillis(Date.now() + 10_000),
      }, { merge: true });
      throw new RetryableGenerationError();
    }
    await firestore.collection('generationQueue').doc(task.generationId).set({ dispatchState: 'completed', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return 'finished';
  }
  const generationRef = firestore.collection('users').doc(ownerUid).collection('projects').doc(task.projectId).collection('generations').doc(task.generationId);
  const directory = await mkdtemp(join(tmpdir(), 'sketchtalk-generation-'));
  let stage: string = 'narrating';
  let usageSummary: Record<string, number> = { narrationCharacterCount: 0, narrationDurationSeconds: 0, renderDurationMs: 0 };
  try {
    let artwork: ArtworkImages | null = null;
    const visual = claim.planScenes[0]?.visual;
    if (visual?.type === 'artwork_scene') {
      try {
        if (!getOpenToonzConfig()) throw new Error();
        const source = await firestore.collection('users').doc(claim.ownerUid).collection('projects').doc(task.projectId)
          .collection('artworkSets').doc(visual.artworkSetId).get();
        artwork = await loadArtwork(visual, source.get('manifest'), claim.ownerUid, task.projectId);
      } catch { throw new Error('artwork_unavailable'); }
    }
    const configuredTts = getConfiguredTts(claim.generationData);
    const audioResults: Array<{ path: string; durationSeconds: number; characterCount: number }> = [];
    for (let index = 0; index < claim.planScenes.length; index += 1) {
      const scene = claim.planScenes[index]!;
      const audio = await getAudioForScene(scene, index, configuredTts, directory, claim.voiceId, claim.ownerUid, task);
      audioResults.push(audio);
      usageSummary.narrationCharacterCount += audio.characterCount;
      usageSummary.narrationDurationSeconds += audio.durationSeconds;
      await updateStage(generationRef, claim.leaseId, 'narrating', Math.min(35, 8 + Math.round((index + 1) / claim.planScenes.length * 25)), usageSummary);
    }
    const videoDurations = claim.planScenes.map((scene, index) => Math.max(scene.durationSeconds, audioResults[index]!.durationSeconds));
    if (videoDurations.reduce((total, duration) => total + duration, 0) > generationLimits.maxArtifactDurationSeconds) throw new Error('generation_duration_invalid');

    stage = 'captioning';
    await updateStage(generationRef, claim.leaseId, stage, 40, usageSummary);
    const cues = createCaptionCues(claim.planScenes, audioResults.map((result) => result.durationSeconds), videoDurations);
    const webVtt = Buffer.from(toWebVtt(cues), 'utf8');
    const captionsPath = join(directory, 'captions.vtt');
    await writeFile(captionsPath, webVtt);
    const storage = getPrivateArtifactStorage();
    const captionsKey = keyFor(claim.ownerUid, task.projectId, task.generationId, 'captions.vtt');
    await storage.put(captionsKey, webVtt, 'text/vtt; charset=utf-8');

    stage = 'rendering';
    await updateStage(generationRef, claim.leaseId, stage, 50, usageSummary);
    const outputPath = join(directory, 'output.mp4');
    const renderStart = Date.now();
    usageSummary.openToonzScenes = await buildVideo(directory, claim.planScenes, audioResults.map((result) => result.path), videoDurations, captionsPath, outputPath, artwork,
      async (completedScenes) => updateStage(generationRef, claim.leaseId, stage, 50 + Math.round(completedScenes / claim.planScenes.length * 25), usageSummary));
    usageSummary.renderDurationMs = Date.now() - renderStart;

    stage = 'assembling';
    await updateStage(generationRef, claim.leaseId, stage, 82, usageSummary);
    stage = 'verifying';
    await updateStage(generationRef, claim.leaseId, stage, 92, usageSummary);
    const media = await probeMedia(outputPath);
    if (media.videoCodec !== 'h264' || media.audioCodec !== 'aac' || media.width !== outputWidth || media.height !== outputHeight
      || media.durationSeconds <= 0 || media.durationSeconds > generationLimits.maxArtifactDurationSeconds) throw new Error('artifact_invalid');
    await runProcess(ffmpegInstaller.path, ['-hide_banner', '-loglevel', 'error', '-xerror', '-i', outputPath, '-f', 'null', '-']);

    stage = 'uploading';
    await updateStage(generationRef, claim.leaseId, stage, 97, usageSummary);
    const { readFile } = await import('node:fs/promises');
    const videoBytes = await readFile(outputPath);
    const videoKey = keyFor(claim.ownerUid, task.projectId, task.generationId, 'video.mp4');
    await storage.put(videoKey, videoBytes, 'video/mp4');
    const expiresAt = Timestamp.fromMillis(Date.now() + 30 * 24 * 60 * 60_000);
    const artifact = {
      objectKey: videoKey,
      fileName: `sketchtalk-${task.generationId}.mp4`,
      mimeType: 'video/mp4',
      byteSize: videoBytes.byteLength,
      durationSeconds: media.durationSeconds,
      width: media.width,
      height: media.height,
      videoCodec: media.videoCodec,
      audioCodec: media.audioCodec,
      checksumSha256: sha256(videoBytes),
      captions: {
        objectKey: captionsKey,
        fileName: `sketchtalk-${task.generationId}.vtt`,
        mimeType: 'text/vtt',
        byteSize: webVtt.byteLength,
        checksumSha256: sha256(webVtt),
      },
      expiresAt,
    };
    const completed = await settleSuccess(task, claim, claim.leaseId, artifact, usageSummary);
    if (!completed) {
      await firestore.collection('generationQueue').doc(task.generationId).set({ dispatchState: 'completed', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return 'finished';
    }
    await firestore.collection('generationQueue').doc(task.generationId).set({ dispatchState: 'completed', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    console.info(JSON.stringify({
      event: 'generation_completed', severity: 'INFO', projectId: task.projectId,
      generationId: task.generationId, attemptCount: claim.generationData.attemptCount,
      renderDurationMs: usageSummary.renderDurationMs, openToonzScenes: usageSummary.openToonzScenes, elapsedMs: Date.now() - startedAt,
      artifactBytes: videoBytes.byteLength, demoMode: claim.generationData.demoMode === true,
    }));
    return 'processed';
  } catch (error) {
    if (error instanceof RetryableGenerationError) throw error;
    let errorCode: keyof typeof generationErrorMessages = 'internal_error';
    let retryable = false;
    if (error instanceof TtsProviderError) {
      errorCode = 'narration_unavailable';
      retryable = error.retryDisposition === 'safe';
    } else if (error instanceof Error && error.message === 'artwork_unavailable') {
      errorCode = 'artwork_unavailable';
    } else if (error instanceof Error && error.message === 'artifact_invalid') {
      errorCode = 'artifact_invalid';
    } else if (stage === 'narrating') {
      errorCode = 'narration_unavailable';
    } else if (stage === 'uploading') {
      errorCode = 'storage_unavailable';
      retryable = true;
    } else if (stage === 'rendering' || stage === 'assembling' || stage === 'verifying') {
      errorCode = 'render_failed';
      retryable = true;
    }
    console.error(JSON.stringify({
      event: 'generation_failed', severity: retryable ? 'WARNING' : 'ERROR',
      projectId: task.projectId, generationId: task.generationId, stage,
      code: errorCode, retryable, attemptCount: claim.generationData.attemptCount,
      elapsedMs: Date.now() - startedAt,
    }));
    await failGeneration(task, claim.ownerUid, claim.leaseId, { ...claim.generationData, attemptCount: claim.generationData.attemptCount }, errorCode, stage, retryable);
    return 'finished';
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function runLocalGenerationWorker(): Promise<void> {
  if (process.env.NODE_ENV === 'production') throw new Error('The local fake worker cannot run in production.');
  const narration = process.env.GENERATION_LOCAL_NARRATION ?? 'silent';
  if (narration !== 'silent' && (narration !== 'macos' || !canUseMacOsNarration())) {
    throw new Error('Local narration requires GENERATION_LOCAL_NARRATION=macos on a Mac worker using the Firestore emulator.');
  }
  const storyRenderer = getOpenToonzConfig() ? 'opentoonz' : 'svg';
  console.info(JSON.stringify({ event: 'local_generation_worker_started', severity: 'INFO', mode: 'local-fake', narration, storyRenderer }));
  let stopping = false;
  process.once('SIGINT', () => { stopping = true; });
  process.once('SIGTERM', () => { stopping = true; });
  while (!stopping) {
    const snapshot = await firestore.collection('generationQueue').where('dispatchState', '==', 'pending').limit(10).get();
    for (const document of snapshot.docs) {
      const nextAttemptAt = document.get('nextAttemptAt');
      if (nextAttemptAt instanceof Timestamp && nextAttemptAt.toMillis() > Date.now()) continue;
      const projectIdValue = document.get('projectId');
      const generationId = document.get('generationId');
      if (typeof projectIdValue !== 'string' || typeof generationId !== 'string') continue;
      try {
        await processGenerationTask({ projectId: projectIdValue, generationId });
      } catch (error) {
        if (!(error instanceof RetryableGenerationError)) console.error(JSON.stringify({ event: 'local_generation_worker_failed', severity: 'ERROR', code: 'generation_worker_failed', projectId: projectIdValue, generationId }));
      }
    }
    await sleep(1000);
  }
}

export async function deletePrivateArtifact(objectKey: string): Promise<void> {
  await getPrivateArtifactStorage().delete(objectKey);
}

export const localGenerationArtifactDirectory = resolve(process.env.LOCAL_GENERATION_ARTIFACT_DIRECTORY ?? 'generation-output');
