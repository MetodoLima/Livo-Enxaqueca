import {
  CANAL_ALERTAS_CLIMA_ID,
  EXPO_PUSH_RECEIPTS_URL,
  EXPO_PUSH_SEND_URL,
  TAMANHO_LOTE_EXPO_PUSH,
  TIMEOUT_EXPO_PUSH_MS,
  TIPO_ALERTA_CALOR,
} from './config.ts';
import type {
  DispositivoPushAtivo,
  MensagemExpoPush,
  ReceiptExpoPush,
  TicketExpoPush,
} from './types.ts';

export interface ItemEnvioPush {
  dispositivo: DispositivoPushAtivo;
  mensagem: MensagemExpoPush;
}

export interface ResultadoLoteEnvio {
  aceitos: { ticketId: string; deviceId: string }[];
  tokensInvalidos: string[];
  falhas: { deviceId: string; erro: string }[];
}

export function montarMensagemCalor(sensacaoTermica: number): Omit<MensagemExpoPush, 'to'> {
  const graus = Math.round(sensacaoTermica);
  return {
    title: 'Atenção ao calor intenso!',
    body: `A sensação térmica na sua região está em ${graus} °C. Mantenha-se hidratado e procure ambientes mais frescos, especialmente nos horários de maior calor.`,
    sound: 'default',
    channelId: CANAL_ALERTAS_CLIMA_ID,
    data: { tipo: TIPO_ALERTA_CALOR },
  };
}

export function dividirEmLotes<T>(itens: T[], tamanho = TAMANHO_LOTE_EXPO_PUSH): T[][] {
  const lotes: T[][] = [];
  const passo = Math.max(1, tamanho);
  for (let i = 0; i < itens.length; i += passo) {
    lotes.push(itens.slice(i, i + passo));
  }
  return lotes;
}

export async function enviarNotificacoesExpo(
  itens: ItemEnvioPush[],
  fetchImpl: typeof fetch = fetch,
  timeoutMs = TIMEOUT_EXPO_PUSH_MS,
): Promise<ResultadoLoteEnvio> {
  const aceitos: { ticketId: string; deviceId: string }[] = [];
  const tokensInvalidos: string[] = [];
  const falhas: { deviceId: string; erro: string }[] = [];

  for (const lote of dividirEmLotes(itens, TAMANHO_LOTE_EXPO_PUSH)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resposta = await fetchImpl(EXPO_PUSH_SEND_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(lote.map((item) => item.mensagem)),
        signal: controller.signal,
      });

      if (!resposta.ok) {
        for (const item of lote) {
          falhas.push({
            deviceId: item.dispositivo.id,
            erro: `HTTP ${resposta.status} na Expo Push API`,
          });
        }
        continue;
      }

      const json = (await resposta.json()) as { data?: unknown };
      const tickets = Array.isArray(json?.data) ? (json.data as TicketExpoPush[]) : null;
      if (!tickets || tickets.length !== lote.length) {
        for (const item of lote) {
          falhas.push({
            deviceId: item.dispositivo.id,
            erro: 'Resposta invalida da Expo Push API',
          });
        }
        continue;
      }

      for (let i = 0; i < lote.length; i++) {
        const item = lote[i];
        const ticket = tickets[i];

        if (ticket?.status === 'ok' && typeof ticket.id === 'string' && ticket.id) {
          aceitos.push({ ticketId: ticket.id, deviceId: item.dispositivo.id });
        } else {
          const codigoErro = ticket?.status === 'error' ? ticket.details?.error : undefined;
          if (codigoErro === 'DeviceNotRegistered') {
            tokensInvalidos.push(item.dispositivo.id);
          }
          falhas.push({
            deviceId: item.dispositivo.id,
            erro: codigoErro ?? ticket?.message ?? 'Ticket rejeitado pela Expo',
          });
        }
      }
    } catch (erro) {
      const mensagem =
        erro instanceof Error && erro.name === 'AbortError'
          ? 'Tempo limite excedido na Expo Push API'
          : 'Falha de rede na Expo Push API';
      for (const item of lote) {
        falhas.push({ deviceId: item.dispositivo.id, erro: mensagem });
      }
    } finally {
      clearTimeout(timer);
    }
  }

  return { aceitos, tokensInvalidos, falhas };
}

export async function consultarReceiptsExpo(
  ticketIds: string[],
  fetchImpl: typeof fetch = fetch,
  timeoutMs = TIMEOUT_EXPO_PUSH_MS,
): Promise<Record<string, ReceiptExpoPush>> {
  const resultado: Record<string, ReceiptExpoPush> = {};
  if (ticketIds.length === 0) return resultado;

  for (const lote of dividirEmLotes(ticketIds, TAMANHO_LOTE_EXPO_PUSH)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resposta = await fetchImpl(EXPO_PUSH_RECEIPTS_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ids: lote }),
        signal: controller.signal,
      });

      if (!resposta.ok) continue;

      const json = (await resposta.json()) as { data?: Record<string, ReceiptExpoPush> };
      if (json?.data && typeof json.data === 'object') {
        Object.assign(resultado, json.data);
      }
    } catch {
    } finally {
      clearTimeout(timer);
    }
  }

  return resultado;
}
