# SketchTalk — Firebase Authentication Setup

**Status:** Google sign-in, a protected empty dashboard, Firestore profile persistence, and the optional creator-type preference are implemented. Publish the current [`firestore.rules`](./firestore.rules) before using the creator-type save action.

## Selected authentication path

SketchTalk uses Firebase Authentication with Google as the MVP sign-in provider. The browser Firebase SDK manages the Google popup flow on desktop and a redirect flow on mobile. Firebase's `onAuthStateChanged` listener restores the signed-in user when the app reloads. After authentication, the app creates or updates `users/{uid}` in Cloud Firestore with the profile fields defined in [DATABASE_DESIGN.md](./DATABASE_DESIGN.md). Google identity details remain in Firebase Authentication. The optional `creatorType` preference can be changed by its owner. The API now verifies Firebase ID tokens at its boundary; project endpoints and owner authorization are still planned.

## Create and configure the Firebase project

Complete these steps in the Firebase Console using the Google account that should own the project:

1. Create a Firebase project for SketchTalk and register a **Web app** (for example, `SketchTalk Web`). Google Analytics is optional for this MVP.
2. In **Authentication → Sign-in method**, enable **Google** and select a support email.
3. In **Authentication → Settings → Authorized domains**, confirm `localhost` is present and add `127.0.0.1` for the current local preview address. Add the production hostname when deployment is configured.
4. Create a Cloud Firestore database for the project in **Firestore Database → Create database**. For the MVP, use production mode; the repository rules below allow only each signed-in user to read or write their own profile document.
5. In **Firestore Database → Rules**, publish the contents of [`firestore.rules`](./firestore.rules). Do not use open test-mode rules. The current rules permit the owner to save only one optional `creatorType` value from the documented allowlist.
6. Copy the web app configuration values into `apps/web/.env.local` (the Vite app workspace):

```dotenv
VITE_FIREBASE_API_KEY=your-web-app-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_APP_ID=your-web-app-id
```

7. Restart Vite after saving `.env.local`, then open `/sign-in` and choose **Continue with Google**. A successful sign-in saves the profile and opens `/dashboard`.

The values above are Firebase web-app configuration, which Firebase includes in the client bundle by design. They are not service-account credentials. Never put a service-account key, OAuth client secret, or other private credential in a `VITE_*` variable; Vite exposes those values to the browser. Keep `apps/web/.env.local` untracked.

## Current behavior

- Missing Firebase values leave the Google button disabled and show a local setup message.
- Desktop browsers use a Google sign-in popup; mobile browsers use a redirect and restore the result on return.
- The app creates or updates the authenticated user's `users/{uid}` profile document using a Firestore transaction.
- `/dashboard` requires a signed-in Firebase user. Signed-out visitors are sent to `/sign-in`.
- The dashboard shows the account identity, an empty-project state, and a sign-out action.
- The dashboard invites first-time users to choose educator, developer, storyteller, or other; the preference can be skipped and changed later.
- Firestore profile errors keep the user signed in and provide a retry action; project access remains unavailable until the profile write succeeds.
- Popup cancellation, blocked popups, network errors, disabled Google provider, and unauthorized-domain errors receive user-facing messages.
- Project persistence and account deletion remain later implementation steps.

## Local emulator option

To test sign-in and profile persistence without writing to the live Firebase project, follow the [API Emulator setup](./apps/api/README.md#local-firebase-emulator-setup). It starts Auth and Firestore with the demo project `demo-sketchtalk-local`; copy `apps/web/.env.emulator.example` to `apps/web/.env.local` to enable the web SDK emulator connections. Emulator data is separate from the production Firebase project.

## Official Firebase references

- [Add Firebase to a JavaScript project](https://firebase.google.com/docs/web/setup)
- [Authenticate using Google with JavaScript](https://firebase.google.com/docs/auth/web/google-signin)
- [Firebase Auth state observer](https://firebase.google.com/docs/auth/web/manage-users)
