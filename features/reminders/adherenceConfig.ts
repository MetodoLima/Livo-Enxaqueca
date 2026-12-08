export type ReminderFrequency = 'daily' | 'specific-days';

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type AdherenceMessageType = 'default' | 'light' | 'crisisFreeDay';

export interface AdherenceReminderSettings {
  enabled: boolean;
  hour: number;
  minute: number;
  frequency: ReminderFrequency;
  weekdays: Weekday[];
}

export interface AdherenceMessage {
  type: AdherenceMessageType;
  title: string;
  body: string;
}

export interface PlannedAdherenceNotification {
  identifier: string;
  dateKey: string;
  triggerDate: Date;
  title: string;
  body: string;
  data: {
    category: 'adherence';
    date: string;
    userId: string;
    messageType: AdherenceMessageType;
  };
}

export interface DailyDiaryCheckInput {
  momentsCount: number;
  dailyRecord: {
    mlAgua: number | null;
    dormiAs: string | null;
    acordeiAs: string | null;
  } | null;
}

export interface AdherenceSchedulePlanInput {
  userId: string;
  settings: AdherenceReminderSettings;
  now: Date;
  registeredToday: boolean;
  hasCrisisToday: boolean;
  horizonDays?: number;
}

export const ADHERENCE_STORAGE_VERSION = 1;
export const ADHERENCE_NOTIFICATION_PREFIX = 'adherence-reminder:';
export const ADHERENCE_CHANNEL_ID = 'adherence-reminders';
export const DEFAULT_SCHEDULE_HORIZON_DAYS = 28;

export const ADHERENCE_REMINDER_DEFAULTS: AdherenceReminderSettings = {
  enabled: false,
  hour: 20,
  minute: 0,
  frequency: 'daily',
  weekdays: [1, 2, 3, 4, 5],
};

export const WEEKDAY_OPTIONS: readonly { value: Weekday; short: string; full: string }[] = [
  { value: 0, short: 'Dom', full: 'Domingo' },
  { value: 1, short: 'Seg', full: 'Segunda-feira' },
  { value: 2, short: 'Ter', full: 'Terça-feira' },
  { value: 3, short: 'Qua', full: 'Quarta-feira' },
  { value: 4, short: 'Qui', full: 'Quinta-feira' },
  { value: 5, short: 'Sex', full: 'Sexta-feira' },
  { value: 6, short: 'Sáb', full: 'Sábado' },
];

export const ADHERENCE_MESSAGES: Record<AdherenceMessageType, string> = {
  default: 'Como foi o seu dia? Se quiser, registre como você se sentiu no Livo.',
  light: 'Um minutinho para atualizar o seu diário? Seus registros ajudam a entender melhor o seu bem-estar.',
  crisisFreeDay: 'Que tal anotar como foi o seu dia hoje? Registros de dias tranquilos também são importantes.',
};

export function adherenceStorageKey(userId: string): string {
  return `livo.adherence-reminders.v1.${userId}`;
}

export function adherenceNotificationId(userId: string, dateKey: string): string {
  return `${ADHERENCE_NOTIFICATION_PREFIX}${userId}:${dateKey}`;
}

export function isAdherenceNotification(
  identifier: string,
  data?: Record<string, unknown> | null,
): boolean {
  return identifier.startsWith(ADHERENCE_NOTIFICATION_PREFIX) || data?.category === 'adherence';
}

export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function normalizeWeekdays(raw: unknown): Weekday[] {
  if (!Array.isArray(raw)) return [...ADHERENCE_REMINDER_DEFAULTS.weekdays];
  const valid = new Set<Weekday>();
  for (const item of raw) {
    if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 6) {
      valid.add(item as Weekday);
    }
  }
  return Array.from(valid).sort((a, b) => a - b);
}

function normalizeInteger(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return fallback;
  if (raw < min || raw > max) return fallback;
  return raw;
}

