export const OPEN_METEO_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

export const VALIDADE_MAXIMA_LOCALIZACAO_HORAS = 24;
export const VALIDADE_MAXIMA_LOCALIZACAO_MS = VALIDADE_MAXIMA_LOCALIZACAO_HORAS * 60 * 60 * 1000;

export const CASAS_AGRUPAMENTO_GEOGRAFICO = 1;

export const TIMEOUT_OPEN_METEO_MS = 8000;
export const CONCORRENCIA_OPEN_METEO = 5;

export const LIMIAR_SENSACAO_TERMICA_C = 35;
export const JANELA_LIMITE_ALERTA_HORAS = 24;
export const TIPO_ALERTA_CALOR = 'calor_intenso';

export const EXPO_PUSH_SEND_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_PUSH_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
export const TAMANHO_LOTE_EXPO_PUSH = 100;
export const TIMEOUT_EXPO_PUSH_MS = 10000;
export const CANAL_ALERTAS_CLIMA_ID = 'alertas-clima';
