import { Capacitor, registerPlugin } from '@capacitor/core';
import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import bundledFirebaseConfig from '../../firebase-applet-config.json';

export type DriveUser = Pick<User, 'displayName' | 'email'>;

const googleDriveAuth = registerPlugin<{ authorize(): Promise<{ accessToken: string }> }>('GoogleDriveAuth');
const useNativeDriveAuth = () => import.meta.env.VITE_STANDALONE_ANDROID === 'true' &&
  Capacitor.getPlatform() === 'android';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
];

function resolveFirebaseConfig(): Record<string, string> | null {
  if (import.meta.env.VITE_DISABLE_GOOGLE_DRIVE === 'true') {
    return null;
  }

  const envApiKey = String(import.meta.env.VITE_FIREBASE_API_KEY || '').trim();
  const envProjectId = String(import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim();
  const envAuthDomain = String(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim();
  const envAppId = String(import.meta.env.VITE_FIREBASE_APP_ID || '').trim();

  if (envApiKey && envProjectId && envAuthDomain) {
    return {
      apiKey: envApiKey,
      projectId: envProjectId,
      authDomain: envAuthDomain,
      appId: envAppId || undefined,
    } as Record<string, string>;
  }

  const cfg = bundledFirebaseConfig as Record<string, unknown> | null;
  if (
    cfg &&
    typeof cfg.apiKey === 'string' &&
    cfg.apiKey.trim().length > 10 &&
    typeof cfg.projectId === 'string' &&
    cfg.projectId.trim().length > 0
  ) {
    return cfg as Record<string, string>;
  }

  return null;
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let provider: GoogleAuthProvider | null = null;

try {
  const resolvedConfig = resolveFirebaseConfig();
  if (resolvedConfig && !useNativeDriveAuth()) {
    app = getApps().length > 0 ? getApp() : initializeApp(resolvedConfig);
    auth = getAuth(app);
    provider = new GoogleAuthProvider();
    for (const scope of SCOPES) {
      provider.addScope(scope);
    }
    provider.setCustomParameters({
      prompt: 'select_account',
    });
  }
} catch {
  // Self-hosted offline mode: continue cleanly without Firebase/Google Drive auth
  app = null;
  auth = null;
  provider = null;
}

export const isGoogleDriveAuthConfigured = (): boolean => Boolean(useNativeDriveAuth() || (auth && provider));

// Track sign-in flow state and cache OAuth access token strictly in memory.
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
) => {
  if (!auth) {
    onAuthFailure?.(null);
    return () => {};
  }
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.(user);
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.(null);
    }
  });
};

export const googleSignIn = async (): Promise<{ user: DriveUser; accessToken: string }> => {
  if (useNativeDriveAuth()) {
    const { accessToken } = await googleDriveAuth.authorize();
    const profileResponse = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    }).catch(() => null);
    const profile = (profileResponse?.ok ? await profileResponse.json().catch(() => ({})) : {}) as {
      name?: string;
      email?: string;
    };
    cachedAccessToken = accessToken;
    return {
      user: { displayName: profile.name ?? profile.email ?? 'Google Drive', email: profile.email ?? null },
      accessToken,
    };
  }
  if (!auth || !provider) {
    throw new Error(
      'Google Drive sign-in is disabled or unconfigured in this self-hosted instance. Use local file/ZIP upload or configure VITE_FIREBASE_* environment variables.'
    );
  }
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Drive access token from sign-in.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = (): string | null => cachedAccessToken;

export const logout = async (): Promise<void> => {
  cachedAccessToken = null;
  if (auth) {
    await auth.signOut();
  }
};
