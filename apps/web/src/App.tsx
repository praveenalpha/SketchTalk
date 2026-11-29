import { useEffect } from 'react';
import { projectDurationSeconds } from '@sketchtalk/contracts/briefPolicy';
import { BrandMark } from './components/Brand';
import { SignInPage } from './features/auth/SignInPage';
import { useAuth } from './features/auth/AuthProvider';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { ProjectPage } from './features/dashboard/ProjectPage';
import { PrivacyPage } from './features/privacy/PrivacyPage';
import { AccountPage } from './features/account/AccountPage';

const examples = [
  {
    type: 'A little story',
    title: 'Two fireflies find their rhythm',
    description: 'A shy hello becomes a bright little adventure by the pond.',
    duration: '0:30',
    tone: 'coral',
    scene: 'fireflies',
    mark: '✦',
  },
  {
    type: 'A coding idea',
    title: 'Git branches, without the jargon',
    description: 'See how a new idea can grow without losing the main path.',
    duration: '1:30',
    tone: 'violet',
    scene: 'branches',
    mark: '⌘',
  },
  {
    type: 'A science lesson',
    title: 'The tiny journey of a raindrop',
    description: 'Follow water from a sunny sea to a cloud and back again.',
    duration: '1:00',
    tone: 'mint',
    scene: 'raindrop',
    mark: '✺',
  },
];

const steps = [
  {
    number: '01',
    title: 'Describe your idea',
    description: 'Start with a story, a lesson note, or an idea you want to explain.',
    icon: '✎',
    color: 'step-coral',
  },
  {
    number: '02',
    title: 'Shape the scenes',
    description: 'Review a clear outline, then tune the narration and visual cues.',
    icon: '✧',
    color: 'step-violet',
  },
  {
    number: '03',
    title: 'Bring it to life',
    description: 'Approve your outline and turn it into a narrated animated video.',
    icon: '▶',
    color: 'step-mint',
  },
];

const supportedDurationsCopy = `${projectDurationSeconds.slice(0, -1).join(', ')}, or ${projectDurationSeconds.at(-1)} seconds`;

function FireflyIllustration() {
  return (
    <div className="pond-illustration" aria-hidden="true">
      <div className="pond-sky">
        <span className="moon" />
        <span className="star star-one">✦</span>
        <span className="star star-two">✧</span>
        <span className="star star-three">·</span>
        <span className="star star-four">✦</span>
        <span className="firefly firefly-one"><i /></span>
        <span className="firefly firefly-two"><i /></span>
        <span className="firefly firefly-three"><i /></span>
        <span className="hill hill-back" />
        <span className="hill hill-front" />
        <span className="pond-water" />
        <span className="reed reed-one" />
        <span className="reed reed-two" />
        <span className="reed reed-three" />
        <span className="lily lily-one" />
        <span className="lily lily-two" />
      </div>
      <div className="art-caption">
        <span className="caption-spark">✦</span>
        <span>Two fireflies by the pond</span>
        <span className="caption-duration">0:30</span>
      </div>
    </div>
  );
}

function ExampleIllustration({ scene }: { scene: string }) {
  return (
    <div className={`example-art example-art-${scene}`} aria-hidden="true">
      {scene === 'fireflies' && <><span className="mini-moon" /><span className="mini-light light-a" /><span className="mini-light light-b" /><span className="mini-pond" /></>}
      {scene === 'branches' && <><span className="branch-line branch-main" /><span className="branch-line branch-side" /><span className="branch-dot dot-main" /><span className="branch-dot dot-side" /><span className="branch-dot dot-merge" /></>}
      {scene === 'raindrop' && <><span className="sun-orb" /><span className="cloud-shape" /><span className="drop-shape" /><span className="wave-shape" /></>}
    </div>
  );
}

