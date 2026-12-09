import { LIMIAR_SENSACAO_TERMICA_C } from './config.ts';
import { processarConsultasClimaticas } from './handler.ts';
import {
  atualizarStatusAlertaClima,
  buscarAlertasAceitosPendentesReceipt,
  buscarDispositivosAtivosPorUsuario,
  buscarUsuariosElegiveis,
  criarClienteServiceRole,
  desativarDispositivos,
  reservarAlertaClima,
} from './repository.ts';

function autorizado(req: Request, serviceRoleKey: string, cronSecret?: string): boolean {
  const authHeader = req.headers.get('authorization') ?? '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (bearer && bearer === serviceRoleKey) return true;

  const secretHeader = req.headers.get('x-cron-secret')?.trim() ?? '';
  if (cronSecret && secretHeader && secretHeader === cronSecret) return true;

  return false;
}

function obterLimiarConfigurado(): number {
  const bruto = Deno.env.get('WEATHER_ALERT_THRESHOLD_C');
  if (!bruto) return LIMIAR_SENSACAO_TERMICA_C;
  const parsed = Number(bruto);
  return Number.isFinite(parsed) ? parsed : LIMIAR_SENSACAO_TERMICA_C;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Metodo nao permitido' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const cronSecret = Deno.env.get('CRON_SECRET');

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Configuracao do servidor incompleta' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!autorizado(req, serviceRoleKey, cronSecret)) {
    return new Response(JSON.stringify({ error: 'Nao autorizado' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabase = criarClienteServiceRole(supabaseUrl, serviceRoleKey);
    const resumo = await processarConsultasClimaticas({
      limiarSensacaoTermicaC: obterLimiarConfigurado(),
      buscarElegiveis: (agoraMs) => buscarUsuariosElegiveis(supabase, agoraMs),
      buscarDispositivosAtivos: (userIds) => buscarDispositivosAtivosPorUsuario(supabase, userIds),
      reservarAlerta: (userId, sensacao) => reservarAlertaClima(supabase, userId, sensacao),
      atualizarStatusAlerta: (alertaId, atualizacao) =>
        atualizarStatusAlertaClima(supabase, alertaId, atualizacao),
      desativarDispositivos: (deviceIds) => desativarDispositivos(supabase, deviceIds),
      buscarAlertasPendentesReceipt: () => buscarAlertasAceitosPendentesReceipt(supabase),
    });

    return new Response(JSON.stringify(resumo), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : 'Erro interno ao processar alertas';
    return new Response(JSON.stringify({ error: mensagem }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
