import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { ProjectSummary } from '@sketchtalk/contracts';
import {
  briefLimits,
  countTrimmedCodePoints,
  defaultProjectSettings,
  projectDurationOptions,
  projectVoiceOptions,
  type ProjectDurationSeconds,
  type ProjectVoiceId,
} from '@sketchtalk/contracts/briefPolicy';
import { Brand } from '../../components/Brand';
import { useAuth } from '../auth/AuthProvider';
import { creatorTypes, type CreatorType } from '../auth/userProfile';
import {
  createProject as createProjectRequest,
  deleteProject as deleteProjectRequest,
  loadProjects,
  ProjectsApiError,
  renameProject as renameProjectRequest,
} from './projectsApi';
import './dashboard.css';

const creatorTypeDetails: Record<CreatorType, { label: string; description: string; icon: string }> = {
  educator: { label: 'Educator', description: 'Lessons and learning', icon: '✦' },
  developer: { label: 'Developer', description: 'Code and concepts', icon: '</>' },
  storyteller: { label: 'Storyteller', description: 'Stories and characters', icon: '♡' },
  other: { label: 'Something else', description: 'A little bit of everything', icon: '✧' },
};

const workflowLabels: Record<ProjectSummary['workflowStage'], string> = {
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

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Updated recently';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

export function DashboardPage() {
  const { user, creatorType, isLoading, profileError, retryProfile, saveCreatorType, signOut } = useAuth();
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [creatorTypeError, setCreatorTypeError] = useState<string | null>(null);
  const [isSavingCreatorType, setIsSavingCreatorType] = useState(false);
  const [isEditingCreatorType, setIsEditingCreatorType] = useState(false);
  const [creatorTypeSkipped, setCreatorTypeSkipped] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [isLoadingMoreProjects, setIsLoadingMoreProjects] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createDuration, setCreateDuration] = useState<ProjectDurationSeconds>(defaultProjectSettings.targetDurationSeconds);
  const [createVoice, setCreateVoice] = useState<ProjectVoiceId>(defaultProjectSettings.voiceId);
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [isRenamingProject, setIsRenamingProject] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  const [projectActionError, setProjectActionError] = useState<string | null>(null);
  const [projectActionMessage, setProjectActionMessage] = useState<string | null>(null);
  const displayName = user?.displayName || 'Creator';
  const firstName = displayName.split(' ')[0];
  const initials = displayName.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();

  useEffect(() => {
    document.title = 'Your studio — SketchTalk';
    return () => {
      document.title = 'SketchTalk — Turn ideas into animated stories';
    };
  }, []);

  const fetchProjectPage = useCallback(async (cursor: string | null, signal?: AbortSignal) => {
    if (!user) return;
    const idToken = await user.getIdToken();
    return loadProjects(idToken, cursor, signal);
  }, [user]);

  const getIdToken = async () => {
    if (!user) throw new ProjectsApiError('Please sign in again to manage projects.');
    return user.getIdToken();
  };

  useEffect(() => {
    const controller = new AbortController();
    setProjects([]);
    setNextCursor(null);
    setProjectsError(null);
    setIsLoadingProjects(true);

    void fetchProjectPage(null, controller.signal)
      .then((page) => {
        if (!page) return;
        setProjects(page.items);
        setNextCursor(page.nextCursor);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setProjectsError(error instanceof ProjectsApiError
          ? error.message
          : 'We could not load your projects right now. Please try again.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingProjects(false);
      });

    return () => controller.abort();
  }, [fetchProjectPage]);

  const handleLoadMoreProjects = async () => {
    if (!nextCursor || isLoadingMoreProjects) return;
    setIsLoadingMoreProjects(true);
    setProjectsError(null);
    try {
      const page = await fetchProjectPage(nextCursor);
      if (!page) return;
      setProjects((current) => [...current, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (error: unknown) {
      setProjectsError(error instanceof ProjectsApiError
        ? error.message
        : 'We could not load more projects right now. Please try again.');
    } finally {
      setIsLoadingMoreProjects(false);
    }
  };

  const handleRetryProjects = async () => {
    setIsLoadingProjects(true);
    setProjectsError(null);
    try {
      const page = await fetchProjectPage(null);
      setProjects(page?.items ?? []);
      setNextCursor(page?.nextCursor ?? null);
    } catch (error: unknown) {
      setProjectsError(error instanceof ProjectsApiError
        ? error.message
        : 'We could not load your projects right now. Please try again.');
    } finally {
      setIsLoadingProjects(false);
    }
  };

  const handleCreateProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsCreatingProject(true);
    setProjectActionError(null);
    setProjectActionMessage(null);
    try {
      const input = {
        ...(createTitle.trim() ? { title: createTitle.trim() } : {}),
        description: createDescription,
        targetDurationSeconds: createDuration,
        voiceId: createVoice,
      };
      const created = await createProjectRequest(await getIdToken(), input);
      const summary: ProjectSummary = {
        id: created.id,
        title: created.title,
        workflowStage: created.workflowStage,
        targetDurationSeconds: created.targetDurationSeconds,
        updatedAt: created.updatedAt,
      };
      setProjects((current) => [summary, ...current.filter((project) => project.id !== summary.id)]);
      setIsCreateOpen(false);
      setCreateTitle('');
      setCreateDescription('');
      setCreateDuration(defaultProjectSettings.targetDurationSeconds);
      setCreateVoice(defaultProjectSettings.voiceId);
      setProjectActionMessage('Your project was created.');
    } catch (error: unknown) {
      setProjectActionError(error instanceof ProjectsApiError
        ? error.message
        : 'We could not create your project. Please try again.');
    } finally {
      setIsCreatingProject(false);
    }
  };

  const handleRenameProject = async (event: FormEvent<HTMLFormElement>, projectId: string) => {
    event.preventDefault();
    setIsRenamingProject(true);
    setProjectActionError(null);
    setProjectActionMessage(null);
    try {
      const renamed = await renameProjectRequest(await getIdToken(), projectId, renameTitle);
      setProjects((current) => current
        .map((project) => project.id === projectId
          ? { ...project, title: renamed.title, updatedAt: renamed.updatedAt }
          : project)
        .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt) || left.id.localeCompare(right.id)));
      setEditingProjectId(null);
      setProjectActionMessage('Project name updated.');
    } catch (error: unknown) {
      setProjectActionError(error instanceof ProjectsApiError
        ? error.message
        : 'We could not rename the project. Please try again.');
    } finally {
      setIsRenamingProject(false);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    setIsDeletingProject(true);
    setProjectActionError(null);
    setProjectActionMessage(null);
    try {
      await deleteProjectRequest(await getIdToken(), projectId);
      setProjects((current) => current.filter((project) => project.id !== projectId));
      setConfirmDeleteId(null);
      setProjectActionMessage('Project removed from your studio. Its stored data is scheduled for permanent cleanup after 30 days.');
    } catch (error: unknown) {
      setProjectActionError(error instanceof ProjectsApiError
        ? error.message
        : 'We could not delete the project. Please try again.');
    } finally {
      setIsDeletingProject(false);
    }
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
      window.location.replace('/');
    } catch {
      setSignOutError('We could not sign you out. Please try again.');
      setIsSigningOut(false);
    }
  };

  const handleCreatorType = async (nextCreatorType: CreatorType) => {
    setIsSavingCreatorType(true);
    setCreatorTypeError(null);
    try {
      await saveCreatorType(nextCreatorType);
      setIsEditingCreatorType(false);
      setCreatorTypeSkipped(false);
    } catch {
      setCreatorTypeError('We could not save that choice. Please try again.');
    } finally {
      setIsSavingCreatorType(false);
    }
  };

  if (isLoading) {
    return <main className="dashboard-loading" aria-live="polite">Saving your profile…</main>;
  }

  return (
    <div className="dashboard-page">
      <header className="dashboard-header">
        <Brand />
        <div className="dashboard-account">
          {user?.photoURL ? <img className="dashboard-avatar" src={user.photoURL} alt="" /> : <span className="dashboard-avatar dashboard-avatar-fallback">{initials}</span>}
          <span className="dashboard-account-name">{displayName}</span>
          <a className="dashboard-signout" href="/account">Account</a>
          <button className="dashboard-signout" type="button" onClick={() => void handleSignOut()} disabled={isSigningOut}>
            {isSigningOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </header>

      <main className="dashboard-main">
        <div className="dashboard-greeting">
          <div>
            <p className="dashboard-eyebrow"><span aria-hidden="true">✦</span> YOUR CREATOR STUDIO</p>
            <h1>Welcome in, <span>{firstName}.</span></h1>
            <p className="dashboard-subtitle">Your next idea can start right here.</p>
          </div>
          <div className="dashboard-greeting-actions">
            <button className="dashboard-create-action" type="button" onClick={() => { setProjectActionError(null); setIsCreateOpen(true); }}>
              <span aria-hidden="true">＋</span> New project
            </button>
            <div className="dashboard-account-chip"><span aria-hidden="true">✓</span> Signed in as {user?.email}</div>
          </div>
        </div>

        {signOutError && <p className="dashboard-alert" role="alert">{signOutError}</p>}
        {projectActionMessage && <p className="dashboard-success" role="status">{projectActionMessage}</p>}
        {projectActionError && !isCreateOpen && <p className="dashboard-alert" role="alert">{projectActionError}</p>}

        {!profileError && (creatorType && !isEditingCreatorType ? (
          <section className="creator-profile-summary" aria-label="Creator profile">
            <span className="creator-profile-spark" aria-hidden="true">✦</span>
            <span>You create as <strong>{creatorTypeDetails[creatorType].label}</strong></span>
            <button type="button" onClick={() => { setIsEditingCreatorType(true); setCreatorTypeError(null); }}>Change</button>
          </section>
        ) : (!creatorTypeSkipped || isEditingCreatorType) ? (
          <section className="creator-profile-card" aria-labelledby="creator-profile-title">
            <div className="creator-profile-heading">
              <p className="dashboard-eyebrow"><span aria-hidden="true">✦</span> MAKE IT YOURS</p>
              <h2 id="creator-profile-title">What do you make with SketchTalk?</h2>
              <p>Choose what fits best. You can change this anytime.</p>
            </div>
            <div className="creator-profile-options">
              {creatorTypes.map((type) => (
                <button
                  className="creator-profile-option"
                  key={type}
                  type="button"
                  onClick={() => void handleCreatorType(type)}
                  disabled={isSavingCreatorType}
                  aria-label={`${creatorTypeDetails[type].label}: ${creatorTypeDetails[type].description}`}
                >
                  <span className="creator-option-icon" aria-hidden="true">{creatorTypeDetails[type].icon}</span>
                  <span><strong>{creatorTypeDetails[type].label}</strong><small>{creatorTypeDetails[type].description}</small></span>
                </button>
              ))}
            </div>
            {isSavingCreatorType && <p className="creator-profile-status" role="status">Saving your choice…</p>}
            {creatorTypeError && <p className="dashboard-alert" role="alert">{creatorTypeError}</p>}
            <button className="creator-profile-skip" type="button" onClick={() => { setCreatorTypeSkipped(true); setIsEditingCreatorType(false); }} disabled={isSavingCreatorType}>
              {creatorType ? 'Cancel' : 'Skip for now'}
            </button>
          </section>
        ) : (
          <section className="creator-profile-summary" aria-label="Creator profile">
            <span className="creator-profile-spark" aria-hidden="true">✦</span>
            <span>Make SketchTalk feel more like you.</span>
            <button type="button" onClick={() => { setCreatorTypeSkipped(false); setCreatorTypeError(null); }}>Choose a creator type</button>
          </section>
        ))}

        {profileError ? (
          <section className="dashboard-profile-error" aria-labelledby="profile-error-title">
            <span className="dashboard-empty-icon" aria-hidden="true">✦</span>
            <h2 id="profile-error-title">Your studio needs one more setup step.</h2>
            <p>{profileError}</p>
            <button className="dashboard-primary-action" type="button" onClick={() => void retryProfile()} disabled={isLoading}>
              {isLoading ? 'Saving profile…' : 'Retry profile setup'}
            </button>
          </section>
        ) : isLoadingProjects ? (
          <section className="dashboard-project-message" role="status" aria-live="polite">
            <span className="dashboard-empty-icon" aria-hidden="true">✦</span>
            <p>Gathering your projects…</p>
          </section>
        ) : projectsError && projects.length === 0 ? (
          <section className="dashboard-project-message dashboard-project-message-error" aria-labelledby="project-load-error-title">
            <span className="dashboard-empty-icon" aria-hidden="true">✦</span>
            <div>
              <h2 id="project-load-error-title">Your projects didn’t load.</h2>
              <p>{projectsError}</p>
              <button className="dashboard-primary-action" type="button" onClick={() => void handleRetryProjects()} disabled={isLoadingProjects}>
                Try again
              </button>
            </div>
          </section>
        ) : projects.length === 0 ? (
          <section className="dashboard-empty-state" aria-labelledby="empty-state-title">
            <div className="dashboard-empty-art" aria-hidden="true">
              <span className="dashboard-art-spark spark-one">✦</span>
              <span className="dashboard-art-spark spark-two">✧</span>
              <span className="dashboard-art-cloud cloud-one" />
              <span className="dashboard-art-cloud cloud-two" />
              <div className="dashboard-art-page"><span /><span /><span /><i>✎</i></div>
              <div className="dashboard-art-pencil">✎</div>
              <div className="dashboard-art-orbit orbit-one" />
              <div className="dashboard-art-orbit orbit-two" />
            </div>
            <div className="dashboard-empty-copy">
              <span className="dashboard-coming-soon">YOUR FIRST PROJECT</span>
              <h2 id="empty-state-title">Your studio is ready for an idea.</h2>
              <p>There are no projects yet. Soon, you’ll be able to shape a story, lesson, or coding concept into scenes and a narrated video.</p>
              <button className="dashboard-primary-action" type="button" onClick={() => { setProjectActionError(null); setIsCreateOpen(true); }}>
                Create your first project
              </button>
            </div>
          </section>
        ) : (
          <section className="dashboard-project-list" aria-label="Your saved projects" aria-busy={isLoadingProjects}>
            {projects.map((project) => (
              <article className="dashboard-project-card" key={project.id}>
                <div className="dashboard-project-art" aria-hidden="true"><span>✦</span></div>
                <div className="dashboard-project-details">
                  {editingProjectId === project.id ? (
                    <form className="dashboard-inline-rename" onSubmit={(event) => void handleRenameProject(event, project.id)}>
                      <label className="visually-hidden" htmlFor={`rename-${project.id}`}>Project title</label>
                      <input id={`rename-${project.id}`} value={renameTitle} onChange={(event) => setRenameTitle(event.target.value)} required autoFocus aria-describedby={`rename-count-${project.id}`} />
                      <button type="submit" disabled={isRenamingProject || countTrimmedCodePoints(renameTitle) < briefLimits.titleMinCodePoints || countTrimmedCodePoints(renameTitle) > briefLimits.titleCodePoints}>{isRenamingProject ? 'Saving…' : 'Save'}</button>
                      <button type="button" onClick={() => setEditingProjectId(null)} disabled={isRenamingProject}>Cancel</button>
                      <span className={`dashboard-field-count${countTrimmedCodePoints(renameTitle) > briefLimits.titleCodePoints ? ' is-over-limit' : ''}`} id={`rename-count-${project.id}`}>{countTrimmedCodePoints(renameTitle)}/{briefLimits.titleCodePoints} characters</span>
                    </form>
                  ) : <h3>{project.title}</h3>}
                  <p>Updated {formatUpdatedAt(project.updatedAt)}</p>
                </div>
                <div className="dashboard-project-card-actions">
                  <span className={`dashboard-project-status status-${project.workflowStage}`}>
                    <span aria-hidden="true" />{workflowLabels[project.workflowStage]}
                  </span>
                  <div className="dashboard-project-buttons">
                    <a className="dashboard-project-action" href={`/projects/${encodeURIComponent(project.id)}`}>Open</a>
                    <button className="dashboard-project-action" type="button" onClick={() => { setEditingProjectId(project.id); setRenameTitle(project.title); setProjectActionError(null); }}>Rename</button>
                    <button className="dashboard-project-action dashboard-project-delete" type="button" onClick={() => { setConfirmDeleteId(project.id); setProjectActionError(null); }}>Delete</button>
                  </div>
                  {confirmDeleteId === project.id && (
                    <div className="dashboard-delete-confirm" role="group" aria-label={`Confirm deletion of ${project.title}`}>
                      <span>Remove this project from your studio?</span>
                      <button type="button" onClick={() => void handleDeleteProject(project.id)} disabled={isDeletingProject}>
                        {isDeletingProject ? 'Deleting…' : 'Confirm delete'}
                      </button>
                      <button type="button" onClick={() => setConfirmDeleteId(null)} disabled={isDeletingProject}>Keep it</button>
                    </div>
                  )}
                </div>
              </article>
            ))}
            {projectsError && <p className="dashboard-alert" role="alert">{projectsError}</p>}
            {nextCursor && (
              <button className="dashboard-load-more" type="button" onClick={() => void handleLoadMoreProjects()} disabled={isLoadingMoreProjects}>
                {isLoadingMoreProjects ? 'Loading projects…' : 'Load more projects'}
              </button>
            )}
          </section>
        )}

        <section className="dashboard-projects-heading" aria-label="Projects">
          <div><h2>Your projects</h2><span>{isLoadingProjects ? 'Loading…' : `${projects.length}${nextCursor ? '+' : ''} ${projects.length === 1 && !nextCursor ? 'project' : 'projects'}`}</span></div>
          <p>{projects.length > 0 ? 'Your saved ideas, all in one place.' : 'Every new story will find a home here.'}</p>
        </section>
      </main>
      {isCreateOpen && (
        <div className="dashboard-modal-backdrop" role="presentation" onKeyDown={(event) => { if (event.key === 'Escape' && !isCreatingProject) setIsCreateOpen(false); }} onMouseDown={(event) => { if (event.target === event.currentTarget && !isCreatingProject) setIsCreateOpen(false); }}>
          <section className="dashboard-create-modal" role="dialog" aria-modal="true" aria-labelledby="create-project-title">
            <button className="dashboard-modal-close" type="button" onClick={() => setIsCreateOpen(false)} disabled={isCreatingProject} aria-label="Close create project">×</button>
            <p className="dashboard-eyebrow"><span aria-hidden="true">✦</span> A NEW IDEA</p>
            <h2 id="create-project-title">Start a project</h2>
            <p className="dashboard-create-intro">Give your idea a name and a little context. You can refine it later.</p>
            <form onSubmit={(event) => void handleCreateProject(event)}>
              <label htmlFor="new-project-title">Project name <span>(optional)</span></label>
              <input id="new-project-title" value={createTitle} onChange={(event) => setCreateTitle(event.target.value)} placeholder="e.g. How rainbows form" autoFocus disabled={isCreatingProject} aria-describedby="new-project-title-count" />
              <span className={`dashboard-field-count${countTrimmedCodePoints(createTitle) > briefLimits.titleCodePoints ? ' is-over-limit' : ''}`} id="new-project-title-count">{countTrimmedCodePoints(createTitle)}/{briefLimits.titleCodePoints} characters</span>
              <label htmlFor="new-project-description">Describe your idea</label>
              <textarea id="new-project-description" value={createDescription} onChange={(event) => setCreateDescription(event.target.value)} minLength={1} required rows={6} placeholder="What would you like your video to explain or tell?" disabled={isCreatingProject} aria-describedby="new-project-description-count" />
              <span className={`dashboard-field-count${countTrimmedCodePoints(createDescription) > briefLimits.descriptionCodePoints ? ' is-over-limit' : ''}`} id="new-project-description-count">{countTrimmedCodePoints(createDescription)}/{briefLimits.descriptionCodePoints.toLocaleString()} characters</span>
              <label htmlFor="new-project-duration">Video length</label>
              <select id="new-project-duration" value={createDuration} onChange={(event) => setCreateDuration(Number(event.target.value) as ProjectDurationSeconds)} disabled={isCreatingProject}>
                {projectDurationOptions.map((option) => <option key={option.seconds} value={option.seconds}>{option.label}</option>)}
              </select>
              <label htmlFor="new-project-voice">Narration voice</label>
              <select id="new-project-voice" value={createVoice} onChange={(event) => setCreateVoice(event.target.value as ProjectVoiceId)} disabled={isCreatingProject}>
                {projectVoiceOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
              {projectActionError && <p className="dashboard-alert" role="alert">{projectActionError}</p>}
              <div className="dashboard-create-actions">
                <button className="dashboard-signout" type="button" onClick={() => setIsCreateOpen(false)} disabled={isCreatingProject}>Cancel</button>
                <button className="dashboard-primary-action" type="submit" disabled={isCreatingProject || countTrimmedCodePoints(createDescription) < briefLimits.descriptionMinCodePoints || countTrimmedCodePoints(createTitle) > briefLimits.titleCodePoints || countTrimmedCodePoints(createDescription) > briefLimits.descriptionCodePoints}>
                  {isCreatingProject ? 'Saving project…' : 'Create project'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
