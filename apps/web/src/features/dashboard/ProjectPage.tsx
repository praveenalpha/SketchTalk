import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { ProjectResource, UpdateBriefRequest } from '@sketchtalk/contracts';
import { briefLimits, countTrimmedCodePoints, defaultProjectSettings, projectDurationOptions, projectVoiceOptions } from '@sketchtalk/contracts/briefPolicy';
import { Brand } from '../../components/Brand';
import { useAuth } from '../auth/AuthProvider';
import { getProject, ProjectsApiError, updateBrief } from './projectsApi';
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

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!user) throw new ProjectsApiError('Please sign in again to open this project.');
    return getProject(await user.getIdToken(), projectId, signal);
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
      .then(setProject)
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
  }, [load]);

  const handleRetry = async () => {
    setIsLoading(true);
    setError(null);
    try {
      setProject(await load());
    } catch (cause: unknown) {
      setError(cause instanceof ProjectsApiError ? cause.message : 'We could not load this project. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const beginEditing = () => {
    if (!project) return;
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
        description,
        targetDurationSeconds: duration,
        language: project.brief.language,
        voiceId,
        visualStyleId: project.brief.visualStyleId,
      });
      setProject(saved);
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
                {!isEditing && <button className="project-edit-button" type="button" onClick={beginEditing}>Edit brief</button>}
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
            <p className="project-next-step"><span aria-hidden="true">✧</span> Review suggestions and scene planning will be available in the next creation steps.</p>
          </>
        )}
      </main>
    </div>
  );
}
