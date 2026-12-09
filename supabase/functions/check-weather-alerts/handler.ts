import {
  CASAS_AGRUPAMENTO_GEOGRAFICO,
  CONCORRENCIA_OPEN_METEO,
  LIMIAR_SENSACAO_TERMICA_C,
} from './config.ts';
import {
  consultarReceiptsExpo,
  enviarNotificacoesExpo,
  montarMensagemCalor,
  type ItemEnvioPush,
  type ResultadoLoteEnvio,
} from './expoPush.ts';
import { agruparUsuariosPorRegiao } from './grouping.ts';
import { consultarSensacaoTermicaAtual } from './openMeteo.ts';
import type {
  AlertaAceitoPendenteReceipt,
  DispositivoPushAtivo,
  GrupoGeografico,
  ReceiptExpoPush,
  ResultadoClimaticoUsuario,
  ResultadoElegiveis,
  ResultadoEnvioUsuario,
  ResultadoOpenMeteo,
  ResumoExecucaoClima,
  ResumoReceipts,
  StatusHistoricoAlerta,
  TicketRegistrado,
} from './types.ts';

export interface DependenciasClima {
  buscarElegiveis: (agoraMs: number) => Promise<ResultadoElegiveis>;
  buscarDispositivosAtivos: (userIds: number[]) => Promise<Map<number, DispositivoPushAtivo[]>>;
  reservarAlerta: (userId: number, sensacaoTermica: number) => Promise<string | null>;
  atualizarStatusAlerta: (
    alertaId: string,
    atualizacao: {
      status: StatusHistoricoAlerta;
      tickets?: TicketRegistrado[];
      erro?: string | null;
    },
  ) => Promise<void>;
  desativarDispositivos: (deviceIds: string[]) => Promise<void>;
  buscarAlertasPendentesReceipt: () => Promise<AlertaAceitoPendenteReceipt[]>;
  consultarClima?: (latitude: number, longitude: number) => Promise<ResultadoOpenMeteo>;
  enviarPush?: (itens: ItemEnvioPush[]) => Promise<ResultadoLoteEnvio>;
  consultarReceipts?: (ticketIds: string[]) => Promise<Record<string, ReceiptExpoPush>>;
  agoraMs?: number;
  casasAgrupamento?: number;
  concorrencia?: number;
  limiarSensacaoTermicaC?: number;
}

async function processarReceiptsPendentes(
  buscarPendentes: () => Promise<AlertaAceitoPendenteReceipt[]>,
  consultarReceipts: (ticketIds: string[]) => Promise<Record<string, ReceiptExpoPush>>,
  atualizarStatusAlerta: DependenciasClima['atualizarStatusAlerta'],
  desativarDispositivos: DependenciasClima['desativarDispositivos'],
): Promise<ResumoReceipts> {
  const resumo: ResumoReceipts = {
    alertasVerificados: 0,
    confirmadosEntregues: 0,
    marcadosFalhos: 0,
    tokensDesativados: 0,
  };

  let pendentes: AlertaAceitoPendenteReceipt[];
  try {
    pendentes = await buscarPendentes();
  } catch {
    return resumo;
  }

  if (pendentes.length === 0) return resumo;

  const ticketIds = pendentes.flatMap((a) => a.tickets.map((t) => t.ticketId));
  const receipts = await consultarReceipts(ticketIds);
  const dispositivosInvalidos = new Set<string>();

  for (const alerta of pendentes) {
    resumo.alertasVerificados += 1;
    let algumOk = false;
    let todosRespondidos = true;
    let ultimoErro: string | null = null;

    for (const ticket of alerta.tickets) {
      const receipt = receipts[ticket.ticketId];
      if (!receipt) {
        todosRespondidos = false;
        continue;
      }

      if (receipt.status === 'ok') {
        algumOk = true;
      } else {
        const codigo = receipt.details?.error;
        if (codigo === 'DeviceNotRegistered') {
          dispositivosInvalidos.add(ticket.deviceId);
        }
        ultimoErro = codigo ?? receipt.message ?? 'Falha na entrega via gateway';
      }
    }

    if (algumOk) {
      await atualizarStatusAlerta(alerta.id, { status: 'entregue', erro: null }).catch(() => undefined);
      resumo.confirmadosEntregues += 1;
    } else if (todosRespondidos) {
      await atualizarStatusAlerta(alerta.id, {
        status: 'falhou',
        erro: ultimoErro ?? 'Nenhum dispositivo confirmou entrega',
      }).catch(() => undefined);
      resumo.marcadosFalhos += 1;
    }
  }

  if (dispositivosInvalidos.size > 0) {
    const ids = Array.from(dispositivosInvalidos);
    await desativarDispositivos(ids).catch(() => undefined);
    resumo.tokensDesativados = ids.length;
  }

  return resumo;
}

