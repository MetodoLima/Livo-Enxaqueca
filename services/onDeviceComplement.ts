import type { MigraineRecord, MigraineStructured } from './api';
import { createRunFolder, saveRunJson, saveRunText } from './onDeviceDiagnostics';
import { lerConfiguracaoLlm, type ConfiguracaoLlm } from './onDeviceExperiment';
import { formatarTamanho } from './onDeviceModels';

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
const STT_MODEL_BYTES = 487_601_967;

export type OnDeviceStage =
  | 'downloading-stt'
  | 'downloading-llm'
  | 'loading'
  | 'transcribing'
  | 'extracting';

// Textos da interface que mudam com o modelo de linguagem configurado. Se o
// experimento.json for inválido, o erro aparece ao processar; aqui cai num texto genérico.
export function llmModelLabel(): string {
  try {
    const { modelo } = lerConfiguracaoLlm();
    return `${modelo.nome}, ${formatarTamanho(modelo.tamanhoBytes)}`;
  } catch {
    return 'modelo configurado';
  }
}

// Tamanho combinado aproximado dos dois modelos (Whisper Small + modelo de linguagem).
export function modelsTotalSizeLabel(): string {
  try {
    return formatarTamanho(STT_MODEL_BYTES + lerConfiguracaoLlm().modelo.tamanhoBytes);
  } catch {
    return 'mais de 1GB';
  }
}

// runFolder é a pasta em Download/Livo com os artefatos desta execução; a tela grava
// nela o registro após a mesclagem (ver saveMergedReport em hooks/useCrisisAiComplement.ts).
export interface OnDeviceResult {
  record: MigraineRecord;
  runFolder: string;
}

export function areModelsDownloaded(): boolean {
  if (!_stt || !_llm) return false;
  try {
    return _stt.isModelDownloaded() && _llm.isModelDownloaded();
  } catch {
    return false;
  }
}

export async function ensureModelsDownloaded(
  onStage?: (stage: OnDeviceStage, progress?: number) => void,
): Promise<void> {
  if (!_stt || !_llm) throw new Error('Módulos on-device indisponíveis neste build.');
  if (!_stt.isModelDownloaded()) {
    onStage?.('downloading-stt', 0);
    await _stt.downloadModel((fraction) => onStage?.('downloading-stt', fraction));
  }
  const config = lerConfiguracaoLlm();
  if (!_llm.isModelDownloaded(config)) {
    onStage?.('downloading-llm', 0);
    await _llm.downloadModel((fraction) => onStage?.('downloading-llm', fraction), config);
  }
}

export async function transcribeAndComplement(
  wavUri: string,
  preFilled: MigraineStructured,
  onStage?: (stage: OnDeviceStage) => void,
): Promise<OnDeviceResult> {
  if (!_stt || !_llm) throw new Error('Módulos on-device indisponíveis neste build.');

  const config = lerConfiguracaoLlm();
  const runFolder = createRunFolder(_llm.nomeDoModelo(config.modelo));
  // await saveRunJson(runFolder, 'relatorio_preenchido.json', preFilled);

  onStage?.('loading');
  await _stt.loadModel();

  let transcript: string;
  try {
    onStage?.('transcribing');
    transcript = await _stt.transcribe(wavUri);
  } finally {
    await _stt.unloadModel();
  }
  // await saveRunText(runFolder, 'whisper.txt', transcript);

  onStage?.('loading');
  await _llm.loadModel(config);

  try {
    onStage?.('extracting');
    const structured = await _llm.extractStructuredFromText(transcript, preFilled, runFolder, config);
    return { record: { timestamp: new Date().toISOString(), transcript, structured }, runFolder };
  } finally {
    await _llm.unloadModel();
  }
}

// config: a tela usa o experimento.json (lerConfiguracaoLlm); a bancada
// (services/onDeviceBench.ts) passa modelo e prompt de cada execução da fila.
// onRunFolder: recebe o nome da pasta da execução assim que ela é definida, para que a
// bancada saiba onde ficaram os arquivos de uma tentativa que falhou.
export async function complementFromTextOnDevice(
  text: string,
  preFilled: MigraineStructured,
  onStage?: (stage: OnDeviceStage) => void,
  config: ConfiguracaoLlm = lerConfiguracaoLlm(),
  onRunFolder?: (runFolder: string) => void,
): Promise<OnDeviceResult> {
  if (!_llm) throw new Error('Módulo on-device indisponível neste build.');

  const runFolder = createRunFolder(_llm.nomeDoModelo(config.modelo));
  onRunFolder?.(runFolder);
  if (config.salvarEntrada) {
    await saveRunJson(runFolder, 'relatorio_preenchido.json', preFilled);
    await saveRunText(runFolder, 'texto_digitado.txt', text);
  }

  // A carga fica dentro do try: se initLlama falhar, unloadModel ainda encerra a medição
  // e libera o que tiver sido alocado.
  try {
    onStage?.('loading');
    await _llm.loadModel(config);
    onStage?.('extracting');
    const structured = await _llm.extractStructuredFromText(text, preFilled, runFolder, config);
    return { record: { timestamp: new Date().toISOString(), transcript: text, structured }, runFolder };
  } finally {
    await _llm.unloadModel();
  }
}

// Usados pela bancada (services/onDeviceBench.ts): baixa só o modelo de linguagem (sem o
// Whisper), confere se há contexto carregado e o descarrega.
export function isLlmDownloaded(config: ConfiguracaoLlm): boolean {
  return !!_llm && _llm.isModelDownloaded(config);
}

export async function ensureLlmDownloaded(
  config: ConfiguracaoLlm,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  if (!_llm) throw new Error('Módulo on-device indisponível neste build.');
  if (!_llm.isModelDownloaded(config)) await _llm.downloadModel(onProgress, config);
}

export function isLlmLoaded(): boolean {
  return !!_llm && _llm.modeloCarregado();
}

export async function unloadLlm(): Promise<void> {
  await _llm?.unloadModel();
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
