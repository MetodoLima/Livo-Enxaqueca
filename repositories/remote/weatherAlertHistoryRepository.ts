import { supabase } from '@/lib/supabase';
import type {
  HistoricoAlertaClima,
  WeatherAlertHistoryRepository,
} from '@/repositories/types';
import { userRepository } from './userRepository';

type HistoricoAlertaClimaRow = {
  id: string;
  tipo_alerta: string;
  sensacao_termica: number;
  enviado_em: string;
};

function toHistoricoAlertaClima(row: HistoricoAlertaClimaRow): HistoricoAlertaClima {
  return {
    id: row.id,
    tipoAlerta: row.tipo_alerta,
    sensacaoTermica: Number(row.sensacao_termica),
    enviadoEm: new Date(row.enviado_em).toISOString(),
  };
}

export const weatherAlertHistoryRepository: WeatherAlertHistoryRepository = {
  async listRecent(limit = 20): Promise<HistoricoAlertaClima[]> {
    const usuarioId = await userRepository.currentUsuarioId();
    if (usuarioId === null) return [];

    const { data, error } = await supabase
      .from('historico_alertas_clima')
      .select('id, tipo_alerta, sensacao_termica, enviado_em')
      .eq('user_id', usuarioId)
      .order('enviado_em', { ascending: false })
      .limit(limit);

    if (error) throw error;
    return ((data ?? []) as HistoricoAlertaClimaRow[]).map(toHistoricoAlertaClima);
  },
};
