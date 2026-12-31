import { clearAllData, exportBackupJson, importBackupJson } from '../db/helpers';
import type { BackupPayload } from '../db/types';
import { mergeBackupPayloads } from './cloudSync';

export const AUTH_SESSION_STORAGE = 'gut_tracker_auth_session';
export const GUEST_MODE_STORAGE = 'gut_tracker_guest_mode';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthSession {
  token: string;
  user: AuthUser;
  lastSyncedAt: string | null;
}

let remoteImportInProgress = false;

export function isRemoteImportInProgress(): boolean {
  return remoteImportInProgress;
}

export function getAuthSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (!parsed.token || !parsed.user?.id || !parsed.user?.email) return null;
    return {
      token: parsed.token,
      user: {
        id: parsed.user.id,
        email: parsed.user.email,
        name: parsed.user.name || parsed.user.email.split('@')[0],
      },
      lastSyncedAt:
        typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return null;
  }
}

function saveAuthSession(session: AuthSession): void {
  try {
    localStorage.setItem(AUTH_SESSION_STORAGE, JSON.stringify(session));
    localStorage.removeItem(GUEST_MODE_STORAGE);
  } catch {
    // ignore storage errors
  }
}

export function isGuestMode(): boolean {
  try {
    return localStorage.getItem(GUEST_MODE_STORAGE) === '1';
  } catch {
    return false;
  }
}

export function setGuestMode(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.setItem(GUEST_MODE_STORAGE, '1');
    } else {
      localStorage.removeItem(GUEST_MODE_STORAGE);
    }
  } catch {
    // ignore storage errors
  }
}

function dataFingerprint(payload: BackupPayload): string {
  return JSON.stringify(payload.data);
}

function hasAnyLocalRecords(payload: BackupPayload): boolean {
  const d = payload.data;
  return (
    (d.foodLogs?.length ?? 0) > 0 ||
    (d.bowelLogs?.length ?? 0) > 0 ||
    (d.waterLogs?.length ?? 0) > 0 ||
    (d.weightLogs?.length ?? 0) > 0 ||
    (d.medications?.length ?? 0) > 0 ||
    (d.medLogs?.length ?? 0) > 0 ||
    (d.savedMeals?.length ?? 0) > 0
  );
}

async function parseApiError(res: Response): Promise<string> {
  try {
    const ct = res.headers.get('Content-Type') || '';
    if (ct.includes('application/json')) {
      const json = (await res.json()) as { error?: string };
      if (json.error) return json.error;
    }
  } catch {
    // ignore
  }
  return `Server returned HTTP ${res.status}.`;
}

export async function registerAccount(params: {
  email: string;
  password: string;
  name?: string;
}): Promise<AuthSession> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. Connect to create an account, or Continue Offline / Guest.');
  }

  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: params.email.trim(),
      password: params.password,
      name: params.name?.trim() || undefined,
    }),
  });

  if (!res.ok) {
    const ct = res.headers.get('Content-Type') || '';
    if (!ct.includes('application/json')) {
      throw new Error(
        'Account server is only available on https://health.littlebithoney.com (Cloudflare Workers). Use Continue Offline / Guest here.',
      );
    }
    throw new Error(await parseApiError(res));
  }

  const data = (await res.json()) as { token: string; user: AuthUser };
  const session: AuthSession = {
    token: data.token,
    user: data.user,
    lastSyncedAt: null,
  };
  saveAuthSession(session);

  // Preserve any existing local records inside the new account
  try {
    const localPayload = await exportBackupJson();
    if (hasAnyLocalRecords(localPayload)) {
      const syncedAt = await pushAccountData();
      if (syncedAt) session.lastSyncedAt = syncedAt;
    }
  } catch {
    // ignore initial push error; auto-sync will retry
  }

  return session;
}

