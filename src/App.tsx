import { useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Dumbbell,
  HeartPulse,
  LogIn,
  Monitor,
  Pill,
  RefreshCw,
  Settings,
  UtensilsCrossed,
  WifiOff,
} from 'lucide-react';
import { ensureDefaultGoals } from './db/helpers';
import { getLocalDateStr } from './utils/dateUtils';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  useAccountAutoSync,
  type SyncStatus,
} from './hooks/useAccountAutoSync';
import {
  getAuthSession,
  isGuestMode,
  setGuestMode,
  syncAccountNow,
  type AuthSession,
} from './services/authService';
import { getSyncConfig, syncNow } from './services/cloudSync';
import {
  importWeightRecords,
  parseShortcutWeightText,
} from './services/weightImport';
import { importAppleHealthText } from './services/appleHealth';
import { TodayTab } from './components/TodayTab';
import { LogFoodTab } from './components/LogFoodTab';
import { GutLogTab } from './components/GutLogTab';
import { WorkoutsTab } from './components/WorkoutsTab';
import { MedsTab } from './components/MedsTab';
import { TrendsTab } from './components/TrendsTab';
import { DesktopView } from './components/DesktopView';
import { SettingsModal } from './components/SettingsModal';
import { AuthScreen } from './components/AuthScreen';

type TabId = 'today' | 'food' | 'gut' | 'workouts' | 'meds' | 'trends';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof CalendarDays }> = [
  { id: 'today', label: 'Today', icon: CalendarDays },
  { id: 'food', label: 'Food', icon: UtensilsCrossed },
  { id: 'gut', label: 'Gut', icon: HeartPulse },
  { id: 'workouts', label: 'Workouts', icon: Dumbbell },
  { id: 'meds', label: 'Pills', icon: Pill },
  { id: 'trends', label: 'Trends', icon: BarChart3 },
];

function checkIsDesktopRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const cleanPath = window.location.pathname.replace(/\/+$/, '');
  return cleanPath.endsWith('/desktop') || window.location.hash === '#/desktop';
}

