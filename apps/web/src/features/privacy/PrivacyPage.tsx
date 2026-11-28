import { Brand } from '../../components/Brand';
import './privacy.css';

export function PrivacyPage() {
  return (
    <div className="privacy-page">
      <header className="privacy-header">
        <Brand href="/" />
        <a className="privacy-home-link" href="/">← Back to home</a>
      </header>

      <main className="privacy-content">
        <p className="privacy-eyebrow"><span aria-hidden="true">✦</span> SketchTalk privacy</p>
        <h1>Your account stays yours.</h1>
        <p className="privacy-intro">
          This preview explains the information used by the current SketchTalk sign-in experience. It is not yet the full privacy policy for a public video-generation service.
        </p>
        <p className="privacy-updated">Last updated November 28, 2026</p>

        <section aria-labelledby="privacy-auth-title">
          <h2 id="privacy-auth-title">Signing in</h2>
          <p>
            If you choose “Continue with Google,” Firebase Authentication uses Google to verify your sign-in. SketchTalk receives basic account details such as your name, email address, and profile photo when Google provides them, so the app can recognize your signed-in session.
          </p>
        </section>

        <section aria-labelledby="privacy-profile-title">
          <h2 id="privacy-profile-title">Your SketchTalk profile</h2>
          <p>
            After sign-in, SketchTalk stores a small profile document in Cloud Firestore under your Firebase user ID. It contains a schema version, account state, preferred language, and creation/update timestamps. Your Google name, email, and profile photo stay in Firebase Authentication and are not copied into that Firestore document.
          </p>
        </section>

        <section aria-labelledby="privacy-current-title">
          <h2 id="privacy-current-title">What this preview does</h2>
          <p>
            The current preview provides the public landing page, Google sign-in, and an empty creator dashboard. Project saving, AI review, video generation, and video storage are not available yet, so this version does not accept or process a video prompt.
          </p>
        </section>

        <section aria-labelledby="privacy-services-title">
          <h2 id="privacy-services-title">Services used</h2>
          <p>
            Google and Firebase process sign-in information under their own privacy terms. SketchTalk does not currently connect an AI, narration, analytics, or video-rendering service.
          </p>
          <ul>
            <li><a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google Privacy Policy</a></li>
            <li><a href="https://firebase.google.com/support/privacy" target="_blank" rel="noreferrer">Firebase Privacy and Security</a></li>
          </ul>
        </section>

        <section aria-labelledby="privacy-next-title">
          <h2 id="privacy-next-title">Before public launch</h2>
          <p>
            We will update this notice before enabling project persistence or sending prompts to AI, voice, or video providers. The final policy will explain those providers, retention, deletion, and how to contact SketchTalk about privacy requests.
          </p>
        </section>

        <a className="privacy-signin-link" href="/sign-in">Go to sign in <span aria-hidden="true">→</span></a>
      </main>

      <footer className="privacy-footer">SketchTalk <span>·</span> Make room for imagination</footer>
    </div>
  );
}
