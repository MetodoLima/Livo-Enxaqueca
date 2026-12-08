import AsyncStorage from '@react-native-async-storage/async-storage';
import { CHAVE_DO_RASCUNHO_DE_CRISE, chaveDaCriseEmAndamento } from '@/contexts/CrisisContext';
import { apagarBancoLocal, liberarBancoLocal } from '@/db';
import { esquecerDonoConfirmado } from '@/db/owner';
import { clearLastUnlockedAt, clearPinAttempts, removeAppLockConfig } from '@/features/app-lock/appLockStore';
import { clearAllAdherenceReminders } from '@/features/reminders/adherenceScheduler';
import { removeAdherenceSettings } from '@/features/reminders/adherenceStorage';
import { removeLastValidatedAt } from '@/lib/offlineTolerance';
import { sessionRepository } from '@/repositories';
import { aguardarSincronizacao } from '@/sync';

export async function existeRascunhoDeCrise(): Promise<boolean> {
  return (await AsyncStorage.getItem(CHAVE_DO_RASCUNHO_DE_CRISE)) !== null;
}

export interface ResultadoDoApagar {
  saiuDaConta: boolean;
}

export async function apagarDadosDoAparelho(userId: string): Promise<ResultadoDoApagar> {
  const chavesDaCrise = [chaveDaCriseEmAndamento(userId), CHAVE_DO_RASCUNHO_DE_CRISE];

  await aguardarSincronizacao();
  try {
    await apagarBancoLocal();
    esquecerDonoConfirmado();
    await Promise.all([
      AsyncStorage.multiRemove(chavesDaCrise),
      removeLastValidatedAt(userId),
      removeAppLockConfig(userId),
      clearPinAttempts(userId),
      clearLastUnlockedAt(userId),
      removeAdherenceSettings(userId),
      clearAllAdherenceReminders().catch(() => undefined),
    ]);

    const { codigo } = await sessionRepository.sairNesteAparelho();
    await AsyncStorage.multiRemove(chavesDaCrise);
    return { saiuDaConta: codigo === null };
  } finally {
    liberarBancoLocal();
  }
}
