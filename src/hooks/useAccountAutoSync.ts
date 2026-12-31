import { useEffect, useRef } from 'react';
import { db } from '../db/database';
import {
  isRemoteImportInProgress,
  pushAccountData,
  syncAccountNow,
} from '../services/authService';

export function useAccountAutoSync(params: {
  enabled: boolean;
  isOnline: boolean;
  onSynced?: (syncedAt: string) => void;
}) {
  const { enabled, isOnline, onSynced } = params;
  const debounceRef = useRef<number | null>(null);
  const lastPullRef = useRef<number>(0);
  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;

  // Pull & merge on startup, reconnect, and tab focus
  useEffect(() => {
    if (!enabled || !isOnline) return;

    const triggerPull = () => {
      const now = Date.now();
      if (now - lastPullRef.current < 30_000) return;
      lastPullRef.current = now;
      void syncAccountNow()
        .then((res) => onSyncedRef.current?.(res.syncedAt))
        .catch(() => {
          // Silent background sync retry later
        });
    };

    triggerPull();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerPull();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, isOnline]);

  // Debounced background push on any IndexedDB write
  useEffect(() => {
    if (!enabled) return;

    const schedulePush = () => {
      if (isRemoteImportInProgress()) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        if (isRemoteImportInProgress()) return;
        void pushAccountData()
          .then((ts) => {
            if (ts) onSyncedRef.current?.(ts);
          })
          .catch(() => {
            // Silent background failure; next sync will catch up
          });
      }, 2500);
    };

    const tables = [
      db.foodLogs,
      db.savedMeals,
      db.bowelLogs,
      db.medications,
      db.medLogs,
      db.waterLogs,
      db.weightLogs,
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
}
