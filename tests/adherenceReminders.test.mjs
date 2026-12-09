import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADHERENCE_MESSAGES,
  ADHERENCE_REMINDER_DEFAULTS,
  adherenceNotificationId,
  buildAdherenceSchedulePlan,
  formatLocalDateKey,
  hasDailyDiaryEntry,
  interpretAdherenceSettings,
  isAdherenceNotification,
  selectAdherenceMessage,
  serializeAdherenceSettings,
  summarizeAdherenceSchedule,
} from '../features/reminders/adherenceConfig.ts';
import { createAdherenceReconciler } from '../features/reminders/adherenceReconciler.ts';

test('defaults reminder settings to 20:00 daily and disabled', () => {
  assert.deepEqual(interpretAdherenceSettings(null), {
    enabled: false,
    hour: 20,
    minute: 0,
    frequency: 'daily',
    weekdays: [1, 2, 3, 4, 5],
  });
});

test('falls back invalid fields safely when interpreting stored settings', () => {
  const malformed = JSON.stringify({
    enabled: 'sim',
    hour: 25,
    minute: -1,
    frequency: 'monthly',
    weekdays: [0, 9, 'seg', 6, 0],
  });

  assert.deepEqual(interpretAdherenceSettings(malformed), {
    enabled: false,
    hour: 20,
    minute: 0,
    frequency: 'daily',
    weekdays: [0, 6],
  });

  assert.deepEqual(interpretAdherenceSettings('{broken-json'), ADHERENCE_REMINDER_DEFAULTS);
});

test('round-trips serialized adherence settings', () => {
  const custom = {
    enabled: true,
    hour: 21,
    minute: 30,
    frequency: 'specific-days',
    weekdays: [5, 1, 3],
  };

  assert.deepEqual(interpretAdherenceSettings(serializeAdherenceSettings(custom)), {
    enabled: true,
    hour: 21,
    minute: 30,
    frequency: 'specific-days',
    weekdays: [1, 3, 5],
  });
});

test('uses the exact welcoming adherence messages and avoids crisis-free copy on crisis days', () => {
  assert.equal(
    ADHERENCE_MESSAGES.default,
    'Como foi o seu dia? Se quiser, registre como você se sentiu no Livo.',
  );
  assert.equal(
    ADHERENCE_MESSAGES.light,
    'Um minutinho para atualizar o seu diário? Seus registros ajudam a entender melhor o seu bem-estar.',
  );
  assert.equal(
    ADHERENCE_MESSAGES.crisisFreeDay,
    'Que tal anotar como foi o seu dia hoje? Registros de dias tranquilos também são importantes.',
  );

  const seenOnCrisisDay = new Set();
  for (let seed = 0; seed < 10; seed += 1) {
    seenOnCrisisDay.add(selectAdherenceMessage({ hasCrisisOnDay: true, daySeed: seed }).type);
  }
  assert.equal(seenOnCrisisDay.has('crisisFreeDay'), false);
  assert.equal(seenOnCrisisDay.has('default'), true);
  assert.equal(seenOnCrisisDay.has('light'), true);

  const seenOnCalmDay = new Set();
  for (let seed = 0; seed < 10; seed += 1) {
    seenOnCalmDay.add(selectAdherenceMessage({ hasCrisisOnDay: false, daySeed: seed }).type);
  }
  assert.equal(seenOnCalmDay.has('crisisFreeDay'), true);
});

test('detects whether the user has recorded today diary via moments, water, or sleep', () => {
  assert.equal(hasDailyDiaryEntry({ momentsCount: 0, dailyRecord: null }), false);
  assert.equal(
    hasDailyDiaryEntry({
      momentsCount: 0,
      dailyRecord: { mlAgua: null, dormiAs: null, acordeiAs: null },
    }),
    false,
  );
  assert.equal(hasDailyDiaryEntry({ momentsCount: 1, dailyRecord: null }), true);
  assert.equal(
    hasDailyDiaryEntry({
      momentsCount: 0,
      dailyRecord: { mlAgua: 1500, dormiAs: null, acordeiAs: null },
    }),
    true,
  );
  assert.equal(
    hasDailyDiaryEntry({
      momentsCount: 0,
      dailyRecord: { mlAgua: null, dormiAs: '23:00', acordeiAs: '07:00' },
    }),
    true,
  );
});

