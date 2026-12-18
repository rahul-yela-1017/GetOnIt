# GetOnIt — Setup & Deployment Guide

GetOnIt works out of the box in **Local Demo Mode** (persisting projects, roster members, and tasks in browser `localStorage`) without any cloud credentials. Follow the steps below to enable **Firebase Authentication**, **Cloud Firestore**, and **server-side Gemini AI via Firebase Cloud Functions**.

---

## 1. Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

- When `VITE_FIREBASE_*` variables in `.env` are empty, GetOnIt boots into **Local Demo Mode** and seeds `"Hack Day 2026 — Sprint 1"` once.
- If `GEMINI_API_KEY` is set in your server environment (`.env` or AI Studio Secrets), `server.ts` serves `/api/ai/parse-tasks` and `/api/ai/audit` locally using the `@google/genai` SDK on the server.
- If `GEMINI_API_KEY` is not set, Smart Task Import shows a clear configuration error and Project Health Audit provides a working deterministic manual fallback.

---

## 2. Configure Firebase Authentication & Cloud Firestore

1. Create a project in the [Firebase Console](https://console.firebase.google.com/).
2. **Enable Authentication**:
   - Go to **Authentication -> Sign-in method**.
   - Enable **Google** as a sign-in provider.
   - Add your local/production domains (e.g., `localhost`) under **Authorized domains**.
3. **Create Firestore Database**:
   - Go to **Firestore Database -> Create database**.
   - Start in **Production mode**.
4. **Register a Web App & Copy Environment Variables**:
   - Go to **Project Settings -> General -> Your apps -> Add Web App**.
   - Copy the SDK config values into `.env` (never commit `.env`):
     - `VITE_FIREBASE_API_KEY`
     - `VITE_FIREBASE_AUTH_DOMAIN`
     - `VITE_FIREBASE_PROJECT_ID`
     - `VITE_FIREBASE_STORAGE_BUCKET`
     - `VITE_FIREBASE_MESSAGING_SENDER_ID`
     - `VITE_FIREBASE_APP_ID`
     - `VITE_FIREBASE_FUNCTIONS_REGION` (default: `us-central1`)

---

## 3. Deploy Firestore Security Rules & Indexes

Install the Firebase CLI (`npm i -g firebase-tools`) and authenticate (`firebase login`), then initialize your project alias (`firebase use --add`):

```bash
firebase deploy --only firestore:rules,firestore:indexes
```

`firestore.rules` restricts every `projects/{projectId}` document and its `members` and `tasks` subcollections exclusively to authenticated users listed in `ownerId` or `memberUids`.

---

## 4. Configure Gemini Secret & Deploy Cloud Functions

Never place `GEMINI_API_KEY` in `VITE_*` frontend variables. Store it in Google Secret Manager for Firebase Cloud Functions:

```bash
cd functions
npm install
npm run build
cd ..

firebase functions:secrets:set GEMINI_API_KEY
firebase deploy --only functions
```

---

## 5. Production Build & Hosting

```bash
npm run lint
npm test
npm run build
firebase deploy --only hosting
```

> **Note**: Do not treat this app as production-ready until you have created the Firebase project, enabled Google Sign-In, deployed `firestore.rules` and `firestore.indexes.json`, and configured the `GEMINI_API_KEY` secret in Google Secret Manager.

## Netlify frontend + Render API

Netlify serves the Vite build only; it cannot run the Express API or WebSocket server. The repository includes `netlify.toml` for the frontend and `render.yaml` for the Node API service. Cloud workspaces and member-portal data are read from Firestore by the authenticated API; the WebSocket server only handles live events.

1. Connect this GitHub repository to Netlify. It will use `netlify.toml` to build `dist` and configure the API origin.
2. In Render, create a Blueprint from this repository and deploy `render.yaml`. The service needs a Firebase service account JSON in the `FIREBASE_SERVICE_ACCOUNT_JSON` secret. Grant that service account only the Firestore access it needs. Never commit or paste the JSON key into chat.
3. Set `GEMINI_API_KEY` in Render's secret settings if you want the Express AI fallback. Use a rotated key; the previous key was exposed in chat.
4. Add the Firebase Web SDK values (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, and `VITE_FIREBASE_APP_ID`) in Netlify's environment variables, then redeploy. Add `getonit123.netlify.app` to Firebase Authentication's authorized domains.
5. Confirm the Render service responds at `/api/health`. If its generated URL differs from the one in `netlify.toml`, update `VITE_API_BASE_URL` in Netlify to the actual Render origin and redeploy.

The deployed cloud workspace requires Firebase sign-in. Local Demo Mode remains browser-local; its localStorage data is not shared with other browsers. Render's free service may sleep when idle, so the first API/WebSocket connection can take longer and live connections may reconnect after sleep.