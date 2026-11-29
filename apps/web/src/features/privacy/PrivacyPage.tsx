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
            This preview describes the current project and plan workflow. It is not the complete privacy policy for a public video-generation service.
        </p>
        <p className="privacy-updated">Last updated November 29, 2026</p>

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
            Signed-in users can save project descriptions, advisory reviews, narration scripts, scene plans, and generated video metadata. Project data is stored in the owner's Firestore records. Deleting a project hides it immediately and schedules permanent cleanup after a 30-day recovery window. Generated videos are private and are automatically removed 30 days after creation; users can delete a video file earlier while retaining its project history.
          </p>
        </section>

        <section aria-labelledby="privacy-services-title">
          <h2 id="privacy-services-title">Services used</h2>
          <p>
            Google and Firebase process sign-in information under their own privacy terms. The local mock review, planner, and Idea Studio do not send prompts to an external AI service. If the operator enables live Gemini review, the project description and selected duration are sent for review; plan generation can send the description, target duration, and optional advisory review summary. When live Idea Studio is enabled, the current project context and the messages in the current browser-session chat are sent to Google Gemini. SketchTalk does not save that chat transcript. Gemini free-tier content may be used by Google to improve its products, so do not include sensitive or identifying details. Live provider settings are separate by feature. If a production TTS provider is enabled, the approved scene narration text is sent to that provider to synthesize audio. Private video and caption files are delivered through short-lived links and are never stored in a public bucket.
          </p>
          <ul>
            <li><a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">Gemini API Additional Terms of Service</a></li>
            <li><a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google Privacy Policy</a></li>
            <li><a href="https://firebase.google.com/support/privacy" target="_blank" rel="noreferrer">Firebase Privacy and Security</a></li>
          </ul>
        </section>

        <section aria-labelledby="privacy-analytics-title">
          <h2 id="privacy-analytics-title">Product measurements and feedback</h2>
          <p>
            SketchTalk records a small set of account-linked events such as project creation, review completion, plan approval, video generation, downloads, and video ratings. These records contain workflow counts and limited technical measurements, not the text of your description, narration, or scene plan. Funnel events expire after 90 days and are removed sooner when you delete the related project or account. Video feedback is limited to a 1–5 rating and a category; free-text feedback is not collected in this beta.
          </p>
        </section>

        <section aria-labelledby="privacy-next-title">
          <h2 id="privacy-next-title">Before public launch</h2>
          <p>
            Account deletion can be cancelled during its 30-day recovery window. After that deadline, the cleanup worker removes private media and project data before deleting the Firebase Authentication identity. Before public launch, this notice must include the operator's contact details, deployed providers, applicable legal terms, and any jurisdiction-specific requirements.
          </p>
        </section>

        <a className="privacy-signin-link" href="/sign-in">Go to sign in <span aria-hidden="true">→</span></a>
      </main>

      <footer className="privacy-footer">SketchTalk <span>·</span> Make room for imagination</footer>
    </div>
  );
}