export default function App() {
  const [isDesktopRoute, setIsDesktopRoute] = useState<boolean>(checkIsDesktopRoute);
  const [authSession, setAuthSession] = useState<AuthSession | null>(() =>
    getAuthSession(),
  );
  const [guest, setGuest] = useState<boolean>(() => isGuestMode());
  const [forceAuthOpen, setForceAuthOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<TabId>('today');
  const [selectedDateStr, setSelectedDateStr] = useState<string>(() =>
    getLocalDateStr(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFocusSection, setSettingsFocusSection] = useState<
    'apple_health' | null
  >(null);
  const [toast, setToast] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncConfigState, setSyncConfigState] = useState(() => getSyncConfig());
  const isOnline = useOnlineStatus();
  const accountSyncActive = Boolean(authSession);
  const syncEnabled = accountSyncActive || syncConfigState.enabled;
  const lastSyncedAt = authSession?.lastSyncedAt ?? syncConfigState.lastSyncedAt;

  const {
    syncStatus: accountSyncStatus,
    markSynced,
    markUnsynced,
  } = useAccountAutoSync({
    enabled: accountSyncActive,
    isOnline,
    initialLastSyncedAt: authSession?.lastSyncedAt ?? null,
    onSynced: (ts) => {
      setAuthSession((prev) => (prev ? { ...prev, lastSyncedAt: ts } : prev));
    },
  });

  const effectiveSyncStatus: SyncStatus =
    syncing || accountSyncStatus === 'syncing'
      ? 'syncing'
      : !isOnline ||
          (accountSyncActive
            ? accountSyncStatus === 'unsynced'
            : !lastSyncedAt)
        ? 'unsynced'
        : 'synced';

  useEffect(() => {
    const onRouteChange = () => setIsDesktopRoute(checkIsDesktopRoute());
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
    };
  }, []);

  const switchToDesktop = () => {
    if (import.meta.env.BASE_URL === '/') {
      window.history.pushState({}, '', '/desktop');
    } else {
      window.location.hash = '#/desktop';
    }
    setIsDesktopRoute(true);
  };

  const switchToMobile = () => {
    if (import.meta.env.BASE_URL === '/') {
      window.history.pushState({}, '', '/');
    } else {
      window.location.hash = '';
    }
    setIsDesktopRoute(false);
  };

  useEffect(() => {
    setSyncConfigState(getSyncConfig());
    setAuthSession(getAuthSession());
    setGuest(isGuestMode());
  }, [settingsOpen]);

  // Legacy sync-code background pull (only when not using user account login)
  useEffect(() => {
    if (!accountSyncActive && getSyncConfig().enabled && navigator.onLine) {
      setSyncing(true);
      void syncNow()
        .then(() => setSyncConfigState(getSyncConfig()))
        .catch(() => {
          // Silent background sync failure on startup
        })
        .finally(() => setSyncing(false));
    }
  }, [accountSyncActive]);

  const handleHeaderSync = async () => {
    setSyncing(true);
    try {
      if (accountSyncActive) {
        const res = await syncAccountNow({ forcePush: true });
        setAuthSession(getAuthSession());
        markSynced();
        setToast(res.mergedRemote ? 'Account synced across devices' : 'Account backup updated');
      } else {
        const res = await syncNow();
        setSyncConfigState(getSyncConfig());
        markSynced();
        setToast(res.mergedRemote ? 'Synced with cloud vault' : 'Cloud backup updated');
      }
    } catch (err) {
      markUnsynced();
      setToast(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    void ensureDefaultGoals();
    // Auto-import weights passed by an iOS Apple Shortcut (?weight= or ?weights=)
    const params = new URLSearchParams(window.location.search);
    const shortcutParam = params.get('weights') || params.get('weight');
    if (shortcutParam) {
      window.history.replaceState({}, '', window.location.pathname + window.location.hash);
      void (async () => {
        try {
          const parsed = parseShortcutWeightText(shortcutParam);
          const { added, skipped } = await importWeightRecords(parsed);
          setToast(
            `Shortcut synced ${added} weight(s)${skipped ? ` (${skipped} skipped)` : ''}`,
          );
        } catch (err) {
          setToast(
            err instanceof Error ? err.message : 'Could not import shortcut weight',
          );
        }
      })();
    }
  }, []);

  // Automatic URL-hash receiver for Apple Health Shortcuts (#health-import=<payload>)
  useEffect(() => {
    const processHealthImportHash = () => {
      const hash = window.location.hash;
      if (!hash.startsWith('#health-import=')) return;
      const rawPayload = hash.slice('#health-import='.length);
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search,
      );
      if (!rawPayload.trim()) {
        setToast('Apple Health import link was empty.');
        return;
      }
      void (async () => {
        try {
          const res = await importAppleHealthText(rawPayload, 'URL Hash');
          setToast(res.summaryText);
        } catch (err) {
          setToast(
            err instanceof Error
              ? err.message
              : 'Could not import Apple Health data.',
          );
        }
      })();
    };

    processHealthImportHash();
    window.addEventListener('hashchange', processHealthImportHash);
    return () => window.removeEventListener('hashchange', processHealthImportHash);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const notify = (msg: string) => setToast(msg);

  const openAuthScreen = () => {
    setSettingsOpen(false);
    setForceAuthOpen(true);
  };

  if ((!authSession && !guest) || forceAuthOpen) {
    return (
      <AuthScreen
        onAuthenticated={(session, isNew) => {
          setAuthSession(session);
          setGuest(false);
          setForceAuthOpen(false);
          setToast(
            isNew
              ? `Welcome, ${session.user.name}! Your account is ready.`
              : `Signed in as ${session.user.name}`,
          );
        }}
        onContinueGuest={() => {
          setGuestMode(true);
          setGuest(true);
          setForceAuthOpen(false);
        }}
      />
    );
  }

  if (isDesktopRoute) {
    return (
      <>
        <DesktopView
          selectedDateStr={selectedDateStr}
          onDateChange={setSelectedDateStr}
          onOpenSettings={() => setSettingsOpen(true)}
          onSwitchToMobile={switchToMobile}
          onNotify={notify}
          isOnline={isOnline}
          syncEnabled={syncEnabled}
          syncing={effectiveSyncStatus === 'syncing'}
          syncStatus={effectiveSyncStatus}
          onSyncNow={() => void handleHeaderSync()}
          lastSyncedAt={lastSyncedAt}
          accountEmail={authSession?.user.email ?? null}
          onOpenAuth={openAuthScreen}
        />
        {toast && (
          <div className="fixed bottom-6 right-6 z-40 px-4 py-2.5 rounded-full bg-slate-900 text-white text-xs font-semibold shadow-lg whitespace-nowrap max-w-[92vw] truncate">
            {toast}
          </div>
        )}
        <SettingsModal
          open={settingsOpen}
          focusSection={settingsFocusSection}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsFocusSection(null);
          }}
          onNotify={notify}
          onOpenAuth={openAuthScreen}
          onSignedOut={() => {
            setAuthSession(null);
            setGuest(false);
            setSettingsOpen(false);
            setSettingsFocusSection(null);
          }}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 safe-pt">
        <div className="max-w-lg mx-auto px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={`${import.meta.env.BASE_URL}favicon.svg`}
              alt="GutTracker logo"
              className="w-8 h-8 rounded-xl shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 truncate">
                Gut &amp; Nutrition
              </h1>
              {authSession && (
                <p className="text-[10px] font-medium text-teal-700 truncate leading-none">
                  {authSession.user.name}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!isOnline && !syncEnabled && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                <WifiOff className="w-3 h-3" />
                Offline
              </span>
            )}
            {syncEnabled ? (
              <button
                type="button"
                disabled={effectiveSyncStatus === 'syncing' || !isOnline}
                onClick={() => void handleHeaderSync()}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-[11px] font-semibold whitespace-nowrap transition-colors disabled:opacity-70 ${
                  effectiveSyncStatus === 'syncing'
                    ? 'bg-teal-50 border-teal-200 text-teal-800'
                    : effectiveSyncStatus === 'synced'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                }`}
                aria-label={
                  effectiveSyncStatus === 'syncing'
                    ? 'Syncing...'
                    : effectiveSyncStatus === 'synced'
                      ? 'Synced — tap to sync now'
                      : 'Not synced — tap to sync now'
                }
                title={
                  lastSyncedAt
                    ? `Auto-syncs every minute. Tap to sync now.\nLast synced: ${new Date(lastSyncedAt).toLocaleString()}`
                    : 'Auto-syncs every minute. Tap to sync now.'
                }
              >
                {effectiveSyncStatus === 'syncing' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                    Syncing...
                  </>
                ) : effectiveSyncStatus === 'synced' ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    Synced
                  </>
                ) : (
                  <>
                    {isOnline ? (
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    )}
                    Not synced
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={openAuthScreen}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            )}
            <button
              type="button"
              onClick={switchToDesktop}
              className="p-1.5 rounded-xl text-slate-600 hover:bg-slate-100 active:bg-slate-200 transition-colors"
              aria-label="Open Desktop View"
              title="Open Desktop View"
            >
              <Monitor className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="p-1.5 rounded-xl text-slate-600 hover:bg-slate-100 active:bg-slate-200 transition-colors"
              aria-label="Open Settings"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-4 main-pb">
        {activeTab === 'today' && (
          <TodayTab
            selectedDateStr={selectedDateStr}
            onDateChange={setSelectedDateStr}
            onNotify={notify}
            onGoToLogFood={() => setActiveTab('food')}
            onGoToGutLog={() => setActiveTab('gut')}
            onGoToWorkouts={() => setActiveTab('workouts')}
            onOpenAppleHealthSetup={() => {
              setSettingsFocusSection('apple_health');
              setSettingsOpen(true);
            }}
          />
        )}
        {activeTab === 'food' && (
          <LogFoodTab
            selectedDateStr={selectedDateStr}
            onOpenSettings={() => setSettingsOpen(true)}
            onNotify={notify}
          />
        )}
        {activeTab === 'gut' && (
          <GutLogTab selectedDateStr={selectedDateStr} onNotify={notify} />
        )}
        {activeTab === 'workouts' && (
          <WorkoutsTab
            selectedDateStr={selectedDateStr}
            onDateChange={setSelectedDateStr}
            onNotify={notify}
            onOpenAppleHealthSetup={() => {
              setSettingsFocusSection('apple_health');
              setSettingsOpen(true);
            }}
          />
        )}
        {activeTab === 'meds' && (
          <MedsTab
            selectedDateStr={selectedDateStr}
            onNotify={notify}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
        {activeTab === 'trends' && <TrendsTab onNotify={notify} />}
      </main>

      {/* Toast Banner */}
      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-full bg-slate-900 text-white text-xs font-semibold shadow-lg whitespace-nowrap max-w-[92vw] truncate">
          {toast}
        </div>
      )}

      {/* Fixed Bottom Navigation */}
      <nav
        aria-label="Primary"
        className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 safe-pb"
      >
        <div className="max-w-lg mx-auto grid grid-cols-6 h-16">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                  active ? 'text-teal-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span
                  className={`px-2 py-1 rounded-full transition-colors ${
                    active ? 'bg-teal-50' : ''
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <span className="truncate max-w-full px-0.5">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        focusSection={settingsFocusSection}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsFocusSection(null);
        }}
        onNotify={notify}
        onOpenAuth={openAuthScreen}
        onSignedOut={() => {
          setAuthSession(null);
          setGuest(false);
          setSettingsOpen(false);
          setSettingsFocusSection(null);
        }}
      />
    </div>
  );
}
