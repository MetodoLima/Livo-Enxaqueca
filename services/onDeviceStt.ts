import { Directory, File, Paths } from 'expo-file-system';
import { createDownloadResumable } from 'expo-file-system/legacy';
import { initWhisper, type WhisperContext } from 'whisper.rn/index';
import { INTENSITY_CONFIG, LOCATIONS, MEDICATIONS, SYMPTOMS } from '@/types/crisis';

// Modelo multilingual "small" do whisper.cpp (~466 MiB), publicado por ggerganov.
// Escolhido para melhorar o reconhecimento em pt-BR em relação ao modelo base.
const MODEL_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin';
const MODEL_FILENAME = 'ggml-small.bin';

const modelsDir = new Directory(Paths.document, 'models');
const modelFile = new File(modelsDir, MODEL_FILENAME);

let context: WhisperContext | null = null;

// O contexto do reconhecimento acompanha as opções exibidas no formulário. Os
// rótulos são usados como vocabulário, não como uma resposta a ser forçada.
const FORM_VOCABULARY = [
  ...LOCATIONS.map(({ label }) => label),
  ...SYMPTOMS.map(({ label }) => label),
  ...MEDICATIONS.filter(({ id }) => id !== 'nenhum').map(({ label }) => label),
  ...INTENSITY_CONFIG.map(({ label }) => label),
].join(', ');

const TRANSCRIPTION_PROMPT =
  `Relato em português do Brasil sobre uma crise de enxaqueca. Vocabulário do formulário: ${FORM_VOCABULARY}.`;

export function isModelDownloaded(): boolean {
  return modelFile.exists;
}

export async function downloadModel(onProgress?: (fraction: number) => void): Promise<void> {
  if (!modelsDir.exists) {
    modelsDir.create({ intermediates: true });
  }

  const resumable = createDownloadResumable(MODEL_URL, modelFile.uri, {}, ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
    if (totalBytesExpectedToWrite > 0) {
      onProgress?.(totalBytesWritten / totalBytesExpectedToWrite);
    }
  });
  await resumable.downloadAsync();
}

export async function loadModel(): Promise<void> {
  if (context) return;
  if (!isModelDownloaded()) {
    throw new Error('Modelo não baixado. Chame downloadModel() primeiro.');
  }

  context = await initWhisper({ filePath: modelFile.uri });
}

export async function unloadModel(): Promise<void> {
  await context?.release();
  context = null;
}

// whisper.rn (whisper.cpp) só decodifica WAV PCM 16-bit mono 16kHz — não lê m4a/AAC
// diretamente. Por isso o fluxo on-device grava com services/onDeviceRecorder.ts
// (captura PCM cru e monta o WAV), em vez de reaproveitar o gravador m4a usado pelo
// fluxo de backend em services/api.ts.
export async function transcribe(wavUri: string, language = 'pt'): Promise<string> {
  if (!context) {
    throw new Error('Modelo on-device não carregado. Chame loadModel() primeiro.');
  }

  const { promise } = context.transcribe(wavUri, {
    language,
    translate: false,
    temperature: 0,
    beamSize: 5,
    prompt: TRANSCRIPTION_PROMPT,
  });
  const { result } = await promise;
  return result.trim();
}