test('skips today in schedule plan when already registered or past reminder time', () => {
  const settings = {
    enabled: true,
    hour: 20,
    minute: 0,
    frequency: 'daily',
    weekdays: [1, 2, 3, 4, 5],
  };

  const before20h = new Date(2026, 11, 3, 14, 0, 0);
  const planUnregistered = buildAdherenceSchedulePlan({
    userId: 'user-1',
    settings,
    now: before20h,
    registeredToday: false,
    hasCrisisToday: false,
    horizonDays: 3,
  });
  assert.deepEqual(
    planUnregistered.map((item) => item.dateKey),
    ['2026-12-03', '2026-12-04', '2026-12-05'],
  );

  const planRegistered = buildAdherenceSchedulePlan({
    userId: 'user-1',
    settings,
    now: before20h,
    registeredToday: true,
    hasCrisisToday: false,
    horizonDays: 3,
  });
  assert.deepEqual(
    planRegistered.map((item) => item.dateKey),
    ['2026-12-04', '2026-12-05'],
  );

  const after20h = new Date(2026, 11, 3, 21, 0, 0);
  const planAfter = buildAdherenceSchedulePlan({
    userId: 'user-1',
    settings,
    now: after20h,
    registeredToday: false,
    hasCrisisToday: false,
    horizonDays: 3,
  });
  assert.deepEqual(
    planAfter.map((item) => item.dateKey),
    ['2026-12-04', '2026-12-05'],
  );
});

test('filters schedule plan by selected weekdays when frequency is specific-days', () => {
  // 2026-12-03 is Thursday (weekday 4)
  const thursdayMorning = new Date(2026, 11, 3, 9, 0, 0);
  const settings = {
    enabled: true,
    hour: 20,
    minute: 0,
    frequency: 'specific-days',
    weekdays: [1, 4], // Monday and Thursday
  };

  const plan = buildAdherenceSchedulePlan({
    userId: 'user-1',
    settings,
    now: thursdayMorning,
    registeredToday: false,
    hasCrisisToday: false,
    horizonDays: 7,
  });

  assert.deepEqual(
    plan.map((item) => item.dateKey),
    ['2026-12-03', '2026-12-07'],
  );
});

