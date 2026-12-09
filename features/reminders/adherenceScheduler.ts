import { requireOptionalNativeModule } from 'expo';
import type * as NotificationsTypes from 'expo-notifications';
import { Platform } from 'react-native';
import {
  ADHERENCE_CHANNEL_ID,
  formatLocalDateKey,
  hasDailyDiaryEntry,
  isAdherenceNotification,
  type AdherenceReminderSettings,
} from '@/features/reminders/adherenceConfig';
import {
  createAdherenceReconciler,
  type ReconcileAdherenceOptions,
} from '@/features/reminders/adherenceReconciler';
import { loadAdherenceSettings } from '@/features/reminders/adherenceStorage';
import { inicioDoDiaLocal } from '@/lib/format';
import { crisisRepository, dailyRecordRepository, momentRepository } from '@/repositories';

type NotificationsModule = typeof NotificationsTypes;

export interface NotificationPermissionResult {
  granted: boolean;
  canAskAgain: boolean;
}

let handlerConfigured = false;
let cachedNotificationsModule: NotificationsModule | null | undefined;

export function getNotificationsModule(): NotificationsModule | null {
  if (Platform.OS === 'web') return null;
  if (cachedNotificationsModule !== undefined) return cachedNotificationsModule;

  const hasNativeModules =
    requireOptionalNativeModule('ExpoPushTokenManager') !== null &&
    requireOptionalNativeModule('ExpoNotificationScheduler') !== null &&
    requireOptionalNativeModule('ExpoNotificationPermissionsModule') !== null;

  if (!hasNativeModules) {
    cachedNotificationsModule = null;
    return null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedNotificationsModule = require('expo-notifications') as NotificationsModule;
    return cachedNotificationsModule;
  } catch {
    cachedNotificationsModule = null;
    return null;
  }
}

export function isNativeNotificationsAvailable(): boolean {
  return getNotificationsModule() !== null;
}

function permissionIsGranted(
  notifications: NotificationsModule,
  permissions: NotificationsTypes.NotificationPermissionsStatus,
): boolean {
  return (
    permissions.granted ||
    permissions.ios?.status === notifications.IosAuthorizationStatus.PROVISIONAL
  );
}

export async function checkRegisteredDailyRecordOnDate(
  dateKey: string = formatLocalDateKey(new Date()),
): Promise<boolean> {
  try {
    const [moments, dailyRecords] = await Promise.all([
      momentRepository.listBetween(dateKey, dateKey),
      dailyRecordRepository.listBetween(dateKey, dateKey),
    ]);
    return hasDailyDiaryEntry({
      momentsCount: moments.length,
      dailyRecord: dailyRecords[0] ?? null,
    });
  } catch {
    return false;
  }
}

export async function checkCrisisOnDate(
  dateKey: string = formatLocalDateKey(new Date()),
  hasActiveCrisis = false,
): Promise<boolean> {
  if (hasActiveCrisis) return true;
  try {
    const dayStart = inicioDoDiaLocal(dateKey);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);
    const crises = await crisisRepository.list({
      excluirDeletados: true,
      comecouAntesDe: dayEnd,
    });
    return crises.some((crisis) => {
      if (crisis.fimCrise === null) return true;
      if (crisis.fimCrise >= dayStart) return true;
      return crisis.inicioCrise !== null && crisis.inicioCrise >= dayStart;
    });
  } catch {
    return false;
  }
}

export function configureAdherenceNotificationHandler(): void {
  if (handlerConfigured) return;
  const notifications = getNotificationsModule();
  if (!notifications) return;

  handlerConfigured = true;

  notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as Record<string, unknown> | undefined;
      if (isAdherenceNotification(notification.request.identifier, data)) {
        const dateKey =
          typeof data?.date === 'string' ? data.date : formatLocalDateKey(new Date());
        const alreadyRegistered = await checkRegisteredDailyRecordOnDate(dateKey);
        if (alreadyRegistered) {
          return {
            shouldShowBanner: false,
            shouldShowList: false,
            shouldPlaySound: false,
            shouldSetBadge: false,
          };
        }
      }

      return {
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      };
    },
  });
}

