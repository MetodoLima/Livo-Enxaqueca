import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  JANELA_LIMITE_ALERTA_HORAS,
  TIPO_ALERTA_CALOR,
  VALIDADE_MAXIMA_LOCALIZACAO_MS,
} from './config.ts';
import { validarLocalizacaoArmazenada } from './grouping.ts';
import type {
  AlertaAceitoPendenteReceipt,
  DispositivoPushAtivo,
  ResultadoElegiveis,
  StatusHistoricoAlerta,
  TicketRegistrado,
  UsuarioLocalizacaoElegivel,
} from './types.ts';

type PreferenciaAtivaRow = {
  user_id: number;
};

type LocalizacaoRow = {
  user_id: number;
  latitude: number;
  longitude: number;
  updated_at: string;
};

type DispositivoPushRow = {
  id: string;
  user_id: number;
  expo_push_token: string;
};

type HistoricoAceitoRow = {
  id: string;
  tickets: TicketRegistrado[];
};

export function criarClienteServiceRole(supabaseUrl: string, serviceRoleKey: string) {
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function buscarUsuariosElegiveis(
  supabase: ReturnType<typeof criarClienteServiceRole>,
  agoraMs = Date.now(),
  validadeMs = VALIDADE_MAXIMA_LOCALIZACAO_MS,
): Promise<ResultadoElegiveis> {
  const { data: preferencias, error: erroPrefs } = await supabase
    .from('preferencias_notificacao')
    .select('user_id')
    .eq('clima_ativo', true);

  if (erroPrefs) {
    throw new Error(`Erro ao consultar preferencias_notificacao: ${erroPrefs.message}`);
  }

  const userIds = ((preferencias ?? []) as PreferenciaAtivaRow[]).map((p) => p.user_id);
  if (userIds.length === 0) {
    return {
      elegiveis: [],
      descartadosSemLocalizacao: 0,
      descartadosLocalizacaoExpirada: 0,
    };
  }

  const { data: localizacoes, error: erroLoc } = await supabase
    .from('localizacao_usuario')
    .select('user_id, latitude, longitude, updated_at')
    .in('user_id', userIds);

  if (erroLoc) {
    throw new Error(`Erro ao consultar localizacao_usuario: ${erroLoc.message}`);
  }

  const mapaLocalizacoes = new Map<number, LocalizacaoRow>();
  for (const loc of (localizacoes ?? []) as LocalizacaoRow[]) {
    mapaLocalizacoes.set(loc.user_id, loc);
  }

  const elegiveis: UsuarioLocalizacaoElegivel[] = [];
  let descartadosSemLocalizacao = 0;
  let descartadosLocalizacaoExpirada = 0;

  for (const userId of userIds) {
    const registro = mapaLocalizacoes.get(userId);
    const validacao = validarLocalizacaoArmazenada(registro, agoraMs, validadeMs);

    if (validacao.valida) {
      elegiveis.push({
        userId,
        latitude: validacao.latitude,
        longitude: validacao.longitude,
        updatedAt: validacao.updatedAt,
      });
    } else if (validacao.motivo === 'expirada') {
      descartadosLocalizacaoExpirada += 1;
    } else {
      descartadosSemLocalizacao += 1;
    }
  }

  return {
    elegiveis,
    descartadosSemLocalizacao,
    descartadosLocalizacaoExpirada,
  };
}

export async function buscarDispositivosAtivosPorUsuario(
  supabase: ReturnType<typeof criarClienteServiceRole>,
  userIds: number[],
): Promise<Map<number, DispositivoPushAtivo[]>> {
  const mapa = new Map<number, DispositivoPushAtivo[]>();
  if (userIds.length === 0) return mapa;

  const { data, error } = await supabase
    .from('dispositivos_push')
    .select('id, user_id, expo_push_token')
    .in('user_id', userIds)
    .eq('ativo', true);

  if (error) {
    throw new Error(`Erro ao consultar dispositivos_push: ${error.message}`);
  }

  for (const row of (data ?? []) as DispositivoPushRow[]) {
    const lista = mapa.get(row.user_id) ?? [];
    lista.push({
      id: row.id,
      userId: row.user_id,
      expoPushToken: row.expo_push_token,
    });
    mapa.set(row.user_id, lista);
  }

  return mapa;
}

export async function desativarDispositivos(
  supabase: ReturnType<typeof criarClienteServiceRole>,
  deviceIds: string[],
): Promise<void> {
  if (deviceIds.length === 0) return;

  const { error } = await supabase
    .from('dispositivos_push')
    .update({ ativo: false, updated_at: new Date().toISOString() })
    .in('id', deviceIds);

  if (error) {
    throw new Error(`Erro ao desativar dispositivos_push: ${error.message}`);
  }
}

export async function reservarAlertaClima(
  supabase: ReturnType<typeof criarClienteServiceRole>,
  userId: number,
  sensacaoTermica: number,
  tipoAlerta = TIPO_ALERTA_CALOR,
  janelaHoras = JANELA_LIMITE_ALERTA_HORAS,
): Promise<string | null> {
  const { data, error } = await supabase.rpc('reservar_alerta_clima', {
    p_user_id: userId,
    p_tipo_alerta: tipoAlerta,
    p_sensacao_termica: sensacaoTermica,
    p_janela_horas: janelaHoras,
  });

  if (error) {
    throw new Error(`Erro ao reservar alerta climatico: ${error.message}`);
  }

  return typeof data === 'string' && data.length > 0 ? data : null;
}

export async function atualizarStatusAlertaClima(
  supabase: ReturnType<typeof criarClienteServiceRole>,
  alertaId: string,
  atualizacao: {
    status: StatusHistoricoAlerta;
    tickets?: TicketRegistrado[];
    erro?: string | null;
  },
): Promise<void> {
  const payload: Record<string, unknown> = {
    status: atualizacao.status,
    atualizado_em: new Date().toISOString(),
  };

  if (atualizacao.tickets !== undefined) payload.tickets = atualizacao.tickets;
  if (atualizacao.erro !== undefined) payload.erro = atualizacao.erro;

  const { error } = await supabase
    .from('historico_alertas_clima')
    .update(payload)
    .eq('id', alertaId);

  if (error) {
    throw new Error(`Erro ao atualizar historico_alertas_clima: ${error.message}`);
  }
}

export async function buscarAlertasAceitosPendentesReceipt(
  supabase: ReturnType<typeof criarClienteServiceRole>,
): Promise<AlertaAceitoPendenteReceipt[]> {
  const limite24h = new Date(Date.now() - JANELA_LIMITE_ALERTA_HORAS * 60 * 60 * 1000).toISOString();

  const { data, error } = await supabase
    .from('historico_alertas_clima')
    .select('id, tickets')
    .eq('status', 'aceito')
    .gte('enviado_em', limite24h);

  if (error) {
    throw new Error(`Erro ao buscar alertas pendentes de receipt: ${error.message}`);
  }

  return ((data ?? []) as HistoricoAceitoRow[]).filter(
    (row) => Array.isArray(row.tickets) && row.tickets.length > 0,
  );
}