test('reconciler reschedules on settings change, cancels only today on diary entry, and never touches other categories', async () => {
  const scheduled = new Map([
    [
      'weather-alert:heat-wave',
      {
        identifier: 'weather-alert:heat-wave',
        data: { category: 'weather' },
        triggerDate: new Date(2026, 11, 3, 18, 0, 0),
      },
    ],
  ]);

  let currentSettings = {
    enabled: true,
    hour: 20,
    minute: 0,
    frequency: 'daily',
    weekdays: [1, 2, 3, 4, 5],
  };
  let registeredToday = false;

  const now = new Date(2026, 11, 3, 10, 0, 0);
  const todayKey = formatLocalDateKey(now);

  const reconciler = createAdherenceReconciler({
    isSupported: () => true,
    hasPermission: async () => true,
    ensureChannel: async () => undefined,
    loadSettings: async () => currentSettings,
    hasRegisteredToday: async () => registeredToday,
    hasCrisisToday: async () => false,
    listScheduled: async () =>
      Array.from(scheduled.values()).map((entry) => ({
        identifier: entry.identifier,
        data: entry.data,
      })),
    cancelScheduled: async (id) => {
      scheduled.delete(id);
    },
    scheduleNotification: async (item) => {
      scheduled.set(item.identifier, {
        identifier: item.identifier,
        data: item.data,
        triggerDate: item.triggerDate,
      });
    },
    now: () => now,
  });

  await reconciler.reconcile({ userId: 'user-1' });
  assert.equal(scheduled.has('weather-alert:heat-wave'), true);
  assert.equal(scheduled.has(adherenceNotificationId('user-1', todayKey)), true);
  assert.equal(scheduled.has(adherenceNotificationId('user-1', '2026-12-04')), true);

  // User saves diary today -> cancels only today's adherence reminder
  registeredToday = true;
  await reconciler.cancelForDate(todayKey);
  assert.equal(scheduled.has('weather-alert:heat-wave'), true);
  assert.equal(scheduled.has(adherenceNotificationId('user-1', todayKey)), false);
  assert.equal(scheduled.has(adherenceNotificationId('user-1', '2026-12-04')), true);

  // User changes time to 21:15 -> reschedules future days at 21:15 (still skipping today since registered)
  currentSettings = { ...currentSettings, hour: 21, minute: 15 };
  await reconciler.reconcile({ userId: 'user-1' });
  const tomorrow = scheduled.get(adherenceNotificationId('user-1', '2026-12-04'));
  assert.equal(tomorrow?.triggerDate.getHours(), 21);
  assert.equal(tomorrow?.triggerDate.getMinutes(), 15);
  assert.equal(scheduled.has(adherenceNotificationId('user-1', todayKey)), false);

  // User disables reminders -> cancels all adherence reminders, weather alert stays
  currentSettings = { ...currentSettings, enabled: false };
  await reconciler.reconcile({ userId: 'user-1' });
  assert.equal(scheduled.size, 1);
  assert.equal(scheduled.has('weather-alert:heat-wave'), true);
});

test('formats schedule summaries and identifies adherence notifications accurately', () => {
  assert.equal(summarizeAdherenceSchedule(ADHERENCE_REMINDER_DEFAULTS), 'Desativado');
  assert.equal(
    summarizeAdherenceSchedule({ ...ADHERENCE_REMINDER_DEFAULTS, enabled: true }),
    'Todos os dias às 20:00',
  );
  assert.equal(
    summarizeAdherenceSchedule({
      enabled: true,
      hour: 9,
      minute: 5,
      frequency: 'specific-days',
      weekdays: [1, 3, 5],
    }),
    'Seg, Qua, Sex às 09:05',
  );
  assert.equal(isAdherenceNotification('adherence-reminder:u1:2026-12-03', null), true);
  assert.equal(isAdherenceNotification('other-id', { category: 'adherence' }), true);
  assert.equal(isAdherenceNotification('weather-alert:1', { category: 'weather' }), false);
});

test('clearAll on sign-out also dismisses adherence notifications already shown, and leaves other categories', async () => {
  const scheduled = new Map([
    ['adherence-reminder:user-1:2026-12-04', { identifier: 'adherence-reminder:user-1:2026-12-04', data: { category: 'adherence' } }],
  ]);
  const presented = new Map([
    ['adherence-reminder:user-1:2026-12-03', { identifier: 'adherence-reminder:user-1:2026-12-03', data: { category: 'adherence' } }],
    ['weather-alert:heat-wave', { identifier: 'weather-alert:heat-wave', data: { category: 'weather' } }],
  ]);

  const reconciler = createAdherenceReconciler({
    isSupported: () => true,
    hasPermission: async () => true,
    ensureChannel: async () => undefined,
    loadSettings: async () => ADHERENCE_REMINDER_DEFAULTS,
    hasRegisteredToday: async () => false,
    hasCrisisToday: async () => false,
    listScheduled: async () => Array.from(scheduled.values()),
    cancelScheduled: async (id) => {
      scheduled.delete(id);
    },
    scheduleNotification: async () => undefined,
    listPresented: async () => Array.from(presented.values()),
    dismissPresented: async (id) => {
      presented.delete(id);
    },
  });

  await reconciler.clearAll();
  assert.equal(scheduled.size, 0);
  assert.deepEqual(Array.from(presented.keys()), ['weather-alert:heat-wave']);
});