function HomePage() {
  return (
    <div className="site-shell" id="top">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="site-header">
        <a className="brand" href="#top" aria-label="SketchTalk home">
          <BrandMark />
          <span>sketch<span>talk</span></span>
        </a>
        <nav className="primary-nav" aria-label="Main navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#examples">Examples</a>
          <a href="#creators">For creators</a>
        </nav>
        <div className="header-actions">
          <a className="sign-in-link" href="/sign-in">Sign in</a>
          <a className="button button-primary header-cta" href="/sign-in">
            Start creating <span aria-hidden="true">↗</span>
          </a>
        </div>
      </header>

      <main id="main-content">
        <section className="hero section-wrap" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow"><span className="eyebrow-spark">✦</span> Storybook AI video studio</p>
            <h1 id="hero-title">Turn your ideas into <span>animated stories.</span></h1>
            <p className="hero-description">
              From a lesson note to a coding concept or a tiny love story, SketchTalk helps you shape your words into a narrated video worth watching.
            </p>
            <div className="hero-actions">
              <a className="button button-primary button-large" href="/sign-in">Start creating <span aria-hidden="true">↗</span></a>
              <a className="button button-secondary button-large" href="#how-it-works"><span className="play-icon" aria-hidden="true">▶</span> See how it works</a>
            </div>
            <div className="hero-highlights" aria-label="SketchTalk features">
              <span><i className="highlight-check">✓</i> {supportedDurationsCopy}</span>
              <span><i className="highlight-spark">✦</i> Editable scene outlines</span>
              <span><i className="highlight-download">↓</i> Downloadable MP4</span>
            </div>
          </div>
          <div className="hero-visual-wrap">
            <span className="doodle doodle-top" aria-hidden="true">✦</span>
            <span className="doodle doodle-side" aria-hidden="true">✧</span>
            <div className="hero-visual-card">
              <div className="visual-card-topline">
                <span className="sample-label"><i /> A little story</span>
                <span className="scene-count">4 scenes</span>
              </div>
              <FireflyIllustration />
              <div className="visual-card-footer">
                <div className="story-meta">
                  <span className="story-meta-icon" aria-hidden="true">✦</span>
                  <span><strong>Two Little Sparks</strong><small>A gentle story about finding your glow</small></span>
                </div>
                <span className="voice-chip"><span className="voice-wave" aria-hidden="true">▂ ▄ ▆ ▄</span> English voice</span>
              </div>
              <div className="progress-track"><span /></div>
            </div>
            <div className="floating-note note-top"><span className="note-icon note-coral">✎</span><span><strong>Your words</strong><small>become a story</small></span></div>
            <div className="floating-note note-bottom"><span className="note-icon note-mint">✓</span><span><strong>Your scenes</strong><small>stay in your hands</small></span></div>
          </div>
        </section>

        <section className="workflow-section" id="how-it-works" aria-labelledby="workflow-title">
          <div className="section-wrap">
            <div className="section-heading centered-heading">
              <p className="eyebrow">A little structure, a lot of imagination</p>
              <h2 id="workflow-title">From rough note to <span>ready-to-share video.</span></h2>
              <p>Keep your idea. SketchTalk helps with the scenes, voice, and motion.</p>
            </div>
            <div className="steps-grid">
              {steps.map((step) => (
                <article className="step-card" key={step.number}>
                  <div className={`step-icon ${step.color}`} aria-hidden="true">{step.icon}</div>
                  <span className="step-number">STEP {step.number}</span>
                  <h3>{step.title}</h3>
                  <p>{step.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="examples-section section-wrap" id="examples" aria-labelledby="examples-title">
          <div className="section-heading examples-heading">
            <div>
              <p className="eyebrow">Made with SketchTalk</p>
              <h2 id="examples-title">Big ideas, <span>little scenes.</span></h2>
            </div>
            <p>One simple way to bring stories, lessons, and tricky concepts to life.</p>
          </div>
          <div className="examples-grid">
            {examples.map((example) => (
              <article className={`example-card example-${example.tone}`} key={example.title}>
                <ExampleIllustration scene={example.scene} />
                <div className="example-content">
                  <div className="example-topline"><span className="example-type">{example.type}</span><span className="example-duration">{example.duration}</span></div>
                  <h3>{example.title}</h3>
                  <p>{example.description}</p>
                  <span className="example-arrow" aria-hidden="true">↗</span>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="creators-section section-wrap" id="creators" aria-labelledby="creators-title">
          <div className="creator-intro">
            <p className="eyebrow">Made for people with something to explain</p>
            <h2 id="creators-title">Your idea is the <span>important part.</span></h2>
            <p>SketchTalk gives your words a visual shape, while you stay in charge of what each scene says and shows.</p>
            <a className="text-link" href="/sign-in">Make your first video <span aria-hidden="true">→</span></a>
          </div>
          <div className="creator-cards">
            <article className="creator-card creator-educator">
              <span className="creator-icon" aria-hidden="true">✿</span>
              <div><h3>For educators</h3><p>Give a lesson note a little motion. Make the next concept easier to picture.</p></div>
              <span className="creator-decoration" aria-hidden="true">✦</span>
            </article>
            <article className="creator-card creator-maker">
              <span className="creator-icon" aria-hidden="true">⌘</span>
              <div><h3>For makers & storytellers</h3><p>Walk through a coding idea, share a project, or tell a story in scenes.</p></div>
              <span className="creator-decoration" aria-hidden="true">✧</span>
            </article>
          </div>
        </section>

        <section className="closing-cta section-wrap" id="get-started" aria-labelledby="closing-title">
          <span className="cta-spark cta-spark-one" aria-hidden="true">✦</span>
          <span className="cta-spark cta-spark-two" aria-hidden="true">✧</span>
          <div>
            <p className="eyebrow">Ready when you are</p>
            <h2 id="closing-title">What would you like to <span>bring to life?</span></h2>
            <p>Start with a sentence. See where your story goes.</p>
          </div>
          <a className="button button-light button-large" href="/sign-in">Start creating <span aria-hidden="true">↗</span></a>
        </section>
      </main>

      <footer className="site-footer section-wrap">
        <a className="brand footer-brand" href="#top" aria-label="SketchTalk home">
          <BrandMark /><span>sketch<span>talk</span></span>
        </a>
        <p>A little story in every idea.</p>
        <div className="footer-links"><a href="#how-it-works">How it works</a><a href="#examples">Examples</a><a href="/privacy">Privacy</a></div>
        <span className="copyright">© 2026 SketchTalk</span>
      </footer>
    </div>
  );
}

export default function App() {
  const { user, isLoading } = useAuth();
  const pathname = window.location.pathname;
  const projectMatch = /^\/projects\/([^/]+)$/u.exec(pathname);
  const isProtectedPath = pathname === '/dashboard' || pathname === '/account' || projectMatch !== null;

  useEffect(() => {
    if (isProtectedPath && !isLoading && !user) {
      window.location.replace('/sign-in');
    }
  }, [isProtectedPath, isLoading, user]);

  if (pathname === '/sign-in') return <SignInPage />;
  if (pathname === '/privacy') return <PrivacyPage />;
  if (pathname === '/account') {
    if (isLoading || !user) return <main className="dashboard-loading" aria-live="polite">Opening account settings…</main>;
    return <AccountPage />;
  }
  if (pathname === '/dashboard') {
    if (isLoading || !user) {
      return <main className="dashboard-loading" aria-live="polite">Opening your studio…</main>;
    }
    return <DashboardPage />;
  }
  if (projectMatch) {
    if (isLoading || !user) return <main className="dashboard-loading" aria-live="polite">Opening your project…</main>;
    return <ProjectPage projectId={projectMatch[1] ?? ''} />;
  }
  return <HomePage />;
}
