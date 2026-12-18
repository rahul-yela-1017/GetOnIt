import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getFunctions, type Functions } from 'firebase/functions';

export interface FirebaseEnvConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId: string;
  functionsRegion: string;
}

function readEnvString(key: string): string {
  const val = (import.meta.env as Record<string, string | undefined>)[key];
  return typeof val === 'string' ? val.trim() : '';
}

function isRealValue(value: string): boolean {
  if (!value) return false;
  const upper = value.toUpperCase();
  return !upper.startsWith('YOUR_') && !upper.startsWith('MY_') && value !== 'changeme';
}

export function getFirebaseEnvConfig(): FirebaseEnvConfig {
  const envApiKey = readEnvString('VITE_FIREBASE_API_KEY');
  const envAuthDomain = readEnvString('VITE_FIREBASE_AUTH_DOMAIN');
  const envProjectId = readEnvString('VITE_FIREBASE_PROJECT_ID');
  const envStorageBucket = readEnvString('VITE_FIREBASE_STORAGE_BUCKET');
  const envMessagingSenderId = readEnvString('VITE_FIREBASE_MESSAGING_SENDER_ID');
  const envAppId = readEnvString('VITE_FIREBASE_APP_ID');
  const envMeasurementId = readEnvString('VITE_FIREBASE_MEASUREMENT_ID');
  const envFunctionsRegion = readEnvString('VITE_FIREBASE_FUNCTIONS_REGION');

  const hasCustomEnv =
    isRealValue(envApiKey) &&
    isRealValue(envAuthDomain) &&
    isRealValue(envProjectId) &&
    isRealValue(envAppId);

  if (!hasCustomEnv) {
    throw new Error('Firebase environment variables not configured. Set VITE_FIREBASE_* in .env');
  }

  return {
    apiKey: envApiKey,
    authDomain: envAuthDomain,
    projectId: envProjectId,
    storageBucket: envStorageBucket,
    messagingSenderId: envMessagingSenderId,
    appId: envAppId,
    measurementId: envMeasurementId,
    functionsRegion: envFunctionsRegion || 'us-central1',
  };
}

export function isFirebaseConfigured(): boolean {
  const cfg = getFirebaseEnvConfig();
  return (
    isRealValue(cfg.apiKey) &&
    isRealValue(cfg.authDomain) &&
    isRealValue(cfg.projectId) &&
    isRealValue(cfg.appId)
  );
}

export interface FirebaseServices {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  functions: Functions;
  googleProvider: GoogleAuthProvider;
  analytics: Analytics | null;
}

let cachedServices: FirebaseServices | null = null;
let analyticsInitStarted = false;

export function getFirebaseServices(): FirebaseServices | null {
  if (!isFirebaseConfigured()) {
    return null;
  }
  if (cachedServices) {
    return cachedServices;
  }

  const cfg = getFirebaseEnvConfig();
  const app =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          apiKey: cfg.apiKey,
          authDomain: cfg.authDomain,
          projectId: cfg.projectId,
          storageBucket: cfg.storageBucket || undefined,
          messagingSenderId: cfg.messagingSenderId || undefined,
          appId: cfg.appId,
          measurementId: cfg.measurementId || undefined,
        });

  const auth = getAuth(app);
  const db = getFirestore(app);
  const functions = getFunctions(app, cfg.functionsRegion);
  const googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });

  cachedServices = { app, auth, db, functions, googleProvider, analytics: null };

  if (
    cfg.measurementId &&
    typeof window !== 'undefined' &&
    !analyticsInitStarted
  ) {
    analyticsInitStarted = true;
    void isSupported()
      .then((supported) => {
        if (supported && cachedServices) {
          cachedServices.analytics = getAnalytics(app);
        }
      })
      .catch(() => undefined);
  }

  return cachedServices;
}
