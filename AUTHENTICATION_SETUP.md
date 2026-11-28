# SketchTalk — Firebase Authentication Setup

**Status:** Google sign-in UI and client flow are implemented; a Firebase project is still required to complete the live sign-in handshake.

## Selected authentication path

SketchTalk uses Firebase Authentication with Google as the MVP sign-in provider. The browser Firebase SDK manages the Google popup flow on desktop and a redirect flow on mobile. Firebase's `onAuthStateChanged` listener restores the signed-in user when the app reloads. The backend will later verify Firebase ID tokens; no backend authorization or project access is implemented by this step.

## Create and configure the Firebase project

Complete these steps in the Firebase Console using the Google account that should own the project:

1. Create a Firebase project for SketchTalk and register a **Web app** (for example, `SketchTalk Web`). Google Analytics is optional for this MVP.
2. In **Authentication → Sign-in method**, enable **Google** and select a support email.
3. In **Authentication → Settings → Authorized domains**, confirm `localhost` is present and add `127.0.0.1` for the current local preview address. Add the production hostname when deployment is configured.
4. Copy the web app configuration values into `apps/web/.env.local` (the Vite app workspace):

```dotenv
VITE_FIREBASE_API_KEY=your-web-app-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_APP_ID=your-web-app-id
```

5. Restart Vite after saving `.env.local`, then open `/sign-in` and choose **Continue with Google**.

The values above are Firebase web-app configuration, which Firebase includes in the client bundle by design. They are not service-account credentials. Never put a service-account key, OAuth client secret, or other private credential in a `VITE_*` variable; Vite exposes those values to the browser. Keep `apps/web/.env.local` untracked.

## Current behavior

- Missing Firebase values leave the Google button disabled and show a local setup message.
- Desktop browsers use a Google sign-in popup; mobile browsers use a redirect and restore the result on return.
- The app shows a signed-in confirmation after Firebase reports a user session.
- Popup cancellation, blocked popups, network errors, disabled Google provider, and unauthorized-domain errors receive user-facing messages.
- Sign-out, protected dashboard routes, profile persistence, and API ID-token verification are later implementation steps.

## Official Firebase references

- [Add Firebase to a JavaScript project](https://firebase.google.com/docs/web/setup)
- [Authenticate using Google with JavaScript](https://firebase.google.com/docs/auth/web/google-signin)
- [Firebase Auth state observer](https://firebase.google.com/docs/auth/web/manage-users)