export function subscribeAdherenceNotificationResponses(
  onAdherencePress: () => void,
): () => void {
  const notifications = getNotificationsModule();
  if (!notifications) return () => undefined;

  const subscription = notifications.addNotificationResponseReceivedListener((response) => {
    const { identifier, content } = response.notification.request;
    const data = content.data as Record<string, unknown> | undefined;
    if (isAdherenceNotification(identifier, data)) {
      onAdherencePress();
    }
  });

  return () => {
    subscription.remove();
  };
}

export async function getAdherencePermissionStatus(): Promise<NotificationPermissionResult> {
  const notifications = getNotificationsModule();
  if (!notifications) {
    return { granted: false, canAskAgain: false };
  }
  const permissions = await notifications.getPermissionsAsync();
  return {
    granted: permissionIsGranted(notifications, permissions),
    canAskAgain: permissions.canAskAgain,
  };
}

export async function requestAdherencePermission(): Promise<NotificationPermissionResult> {
  const notifications = getNotificationsModule();
  if (!notifications) {
    return { granted: false, canAskAgain: false };
  }
  const current = await notifications.getPermissionsAsync();
  if (permissionIsGranted(notifications, current)) {
    return { granted: true, canAskAgain: current.canAskAgain };
  }
  const requested = await notifications.requestPermissionsAsync({
    ios: {
      allowAlert: true,
      allowSound: true,
      allowBadge: false,
    },
  });
  return {
    granted: permissionIsGranted(notifications, requested),
    canAskAgain: requested.canAskAgain,
  };
}

const reconciler = createAdherenceReconciler({
  isSupported: isNativeNotificationsAvailable,
  hasPermission: async () => (await getAdherencePermissionStatus()).granted,
  ensureChannel: async () => {
    if (Platform.OS !== 'android') return;
    const notifications = getNotificationsModule();
    if (!notifications) return;
    await notifications.setNotificationChannelAsync(ADHERENCE_CHANNEL_ID, {
      name: 'Lembretes de adesão',
      description: 'Lembretes suaves para registrar o seu dia no Livo',
      importance: notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 200],
      sound: 'default',
    });
  },
  loadSettings: loadAdherenceSettings,
  hasRegisteredToday: checkRegisteredDailyRecordOnDate,
  hasCrisisToday: checkCrisisOnDate,
  listScheduled: async () => {
    const notifications = getNotificationsModule();
    if (!notifications) return [];
    const requests = await notifications.getAllScheduledNotificationsAsync();
    return requests.map((req) => ({
      identifier: req.identifier,
      data: (req.content.data as Record<string, unknown> | undefined) ?? null,
    }));
  },
  cancelScheduled: async (identifier) => {
    const notifications = getNotificationsModule();
    if (!notifications) return;
    await notifications.cancelScheduledNotificationAsync(identifier);
  },
  listPresented: async () => {
    const notifications = getNotificationsModule();
    if (!notifications) return [];
    const presented = await notifications.getPresentedNotificationsAsync();
    return presented.map((notification) => ({
      identifier: notification.request.identifier,
      data: (notification.request.content.data as Record<string, unknown> | undefined) ?? null,
    }));
  },
  dismissPresented: async (identifier) => {
    const notifications = getNotificationsModule();
    if (!notifications) return;
    await notifications.dismissNotificationAsync(identifier);
  },
  scheduleNotification: async (item) => {
    const notifications = getNotificationsModule();
    if (!notifications) return;
    await notifications.scheduleNotificationAsync({
      identifier: item.identifier,
      content: {
        title: item.title,
        body: item.body,
        data: item.data,
        sound: true,
      },
      trigger: {
        type: notifications.SchedulableTriggerInputTypes.DATE,
        date: item.triggerDate,
        ...(Platform.OS === 'android' ? { channelId: ADHERENCE_CHANNEL_ID } : {}),
      },
    });
  },
});

export async function reconcileAdherenceReminders(
  options: ReconcileAdherenceOptions,
): Promise<void> {
  await reconciler.reconcile(options);
}

export async function cancelTodayAdherenceReminder(dateKey?: string): Promise<void> {
  await reconciler.cancelForDate(dateKey);
}

export async function clearAllAdherenceReminders(): Promise<void> {
  await reconciler.clearAll();
}

export type { AdherenceReminderSettings };
