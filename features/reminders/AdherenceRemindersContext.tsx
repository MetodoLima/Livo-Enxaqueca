import { useRouter } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useCrisis } from '@/contexts/CrisisContext';
import { useSync } from '@/contexts/SyncContext';
import {
  ADHERENCE_REMINDER_DEFAULTS,
  formatLocalDateKey,
  type AdherenceReminderSettings,
  type ReminderFrequency,
  type Weekday,
} from '@/features/reminders/adherenceConfig';
import {
  checkRegisteredDailyRecordOnDate,
  clearAllAdherenceReminders,
  configureAdherenceNotificationHandler,
  getAdherencePermissionStatus,
  isNativeNotificationsAvailable,
  reconcileAdherenceReminders,
  requestAdherencePermission,
  subscribeAdherenceNotificationResponses,
} from '@/features/reminders/adherenceScheduler';
import {
  loadAdherenceSettings,
  saveAdherenceSettings,
} from '@/features/reminders/adherenceStorage';

interface AdherenceRemindersContextValue {
  settings: AdherenceReminderSettings;
  ready: boolean;
  nativeSupported: boolean;
  permissionGranted: boolean;
  canAskPermissionAgain: boolean;
  permissionBlocked: boolean;
  registeredToday: boolean;
  toggleEnabled: (nextEnabled: boolean) => Promise<boolean>;
  setTime: (hour: number, minute: number) => Promise<void>;
  setFrequency: (frequency: ReminderFrequency) => Promise<void>;
  toggleWeekday: (weekday: Weekday) => Promise<void>;
}

const DEFAULT_CONTEXT: AdherenceRemindersContextValue = {
  settings: ADHERENCE_REMINDER_DEFAULTS,
  ready: false,
  nativeSupported: false,
  permissionGranted: false,
  canAskPermissionAgain: true,
  permissionBlocked: false,
  registeredToday: false,
  toggleEnabled: async () => false,
  setTime: async () => undefined,
  setFrequency: async () => undefined,
  toggleWeekday: async () => undefined,
};

const AdherenceRemindersContext = createContext<AdherenceRemindersContextValue>(DEFAULT_CONTEXT);

