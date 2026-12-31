import { exportBackupJson, importBackupJson } from '../db/helpers';
import type {
  BackupPayload,
  BodyMeasurement,
  BowelLog,
  FoodLog,
  HealthMetric,
  Medication,
  MedLog,
  SavedMeal,
  UserGoals,
  WaterLog,
  WeightLog,
} from '../db/types';

export const SYNC_CONFIG_STORAGE = 'gut_tracker_sync_config';

export interface CloudSyncConfig {
  enabled: boolean;
  syncCode: string;
  serverUrl: string; // blank = same-origin Cloudflare Worker (/api/sync/...)
  lastSyncedAt: string | null;
}

export interface EncryptedEnvelope {
  version: 1;
  ciphertext: string;
  iv: string;
  salt: string;
  updatedAt: string;
}

const DEFAULT_SYNC_CONFIG: CloudSyncConfig = {
  enabled: false,
  syncCode: '',
  serverUrl: '',
  lastSyncedAt: null,
};

export function getSyncConfig(): CloudSyncConfig {
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_STORAGE);
    if (!raw) return DEFAULT_SYNC_CONFIG;
    const parsed = JSON.parse(raw) as Partial<CloudSyncConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      syncCode: typeof parsed.syncCode === 'string' ? parsed.syncCode : '',
      serverUrl: typeof parsed.serverUrl === 'string' ? parsed.serverUrl : '',
      lastSyncedAt:
        typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return DEFAULT_SYNC_CONFIG;
  }
}

