import { Brand } from '../../components/Brand';
import { useEffect, useState } from 'react';
import { useAuth } from './AuthProvider';
import './auth.css';

function SignInIllustration() {
  return (
    <div className="signin-story-art" aria-hidden="true">
      <div className="signin-art-stars"><span>✦</span><span>·</span><span>✧</span><span>·</span><span>✦</span></div>
      <span className="signin-art-moon" />
      <span className="signin-art-hill signin-art-hill-back" />
      <span className="signin-art-hill signin-art-hill-front" />
      <span className="signin-art-stream" />
      <span className="signin-art-firefly signin-firefly-left"><i /></span>
      <span className="signin-art-firefly signin-firefly-right"><i /></span>
      <span className="signin-art-flower flower-left">✿</span>
      <span className="signin-art-flower flower-right">✿</span>
      <div className="signin-art-caption"><span>✦</span> A little story, made brighter</div>
    </div>
  );
}

export function SignInPage() {
  const { user, isLoading, isSigningIn, isConfigured, signInError, profileError, signInWithGoogle, retryProfile, signOut, clearSignInError } = useAuth();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const greetingName = user?.displayName?.split(' ')[0] ?? 'there';

  useEffect(() => {
    document.title = 'Sign in — SketchTalk';
    return () => {
      document.title = 'SketchTalk — Turn ideas into animated stories';
    };
  }, []);

  useEffect(() => {
    if (user && !isLoading && !profileError) window.location.replace('/dashboard');
  }, [user, isLoading, profileError]);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    setSignOutError(false);
    try {
      await signOut();
    } catch {
      setSignOutError(true);
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <main className="signin-page">
      <section className="signin-shell" aria-label="SketchTalk sign in">
        <div className="signin-story-panel">
          <Brand href="/" />
          <div className="signin-story-copy">
            <span className="signin-kicker"><i /> YOUR IDEAS, YOURS TO KEEP</span>
            <h1>Your stories,<br /><span>saved privately.</span></h1>
            <p>Sign in to keep your drafts, scene outlines, and finished videos together in your personal workspace.</p>
          </div>
          <SignInIllustration />
          <p className="signin-panel-footnote"><span>✦</span> A little room for every big idea.</p>
        </div>

        <div className="signin-form-panel">
          <a className="signin-back-link" href="/">← <span>Back to home</span></a>
          <div className="signin-form-content">
            {user ? (
              <div className="signin-success" role="status">
                <span className="signin-success-icon" aria-hidden="true">✓</span>
                <p className="signin-kicker">ACCOUNT CONNECTED</p>
                <h2>You’re signed in, {greetingName}.</h2>
                <p>Your Google account is connected to SketchTalk. Your creator workspace is the next step.</p>
                <div className="signin-user-card">
                  {user.photoURL ? <img src={user.photoURL} alt="" /> : <span>{greetingName.slice(0, 1).toUpperCase()}</span>}
                  <div><strong>{user.displayName ?? 'Google account'}</strong><small>{user.email}</small></div>
                  <i aria-hidden="true">✓</i>
                </div>
                {profileError ? (
                  <div>
                    <p className="signin-error" role="alert">{profileError}</p>
                    <div className="signin-profile-actions">
                      <button className="signin-retry-profile" type="button" onClick={() => void retryProfile()} disabled={isSigningOut}>
                        Retry profile setup
                      </button>
                      <button className="signin-retry-profile" type="button" onClick={() => void handleSignOut()} disabled={isSigningOut}>
                        {isSigningOut ? 'Signing out…' : 'Sign out'}
                      </button>
                    </div>
                    {signOutError && <p className="signin-error" role="alert">We could not sign you out. Please try again.</p>}
                  </div>
                ) : (
                  <p className="signin-profile-note" role="status">{isLoading ? 'Preparing your SketchTalk profile…' : 'Opening your studio…'}</p>
                )}
              </div>
            ) : (
              <>
                <span className="signin-welcome-mark" aria-hidden="true">✦</span>
                <p className="signin-kicker">WELCOME TO SKETCHTALK</p>
                <h2>Sign in to start creating.</h2>
                <p className="signin-form-description">Use your Google account to open your studio—no extra password to remember.</p>

                {!isConfigured && (
                  <div className="signin-config-note" role="status">
                    <span aria-hidden="true">✦</span>
                    <p>Google sign-in is being connected. It will be ready once the Firebase project is configured.</p>
                  </div>
                )}

                {signInError && (
                  <div className="signin-error" role="alert">
                    <p>{signInError}</p>
                    <button type="button" onClick={clearSignInError} aria-label="Dismiss sign-in message">×</button>
                  </div>
                )}

                <button
                  className="google-signin-button"
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  disabled={!isConfigured || isLoading || isSigningIn}
                  aria-busy={isSigningIn || isLoading}
                >
                  {isSigningIn || isLoading ? <span className="signin-spinner" aria-hidden="true" /> : <span className="google-g" aria-hidden="true">G</span>}
                  {isSigningIn ? 'Opening Google…' : isLoading ? 'Checking your account…' : 'Continue with Google'}
                  {!isSigningIn && !isLoading && <span className="google-button-arrow" aria-hidden="true">↗</span>}
                </button>

                <div className="signin-divider"><span>PRIVATE BY DESIGN</span></div>
                <div className="signin-privacy-points">
                  <span><i>✓</i> Your projects belong to your account</span>
                  <span><i>✓</i> Sign in securely with Google</span>
                </div>
                <p className="signin-terms">Your Google account is used to sign you in to SketchTalk.</p>
              </>
            )}
          </div>
          <p className="signin-footer-note">SketchTalk <span>·</span> Make room for imagination</p>
        </div>
      </section>
    </main>
  );
}