export async function processarConsultasClimaticas({
  buscarElegiveis,
  buscarDispositivosAtivos,
  reservarAlerta,
  atualizarStatusAlerta,
  desativarDispositivos,
  buscarAlertasPendentesReceipt,
  consultarClima = (lat, lon) => consultarSensacaoTermicaAtual(lat, lon),
  enviarPush = (itens) => enviarNotificacoesExpo(itens),
  consultarReceipts = (ids) => consultarReceiptsExpo(ids),
  agoraMs = Date.now(),
  casasAgrupamento = CASAS_AGRUPAMENTO_GEOGRAFICO,
  concorrencia = CONCORRENCIA_OPEN_METEO,
  limiarSensacaoTermicaC = LIMIAR_SENSACAO_TERMICA_C,
}: DependenciasClima): Promise<ResumoExecucaoClima> {
  const executadoEm = new Date(agoraMs).toISOString();

  const resumoReceipts = await processarReceiptsPendentes(
    buscarAlertasPendentesReceipt,
    consultarReceipts,
    atualizarStatusAlerta,
    desativarDispositivos,
  );

  const {
    elegiveis,
    descartadosSemLocalizacao,
    descartadosLocalizacaoExpirada,
  } = await buscarElegiveis(agoraMs);

  const grupos = agruparUsuariosPorRegiao(elegiveis, casasAgrupamento);
  const resultados: ResultadoClimaticoUsuario[] = [];

  for (let i = 0; i < grupos.length; i += Math.max(1, concorrencia)) {
    const lote = grupos.slice(i, i + Math.max(1, concorrencia));
    const respostasLote = await Promise.all(
      lote.map(async (grupo): Promise<{ grupo: GrupoGeografico; clima: ResultadoOpenMeteo }> => {
        try {
          const clima = await consultarClima(grupo.latitude, grupo.longitude);
          return { grupo, clima };
        } catch {
          return {
            grupo,
            clima: {
              ok: false,
              erro: 'Falha inesperada na consulta meteorologica',
              consultadoEm: new Date().toISOString(),
            },
          };
        }
      }),
    );

    for (const { grupo, clima } of respostasLote) {
      for (const usuario of grupo.usuarios) {
        if (clima.ok) {
          resultados.push({
            userId: usuario.userId,
            grupoChave: grupo.chave,
            sensacaoTermica: clima.sensacaoTermica,
            consultadoEm: clima.consultadoEm,
            situacao: 'sucesso',
          });
        } else {
          resultados.push({
            userId: usuario.userId,
            grupoChave: grupo.chave,
            sensacaoTermica: null,
            consultadoEm: clima.consultadoEm,
            situacao: 'falha',
            erro: clima.erro,
          });
        }
      }
    }
  }

  const usuariosAcimaLimiar = resultados.filter(
    (r) =>
      r.situacao === 'sucesso' &&
      r.sensacaoTermica !== null &&
      r.sensacaoTermica >= limiarSensacaoTermicaC,
  );

  const dispositivosPorUsuario = await buscarDispositivosAtivos(
    usuariosAcimaLimiar.map((u) => u.userId),
  );

  const envios: ResultadoEnvioUsuario[] = [];
  let totalAlertasEnviados = 0;
  let totalTokensDesativadosEnvio = 0;

  for (const resultado of resultados) {
    if (resultado.situacao !== 'sucesso' || resultado.sensacaoTermica === null) {
      envios.push({
        userId: resultado.userId,
        acao: 'falha_clima',
        ticketsAceitos: 0,
        tokensDesativados: 0,
      });
      continue;
    }

    if (resultado.sensacaoTermica < limiarSensacaoTermicaC) {
      envios.push({
        userId: resultado.userId,
        acao: 'abaixo_limiar',
        ticketsAceitos: 0,
        tokensDesativados: 0,
      });
      continue;
    }

    const dispositivos = dispositivosPorUsuario.get(resultado.userId) ?? [];
    if (dispositivos.length === 0) {
      envios.push({
        userId: resultado.userId,
        acao: 'sem_token',
        ticketsAceitos: 0,
        tokensDesativados: 0,
      });
      continue;
    }

    let alertaId: string | null = null;
    try {
      alertaId = await reservarAlerta(resultado.userId, resultado.sensacaoTermica);
    } catch {
      envios.push({
        userId: resultado.userId,
        acao: 'falha_envio',
        ticketsAceitos: 0,
        tokensDesativados: 0,
      });
      continue;
    }

    if (!alertaId) {
      envios.push({
        userId: resultado.userId,
        acao: 'bloqueado_24h',
        ticketsAceitos: 0,
        tokensDesativados: 0,
      });
      continue;
    }

    const baseMensagem = montarMensagemCalor(resultado.sensacaoTermica);
    const itens: ItemEnvioPush[] = dispositivos.map((dispositivo) => ({
      dispositivo,
      mensagem: {
        ...baseMensagem,
        to: dispositivo.expoPushToken,
      },
    }));

    const resultadoLote = await enviarPush(itens);

    if (resultadoLote.tokensInvalidos.length > 0) {
      await desativarDispositivos(resultadoLote.tokensInvalidos).catch(() => undefined);
      totalTokensDesativadosEnvio += resultadoLote.tokensInvalidos.length;
    }

    if (resultadoLote.aceitos.length > 0) {
      await atualizarStatusAlerta(alertaId, {
        status: 'aceito',
        tickets: resultadoLote.aceitos,
        erro: null,
      }).catch(() => undefined);
      totalAlertasEnviados += 1;
      envios.push({
        userId: resultado.userId,
        acao: 'enviado',
        ticketsAceitos: resultadoLote.aceitos.length,
        tokensDesativados: resultadoLote.tokensInvalidos.length,
      });
    } else {
      const resumoErro = resultadoLote.falhas.map((f) => f.erro).join('; ') || 'Falha no envio';
      await atualizarStatusAlerta(alertaId, {
        status: 'falhou',
        erro: resumoErro,
      }).catch(() => undefined);
      envios.push({
        userId: resultado.userId,
        acao: 'falha_envio',
        ticketsAceitos: 0,
        tokensDesativados: resultadoLote.tokensInvalidos.length,
      });
    }
  }

  return {
    executadoEm,
    limiarSensacaoTermicaC,
    totalUsuariosElegiveis: elegiveis.length,
    totalDescartadosSemLocalizacao: descartadosSemLocalizacao,
    totalDescartadosLocalizacaoExpirada: descartadosLocalizacaoExpirada,
    totalGruposConsultados: grupos.length,
    totalAlertasEnviados,
    totalTokensDesativados: resumoReceipts.tokensDesativados + totalTokensDesativadosEnvio,
    receipts: resumoReceipts,
    resultados,
    envios,
  };
}
