import { supabase } from '@/lib/supabase';
import type {
  NotificationPreferencesRepository,
  PreferenciasNotificacao,
} from '@/repositories/types';
import { userRepository } from './userRepository';

type PreferenciasNotificacaoRow = {
  clima_ativo: boolean;
  updated_at: string;
};

function toPreferenciasNotificacao(row: PreferenciasNotificacaoRow): PreferenciasNotificacao {
  return {
    climaAtivo: row.clima_ativo,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

async function exigirUsuarioId(): Promise<number> {
  const usuarioId = await userRepository.currentUsuarioId();
  if (usuarioId === null) throw new Error('Perfil do usuario nao encontrado');
  return usuarioId;
}

export const notificationPreferencesRepository: NotificationPreferencesRepository = {
  async get(): Promise<PreferenciasNotificacao | null> {
    const usuarioId = await userRepository.currentUsuarioId();
    if (usuarioId === null) return null;

    const { data, error } = await supabase
      .from('preferencias_notificacao')
      .select('clima_ativo, updated_at')
      .eq('user_id', usuarioId)
      .maybeSingle<PreferenciasNotificacaoRow>();

    if (error) throw error;
    return data ? toPreferenciasNotificacao(data) : null;
  },

  async setClimaAtivo(climaAtivo: boolean): Promise<PreferenciasNotificacao> {
    const usuarioId = await exigirUsuarioId();
    const agora = new Date().toISOString();

    const { data, error } = await supabase
      .from('preferencias_notificacao')
      .upsert(
        {
          user_id: usuarioId,
          clima_ativo: climaAtivo,
          updated_at: agora,
        },
        { onConflict: 'user_id' },
      )
      .select('clima_ativo, updated_at')
      .single<PreferenciasNotificacaoRow>();

    if (error) throw error;
    return toPreferenciasNotificacao(data);
  },
};
