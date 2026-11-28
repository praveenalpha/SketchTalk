import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { ProjectResource, UpdateBriefRequest } from '@sketchtalk/contracts';
import { briefLimits, countTrimmedCodePoints, defaultProjectSettings, projectDurationOptions, projectVoiceOptions } from '@sketchtalk/contracts/briefPolicy';
import type { ReviewDisposition, ReviewFinding, ReviewResource } from '@sketchtalk/contracts/reviewPolicy';
import { Brand } from '../../components/Brand';
import { useAuth } from '../auth/AuthProvider';
import { createReview, getProject, getReview, ProjectsApiError, updateBrief, updateReviewDisposition } from './projectsApi';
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
  const [isReviewing, setIsReviewing] = useState(false);
  const [updatingFindingId, setUpdatingFindingId] = useState<string | null>(null);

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

  useEffect(() => {
    document.title = 'Project — SketchTalk';
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    setProject(null);
    setIsEditing(false);
    setSaveMessage(null);
    void load(controller.signal)
      .then(async (loadedProject) => {
        setProject(loadedProject);
        await restoreReview(loadedProject, controller.signal);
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
  }, [load, restoreReview]);

  const handleRetry = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const loadedProject = await load();
      setProject(loadedProject);
      await restoreReview(loadedProject);
    } catch (cause: unknown) {
      setError(cause instanceof ProjectsApiError ? cause.message : 'We could not load this project. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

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
    if (!project || isReviewing) return;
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
      setIsEditing(false);
      setSaveMessage('Your brief is saved as a new version.');
    } catch (cause: unknown) {
      setSaveMessage(cause instanceof ProjectsApiError ? cause.message : 'We could not save your changes. Please try again.');
    } finally {
      setIsSaving(false);
    }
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
                {!isEditing && <button className="project-edit-button" type="button" onClick={beginEditing} disabled={isReviewing}>Edit brief</button>}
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
                <div><span className="dashboard-coming-soon">ADVISORY REVIEW</span><h2 id="project-review-title">Make the idea clearer</h2></div>
                <button className="dashboard-primary-action" type="button" onClick={() => void runReview(Boolean(review))} disabled={isReviewing || isEditing || isSaving}>
                  {isReviewing ? 'Reviewing…' : review ? 'Review again' : 'Review my idea'}
                </button>
              </div>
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
            <p className="project-next-step"><span aria-hidden="true">✧</span> Scene planning will be available in the next creation step.</p>
          </>
        )}
      </main>
    </div>
  );
}
