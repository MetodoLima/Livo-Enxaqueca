import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  adherenceStorageKey,
  interpretAdherenceSettings,
  serializeAdherenceSettings,
  type AdherenceReminderSettings,
} from '@/features/reminders/adherenceConfig';

export async function loadAdherenceSettings(userId: string): Promise<AdherenceReminderSettings> {
  try {
    const raw = await AsyncStorage.getItem(adherenceStorageKey(userId));
    return interpretAdherenceSettings(raw);
  } catch {
    return interpretAdherenceSettings(null);
  }
}

export async function saveAdherenceSettings(
  userId: string,
  settings: AdherenceReminderSettings,
): Promise<void> {
  await AsyncStorage.setItem(adherenceStorageKey(userId), serializeAdherenceSettings(settings));
}

export async function removeAdherenceSettings(userId: string): Promise<void> {
  await AsyncStorage.removeItem(adherenceStorageKey(userId));
}
