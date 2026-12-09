import {
  buildAdherenceSchedulePlan,
  formatLocalDateKey,
  isAdherenceNotification,
  type AdherenceReminderSettings,
  type PlannedAdherenceNotification,
} from './adherenceConfig.ts';

export interface ScheduledNotificationSummary {
  identifier: string;
  data?: Record<string, unknown> | null;
}

export interface AdherenceReconcilerDeps {
  isSupported: () => boolean;
  hasPermission: () => Promise<boolean>;
  ensureChannel: () => Promise<void>;
  loadSettings: (userId: string) => Promise<AdherenceReminderSettings>;
  hasRegisteredToday: (dateKey: string) => Promise<boolean>;
  hasCrisisToday: (dateKey: string, hasActiveCrisis?: boolean) => Promise<boolean>;
  listScheduled: () => Promise<ScheduledNotificationSummary[]>;
  cancelScheduled: (identifier: string) => Promise<void>;
  scheduleNotification: (item: PlannedAdherenceNotification) => Promise<void>;
  listPresented?: () => Promise<ScheduledNotificationSummary[]>;
  dismissPresented?: (identifier: string) => Promise<void>;
  now?: () => Date;
}

export interface ReconcileAdherenceOptions {
  userId: string | null;
  settingsOverride?: AdherenceReminderSettings;
  hasActiveCrisis?: boolean;
}

export function createAdherenceReconciler(deps: AdherenceReconcilerDeps) {
  let queue = Promise.resolve();

  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const task = queue.catch(() => undefined).then(operation);
    queue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  };

  const cancelAllAdherence = async (): Promise<void> => {
    const scheduled = await deps.listScheduled();
    const adherenceItems = scheduled.filter((item) =>
      isAdherenceNotification(item.identifier, item.data),
    );
    await Promise.all(adherenceItems.map((item) => deps.cancelScheduled(item.identifier)));
  };

  const reconcile = (options: ReconcileAdherenceOptions): Promise<void> =>
    enqueue(async () => {
      if (!deps.isSupported()) return;

      await cancelAllAdherence();

      if (!options.userId) return;

      const settings = options.settingsOverride ?? (await deps.loadSettings(options.userId));
      if (!settings.enabled) return;

      const granted = await deps.hasPermission();
      if (!granted) return;

      await deps.ensureChannel();

      const now = deps.now ? deps.now() : new Date();
      const todayKey = formatLocalDateKey(now);

      const [registeredToday, crisisToday] = await Promise.all([
        deps.hasRegisteredToday(todayKey),
        deps.hasCrisisToday(todayKey, options.hasActiveCrisis),
      ]);

      const plan = buildAdherenceSchedulePlan({
        userId: options.userId,
        settings,
        now,
        registeredToday,
        hasCrisisToday: crisisToday,
      });

      for (const item of plan) {
        await deps.scheduleNotification(item);
      }
    });

  const cancelForDate = (dateKey?: string): Promise<void> =>
    enqueue(async () => {
      if (!deps.isSupported()) return;

      const targetKey = dateKey ?? formatLocalDateKey(deps.now ? deps.now() : new Date());
      const scheduled = await deps.listScheduled();
      const matching = scheduled.filter((item) => {
        if (!isAdherenceNotification(item.identifier, item.data)) return false;
        const dataDate = typeof item.data?.date === 'string' ? item.data.date : null;
        return dataDate === targetKey || item.identifier.endsWith(`:${targetKey}`);
      });

      await Promise.all(matching.map((item) => deps.cancelScheduled(item.identifier)));
    });

  const dismissAllAdherence = async (): Promise<void> => {
    if (!deps.listPresented || !deps.dismissPresented) return;
    const dismiss = deps.dismissPresented;
    const presented = await deps.listPresented();
    const adherenceItems = presented.filter((item) =>
      isAdherenceNotification(item.identifier, item.data),
    );
    await Promise.all(adherenceItems.map((item) => dismiss(item.identifier)));
  };

  const clearAll = (): Promise<void> =>
    enqueue(async () => {
      if (!deps.isSupported()) return;
      await cancelAllAdherence();
      await dismissAllAdherence();
    });

  return {
    reconcile,
    cancelForDate,
    clearAll,
  };
}
