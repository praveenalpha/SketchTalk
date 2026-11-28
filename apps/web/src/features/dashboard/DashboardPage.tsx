import { useEffect, useState } from 'react';
import { Brand } from '../../components/Brand';
import { useAuth } from '../auth/AuthProvider';
import { creatorTypes, type CreatorType } from '../auth/userProfile';
import './dashboard.css';

const creatorTypeDetails: Record<CreatorType, { label: string; description: string; icon: string }> = {
  educator: { label: 'Educator', description: 'Lessons and learning', icon: '✦' },
  developer: { label: 'Developer', description: 'Code and concepts', icon: '</>' },
  storyteller: { label: 'Storyteller', description: 'Stories and characters', icon: '♡' },
  other: { label: 'Something else', description: 'A little bit of everything', icon: '✧' },
};

export function DashboardPage() {
  const { user, creatorType, isLoading, profileError, retryProfile, saveCreatorType, signOut } = useAuth();
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [creatorTypeError, setCreatorTypeError] = useState<string | null>(null);
  const [isSavingCreatorType, setIsSavingCreatorType] = useState(false);
  const [isEditingCreatorType, setIsEditingCreatorType] = useState(false);
  const [creatorTypeSkipped, setCreatorTypeSkipped] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const displayName = user?.displayName || 'Creator';
  const firstName = displayName.split(' ')[0];
  const initials = displayName.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();

  useEffect(() => {
    document.title = 'Your studio — SketchTalk';
    return () => {
      document.title = 'SketchTalk — Turn ideas into animated stories';
    };
  }, []);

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
          <div className="dashboard-account-chip"><span aria-hidden="true">✓</span> Signed in as {user?.email}</div>
        </div>

        {signOutError && <p className="dashboard-alert" role="alert">{signOutError}</p>}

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
        ) : (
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
              <span className="dashboard-next-step"><span aria-hidden="true">✦</span> Project creation is the next feature we’re building.</span>
            </div>
          </section>
        )}

        <section className="dashboard-projects-heading" aria-label="Projects">
          <div><h2>Your projects</h2><span>0 projects</span></div>
          <p>Every new story will find a home here.</p>
        </section>
      </main>
    </div>
  );
}
