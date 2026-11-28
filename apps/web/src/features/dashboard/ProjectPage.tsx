import { useCallback, useEffect, useState } from 'react';
import type { ProjectResource } from '@sketchtalk/contracts';
import { Brand } from '../../components/Brand';
import { useAuth } from '../auth/AuthProvider';
import { getProject, ProjectsApiError } from './projectsApi';
import './dashboard.css';

const durationLabel: Record<ProjectResource['brief']['targetDurationSeconds'], string> = {
  30: '30 seconds',
  60: '60 seconds',
  90: '90 seconds',
};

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

const voiceLabel: Record<string, string> = {
  'en-IN-Neural2-A': 'Indian English',
  'en-US-Neural2-A': 'US English',
};

export function ProjectPage({ projectId }: { projectId: string }) {
  const { user } = useAuth();
  const [project, setProject] = useState<ProjectResource | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!user) throw new ProjectsApiError('Please sign in again to open this project.');
    return getProject(await user.getIdToken(), projectId, signal);
  }, [projectId, user]);

  useEffect(() => {
    document.title = 'Project — SketchTalk';
    const controller = new AbortController();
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
              <div><h1>{project.title}</h1><p>Saved idea · {durationLabel[project.brief.targetDurationSeconds]}</p></div>
              <span className={`dashboard-project-status status-${project.workflowStage}`}><span aria-hidden="true" />{workflowLabel[project.workflowStage]}</span>
            </div>
            <section className="project-brief-panel" aria-labelledby="project-brief-title">
              <div><span className="dashboard-coming-soon">YOUR DESCRIPTION</span><h2 id="project-brief-title">The idea behind this video</h2></div>
              <p className="project-brief-description">{project.brief.description}</p>
              <dl className="project-brief-settings">
                <div><dt>Length</dt><dd>{durationLabel[project.brief.targetDurationSeconds]}</dd></div>
                <div><dt>Language</dt><dd>English</dd></div>
                <div><dt>Voice</dt><dd>{voiceLabel[project.brief.voiceId] ?? 'English'}</dd></div>
              </dl>
            </section>
            <p className="project-next-step"><span aria-hidden="true">✧</span> Review suggestions and scene planning will be available in the next creation steps.</p>
          </>
        )}
      </main>
    </div>
  );
}
