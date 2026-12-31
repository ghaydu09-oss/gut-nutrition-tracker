import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '../db/database';
import {
  isRemoteImportInProgress,
  pushAccountData,
  syncAccountNow,
} from '../services/authService';

export type SyncStatus = 'synced' | 'syncing' | 'unsynced';

const PERIODIC_SYNC_INTERVAL_MS = 60_000;
const FOCUS_THROTTLE_MS = 15_000;
const PUSH_DEBOUNCE_MS = 2500;

export function useAccountAutoSync(params: {
  enabled: boolean;
  isOnline: boolean;
  initialLastSyncedAt: string | null;
  onSynced?: (syncedAt: string) => void;
}) {
  const { enabled, isOnline, initialLastSyncedAt, onSynced } = params;
  const debounceRef = useRef<number | null>(null);
  const lastPullRef = useRef<number>(0);
  const dirtyRef = useRef<boolean>(false);
  const writeSeqRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);
  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;

  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => {
    if (!enabled || !isOnline) return 'unsynced';
    return initialLastSyncedAt ? 'synced' : 'unsynced';
  });

  useEffect(() => {
    if (!enabled || !isOnline) {
      setSyncStatus('unsynced');
    }
  }, [enabled, isOnline]);

  const markSynced = useCallback(() => {
    dirtyRef.current = false;
    lastPullRef.current = Date.now();
    setSyncStatus('synced');
  }, []);

  const markUnsynced = useCallback(() => {
    setSyncStatus('unsynced');
  }, []);

  // Startup, reconnect, tab-focus, and 60-second periodic background sync
  useEffect(() => {
    if (!enabled || !isOnline) return;

    const runBackgroundSync = (force = false) => {
      if (inFlightRef.current) return;
      if (!force && document.visibilityState !== 'visible') return;

      inFlightRef.current = true;
      setSyncStatus('syncing');
      const seq = writeSeqRef.current;

      void syncAccountNow({ forcePush: dirtyRef.current })
        .then((res) => {
          lastPullRef.current = Date.now();
          if (writeSeqRef.current === seq) {
            dirtyRef.current = false;
            setSyncStatus('synced');
          } else {
            setSyncStatus('unsynced');
          }
          onSyncedRef.current?.(res.syncedAt);
        })
        .catch(() => {
          setSyncStatus('unsynced');
        })
        .finally(() => {
          inFlightRef.current = false;
        });
    };

    runBackgroundSync(true);

    const intervalId = window.setInterval(() => {
      runBackgroundSync(false);
    }, PERIODIC_SYNC_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (
          dirtyRef.current ||
          Date.now() - lastPullRef.current >= FOCUS_THROTTLE_MS
        ) {
          runBackgroundSync(false);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, isOnline]);

  // Debounced background push on any IndexedDB write
  useEffect(() => {
    if (!enabled) return;

    const schedulePush = () => {
      if (isRemoteImportInProgress()) return;
      writeSeqRef.current += 1;
      dirtyRef.current = true;
      setSyncStatus('unsynced');

      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        if (isRemoteImportInProgress()) return;
        if (inFlightRef.current) {
          schedulePushRetry();
          return;
        }
        inFlightRef.current = true;
        setSyncStatus('syncing');
        const seq = writeSeqRef.current;

        void pushAccountData()
          .then((ts) => {
            if (ts) {
              if (writeSeqRef.current === seq) {
                dirtyRef.current = false;
                setSyncStatus('synced');
              } else {
                setSyncStatus('unsynced');
              }
              onSyncedRef.current?.(ts);
            } else {
              setSyncStatus('unsynced');
            }
          })
          .catch(() => {
            dirtyRef.current = true;
            setSyncStatus('unsynced');
          })
          .finally(() => {
            inFlightRef.current = false;
          });
      }, PUSH_DEBOUNCE_MS);
    };

    const schedulePushRetry = () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        if (dirtyRef.current && !isRemoteImportInProgress()) {
          schedulePush();
        }
      }, PUSH_DEBOUNCE_MS);
    };

    const tables = [
      db.foodLogs,
      db.savedMeals,
      db.bowelLogs,
      db.medications,
      db.medLogs,
      db.waterLogs,
      db.weightLogs,
      db.healthMetrics,
      db.bodyMeasurements,
      db.userGoals,
    ];

    const cleanups: Array<() => void> = [];
    for (const table of tables) {
      const onCreate = () => schedulePush();
      const onUpdate = () => schedulePush();
      const onDelete = () => schedulePush();
      table.hook('creating', onCreate);
      table.hook('updating', onUpdate);
      table.hook('deleting', onDelete);
      cleanups.push(() => {
        table.hook('creating').unsubscribe(onCreate);
        table.hook('updating').unsubscribe(onUpdate);
        table.hook('deleting').unsubscribe(onDelete);
      });
    }

    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
      cleanups.forEach((fn) => fn());
    };
  }, [enabled]);

  return { syncStatus, setSyncStatus, markSynced, markUnsynced };
}
