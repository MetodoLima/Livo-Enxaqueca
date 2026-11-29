import type { MigraineRecord } from './api';

// Espelha o padrão defensivo de hooks/useAudioRecorder.ts: em web (`npm run web`) ou
// Expo Go, esses módulos nativos não existem, então isolamos os requires para não
// derrubar o bundle inteiro — o toggle de "IA local" some quando algo aqui falha.
// A gravação em si (services/onDeviceRecorder.ts) é responsabilidade de
// hooks/useOnDeviceRecorder.ts, não deste orquestrador.
let _stt: typeof import('./onDeviceStt') | null = null;
let _llm: typeof import('./onDeviceLlm') | null = null;

try {
  _stt = require('./onDeviceStt');
  _llm = require('./onDeviceLlm');
  require('./onDeviceRecorder');
} catch {}

export const onDeviceAvailable = !!(_stt && _llm);

// _stt pode estar disponível mesmo quando _llm falha ao carregar (ver bloco try/catch
// acima) — usado por fluxos que só precisam de voz-para-texto, sem extração estruturada.
export const sttAvailable = !!_stt;

export const STT_MODEL_SIZE_LABEL = '~466MB';

export type OnDeviceStage =
  | 'downloading-stt'
  | 'downloading-llm'
  | 'loading'
  | 'transcribing'
  | 'extracting';

// Tamanho combinado aproximado dos dois modelos (Whisper Small + Spark-X2.6 Q4_K_M).
export const MODELS_TOTAL_SIZE_LABEL = '~1,56GB';

export function areModelsDownloaded(): boolean {
  if (!_stt || !_llm) return false;
  return _stt.isModelDownloaded() && _llm.isModelDownloaded();
}

export async function ensureModelsDownloaded(
  onStage?: (stage: OnDeviceStage, progress?: number) => void,
): Promise<void> {
  if (!_stt || !_llm) throw new Error('Módulos on-device indisponíveis neste build.');
  if (!_stt.isModelDownloaded()) {
    onStage?.('downloading-stt', 0);
    await _stt.downloadModel((fraction) => onStage?.('downloading-stt', fraction));
  }
  if (!_llm.isModelDownloaded()) {
    onStage?.('downloading-llm', 0);
    await _llm.downloadModel((fraction) => onStage?.('downloading-llm', fraction));
  }
}

export async function transcribeAndComplement(
  wavUri: string,
  onStage?: (stage: OnDeviceStage) => void,
): Promise<MigraineRecord> {
  if (!_stt || !_llm) throw new Error('Módulos on-device indisponíveis neste build.');

  onStage?.('loading');
  await _stt.loadModel();

  let transcript: string;
  try {
    onStage?.('transcribing');
    transcript = await _stt.transcribe(wavUri);
  } finally {
    await _stt.unloadModel();
  }

  onStage?.('loading');
  await _llm.loadModel();

  try {
    onStage?.('extracting');
    const structured = await _llm.extractStructuredFromText(transcript, true);
    return { timestamp: new Date().toISOString(), transcript, structured };
  } finally {
    await _llm.unloadModel();
  }
}

export async function complementFromTextOnDevice(
  text: string,
  onStage?: (stage: OnDeviceStage) => void,
): Promise<MigraineRecord> {
  if (!_llm) throw new Error('Módulo on-device indisponível neste build.');

  onStage?.('loading');
  await _llm.loadModel();
  try {
    onStage?.('extracting');
    const structured = await _llm.extractStructuredFromText(text);
    return { timestamp: new Date().toISOString(), transcript: text, structured };
  } finally {
    await _llm.unloadModel();
  }
}

// Variantes STT-only, para fluxos de ditado que só preenchem um campo de texto
// (ver hooks/useVoiceToText.ts) e não precisam baixar o modelo de LLM.
export function isSttModelDownloaded(): boolean {
  return !!_stt && _stt.isModelDownloaded();
}

export async function ensureSttModelReady(onProgress?: (fraction: number) => void): Promise<void> {
  if (!_stt) throw new Error('Módulo de voz indisponível neste build.');
  if (!_stt.isModelDownloaded()) {
    await _stt.downloadModel(onProgress);
  }
  await _stt.loadModel();
}

export async function transcribeOnly(wavUri: string): Promise<string> {
  if (!_stt) throw new Error('Módulo de voz indisponível neste build.');
  return _stt.transcribe(wavUri);
}
