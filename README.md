# TeamPulse

**A Google Cloud connected workspace for sprint planning, team coordination, and AI assisted project health.**

TeamPulse brings a project roster, task board, progress updates, and team chat into one lightweight web app. Teams can start immediately in local demo mode, then connect Firebase for Google sign in, cloud persistence, and authenticated server side AI features powered by Gemini.

## Project at a glance

- **Frontend:** React 19, TypeScript, Vite, and Tailwind CSS.
- **Local server:** Express and WebSockets, started with `npm run dev`.
- **Cloud platform:** Firebase services in the Google Cloud ecosystem.
- **AI:** Gemini via Google Gen AI SDK, with structured and validated responses.
- **Data model:** Projects with members, tasks, updates, and messages.
- **Development modes:** Local demo mode or Firebase connected mode.

## Google technology utilization

| Google technology | TeamPulse use | Configuration / operating note |
| --- | --- | --- |
| **Firebase Authentication** | Google account sign in; authenticated user identity gates cloud mode and AI callable functions. | Enable Google as a sign in provider and authorize the app's hostnames in Firebase Authentication. |
| **Cloud Firestore** | Cloud persistence for projects and their member, task, update, and message records. | `firestore.rules` scopes workspace access to the owner or listed project members. Deploy the rules and indexes with the Firebase CLI. |
| **Firebase Cloud Functions (2nd gen)** | Authenticated callable endpoints for meeting-note task extraction, project health audits, and member portal services. | Functions are in `functions/`; deploy them to a Firebase project. Runtime is configured for Node.js 22. |
| **Google Gemini** | Converts notes into suggested tasks and summarizes project health, risks, warnings, and recommended actions. | Functions use the Google Gen AI SDK and validate inputs and JSON outputs. The Gemini API key is stored as a function secret. |
| **Google Secret Manager (through Firebase Functions secrets)** | Holds `GEMINI_API_KEY` and `PORTAL_ENCRYPTION_SECRET` for server side functions. | Set with `firebase functions:secrets:set`; never put these secrets in browser variables or commit them. |
| **Google Analytics for Firebase** | Optional web analytics initialization when a measurement ID is configured and Analytics is supported by the browser. | Analytics is capability-checked and initialized only when configured. |
| **Firebase Hosting** | Static hosting for the built web application with a single-page app rewrite. | `firebase.json` serves `dist` and routes app paths to `index.html`. |

These integrations are implemented in the repository. Their availability in a particular environment depends on Firebase project configuration, deployed rules/functions, enabled Google services, and configured secrets. Local demo mode works without cloud credentials and stores demo data in browser `localStorage`.

## Product capabilities

- Create projects, manage a roster, and organize work by assignee, status, priority, and deadline.
- Review sprint progress and project health, with a deterministic manual fallback when Gemini is unavailable.
- Paste meeting notes or chat transcripts and use Gemini to draft structured tasks for review.
- Coordinate through project updates and team messaging, including live updates where the configured data adapter supports them.
- Share a member portal using protected portal links.
- Choose local demo persistence or signed-in Firebase cloud sync.

AI-generated suggestions should be reviewed by the team before they are committed as work. Gemini endpoints reject unauthenticated callable requests and validate bounded input and output schemas.

## Run locally

Requirements: Node.js and npm. Install dependencies and start the development server:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). If Firebase is not configured, the app uses Local Demo Mode. To enable local Gemini endpoints, set `GEMINI_API_KEY` in `.env`; keep this key server side.

## Connect a Firebase project

1. Create or select a Firebase project and register a web app.
2. Enable Google in **Firebase Authentication** and add the development and production hostnames to Authorized domains.
3. Create a **Cloud Firestore** database.
4. Copy `.env.example` to `.env` and enter the Firebase Web SDK values. Set `VITE_FIREBASE_FUNCTIONS_REGION` to the deployed functions region (defaults to `us-central1`).
5. Deploy Firestore rules and indexes:

   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```

6. Configure server secrets and deploy Functions:

   ```bash
   firebase functions:secrets:set GEMINI_API_KEY
   firebase functions:secrets:set PORTAL_ENCRYPTION_SECRET
   cd functions
   npm install
   npm run build
   cd ..
   firebase deploy --only functions
   ```

7. Build and deploy the frontend to Firebase Hosting:

   ```bash
   npm run build
   firebase deploy --only hosting
   ```

The Firebase web SDK configuration is public client configuration; access control belongs in Authentication and Firestore rules. Keep Gemini and portal encryption secrets exclusively in server-side environment configuration or Google Secret Manager. Review `firestore.rules` and Firebase project settings against your organization's policies before production use.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local Express/Vite development server on port 3000. |
| `npm run build` | Build the web app into `dist`. |
| `npm run lint` | Run the TypeScript no-emit check. |
| `npm test` | Run the Vitest suite. |
| `npm run preview` | Preview the production frontend build. |

For the complete environment and deployment notes, see [SETUP.md](SETUP.md).