export function saveSyncConfig(config: CloudSyncConfig): void {
  try {
    localStorage.setItem(SYNC_CONFIG_STORAGE, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export function clearSyncConfig(): void {
  try {
    localStorage.removeItem(SYNC_CONFIG_STORAGE);
  } catch {
    // ignore storage errors
  }
}

function getBaseUrl(serverUrl: string): string {
  const clean = serverUrl.trim().replace(/\/+$/, '');
  return clean || '';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function generateSyncCode(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const random = new Uint8Array(12);
  crypto.getRandomValues(random);
  const pick = (start: number) =>
    Array.from(random.subarray(start, start + 4))
      .map((b) => alphabet[b % alphabet.length])
      .join('');
  return `gut-${pick(0)}-${pick(4)}-${pick(8)}`;
}

export async function deriveVaultId(syncCode: string): Promise<string> {
  const normalized = `gut-tracker-vault-v1:${syncCode.trim().toLowerCase()}`;
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(normalized),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase.trim().toLowerCase()),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 210_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptPayload(
  payload: BackupPayload,
  passphrase: string,
): Promise<EncryptedEnvelope> {
  const salt = new Uint8Array(new ArrayBuffer(16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const key = await deriveAesKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintext,
  );
  return {
    version: 1,
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
    salt: bytesToBase64(salt),
    updatedAt: new Date().toISOString(),
  };
}

export async function decryptPayload(
  envelope: EncryptedEnvelope,
  passphrase: string,
): Promise<BackupPayload> {
  try {
    const rawSalt = base64ToBytes(envelope.salt);
    const rawIv = base64ToBytes(envelope.iv);
    const rawCipher = base64ToBytes(envelope.ciphertext);
    const saltBuf = new ArrayBuffer(rawSalt.byteLength);
    new Uint8Array(saltBuf).set(rawSalt);
    const ivBuf = new ArrayBuffer(rawIv.byteLength);
    new Uint8Array(ivBuf).set(rawIv);
    const cipherBuf = new ArrayBuffer(rawCipher.byteLength);
    new Uint8Array(cipherBuf).set(rawCipher);

    const key = await deriveAesKey(passphrase, new Uint8Array(saltBuf));
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(ivBuf) },
      key,
      cipherBuf,
    );
    return JSON.parse(new TextDecoder().decode(decrypted)) as BackupPayload;
  } catch {
    throw new Error(
      'Could not decrypt synced data. Verify that your Sync Code matches your other device.',
    );
  }
}

function mergeByKey<T>(a: T[], b: T[], keyFn: (item: T) => string): T[] {
  const map = new Map<string, T>();
  for (const item of a) {
    map.set(keyFn(item), item);
  }
  for (const item of b) {
    const k = keyFn(item);
    if (!map.has(k)) {
      map.set(k, item);
    }
  }
  return Array.from(map.values());
}

/**
 * Smart non-destructive merge so offline logs from phone & desktop combine cleanly.
 */
export function mergeBackupPayloads(
  local: BackupPayload,
  remote: BackupPayload,
): BackupPayload {
  const foodLogs: FoodLog[] = mergeByKey(
    local.data.foodLogs ?? [],
    remote.data.foodLogs ?? [],
    (f) => `${f.dateStr}|${f.timestamp}|${f.name.trim().toLowerCase()}|${f.calories}`,
  ).sort((a, b) => a.timestamp - b.timestamp);

  const bowelLogs: BowelLog[] = mergeByKey(
    local.data.bowelLogs ?? [],
    remote.data.bowelLogs ?? [],
    (b) => `${b.dateStr}|${b.timestamp}|${b.bristolType}`,
  ).sort((a, b) => a.timestamp - b.timestamp);

  const waterLogs: WaterLog[] = mergeByKey(
    local.data.waterLogs ?? [],
    remote.data.waterLogs ?? [],
    (w) => `${w.dateStr}|${w.timestamp}|${w.ounces}`,
  ).sort((a, b) => a.timestamp - b.timestamp);

  const weightLogs: WeightLog[] = mergeByKey(
    local.data.weightLogs ?? [],
    remote.data.weightLogs ?? [],
    (wt) => `${wt.dateStr}|${Math.round(wt.weightLbs * 10)}|${Math.floor(wt.timestamp / 300000)}`,
  ).sort((a, b) => a.timestamp - b.timestamp);

  const medications: Medication[] = mergeByKey(
    local.data.medications ?? [],
    remote.data.medications ?? [],
    (m) => `${m.name.trim().toLowerCase()}|${m.dosage.trim().toLowerCase()}`,
  );

  const medLogs: MedLog[] = mergeByKey(
    local.data.medLogs ?? [],
    remote.data.medLogs ?? [],
    (m) => `${m.dateStr}|${m.timestamp}|${m.medName.trim().toLowerCase()}`,
  ).sort((a, b) => a.timestamp - b.timestamp);

  const savedMeals: SavedMeal[] = mergeByKey(
    local.data.savedMeals ?? [],
    remote.data.savedMeals ?? [],
    (s) => `${s.name.trim().toLowerCase()}|${s.calories}`,
  );

  const healthMap = new Map<string, HealthMetric>();
  for (const h of [...(local.data.healthMetrics ?? []), ...(remote.data.healthMetrics ?? [])]) {
    const existing = healthMap.get(h.dateStr);
    if (!existing) {
      healthMap.set(h.dateStr, { ...h });
      continue;
    }
    const localNewer = (h.updatedAt ?? 0) >= (existing.updatedAt ?? 0);
    const primary = localNewer ? h : existing;
    const secondary = localNewer ? existing : h;
    healthMap.set(h.dateStr, {
      ...secondary,
      ...primary,
      waterOz: primary.waterOz ?? secondary.waterOz,
      steps: primary.steps ?? secondary.steps,
      sleepHours: primary.sleepHours ?? secondary.sleepHours,
      weightLbs: primary.weightLbs ?? secondary.weightLbs,
      workoutMinutes: primary.workoutMinutes ?? secondary.workoutMinutes,
      workoutCalories: primary.workoutCalories ?? secondary.workoutCalories,
      workoutType: primary.workoutType ?? secondary.workoutType,
      updatedAt: Math.max(existing.updatedAt ?? 0, h.updatedAt ?? 0),
    });
  }
  const healthMetrics: HealthMetric[] = Array.from(healthMap.values()).sort((a, b) =>
    a.dateStr.localeCompare(b.dateStr),
  );

  const bodyMeasurements: BodyMeasurement[] = mergeByKey(
    local.data.bodyMeasurements ?? [],
    remote.data.bodyMeasurements ?? [],
    (bm) => `${bm.dateStr}|${Math.floor((bm.timestamp ?? 0) / 60000)}`,
  ).sort((a, b) => a.timestamp - b.timestamp);

  const localGoals = local.data.userGoals ?? [];
  const remoteGoals = remote.data.userGoals ?? [];
  const userGoals: UserGoals[] = localGoals.length ? localGoals : remoteGoals;

  // Strip local auto-increment IDs? Wait: preserve existing IDs for local rows, avoid collisions
  const reindex = <T extends { id?: number }>(rows: T[]): T[] =>
    rows.map((r, i) => ({ ...r, id: i + 1 }));

  return {
    app: 'GutTracker',
    version: 4,
    exportedAt: new Date().toISOString(),
    data: {
      foodLogs: reindex(foodLogs),
      bowelLogs: reindex(bowelLogs),
      waterLogs: reindex(waterLogs),
      weightLogs: reindex(weightLogs),
      healthMetrics: reindex(healthMetrics),
      bodyMeasurements: reindex(bodyMeasurements),
      medications: reindex(medications),
      medLogs: reindex(medLogs),
      savedMeals: reindex(savedMeals),
      userGoals,
    },
  };
}

export async function checkSyncServer(serverUrl = ''): Promise<{
  reachable: boolean;
  syncConfigured: boolean;
}> {
  const base = getBaseUrl(serverUrl);
  try {
    const res = await fetch(`${base}/api/health`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { reachable: false, syncConfigured: false };
    const ct = res.headers.get('Content-Type') || '';
    if (!ct.includes('application/json')) {
      return { reachable: false, syncConfigured: false };
    }
    const json = (await res.json()) as { ok?: boolean; syncConfigured?: boolean };
    return {
      reachable: Boolean(json.ok),
      syncConfigured: Boolean(json.syncConfigured),
    };
  } catch {
    return { reachable: false, syncConfigured: false };
  }
}

export async function syncNow(
  override?: Partial<CloudSyncConfig>,
): Promise<{ syncedAt: string; mergedRemote: boolean }> {
  const current = { ...getSyncConfig(), ...override };
  const code = current.syncCode.trim();
  if (!code || code.length < 8) {
    throw new Error('Enter or generate a Sync Code (at least 8 characters).');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. Changes remain safely stored on this device.');
  }

  const base = getBaseUrl(current.serverUrl);
  const vaultId = await deriveVaultId(code);
  const endpoint = `${base}/api/sync/${vaultId}`;

  const localPayload = await exportBackupJson();
  let mergedPayload = localPayload;
  let mergedRemote = false;

  const getRes = await fetch(endpoint, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (getRes.status === 200) {
    const ct = getRes.headers.get('Content-Type') || '';
    if (!ct.includes('application/json')) {
      throw new Error(
        'Sync API not found at this URL. Deploy to Cloudflare Workers or enter your Worker URL in Settings.',
      );
    }
    const remoteEnvelope = (await getRes.json()) as EncryptedEnvelope;
    const remotePayload = await decryptPayload(remoteEnvelope, code);
    mergedPayload = mergeBackupPayloads(localPayload, remotePayload);
    await importBackupJson(mergedPayload);
    mergedRemote = true;
  } else if (getRes.status === 503) {
    throw new Error('Cloudflare KV namespace (SYNC_VAULT) is not bound yet.');
  } else if (getRes.status !== 404) {
    const text = await getRes.text().catch(() => '');
    throw new Error(
      `Sync server returned HTTP ${getRes.status}${text ? `: ${text.slice(0, 120)}` : ''}.`,
    );
  }

  const envelope = await encryptPayload(mergedPayload, code);
  const putRes = await fetch(endpoint, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(envelope),
  });

  if (!putRes.ok) {
    let detail = '';
    try {
      const errJson = (await putRes.json()) as { error?: string };
      detail = errJson.error || '';
    } catch {
      // ignore
    }
    throw new Error(
      detail || `Could not upload encrypted sync vault (HTTP ${putRes.status}).`,
    );
  }

  saveSyncConfig({
    ...current,
    enabled: true,
    syncCode: code,
    lastSyncedAt: envelope.updatedAt,
  });

  return { syncedAt: envelope.updatedAt, mergedRemote };
}

export async function deleteCloudVault(): Promise<void> {
  const current = getSyncConfig();
  const code = current.syncCode.trim();
  if (!code) return;
  const base = getBaseUrl(current.serverUrl);
  const vaultId = await deriveVaultId(code);
  const res = await fetch(`${base}/api/sync/${vaultId}`, { method: 'DELETE' });
  if (!res.ok) {
    throw new Error(`Failed to delete cloud vault (HTTP ${res.status}).`);
  }
  saveSyncConfig({ ...current, enabled: false, lastSyncedAt: null });
}