export function interpretAdherenceSettings(raw: string | null): AdherenceReminderSettings {
  if (!raw) return { ...ADHERENCE_REMINDER_DEFAULTS, weekdays: [...ADHERENCE_REMINDER_DEFAULTS.weekdays] };

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ...ADHERENCE_REMINDER_DEFAULTS, weekdays: [...ADHERENCE_REMINDER_DEFAULTS.weekdays] };
    }
    const obj = parsed as Record<string, unknown>;
    const frequency: ReminderFrequency =
      obj.frequency === 'daily' || obj.frequency === 'specific-days'
        ? obj.frequency
        : ADHERENCE_REMINDER_DEFAULTS.frequency;

    return {
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : ADHERENCE_REMINDER_DEFAULTS.enabled,
      hour: normalizeInteger(obj.hour, 0, 23, ADHERENCE_REMINDER_DEFAULTS.hour),
      minute: normalizeInteger(obj.minute, 0, 59, ADHERENCE_REMINDER_DEFAULTS.minute),
      frequency,
      weekdays: normalizeWeekdays(obj.weekdays),
    };
  } catch {
    return { ...ADHERENCE_REMINDER_DEFAULTS, weekdays: [...ADHERENCE_REMINDER_DEFAULTS.weekdays] };
  }
}

export function serializeAdherenceSettings(settings: AdherenceReminderSettings): string {
  return JSON.stringify({
    version: ADHERENCE_STORAGE_VERSION,
    ...settings,
    weekdays: normalizeWeekdays(settings.weekdays),
  });
}

export function isReminderScheduledForDate(settings: AdherenceReminderSettings, date: Date): boolean {
  if (settings.frequency === 'daily') return true;
  const weekday = date.getDay() as Weekday;
  return settings.weekdays.includes(weekday);
}

export function hasDailyDiaryEntry({ momentsCount, dailyRecord }: DailyDiaryCheckInput): boolean {
  if (momentsCount > 0) return true;
  if (!dailyRecord) return false;
  const hasWater = dailyRecord.mlAgua !== null;
  const hasSleep = dailyRecord.dormiAs !== null && dailyRecord.acordeiAs !== null;
  return hasWater || hasSleep;
}

export function selectAdherenceMessage(params: {
  hasCrisisOnDay: boolean;
  daySeed: number;
}): AdherenceMessage {
  const { hasCrisisOnDay, daySeed } = params;
  const pool: AdherenceMessageType[] = hasCrisisOnDay
    ? ['default', 'light']
    : ['default', 'light', 'crisisFreeDay'];
  const index = Math.abs(daySeed) % pool.length;
  const type = pool[index];
  return {
    type,
    title: 'Livo',
    body: ADHERENCE_MESSAGES[type],
  };
}

export function buildAdherenceSchedulePlan({
  userId,
  settings,
  now,
  registeredToday,
  hasCrisisToday,
  horizonDays = DEFAULT_SCHEDULE_HORIZON_DAYS,
}: AdherenceSchedulePlanInput): PlannedAdherenceNotification[] {
  if (!userId || !settings.enabled) return [];
  if (settings.frequency === 'specific-days' && settings.weekdays.length === 0) return [];

  const plan: PlannedAdherenceNotification[] = [];

  for (let offset = 0; offset < horizonDays; offset += 1) {
    const triggerDate = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + offset,
      settings.hour,
      settings.minute,
      0,
      0,
    );

    if (!isReminderScheduledForDate(settings, triggerDate)) continue;

    if (offset === 0) {
      if (triggerDate.getTime() <= now.getTime()) continue;
      if (registeredToday) continue;
    }

    const dateKey = formatLocalDateKey(triggerDate);
    const hasCrisisOnDay = offset === 0 ? hasCrisisToday : false;
    const message = selectAdherenceMessage({
      hasCrisisOnDay,
      daySeed: triggerDate.getDate() + offset,
    });

    plan.push({
      identifier: adherenceNotificationId(userId, dateKey),
      dateKey,
      triggerDate,
      title: message.title,
      body: message.body,
      data: {
        category: 'adherence',
        date: dateKey,
        userId,
        messageType: message.type,
      },
    });
  }

  return plan;
}

export function formatReminderTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function summarizeAdherenceSchedule(settings: AdherenceReminderSettings): string {
  if (!settings.enabled) return 'Desativado';

  const time = formatReminderTime(settings.hour, settings.minute);
  if (settings.frequency === 'daily') {
    return `Todos os dias às ${time}`;
  }

  const normalized = normalizeWeekdays(settings.weekdays);
  if (normalized.length === 0) {
    return 'Selecione os dias da semana';
  }
  if (normalized.length === 7) {
    return `Todos os dias às ${time}`;
  }

  const labels = normalized.map(
    (day) => WEEKDAY_OPTIONS.find((option) => option.value === day)?.short ?? '',
  );
  return `${labels.join(', ')} às ${time}`;
}
