import type { SQLiteDatabase } from 'expo-sqlite';
import { getDb } from './index';

export type SyncKey = 'owner' | 'lastPulledAt' | 'setupBaseline';

export async function getSyncValue(key: SyncKey, db?: SQLiteDatabase): Promise<string | null> {
  const banco = db ?? (await getDb());
  const linha = await banco.getFirstAsync<{ value: string | null }>(
    'select value from sync_state where key = ?',
    [key],
  );
  return linha?.value ?? null;
}

export async function setSyncValue(
  key: SyncKey,
  value: string,
  db?: SQLiteDatabase,
): Promise<void> {
  const banco = db ?? (await getDb());
  await banco.runAsync(
    'insert into sync_state (key, value) values (?, ?) on conflict (key) do update set value = excluded.value',
    [key, value],
  );
}
