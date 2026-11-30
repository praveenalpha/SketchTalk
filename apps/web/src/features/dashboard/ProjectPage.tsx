import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { ProjectResource, UpdateBriefRequest } from '@sketchtalk/contracts';
import type { PlanResource } from '@sketchtalk/contracts/planPolicy';
import type { GenerationResource } from '@sketchtalk/contracts/generationPolicy';
import { crowActionProps, elephantActionProps, storyActionIds, storyCharacterIds, storyEmotionIds, storyEnvironmentIds, storyPropIds, type CrowAction, type ElephantAction, type PlanScene, type SceneVisual, type StorySceneVisual } from '@sketchtalk/contracts/scenePolicy';
import { estimateNarrationDurationSeconds, isNarrationTimingMismatch } from '@sketchtalk/contracts/planPolicy';
import { briefLimits, countTrimmedCodePoints, defaultProjectSettings, projectDurationOptions, projectVoiceOptions } from '@sketchtalk/contracts/briefPolicy';
import type { ReviewDisposition, ReviewFinding, ReviewResource } from '@sketchtalk/contracts/reviewPolicy';
import { ArtworkPreview } from './ArtworkPreview';
import { Brand } from '../../components/Brand';
import { useAuth } from '../auth/AuthProvider';
import { approvePlan, createGeneration, createPlan, createReview, deleteGenerationArtifact, getArtworkMode, getGeneration, getGenerationFeedback, getGenerationMediaUrls, getPlan, getProject, getReview, ProjectsApiError, savePlanRevision, sendIdeaChat, submitGenerationFeedback, updateBrief, updateReviewDisposition, type GenerationFeedback, type IdeaChatMessage } from './projectsApi';