export function AdherenceRemindersProvider({ children }: { children: ReactNode }) {
  const { user, isSetupCompleted } = useAuth();
  const { hasActiveCrisis } = useCrisis();
  const { ultimaAtualizacao } = useSync();
  const router = useRouter();

  const userId = user?.id ?? null;

  const [settings, setSettings] = useState<AdherenceReminderSettings>(ADHERENCE_REMINDER_DEFAULTS);
  const [ready, setReady] = useState(false);
  const [permissionGranted, setPermissionGranted] = useState(false);
  const [canAskPermissionAgain, setCanAskPermissionAgain] = useState(true);
  const [permissionAttempted, setPermissionAttempted] = useState(false);
  const [registeredToday, setRegisteredToday] = useState(false);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const hasActiveCrisisRef = useRef(hasActiveCrisis);
  hasActiveCrisisRef.current = hasActiveCrisis;

  const writeQueueRef = useRef(Promise.resolve());

  useEffect(() => {
    configureAdherenceNotificationHandler();
  }, []);

  useEffect(() => {
    return subscribeAdherenceNotificationResponses(() => {
      if (userId && isSetupCompleted) {
        router.navigate('/(tabs)');
      }
    });
  }, [userId, isSetupCompleted, router]);

  const syncStateAndSchedule = useCallback(
    async (targetUserId: string | null, activeSettings?: AdherenceReminderSettings) => {
      const [permission, registered] = await Promise.all([
        getAdherencePermissionStatus(),
        targetUserId ? checkRegisteredDailyRecordOnDate(formatLocalDateKey(new Date())) : Promise.resolve(false),
      ]);

      setPermissionGranted(permission.granted);
      setCanAskPermissionAgain(permission.canAskAgain);
      setRegisteredToday(registered);

      await reconcileAdherenceReminders({
        userId: targetUserId,
        settingsOverride: activeSettings,
        hasActiveCrisis: hasActiveCrisisRef.current,
      }).catch(() => undefined);
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;

    if (!userId) {
      setSettings(ADHERENCE_REMINDER_DEFAULTS);
      setRegisteredToday(false);
      setPermissionAttempted(false);
      setReady(true);
      void clearAllAdherenceReminders().catch(() => undefined);
      return;
    }

    setReady(false);
    (async () => {
      const loaded = await loadAdherenceSettings(userId);
      if (cancelled) return;
      settingsRef.current = loaded;
      setSettings(loaded);
      await syncStateAndSchedule(userId, loaded);
      if (!cancelled) setReady(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, syncStateAndSchedule]);

  useEffect(() => {
    if (!userId || !ready) return;
    void syncStateAndSchedule(userId, settingsRef.current);
  }, [userId, ready, ultimaAtualizacao, hasActiveCrisis, syncStateAndSchedule]);

  useEffect(() => {
    if (!userId) return;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void syncStateAndSchedule(userId, settingsRef.current);
      }
    });
    return () => subscription.remove();
  }, [userId, syncStateAndSchedule]);

  const applySettingsUpdate = useCallback(
    async (updater: (current: AdherenceReminderSettings) => AdherenceReminderSettings) => {
      if (!userId) return;
      const next = updater(settingsRef.current);
      settingsRef.current = next;
      setSettings(next);

      const operation = writeQueueRef.current
        .catch(() => undefined)
        .then(() => saveAdherenceSettings(userId, next))
        .then(() =>
          reconcileAdherenceReminders({
            userId,
            settingsOverride: next,
            hasActiveCrisis: hasActiveCrisisRef.current,
          }),
        );

      writeQueueRef.current = operation.catch(() => undefined);
      await operation;
    },
    [userId],
  );

  const toggleEnabled = useCallback(
    async (nextEnabled: boolean): Promise<boolean> => {
      if (!userId) return false;

      if (nextEnabled) {
        setPermissionAttempted(true);
        const permission = await requestAdherencePermission();
        setPermissionGranted(permission.granted);
        setCanAskPermissionAgain(permission.canAskAgain);

        if (!permission.granted) {
          await applySettingsUpdate((current) => ({ ...current, enabled: false }));
          return false;
        }
      }

      await applySettingsUpdate((current) => ({ ...current, enabled: nextEnabled }));
      return nextEnabled;
    },
    [userId, applySettingsUpdate],
  );

  const setTime = useCallback(
    async (hour: number, minute: number): Promise<void> => {
      await applySettingsUpdate((current) => ({ ...current, hour, minute }));
    },
    [applySettingsUpdate],
  );

  const setFrequency = useCallback(
    async (frequency: ReminderFrequency): Promise<void> => {
      await applySettingsUpdate((current) => ({ ...current, frequency }));
    },
    [applySettingsUpdate],
  );

  const toggleWeekday = useCallback(
    async (weekday: Weekday): Promise<void> => {
      await applySettingsUpdate((current) => {
        const exists = current.weekdays.includes(weekday);
        const weekdays = exists
          ? current.weekdays.filter((day) => day !== weekday)
          : [...current.weekdays, weekday].sort((a, b) => a - b);
        return { ...current, weekdays };
      });
    },
    [applySettingsUpdate],
  );

  const nativeSupported = isNativeNotificationsAvailable();
  const permissionBlocked =
    nativeSupported && ready && (permissionAttempted || settings.enabled) && !permissionGranted;

  const value = useMemo<AdherenceRemindersContextValue>(
    () => ({
      settings,
      ready,
      nativeSupported,
      permissionGranted,
      canAskPermissionAgain,
      permissionBlocked,
      registeredToday,
      toggleEnabled,
      setTime,
      setFrequency,
      toggleWeekday,
    }),
    [
      settings,
      ready,
      nativeSupported,
      permissionGranted,
      canAskPermissionAgain,
      permissionBlocked,
      registeredToday,
      toggleEnabled,
      setTime,
      setFrequency,
      toggleWeekday,
    ],
  );

  return (
    <AdherenceRemindersContext.Provider value={value}>
      {children}
    </AdherenceRemindersContext.Provider>
  );
}

export function useAdherenceReminders(): AdherenceRemindersContextValue {
  return useContext(AdherenceRemindersContext);
}