export async function loginAccount(params: {
  email: string;
  password: string;
}): Promise<{ session: AuthSession; mergedRemote: boolean }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. Connect to sign in, or Continue Offline / Guest.');
  }

  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: params.email.trim(),
      password: params.password,
    }),
  });

  if (!res.ok) {
    const ct = res.headers.get('Content-Type') || '';
    if (!ct.includes('application/json')) {
      throw new Error(
        'Account server is only available on https://health.littlebithoney.com (Cloudflare Workers). Use Continue Offline / Guest here.',
      );
    }
    throw new Error(await parseApiError(res));
  }

  const data = (await res.json()) as { token: string; user: AuthUser };
  const session: AuthSession = {
    token: data.token,
    user: data.user,
    lastSyncedAt: null,
  };
  saveAuthSession(session);

  const syncRes = await syncAccountNow();
  return {
    session: getAuthSession() ?? { ...session, lastSyncedAt: syncRes.syncedAt },
    mergedRemote: syncRes.mergedRemote,
  };
}

export async function pushAccountData(): Promise<string | null> {
  const session = getAuthSession();
  if (!session) return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  const payload = await exportBackupJson();
  const res = await fetch('/api/me/data', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify(payload),
  });

  if (res.status === 401) {
    throw new Error('Session expired. Please sign in again.');
  }
  if (!res.ok) {
    throw new Error(await parseApiError(res));
  }

  const json = (await res.json()) as { updatedAt?: string };
  const syncedAt = json.updatedAt || new Date().toISOString();
  saveAuthSession({ ...session, lastSyncedAt: syncedAt });
  return syncedAt;
}

export async function syncAccountNow(options?: {
  forcePush?: boolean;
}): Promise<{
  syncedAt: string;
  mergedRemote: boolean;
  pushed: boolean;
}> {
  const session = getAuthSession();
  if (!session) {
    throw new Error('Sign in first to sync your account.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. Changes are saved safely on this device.');
  }

  const localPayload = await exportBackupJson();
  const localFp = dataFingerprint(localPayload);
  let finalPayload = localPayload;
  let mergedRemote = false;
  let needsPush = true;

  const getRes = await fetch('/api/me/data', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
  });

  if (getRes.status === 401) {
    throw new Error('Session expired. Please sign in again.');
  }

  if (getRes.status === 200) {
    const ct = getRes.headers.get('Content-Type') || '';
    if (!ct.includes('application/json')) {
      throw new Error('Account sync API not reachable at this host.');
    }
    const remotePayload = (await getRes.json()) as BackupPayload;
    const remoteFp = dataFingerprint(remotePayload);
    finalPayload = hasAnyLocalRecords(localPayload)
      ? mergeBackupPayloads(localPayload, remotePayload)
      : remotePayload;
    const finalFp = dataFingerprint(finalPayload);

    if (finalFp !== localFp) {
      remoteImportInProgress = true;
      try {
        await importBackupJson(finalPayload);
      } finally {
        // Allow microtasks from Dexie hooks to settle before re-enabling push
        setTimeout(() => {
          remoteImportInProgress = false;
        }, 250);
      }
      mergedRemote = true;
    }

    needsPush = Boolean(options?.forcePush) || finalFp !== remoteFp;
  } else if (getRes.status !== 404) {
    throw new Error(await parseApiError(getRes));
  }

  if (!needsPush) {
    const syncedAt = new Date().toISOString();
    saveAuthSession({ ...session, lastSyncedAt: syncedAt });
    return { syncedAt, mergedRemote, pushed: false };
  }

  const putRes = await fetch('/api/me/data', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify(finalPayload),
  });

  if (!putRes.ok) {
    throw new Error(await parseApiError(putRes));
  }

  const json = (await putRes.json()) as { updatedAt?: string };
  const syncedAt = json.updatedAt || new Date().toISOString();
  saveAuthSession({ ...session, lastSyncedAt: syncedAt });
  return { syncedAt, mergedRemote, pushed: true };
}

export async function logoutAccount(clearLocal: boolean): Promise<void> {
  try {
    localStorage.removeItem(AUTH_SESSION_STORAGE);
    localStorage.removeItem(GUEST_MODE_STORAGE);
  } catch {
    // ignore
  }
  if (clearLocal) {
    remoteImportInProgress = true;
    try {
      await clearAllData();
    } finally {
      setTimeout(() => {
        remoteImportInProgress = false;
      }, 250);
    }
  }
}
