import { OPEN_METEO_FORECAST_URL, TIMEOUT_OPEN_METEO_MS } from './config.ts';
import type { ResultadoOpenMeteo } from './types.ts';

type OpenMeteoResponse = {
  current?: {
    apparent_temperature?: unknown;
  };
};

export function montarUrlOpenMeteo(latitude: number, longitude: number): string {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: 'apparent_temperature',
  });
  return `${OPEN_METEO_FORECAST_URL}?${params.toString()}`;
}

export async function consultarSensacaoTermicaAtual(
  latitude: number,
  longitude: number,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = TIMEOUT_OPEN_METEO_MS,
): Promise<ResultadoOpenMeteo> {
  const consultadoEm = new Date().toISOString();
  const url = montarUrlOpenMeteo(latitude, longitude);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resposta = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!resposta.ok) {
      return {
        ok: false,
        erro:
          resposta.status === 429
            ? 'Limite de requisicoes da Open-Meteo atingido'
            : `Erro HTTP ${resposta.status} na Open-Meteo`,
        statusHttp: resposta.status,
        consultadoEm,
      };
    }

    const dados = (await resposta.json()) as OpenMeteoResponse;
    const sensacao = dados?.current?.apparent_temperature;

    if (typeof sensacao !== 'number' || !Number.isFinite(sensacao)) {
      return {
        ok: false,
        erro: 'Resposta da Open-Meteo sem apparent_temperature valido',
        consultadoEm,
      };
    }

    return {
      ok: true,
      sensacaoTermica: sensacao,
      consultadoEm,
    };
  } catch (erro) {
    const mensagem =
      erro instanceof Error && erro.name === 'AbortError'
        ? 'Tempo limite excedido ao consultar Open-Meteo'
        : 'Falha de rede ao consultar Open-Meteo';

    return {
      ok: false,
      erro: mensagem,
      consultadoEm,
    };
  } finally {
    clearTimeout(timer);
  }
}