type SpeechRecognitionResultEvent = Event & { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;
import './dashboard.css';

const workflowLabel: Record<ProjectResource['workflowStage'], string> = {
  draft: 'Draft',
  reviewing: 'In review',
  needs_review: 'Needs review',
  plan_ready: 'Plan ready',
  approved: 'Approved',
  generating: 'Generating',
  ready: 'Ready',
  failed: 'Needs attention',
  deleted: 'Deleted',
};

const reviewCategoryLabels: Record<ReviewFinding['category'], string> = {
  clarity: 'Clarity',
  completeness: 'Completeness',
  possible_accuracy_issue: 'Possible accuracy issue',
};

const reviewSeverityLabels: Record<ReviewFinding['severity'], string> = {
  note: 'Note',
  suggestion: 'Suggestion',
  concern: 'Check this',
};
const maxIdeaChatMessages = 40;

const storyActionLabels: Partial<Record<StorySceneVisual['action'], string>> = {
  fly: 'Fly and look below',
  land: 'Land on the pot',
  reach: 'Reach for low water',
  pick_up: 'Pick up a pebble',
  drop: 'Drop pebbles and raise the water',
  drink: 'Drink from the pot',
  try_balloons: 'Try to lift off with balloons',
  try_wings: 'Flap the wings and hop',
  notice_canyon: 'Spot a friend across the canyon',
  lift_log: 'Lift a log to build a bridge',
  cross_bridge: 'Cross the finished bridge',
};

function crowActionProp(action: StorySceneVisual['action']): StorySceneVisual['prop'] | undefined {
  return Object.hasOwn(crowActionProps, action) ? crowActionProps[action as CrowAction] : undefined;
}

function elephantActionProp(action: StorySceneVisual['action']): StorySceneVisual['prop'] | undefined {
  return Object.hasOwn(elephantActionProps, action) ? elephantActionProps[action as ElephantAction] : undefined;
}

function fixedStoryProp(action: StorySceneVisual['action']): StorySceneVisual['prop'] | undefined {
  return crowActionProp(action) ?? elephantActionProp(action);
}

function availableStoryActions(visual: StorySceneVisual) {
  return storyActionIds.filter((action) => {
    if (crowActionProp(action) !== undefined) return visual.characters.length === 1 && visual.characters[0]?.type === 'crow';
    if (elephantActionProp(action) !== undefined) return visual.characters[0]?.type === 'elephant';
    return true;
  });
}

export function ProjectPage({ projectId }: { projectId: string }) {
  const { user } = useAuth();
  const [project, setProject] = useState<ProjectResource | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [duration, setDuration] = useState<UpdateBriefRequest['targetDurationSeconds']>(defaultProjectSettings.targetDurationSeconds);
  const [voiceId, setVoiceId] = useState<UpdateBriefRequest['voiceId']>(defaultProjectSettings.voiceId);
  const [review, setReview] = useState<ReviewResource | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [ideaMessages, setIdeaMessages] = useState<IdeaChatMessage[]>([]);
  const [ideaInput, setIdeaInput] = useState('');
  const [ideaChatError, setIdeaChatError] = useState<string | null>(null);
  const [isSendingIdea, setIsSendingIdea] = useState(false);
  const [isUsingIdea, setIsUsingIdea] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [speechMessage, setSpeechMessage] = useState<string | null>(null);
  const [isReviewing, setIsReviewing] = useState(false);
  const [updatingFindingId, setUpdatingFindingId] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlanResource | null>(null);
  const planPanelRef = useRef<HTMLElement | null>(null);
  const [scriptDraft, setScriptDraft] = useState('');
  const [sceneDrafts, setSceneDrafts] = useState<PlanScene[]>([]);
  const [planError, setPlanError] = useState<string | null>(null);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState(false);
  const [isCreatingArtwork, setIsCreatingArtwork] = useState(false);
  const [artworkMode, setArtworkMode] = useState<'fixture' | 'gemini' | null>(null);
  const [readyArtworkId, setReadyArtworkId] = useState<string | null>(null);
  const [isSavingPlan, setIsSavingPlan] = useState(false);
  const [isApprovingPlan, setIsApprovingPlan] = useState(false);
  const [acknowledgedPlanHash, setAcknowledgedPlanHash] = useState<string | null>(null);
  const [generation, setGeneration] = useState<GenerationResource | null>(null);
  const [isStartingGeneration, setIsStartingGeneration] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [captionsUrl, setCaptionsUrl] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isDeletingArtifact, setIsDeletingArtifact] = useState(false);
  const [feedbackRating, setFeedbackRating] = useState(5);
  const [feedbackCategory, setFeedbackCategory] = useState<GenerationFeedback['category']>('overall');
  const [feedbackStatus, setFeedbackStatus] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [isSavingFeedback, setIsSavingFeedback] = useState(false);
  const activeGenerationId = generation?.status === 'queued' || generation?.status === 'running' ? generation.id : null;
  const queuedAt = generation?.status === 'queued' ? Date.parse(generation.createdAt) : Number.NaN;
  const queuedForSeconds = Number.isFinite(queuedAt) ? Math.max(0, Math.floor((Date.now() - queuedAt) / 1000)) : 0;

  const firstVisual = plan?.scenes[0]?.visual;
  const artworkSetId = firstVisual?.type === 'artwork_scene' ? firstVisual.artworkSetId : null;
  const artworkToken = useCallback(async () => {
    if (!user) throw new Error('Sign in to view artwork.');
    return user.getIdToken();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void user.getIdToken().then((token) => getArtworkMode(token, controller.signal)).then((mode) => {
      if (!controller.signal.aborted) setArtworkMode(mode);
    }).catch(() => {
      if (!controller.signal.aborted) setArtworkMode(null);
    });
    return () => controller.abort();
  }, [user]);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!user) throw new ProjectsApiError('Please sign in again to open this project.');
    return getProject(await user.getIdToken(), projectId, signal);
  }, [projectId, user]);

  const restoreReview = useCallback(async (loadedProject: ProjectResource, signal?: AbortSignal) => {
    setReview(null);
    setReviewError(null);
    if (!user || !loadedProject.latestReviewId) return;
    try {
      const response = await getReview(await user.getIdToken(), projectId, loadedProject.latestReviewId);
      if (signal?.aborted) return;
      setReview(response.isCurrent && response.review.briefVersionId === loadedProject.brief.versionId ? response.review : null);
    } catch (cause: unknown) {
      if (signal?.aborted) return;
      setReviewError(cause instanceof ProjectsApiError ? cause.message : 'The saved review could not be loaded.');
    }
  }, [projectId, user]);

  const restorePlan = useCallback(async (loadedProject: ProjectResource, signal?: AbortSignal) => {
    setPlan(null);
    setScriptDraft('');
    setSceneDrafts([]);
    setPlanError(null);
    if (!user || !loadedProject.latestPlanId) return;
    try {
      const response = await getPlan(await user.getIdToken(), projectId, loadedProject.latestPlanId);
      if (signal?.aborted) return;
      if (!response.isCurrent || response.plan.briefVersionId !== loadedProject.brief.versionId) return;
      setPlan(response.plan);
      setScriptDraft(response.plan.scriptText);
      setSceneDrafts(response.plan.scenes);
    } catch (cause: unknown) {
      if (!signal?.aborted) setPlanError(cause instanceof ProjectsApiError ? cause.message : 'The saved plan could not be loaded.');
    }
  }, [projectId, user]);

  const restoreGeneration = useCallback(async (loadedProject: ProjectResource, signal?: AbortSignal) => {
    setGeneration(null);
    setGenerationError(null);
    if (!user || !loadedProject.currentGenerationId) return;
    try {
      const savedGeneration = await getGeneration(await user.getIdToken(), projectId, loadedProject.currentGenerationId, signal);
      if (!signal?.aborted) setGeneration(savedGeneration);
    } catch (cause: unknown) {
      if (!signal?.aborted) setGenerationError(cause instanceof ProjectsApiError ? cause.message : 'The saved generation status could not be loaded.');
    }
  }, [projectId, user]);

  useEffect(() => {
    document.title = 'Project — SketchTalk';
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    setProject(null);
    setPlan(null);
    setIdeaMessages([]);
    setIdeaIdeas([]);
    setIdeaInput('');
    setIdeaChatError(null);
    setIsEditing(false);
    setSaveMessage(null);
    void load(controller.signal)
      .then(async (loadedProject) => {
        setProject(loadedProject);
        await restoreReview(loadedProject, controller.signal);
        await restorePlan(loadedProject, controller.signal);
        await restoreGeneration(loadedProject, controller.signal);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(cause instanceof ProjectsApiError ? cause.message : 'We could not load this project. Please try again.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => {
      controller.abort();
      document.title = 'SketchTalk — Turn ideas into animated stories';
    };
  }, [load, restoreReview, restorePlan, restoreGeneration]);

  const sendIdeaMessage = async (rawMessage = ideaInput) => {
    const text = rawMessage.trim();
    if (!user || !text || isSendingIdea || [...text].length > 1200 || ideaMessages.length >= maxIdeaChatMessages) return;
    const userMessage: IdeaChatMessage = { role: 'user', content: text };
    const pendingMessages = [...ideaMessages, userMessage];
    setIdeaMessages(pendingMessages);
    setIdeaInput('');
    setIdeaChatError(null);
    setIsSendingIdea(true);
    try {
      const response = await sendIdeaChat(await user.getIdToken(), projectId, pendingMessages);
      setIdeaMessages([...pendingMessages, { role: 'assistant', content: response.reply }]);
      setIdeaIdeas(response.ideas);
    } catch (cause: unknown) {
      setIdeaMessages(ideaMessages);
      setIdeaInput(text);
      setIdeaChatError(cause instanceof ProjectsApiError ? cause.message : 'The idea assistant could not respond. Please try again.');
    } finally {
      setIsSendingIdea(false);
    }
  };

  const [ideaIdeas, setIdeaIdeas] = useState<Array<{ title: string; description: string }>>([]);

  const startVoiceInput = () => {
    const speechWindow = window as Window & { SpeechRecognition?: SpeechRecognitionConstructor; webkitSpeechRecognition?: SpeechRecognitionConstructor };
    const Recognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setSpeechMessage('Speech input is not available in this browser. You can still type your idea.');
      return;
    }
    setSpeechMessage('Speak your idea. The recognized words will appear in the text box for you to review.');
    const recognition = new Recognition();
    recognition.lang = navigator.language || 'en-IN';
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results).map((result) => result[0]?.transcript ?? '').join(' ').trim();
      if (transcript) setIdeaInput((current) => current ? `${current} ${transcript}` : transcript);
    };
    recognition.onerror = () => {
      setSpeechMessage('Speech recognition stopped. Check microphone permission or type your idea instead.');
      setIsListening(false);
    };
    recognition.onend = () => setIsListening(false);
    setIsListening(true);
    try { recognition.start(); }
    catch { setIsListening(false); setSpeechMessage('Speech recognition could not start. You can type your idea instead.'); }
  };

  const useIdeaAsBrief = async (idea: { title: string; description: string }) => {
    if (!user || !project || isSaving || isUsingIdea || isReviewing || isGeneratingPlan || isSavingPlan
      || planHasChanges || generation?.status === 'queued' || generation?.status === 'running') return;
    setIsUsingIdea(true);
    setIsSaving(true);
    setPlanError(null);
    setSaveMessage(null);
    try {
      const saved = await updateBrief(await user.getIdToken(), projectId, {
        expectedRevision: project.brief.revision,
        description: idea.description,
        targetDurationSeconds: project.brief.targetDurationSeconds,
        language: project.brief.language,
        voiceId: project.brief.voiceId,
        visualStyleId: project.brief.visualStyleId,
      });
      setProject(saved);
      setDescription(saved.brief.description);
      setDuration(saved.brief.targetDurationSeconds);
      setVoiceId(saved.brief.voiceId);
      setReview(null);
      setReviewError(null);
      setPlan(null);
      setGeneration(null);
      setVideoUrl(null);
      setCaptionsUrl(null);
      setScriptDraft('');
      setSceneDrafts([]);
      setAcknowledgedPlanHash(null);
      setSaveMessage(`“${idea.title}” was saved as brief version ${saved.brief.revision}. Creating a script and scene draft for you to review.`);
      setIsSaving(false);
      setIsGeneratingPlan(true);
      planPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

      const response = await createPlan(await user.getIdToken(), projectId, {
        briefVersionId: saved.brief.versionId,
      });
      if (!response.isCurrent || response.plan.briefVersionId !== saved.brief.versionId) {
        const current = await load();
        setProject(current);
        await restorePlan(current);
        setPlanError('The saved idea changed while its story draft was being created. Reload the project and try again.');
        planPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      setPlan(response.plan);
      setScriptDraft(response.plan.scriptText);
      setSceneDrafts(response.plan.scenes);
      setGeneration(null);
      setProject(await load());
      planPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (cause: unknown) {
      setPlanError(cause instanceof ProjectsApiError ? cause.message : 'We could not turn this idea into a story draft. Please try again.');
      planPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } finally {
      setIsSaving(false);
      setIsGeneratingPlan(false);
      setIsUsingIdea(false);
    }
  };

  const handleRetry = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const loadedProject = await load();
      setProject(loadedProject);
      await restoreReview(loadedProject);
      await restorePlan(loadedProject);
      await restoreGeneration(loadedProject);
    } catch (cause: unknown) {
      setError(cause instanceof ProjectsApiError ? cause.message : 'We could not load this project. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const startGeneration = async () => {
    if (!user || !project || !plan || plan.status !== 'approved' || project.approvedPlanId !== plan.id || isStartingGeneration) return;
    setIsStartingGeneration(true);
    setGenerationError(null);
    try {
      const result = await createGeneration(
        await user.getIdToken(), projectId,
        { planId: plan.id, planHash: plan.contentHash },
        crypto.randomUUID(),
      );
      setGeneration(result.generation);
      const updatedProject = await load();
      setProject(updatedProject);
    } catch (cause: unknown) {
      setGenerationError(cause instanceof ProjectsApiError ? cause.message : 'The video could not be queued. Please try again.');
    } finally {
      setIsStartingGeneration(false);
    }
  };

  const downloadGeneration = async () => {
    if (!user || !generation || generation.status !== 'ready') return;
    setMediaError(null);
    try {
      const media = await getGenerationMediaUrls(await user.getIdToken(), projectId, generation.id, 'download');
      const anchor = document.createElement('a');
      anchor.href = media.url;
      anchor.download = media.filename;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (cause: unknown) {
      setMediaError(cause instanceof ProjectsApiError ? cause.message : 'The video could not be downloaded. Please try again.');
    }
  };

  const deleteGenerationVideo = async () => {
    if (!user || !generation || generation.status !== 'ready') return;
    if (!window.confirm('Delete this video file? The project, script, and scene history will stay in your studio.')) return;
    setIsDeletingArtifact(true);
    setMediaError(null);
    try {
      await deleteGenerationArtifact(await user.getIdToken(), projectId, generation.id);
      setGeneration(await getGeneration(await user.getIdToken(), projectId, generation.id));
      setVideoUrl(null);
      setCaptionsUrl(null);
    } catch (cause: unknown) {
      setMediaError(cause instanceof ProjectsApiError ? cause.message : 'The video could not be deleted. Please try again.');
    } finally {
      setIsDeletingArtifact(false);
    }
  };

  const saveGenerationFeedback = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || !generation || generation.status !== 'ready') return;
    setIsSavingFeedback(true);
    setFeedbackError(null);
    setFeedbackStatus(null);
    try {
      await submitGenerationFeedback(await user.getIdToken(), projectId, generation.id, { rating: feedbackRating, category: feedbackCategory });
      setFeedbackStatus('Thanks, your feedback was saved. You can update it later.');
    } catch (cause: unknown) {
      setFeedbackError(cause instanceof ProjectsApiError ? cause.message : 'Feedback could not be saved. Please try again.');
    } finally {
      setIsSavingFeedback(false);
    }
  };

  useEffect(() => {
    if (!user || !activeGenerationId) return;
    const controller = new AbortController();
    let delayMs = 2_000;

    const poll = async () => {
      try {
        const token = await user.getIdToken();
        if (controller.signal.aborted) return;
        const latest = await getGeneration(token, projectId, activeGenerationId, controller.signal);
        if (controller.signal.aborted) return;
        setGeneration((current) => current?.id === activeGenerationId ? latest : current);
        setGenerationError(null);
        if (latest.status === 'ready' || latest.status === 'failed') {
          const workflowStage = latest.status;
          setProject((current) => current?.currentGenerationId === activeGenerationId && current.workflowStage === 'generating'
            ? { ...current, workflowStage }
            : current);
        }
        if (latest.status !== 'queued' && latest.status !== 'running') return;
      } catch (cause: unknown) {
        if (controller.signal.aborted) return;
        setGenerationError(cause instanceof ProjectsApiError ? cause.message : 'Generation progress could not be refreshed.');
      }

      // Schedule the next check even when the delay and generation status have not changed.
      delayMs = Math.min(10_000, Math.ceil(delayMs * 1.5));
      timer = window.setTimeout(poll, delayMs);
    };

    let timer = window.setTimeout(poll, delayMs);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeGenerationId, projectId, user]);

  useEffect(() => {
    setVideoUrl(null);
    setCaptionsUrl(null);
    setMediaError(null);
    if (!user || !generation || generation.status !== 'ready') return;
    let cancelled = false;
    void (async () => {
      try {
        const media = await getGenerationMediaUrls(await user.getIdToken(), projectId, generation.id, 'preview');
        if (!cancelled) { setVideoUrl(media.url); setCaptionsUrl(media.captionsUrl); }
      } catch (cause: unknown) {
        if (!cancelled) setMediaError(cause instanceof ProjectsApiError ? cause.message : 'The preview link could not be prepared.');
      }
    })();
    return () => { cancelled = true; };
  }, [generation?.id, generation?.status, projectId, user]);

  useEffect(() => {
    setFeedbackStatus(null);
    setFeedbackError(null);
    setFeedbackRating(5);
    setFeedbackCategory('overall');
    if (!user || !generation || generation.status !== 'ready') return;
    let cancelled = false;
    void (async () => {
      try {
        const saved = await getGenerationFeedback(await user.getIdToken(), projectId, generation.id);
        if (cancelled || !saved) return;
        setFeedbackRating(saved.rating);
        setFeedbackCategory(saved.category);
        setFeedbackStatus('Feedback saved. You can update it later.');
      } catch {
        // Keep the feedback form available if loading its saved state fails.
      }
    })();
    return () => { cancelled = true; };
  }, [generation?.id, generation?.status, projectId, user]);

  const runReview = async (force: boolean) => {
    if (!user || !project || isReviewing || isEditing) return;
    setIsReviewing(true);
    setReviewError(null);
    try {
      const response = await createReview(await user.getIdToken(), projectId, {
        briefVersionId: project.brief.versionId,
        force,
      });
      if (!response.isCurrent || response.review.briefVersionId !== project.brief.versionId) {
        setReview(null);
        const current = await load();
        setProject(current);
        await restoreReview(current);
        setReviewError('This brief changed while the review was running. Reload the project and review the saved version.');
        return;
      }
      setReview(response.review);
      const updatedProject = await load();
      setProject(updatedProject);
    } catch (cause: unknown) {
      setReviewError(cause instanceof ProjectsApiError ? cause.message : 'We could not review this brief. Please try again.');
    } finally {
      setIsReviewing(false);
    }
  };

  const setFindingDisposition = async (finding: ReviewFinding, disposition: ReviewDisposition) => {
    if (!user || !review || updatingFindingId) return;
    const previous = review;
    setUpdatingFindingId(finding.id);
    setReviewError(null);
    setReview({ ...review, findings: review.findings.map((item) => item.id === finding.id ? { ...item, disposition } : item) });
    try {
      await updateReviewDisposition(await user.getIdToken(), projectId, review.id, finding.id, disposition);
    } catch (cause: unknown) {
      setReview(previous);
      setReviewError(cause instanceof ProjectsApiError ? cause.message : 'We could not save your response. Please try again.');
    } finally {
      setUpdatingFindingId(null);
    }
  };

  const beginEditing = () => {
    if (!project || isReviewing || isGeneratingPlan || isSavingPlan || isApprovingPlan || planHasChanges || generation?.status === 'queued' || generation?.status === 'running') return;
    setDescription(project.brief.description);
    setDuration(project.brief.targetDurationSeconds);
    setVoiceId(project.brief.voiceId);
    setSaveMessage(null);
    setIsEditing(true);
  };

  const hasBriefChanges = project !== null && (
    description.trim() !== project.brief.description
    || duration !== project.brief.targetDurationSeconds
    || voiceId !== project.brief.voiceId
  );

  const saveBrief = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || !project || isSaving) return;
    setIsSaving(true);
    setSaveMessage(null);
    try {
      const saved = await updateBrief(await user.getIdToken(), projectId, {
        expectedRevision: project.brief.revision,
        description,
        targetDurationSeconds: duration,
        language: project.brief.language,
        voiceId,
        visualStyleId: project.brief.visualStyleId,
      });
      setProject(saved);
      setReview(null);
      setReviewError(null);
      setPlan(null);
      setGeneration(null);
      setScriptDraft('');
      setSceneDrafts([]);
      setIsEditing(false);
      setSaveMessage('Your brief is saved as a new version.');
    } catch (cause: unknown) {
      setSaveMessage(cause instanceof ProjectsApiError ? cause.message : 'We could not save your changes. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const planHasChanges = plan !== null && (
    scriptDraft !== plan.scriptText || JSON.stringify(sceneDrafts) !== JSON.stringify(plan.scenes)
  );

  const generatePlan = async (artwork = false) => {
    if (!user || !project || isGeneratingPlan || isSavingPlan) return;
    setIsGeneratingPlan(true);
    setIsCreatingArtwork(artwork);
    setPlanError(null);
    try {
      const response = await createPlan(await user.getIdToken(), projectId, {
        briefVersionId: project.brief.versionId,
        ...(review?.briefVersionId === project.brief.versionId ? { reviewId: review.id } : {}),
        force: plan !== null,
        artwork,
      });
      if (!response.isCurrent || response.plan.briefVersionId !== project.brief.versionId) {
        const current = await load();
        setProject(current);
        await restorePlan(current);
        setPlanError('The brief changed while the plan was being created. Reload the project and try again.');
        return;
      }
      setPlan(response.plan);
      setGeneration(null);
      setScriptDraft(response.plan.scriptText);
      setSceneDrafts(response.plan.scenes);
      setProject(await load());
    } catch (cause: unknown) {
      setPlanError(cause instanceof ProjectsApiError ? cause.message : 'We could not create a plan. Please try again.');
    } finally {
      setIsGeneratingPlan(false);
      setIsCreatingArtwork(false);
    }
  };

  const savePlan = async () => {
    if (!user || !plan || !planHasChanges || isSavingPlan) return;
    setIsSavingPlan(true);
    setPlanError(null);
    try {
      const response = await savePlanRevision(await user.getIdToken(), projectId, plan.id, {
        expectedVersion: plan.version,
        scriptText: scriptDraft,
        scenes: sceneDrafts,
      });
      setPlan(response.plan);
      setGeneration(null);
      setScriptDraft(response.plan.scriptText);
      setSceneDrafts(response.plan.scenes);
      setProject(await load());
    } catch (cause: unknown) {
      setPlanError(cause instanceof ProjectsApiError ? cause.message : 'We could not save the plan. Please try again.');
    } finally {
      setIsSavingPlan(false);
    }
  };

  const approveCurrentPlan = async () => {
    const timingMismatch = plan !== null && isNarrationTimingMismatch(plan.estimatedDurationSeconds, project?.brief.targetDurationSeconds ?? defaultProjectSettings.targetDurationSeconds);
    if (!user || !plan || planHasChanges || plan.status !== 'draft' || isApprovingPlan || (timingMismatch && acknowledgedPlanHash !== plan.contentHash)) return;
    setIsApprovingPlan(true);
    setPlanError(null);
    try {
      setPlan(await approvePlan(await user.getIdToken(), projectId, plan.id, plan.contentHash, timingMismatch));
      setProject(await load());
    } catch (cause: unknown) {
      setPlanError(cause instanceof ProjectsApiError ? cause.message : 'We could not approve this plan. Please try again.');
    } finally {
      setIsApprovingPlan(false);
    }
  };

  const updateScene = (sceneId: string, transform: (scene: PlanScene) => PlanScene) => {
    setSceneDrafts((current) => current.map((scene) => scene.sceneId === sceneId ? transform(scene) : scene));
  };

  const moveScene = (index: number, direction: -1 | 1) => {
    setSceneDrafts((current) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= current.length) return current;
      const reordered = [...current];
      [reordered[index], reordered[nextIndex]] = [reordered[nextIndex]!, reordered[index]!];
      return reordered.map((scene, sceneIndex) => ({ ...scene, order: sceneIndex + 1 }));
    });
  };

  return (
    <div className="dashboard-page">
      <header className="dashboard-header">
        <Brand />
        <a className="dashboard-back-link" href="/dashboard">← Back to your studio</a>
      </header>
      <main className="project-page-main">
        {isLoading ? (
          <section className="dashboard-project-message" role="status"><span className="dashboard-empty-icon" aria-hidden="true">✦</span><p>Opening your project…</p></section>
        ) : error || !project ? (
          <section className="dashboard-project-message dashboard-project-message-error" role="alert">
            <span className="dashboard-empty-icon" aria-hidden="true">✦</span>
            <div><h1>We couldn’t open this project.</h1><p>{error ?? 'This project could not be found.'}</p><button className="dashboard-primary-action" type="button" onClick={() => void handleRetry()}>Try again</button></div>
          </section>
        ) : (
          <>
            <p className="dashboard-eyebrow"><span aria-hidden="true">✦</span> YOUR PROJECT</p>
            <div className="project-page-title-row">
              <div><h1>{project.title}</h1><p>Saved draft · version {project.brief.revision} · {projectDurationOptions.find((option) => option.seconds === project.brief.targetDurationSeconds)?.label}</p></div>
              <span className={`dashboard-project-status status-${project.workflowStage}`}><span aria-hidden="true" />{workflowLabel[project.workflowStage]}</span>
            </div>
            <section className="project-brief-panel" aria-labelledby="project-brief-title">
              <div className="project-brief-heading"><div><span className="dashboard-coming-soon">YOUR DESCRIPTION</span><h2 id="project-brief-title">The idea behind this video</h2></div>
                {!isEditing && <button className="project-edit-button" type="button" onClick={beginEditing} disabled={isReviewing || isGeneratingPlan || isSavingPlan || isApprovingPlan || planHasChanges}>Edit brief</button>}
              </div>
              {isEditing ? (
                <form className="project-brief-form" onSubmit={(event) => void saveBrief(event)}>
                  <label htmlFor="edit-description">Description</label>
                  <textarea id="edit-description" value={description} onChange={(event) => setDescription(event.target.value)} disabled={isSaving} required aria-describedby="edit-description-count" />
                  <p className="project-character-count" id="edit-description-count">{countTrimmedCodePoints(description)} / {briefLimits.descriptionCodePoints} characters</p>
                  <label htmlFor="edit-duration">Video length</label>
                  <select id="edit-duration" value={duration} onChange={(event) => setDuration(Number(event.target.value) as UpdateBriefRequest['targetDurationSeconds'])} disabled={isSaving}>
                    {projectDurationOptions.map((option) => <option key={option.seconds} value={option.seconds}>{option.label}</option>)}
                  </select>
                  <label htmlFor="edit-voice">Narration voice</label>
                  <select id="edit-voice" value={voiceId} onChange={(event) => setVoiceId(event.target.value as UpdateBriefRequest['voiceId'])} disabled={isSaving}>
                    {projectVoiceOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                  {saveMessage && <p className="project-save-message" role="status">{saveMessage}</p>}
                  <div className="project-brief-actions"><button className="project-edit-button" type="button" onClick={() => { setIsEditing(false); setSaveMessage(null); }} disabled={isSaving}>Cancel</button><button className="dashboard-primary-action" type="submit" disabled={isSaving || !hasBriefChanges || countTrimmedCodePoints(description) < briefLimits.descriptionMinCodePoints || countTrimmedCodePoints(description) > briefLimits.descriptionCodePoints}>{isSaving ? 'Saving…' : 'Save new version'}</button></div>
                </form>
              ) : (
                <>
                  <p className="project-brief-description">{project.brief.description}</p>
                  <dl className="project-brief-settings">
                    <div><dt>Length</dt><dd>{projectDurationOptions.find((option) => option.seconds === project.brief.targetDurationSeconds)?.label}</dd></div>
                    <div><dt>Language</dt><dd>English</dd></div>
                    <div><dt>Voice</dt><dd>{projectVoiceOptions.find((option) => option.id === project.brief.voiceId)?.label ?? 'English'}</dd></div>
                  </dl>
                  {saveMessage && <p className="project-save-message" role="status">{saveMessage}</p>}
                </>
              )}
            </section>
            <section className="project-review-panel" aria-labelledby="project-review-title">
              <div className="project-review-heading">
                <div><span className="dashboard-coming-soon">IDEA STUDIO</span><h2 id="project-review-title">Make the idea clearer</h2></div>
                <button className="dashboard-primary-action" type="button" onClick={() => void runReview(Boolean(review))} disabled={isReviewing || isEditing || isSaving}>
                  {isReviewing ? 'Reviewing…' : review ? 'Review again' : 'Review saved idea'}
                </button>
              </div>
              <div className="idea-chat" aria-label="Chat with SketchTalk Idea Studio">
                <div className="idea-chat-messages" aria-live="polite" aria-relevant="additions text">
                  {ideaMessages.length === 0 ? (
                    <div className="idea-chat-welcome"><span className="idea-chat-sparkle" aria-hidden="true">✦</span><div><strong>Let’s find the story inside your idea.</strong><p>Tell me who it’s for, what you want to explain, or ask for a few story directions.</p></div></div>
                  ) : ideaMessages.map((message, index) => (
                    <div className={`idea-chat-message ${message.role === 'user' ? 'idea-chat-message-user' : 'idea-chat-message-assistant'}`} key={`${message.role}-${index}`}>
                      <span className="idea-chat-speaker">{message.role === 'user' ? 'You' : 'SketchTalk'}</span><p>{message.content}</p>
                    </div>
                  ))}
                  {isSendingIdea && <p className="project-review-loading" role="status">SketchTalk is thinking of a few directions…</p>}
                </div>
                {ideaIdeas.length > 0 && <div className="idea-chat-ideas" aria-label="Suggested video ideas">
                  <h3>A few directions to explore</h3>
                  <p className="idea-chat-selection-note">Choose an idea to save it as a new project description, create a script and scene draft, and jump to it for review.</p>
                  {ideaIdeas.map((idea, index) => <article className="idea-chat-card" key={`${idea.title}-${index}`}><h4>{idea.title}</h4><p>{idea.description}</p><button type="button" className="project-edit-button" onClick={() => void useIdeaAsBrief(idea)} disabled={isEditing || isSaving || isUsingIdea || isGeneratingPlan || isReviewing || planHasChanges || generation?.status === 'queued' || generation?.status === 'running'}>{isUsingIdea ? 'Preparing story draft…' : 'Use this idea'}</button></article>)}
                </div>}
                {ideaChatError && <p className="project-review-error" role="alert">{ideaChatError}</p>}
                {speechMessage && <p className="project-review-loading" role="status">{speechMessage}</p>}
                <form className="idea-chat-composer" onSubmit={(event) => { event.preventDefault(); void sendIdeaMessage(); }}>
                  <label className="visually-hidden" htmlFor="idea-chat-input">Describe your video idea or ask for suggestions</label>
                  <textarea id="idea-chat-input" rows={3} maxLength={2400} value={ideaInput} onChange={(event) => setIdeaInput(event.target.value)} placeholder="For example: I want a fun story about a clever crow for children around 10…" disabled={isSendingIdea || ideaMessages.length >= maxIdeaChatMessages} />
                  <div className="idea-chat-composer-actions">
                    <button className="project-edit-button" type="button" onClick={startVoiceInput} disabled={isSendingIdea || isListening || ideaMessages.length >= maxIdeaChatMessages} aria-label="Speak your idea">{isListening ? 'Listening…' : '🎙 Speak'}</button>
                    <span className="idea-chat-count">{[...ideaInput].length} / 1,200</span>
                    <button className="dashboard-primary-action" type="submit" disabled={isSendingIdea || !ideaInput.trim() || [...ideaInput.trim()].length > 1200 || ideaMessages.length >= maxIdeaChatMessages}>{isSendingIdea ? 'Thinking…' : 'Send idea'}</button>
                  </div>
                </form>
                {ideaMessages.length >= maxIdeaChatMessages && <button type="button" className="project-edit-button" onClick={() => { setIdeaMessages([]); setIdeaIdeas([]); setIdeaChatError(null); }}>Start a new chat</button>}
                <p className="idea-chat-privacy">This chat stays in this browser session and is not saved to your project. With live Gemini enabled, sending a message also sends this project’s title, saved description, and target length to Google. Free-tier content may be used to improve Google products, so avoid sensitive or identifying details. Speech recognition is handled by your browser and may use a remote speech service; the transcript stays in the composer until you send it. You can always type instead.</p>
              </div>
              <div className="project-review-divider"><span>ADVISORY REVIEW</span></div>
              <p className="project-review-disclaimer">Your saved description is processed by SketchTalk’s configured review service. When live review is enabled, that service is Google Gemini. Suggestions are advisory, not a fact-check; please verify important claims yourself. Accepting a suggestion records your choice but does not edit your description.</p>
              {reviewError && <p className="project-review-error" role="alert">{reviewError}</p>}
              {isReviewing && <p className="project-review-loading" role="status">Checking the saved version of your description…</p>}
              {review && review.briefVersionId === project.brief.versionId && (
                <div className="project-review-result">
                  <p className="project-review-summary">{review.summary}</p>
                  {review.findings.length === 0 ? <p className="project-review-empty">No suggestions from this review. You can still edit your description whenever you like.</p> : (
                    <ul className="project-review-findings">
                      {review.findings.map((finding) => (
                        <li className="project-review-finding" key={finding.id}>
                          <div className="project-review-tags"><span>{reviewCategoryLabels[finding.category]}</span><span className={`review-severity-${finding.severity}`}>{reviewSeverityLabels[finding.severity]}</span></div>
                          <p>{finding.message}</p>
                          {finding.suggestedQuestion && <p className="project-review-suggestion"><strong>Consider:</strong> {finding.suggestedQuestion}</p>}
                          {finding.suggestedRewrite && <p className="project-review-suggestion"><strong>Possible wording:</strong> {finding.suggestedRewrite}</p>}
                          <div className="project-review-actions" aria-label="Your response to this suggestion">
                            <button type="button" className={finding.disposition === 'accepted' ? 'is-selected' : ''} onClick={() => void setFindingDisposition(finding, 'accepted')} disabled={updatingFindingId !== null}>{updatingFindingId === finding.id ? 'Saving…' : 'Accept suggestion'}</button>
                            <button type="button" className={finding.disposition === 'dismissed' ? 'is-selected' : ''} onClick={() => void setFindingDisposition(finding, 'dismissed')} disabled={updatingFindingId !== null}>Dismiss</button>
                            {finding.disposition !== 'pending' && <span className="project-review-disposition">{finding.disposition === 'accepted' ? 'Accepted' : 'Dismissed'}</span>}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
            <section ref={planPanelRef} className="project-plan-panel" aria-labelledby="project-plan-title">
              <div className="project-plan-heading">
                <div><span className="dashboard-coming-soon">SCRIPT & SCENES</span><h2 id="project-plan-title">Shape the story before it moves</h2></div>
                <button className="dashboard-primary-action" type="button" onClick={() => void generatePlan()} disabled={isGeneratingPlan || isSavingPlan || isEditing || isReviewing || planHasChanges}>
                  {isGeneratingPlan ? 'Creating draft…' : plan ? 'Create a new draft' : 'Create script & scenes'}
                </button>
              </div>
              <p className="project-plan-intro">Start with a draft based on your saved description{review ? ' and advisory review' : ''}. Edit the narration and each scene, then approve the exact saved version before you create a video.</p>
              {artworkMode && project.brief.targetDurationSeconds === 30 && (
                <div className="project-artwork-option">
                  <p>{artworkMode === 'fixture'
                    ? 'Use “Mina and the Lantern” as the saved description to try the local artwork sample.'
                    : 'Create artwork for one character who notices, reaches for, and lifts an object. This sends the saved brief and generated poses to Gemini.'}</p>
                  <button type="button" className="project-edit-button" onClick={() => void generatePlan(true)} disabled={isGeneratingPlan || isSavingPlan || isApprovingPlan || isEditing || isReviewing || planHasChanges || Boolean(activeGenerationId)}>
                    {isCreatingArtwork ? 'Preparing artwork…' : 'Create draft with artwork'}
                  </button>
                </div>
              )}
              {planError && <p className="project-review-error" role="alert">{planError}</p>}
              {isGeneratingPlan && <p className="project-review-loading" role="status">{isCreatingArtwork ? 'Preparing the setting, object, and four character poses…' : 'Planning a narration and scene outline…'}</p>}
              {!plan && !isGeneratingPlan && <p className="project-plan-empty">Your script and scene outline will appear here. You can edit every scene before approval.</p>}
              {plan && plan.briefVersionId === project.brief.versionId && (
                <div className="project-plan-editor">
                  <div className="project-plan-status-row"><span>Plan version {plan.version}</span><span className={plan.status === 'approved' ? 'plan-approved' : 'plan-draft'}>{plan.status === 'approved' ? 'Approved' : 'Draft'}</span></div>
                  <label htmlFor="plan-script">Narration script</label>
                  <textarea id="plan-script" value={scriptDraft} onChange={(event) => setScriptDraft(event.target.value)} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} />
                  <p className="project-plan-estimate">Estimated narration: about {estimateNarrationDurationSeconds(scriptDraft)} seconds at 130 words per minute. Target video: {project.brief.targetDurationSeconds} seconds. Timing estimate is a guide.</p>
                  {isNarrationTimingMismatch(estimateNarrationDurationSeconds(scriptDraft), project.brief.targetDurationSeconds) && <label className="project-plan-timing-warning"><input type="checkbox" checked={acknowledgedPlanHash === plan.contentHash} onChange={(event) => setAcknowledgedPlanHash(event.target.checked ? plan.contentHash : null)} disabled={planHasChanges || plan.status !== 'draft' || isApprovingPlan} /> The narration estimate is far from the target video length. I have reviewed this difference and want to approve this version.</label>}
                  {artworkSetId && <ArtworkPreview key={artworkSetId} projectId={projectId} setId={artworkSetId} getToken={artworkToken} onReady={setReadyArtworkId} />}
                  <h3>Scene outline</h3>
                  <p className="project-plan-estimate">Scene durations should total about {project.brief.targetDurationSeconds} seconds.</p>
                  <ol className="project-scene-list">
                    {sceneDrafts.map((scene, index) => (
                      <li className="project-scene-card" key={scene.sceneId}>
                        <div className="project-scene-card-heading"><h4>Scene {index + 1}</h4>{!artworkSetId && <div className="project-scene-order-actions" aria-label={`Reorder scene ${index + 1}`}>
                          <button type="button" onClick={() => moveScene(index, -1)} disabled={index === 0 || plan.status !== 'draft' || isSavingPlan} aria-label={`Move scene ${index + 1} up`}>↑</button>
                          <button type="button" onClick={() => moveScene(index, 1)} disabled={index === sceneDrafts.length - 1 || plan.status !== 'draft' || isSavingPlan} aria-label={`Move scene ${index + 1} down`}>↓</button>
                        </div>}</div>
                        <label htmlFor={`scene-duration-${scene.sceneId}`}>Scene length (seconds)</label>
                        <input id={`scene-duration-${scene.sceneId}`} type="number" min={1} max={90} value={scene.durationSeconds} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => updateScene(scene.sceneId, (current) => ({ ...current, durationSeconds: Number(event.target.value) }))} />
                        <label htmlFor={`scene-narration-${scene.sceneId}`}>Narration for this scene</label>
                        <textarea id={`scene-narration-${scene.sceneId}`} value={scene.narrationText} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => updateScene(scene.sceneId, (current) => ({ ...current, narrationText: event.target.value }))} />
                        <label htmlFor={`scene-caption-${scene.sceneId}`}>On-screen caption</label>
                        <input id={`scene-caption-${scene.sceneId}`} value={scene.captionText} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => updateScene(scene.sceneId, (current) => ({ ...current, captionText: event.target.value }))} />
                        <label htmlFor={`scene-visual-title-${scene.sceneId}`}>Visual cue title</label>
                        <input id={`scene-visual-title-${scene.sceneId}`} value={scene.visual.title} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => updateScene(scene.sceneId, (current) => ({ ...current, visual: { ...current.visual, title: event.target.value } as SceneVisual }))} />
                        {scene.visual.type === 'title_card' && <>
                          <label htmlFor={`scene-subtitle-${scene.sceneId}`}>Subtitle</label>
                          <input id={`scene-subtitle-${scene.sceneId}`} value={scene.visual.subtitle ?? ''} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => updateScene(scene.sceneId, (current) => current.visual.type === 'title_card' ? ({ ...current, visual: { ...current.visual, subtitle: event.target.value } }) : current)} />
                        </>}
                        {scene.visual.type === 'concept_map' && <>
                          <label htmlFor={`scene-nodes-${scene.sceneId}`}>Diagram node labels (one per line)</label>
                          <textarea id={`scene-nodes-${scene.sceneId}`} value={scene.visual.nodes.map((node) => node.label).join('\n')} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => {
                            const labels = event.target.value.split('\n');
                            updateScene(scene.sceneId, (current) => current.visual.type === 'concept_map' ? ({ ...current, visual: { ...current.visual, nodes: current.visual.nodes.map((node, nodeIndex) => ({ ...node, label: labels[nodeIndex] ?? node.label })) } }) : current);
                          }} />
                          <p className="project-plan-estimate">Connections: {scene.visual.connections.map((connection) => `${connection.from} → ${connection.to}${connection.label ? ` (${connection.label})` : ''}`).join(' · ')}</p>
                        </>}
                        {scene.visual.type === 'process_flow' && <>
                          <label htmlFor={`scene-steps-${scene.sceneId}`}>Flow steps (one per line)</label>
                          <textarea id={`scene-steps-${scene.sceneId}`} value={scene.visual.steps.join('\n')} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => {
                            const steps = event.target.value.split('\n');
                            updateScene(scene.sceneId, (current) => current.visual.type === 'process_flow' ? ({ ...current, visual: { ...current.visual, steps, activeStepIndex: Math.min(current.visual.activeStepIndex, steps.length - 1) } }) : current);
                          }} />
                          <label htmlFor={`scene-active-step-${scene.sceneId}`}>Highlighted step</label>
                          <input id={`scene-active-step-${scene.sceneId}`} type="number" min={0} max={scene.visual.steps.length - 1} value={scene.visual.activeStepIndex} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => updateScene(scene.sceneId, (current) => current.visual.type === 'process_flow' ? ({ ...current, visual: { ...current.visual, activeStepIndex: Number(event.target.value) } }) : current)} />
                        </>}
                        {scene.visual.type === 'array_search' && <>
                          <label htmlFor={`scene-array-items-${scene.sceneId}`}>Array values (one per line)</label>
                          <textarea id={`scene-array-items-${scene.sceneId}`} value={scene.visual.items.join('\n')} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => {
                            const items = event.target.value.split('\n');
                            updateScene(scene.sceneId, (current) => current.visual.type === 'array_search' ? ({ ...current, visual: { ...current.visual, items } }) : current);
                          }} />
                          <label htmlFor={`scene-highlight-${scene.sceneId}`}>Highlighted positions (comma-separated, starting at 0)</label>
                          <input id={`scene-highlight-${scene.sceneId}`} value={scene.visual.highlightIndexes.join(', ')} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => {
                            const indexes = event.target.value.split(',').map((value) => value.trim()).filter(Boolean).map(Number);
                            updateScene(scene.sceneId, (current) => current.visual.type === 'array_search' ? ({ ...current, visual: { ...current.visual, highlightIndexes: indexes } }) : current);
                          }} />
                          <p className="project-plan-estimate">Pointers: {scene.visual.pointers.map((pointer) => `${pointer.label} at ${pointer.index}`).join(' · ') || 'None'}</p>
                        </>}
                        {scene.visual.type === 'story_scene' && <>
                          {crowActionProp(scene.visual.action) !== undefined && <p className="project-plan-estimate">This shot uses one crow and a matching object.</p>}
                          {elephantActionProp(scene.visual.action) !== undefined && <p className="project-plan-estimate">This shot uses a lead elephant, the canyon setting, and a matching object.</p>}
                          <label htmlFor={`scene-environment-${scene.sceneId}`}>Setting</label>
                          <select id={`scene-environment-${scene.sceneId}`} value={scene.visual.environment} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan || elephantActionProp(scene.visual.action) !== undefined} onChange={(event) => updateScene(scene.sceneId, (current) => current.visual.type === 'story_scene' ? ({ ...current, visual: { ...current.visual, environment: event.target.value as StorySceneVisual['environment'] } }) : current)}>
                            {storyEnvironmentIds.map((environment) => <option key={environment} value={environment}>{environment}</option>)}
                          </select>
                          <label htmlFor={`scene-action-${scene.sceneId}`}>Scene action</label>
                          <select id={`scene-action-${scene.sceneId}`} value={scene.visual.action} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => {
                            const action = event.target.value as StorySceneVisual['action'];
                            updateScene(scene.sceneId, (current) => current.visual.type === 'story_scene'
                              ? { ...current, visual: { ...current.visual, action, prop: fixedStoryProp(action) ?? current.visual.prop, environment: elephantActionProp(action) !== undefined ? 'canyon' : current.visual.environment } }
                              : current);
                          }}>
                            {availableStoryActions(scene.visual).map((action) => <option key={action} value={action}>{storyActionLabels[action] ?? action}</option>)}
                          </select>
                          <label htmlFor={`scene-prop-${scene.sceneId}`}>Main object</label>
                          <select id={`scene-prop-${scene.sceneId}`} value={scene.visual.prop} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan || fixedStoryProp(scene.visual.action) !== undefined} onChange={(event) => updateScene(scene.sceneId, (current) => current.visual.type === 'story_scene' ? ({ ...current, visual: { ...current.visual, prop: event.target.value as StorySceneVisual['prop'] } }) : current)}>
                            {storyPropIds.map((prop) => <option key={prop} value={prop}>{prop}</option>)}
                          </select>
                          {scene.visual.characters.map((character, characterIndex) => <div className="project-scene-character" key={`${scene.sceneId}-${characterIndex}`}>
                            <strong>Character {characterIndex + 1}</strong>
                            <label htmlFor={`scene-character-name-${scene.sceneId}-${characterIndex}`}>Name</label>
                            <input id={`scene-character-name-${scene.sceneId}-${characterIndex}`} value={character.name} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => updateScene(scene.sceneId, (current) => current.visual.type === 'story_scene' ? ({ ...current, visual: { ...current.visual, characters: current.visual.characters.map((entry, entryIndex) => entryIndex === characterIndex ? { ...entry, name: event.target.value } : entry) } }) : current)} />
                            <label htmlFor={`scene-character-type-${scene.sceneId}-${characterIndex}`}>Character style</label>
                            <select id={`scene-character-type-${scene.sceneId}-${characterIndex}`} value={character.type} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan || (scene.visual.type === 'story_scene' && characterIndex === 0 && fixedStoryProp(scene.visual.action) !== undefined)} onChange={(event) => updateScene(scene.sceneId, (current) => current.visual.type === 'story_scene' ? ({ ...current, visual: { ...current.visual, characters: current.visual.characters.map((entry, entryIndex) => entryIndex === characterIndex ? { ...entry, type: event.target.value as StorySceneVisual['characters'][number]['type'] } : entry) } }) : current)}>
                              {storyCharacterIds.map((type) => <option key={type} value={type}>{type}</option>)}
                            </select>
                            <label htmlFor={`scene-character-emotion-${scene.sceneId}-${characterIndex}`}>Expression</label>
                            <select id={`scene-character-emotion-${scene.sceneId}-${characterIndex}`} value={character.emotion} disabled={plan.status !== 'draft' || isSavingPlan || isApprovingPlan} onChange={(event) => updateScene(scene.sceneId, (current) => current.visual.type === 'story_scene' ? ({ ...current, visual: { ...current.visual, characters: current.visual.characters.map((entry, entryIndex) => entryIndex === characterIndex ? { ...entry, emotion: event.target.value as StorySceneVisual['characters'][number]['emotion'] } : entry) } }) : current)}>
                              {storyEmotionIds.map((emotion) => <option key={emotion} value={emotion}>{emotion}</option>)}
                            </select>
                          </div>)}
                        </>}
                      </li>
                    ))}
                  </ol>
                  <p className="project-plan-total">Total scene time: {sceneDrafts.reduce((sum, scene) => sum + scene.durationSeconds, 0)} seconds</p>
                  <div className="project-plan-actions">
                    <button className="project-edit-button" type="button" onClick={() => { setScriptDraft(plan.scriptText); setSceneDrafts(plan.scenes); setPlanError(null); }} disabled={!planHasChanges || isSavingPlan || plan.status !== 'draft'}>Discard edits</button>
                    <button className="dashboard-primary-action" type="button" onClick={() => void savePlan()} disabled={!planHasChanges || isSavingPlan || plan.status !== 'draft'}>{isSavingPlan ? 'Saving version…' : 'Save new plan version'}</button>
                    <button className="project-edit-button" type="button" onClick={() => void approveCurrentPlan()} disabled={plan.status !== 'draft' || planHasChanges || isApprovingPlan || isSavingPlan || isGeneratingPlan || (artworkSetId !== null && readyArtworkId !== artworkSetId) || (isNarrationTimingMismatch(plan.estimatedDurationSeconds, project.brief.targetDurationSeconds) && acknowledgedPlanHash !== plan.contentHash)}>{isApprovingPlan ? 'Approving…' : 'Approve this version'}</button>
                  </div>
                  {planHasChanges && <p className="project-plan-estimate" role="status">Save your changes as a new plan version before approving. Approval always applies to a saved version.</p>}
                </div>
              )}
            </section>
            <section className="project-generation-panel" aria-labelledby="project-generation-title">
              <div className="project-plan-heading">
                <div><span className="dashboard-coming-soon">VIDEO GENERATION</span><h2 id="project-generation-title">Bring your approved scenes to life</h2></div>
                <button className="dashboard-primary-action" type="button" onClick={() => void startGeneration()} disabled={!plan || plan.status !== 'approved' || project.approvedPlanId !== plan.id || isStartingGeneration || generation?.status === 'queued' || generation?.status === 'running'}>
                  {isStartingGeneration ? 'Starting…' : generation?.status === 'ready' ? 'Generate another video' : generation?.status === 'failed' && generation.retryable ? 'Try generation again' : 'Generate video'}
                </button>
              </div>
              {!plan || plan.status !== 'approved' || project.approvedPlanId !== plan.id ? <p className="project-plan-estimate">Save and approve the current script and scene plan to enable video generation.</p> : null}
              {generationError && <p className="project-review-error" role="alert">{generationError}</p>}
              {generation && (
                <div className="project-generation-status" aria-live="polite">
                  <div className="project-generation-status-heading"><strong>{generation.status === 'ready' ? 'Your video is ready' : generation.status === 'failed' ? 'Generation needs attention' : generation.status === 'artifact_deleted' ? 'Video file deleted' : 'Creating your video'}</strong><span>{generation.status.replace('_', ' ')}</span></div>
                  {(generation.status === 'queued' || generation.status === 'running') && <>
                    <progress max={100} value={generation.progressPercent} aria-label={`Generation progress: ${generation.progressPercent}%`} />
                    <p>{generation.stage === 'queued' ? `Waiting in the generation queue… ${generation.progressPercent}% · queued for ${queuedForSeconds}s` : `${generation.stage[0]?.toUpperCase()}${generation.stage.slice(1)}… ${generation.progressPercent}%`}</p>
                    {generation.demoMode && generation.status === 'queued' && queuedForSeconds >= 15 && <p className="project-generation-worker-help" role="status">This local demo needs the generation worker running in another terminal. From the project folder, run <code>npm run dev:generation-worker</code>. Keep it open while the video is being created.</p>}
                  </>}
                  {generation.error && <p className="project-review-error" role="alert">{generation.error.message}</p>}
                  {generation.status === 'ready' && <p>Your MP4 is ready. Preview it here, download a copy, or remove the video while keeping your project history.</p>}
                  {mediaError && <p className="project-review-error" role="alert">{mediaError}</p>}
                  {generation.status === 'ready' && videoUrl && <div className="project-video-result">
                    <video controls playsInline preload="metadata" crossOrigin="anonymous" aria-label="Generated SketchTalk video">
                      <source src={videoUrl} type="video/mp4" />
                      {captionsUrl && <track kind="captions" src={captionsUrl} srcLang="en" label="English captions" default />}
                      Your browser could not play this video.
                    </video>
                    <div className="project-video-actions">
                      <button type="button" className="dashboard-primary-action" onClick={() => void downloadGeneration()}>Download MP4</button>
                      <button type="button" className="project-edit-button" disabled={isDeletingArtifact} onClick={() => void deleteGenerationVideo()}>{isDeletingArtifact ? 'Removing…' : 'Delete video file'}</button>
                    </div>
                  </div>}
                  {generation.demoMode && generation.attemptCount > 0 && <p className="project-generation-demo-note">
                    {generation.localNarration === 'macos' ? 'Voiceover uses a built-in macOS voice.' : 'This local demo uses a silent audio track.'}
                  </p>}
                  {generation.artifact && <p>{generation.artifact.durationSeconds.toFixed(1)} seconds · {generation.artifact.width} × {generation.artifact.height} · {Math.ceil(generation.artifact.byteSize / 1_000_000)} MB · captions included</p>}
                  {generation.status === 'ready' && <form className="project-generation-feedback" onSubmit={(event) => void saveGenerationFeedback(event)}>
                    <h3>How did your video turn out?</h3>
                    <label htmlFor="generation-rating">Rating</label>
                    <select id="generation-rating" value={feedbackRating} onChange={(event) => setFeedbackRating(Number(event.target.value))}>
                      <option value={5}>5 — Excellent</option><option value={4}>4 — Good</option><option value={3}>3 — Okay</option><option value={2}>2 — Needs work</option><option value={1}>1 — Poor</option>
                    </select>
                    <label htmlFor="generation-feedback-category">What should we improve?</label>
                    <select id="generation-feedback-category" value={feedbackCategory} onChange={(event) => setFeedbackCategory(event.target.value as GenerationFeedback['category'])}>
                      <option value="overall">Overall result</option><option value="narration">Narration</option><option value="visuals">Visuals</option><option value="captions">Captions</option><option value="technical">Playback or download</option>
                    </select>
                    <button type="submit" className="project-edit-button" disabled={isSavingFeedback}>{isSavingFeedback ? 'Saving feedback…' : feedbackStatus ? 'Update feedback' : 'Send feedback'}</button>
                    {feedbackStatus && <p role="status">{feedbackStatus}</p>}
                    {feedbackError && <p className="project-review-error" role="alert">{feedbackError}</p>}
                    <p>Your feedback is a rating and category only. Please don’t include private or sensitive information.</p>
                  </form>}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
