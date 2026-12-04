import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { audioAvailable, useAudioRecorder } from './useAudioRecorder';
import { useOnDeviceRecorder } from './useOnDeviceRecorder';
import { complementCrisis, type MigraineRecord, type MigraineStructured } from '@/services/api';
import {
  areModelsDownloaded,
  complementFromTextOnDevice,
  ensureModelsDownloaded,
  llmModelLabel,
  modelsTotalSizeLabel,
  onDeviceAvailable,
  transcribeAndComplement,
  type OnDeviceStage,
} from '@/services/onDeviceComplement';
import { saveRunJson } from '@/services/onDeviceDiagnostics';

const STAGE_LABELS: Record<OnDeviceStage, string> = {
  'downloading-stt': 'Baixando modelo de voz (Whisper Small, ~466MB)',
  'downloading-llm': 'Baixando modelo de linguagem',
  loading: 'Carregando modelos na memória...',
  transcribing: 'Transcrevendo áudio...',
  extracting: 'Extraindo dados estruturados...',
};

// Une o fluxo de nuvem (services/api.ts) e o fluxo on-device (services/onDeviceComplement.ts)
// atrás de uma única interface, para os componentes de complemento por IA (voz/texto)
// não duplicarem a lógica de branching. Ver components/crisis/StepAiComplement.tsx e
// app/(tabs)/crisis.tsx.
export function useCrisisAiComplement() {
  const [useLocalAi, setUseLocalAi] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [stageLabel, setStageLabel] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Pasta de diagnóstico da última execução local; null após uma execução em nuvem ou com falha.
  const lastRunFolder = useRef<string | null>(null);

  const cloudRecorder = useAudioRecorder();
  const localRecorder = useOnDeviceRecorder();
  const active = useLocalAi ? localRecorder : cloudRecorder;

  const toggleLocalAi = () => {
    if (useLocalAi) {
      setUseLocalAi(false);
      return;
    }
    if (!onDeviceAvailable) return;
    if (areModelsDownloaded()) {
      setUseLocalAi(true);
      return;
    }
    Alert.alert(
      'Baixar modelos locais?',
      `A IA local baixa dois modelos (${modelsTotalSizeLabel()}) na primeira vez que for usada. Isso pode demorar e consumir dados móveis.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Ativar', onPress: () => setUseLocalAi(true) },
      ],
    );
  };

  const onStage = (s: OnDeviceStage, progress?: number) => {
    const isDownload = s === 'downloading-stt' || s === 'downloading-llm';
    setDownloadProgress(isDownload ? progress ?? 0 : null);
    // O rótulo do download do LLM traz nome e tamanho do modelo configurado.
    const label = s === 'downloading-llm' ? `${STAGE_LABELS[s]} (${llmModelLabel()})` : STAGE_LABELS[s];
    setStageLabel(isDownload ? `${label}... ${Math.round((progress ?? 0) * 100)}%` : label);
  };

  const ensureLocalModelsReady = async (): Promise<void> => {
    if (!areModelsDownloaded()) {
      await ensureModelsDownloaded(onStage);
    }
  };

  const stopAndProcess = async (preFilled: MigraineStructured): Promise<MigraineRecord | null> => {
    setError(null);
    lastRunFolder.current = null;
    try {
      if (useLocalAi) {
        const wavUri = await localRecorder.stopRecording();
        if (!wavUri) throw new Error('URI de áudio inválido.');
        setIsProcessing(true);
        await ensureLocalModelsReady();
        const { record, runFolder } = await transcribeAndComplement(wavUri, preFilled, onStage);
        lastRunFolder.current = runFolder;
        return record;
      }
      const uri = await cloudRecorder.stopRecording();
      if (!uri) throw new Error('URI de áudio inválido.');
      setIsProcessing(true);
      return await complementCrisis(preFilled, uri, null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao processar áudio.');
      return null;
    } finally {
      setIsProcessing(false);
      setStageLabel(null);
      setDownloadProgress(null);
    }
  };

  // Interrompe a gravação em andamento sem processar — usado ao fechar o painel de voz.
  const cancelRecording = async (): Promise<void> => {
    await active.stopRecording();
  };

  const submitText = async (preFilled: MigraineStructured, text: string): Promise<MigraineRecord | null> => {
    setError(null);
    lastRunFolder.current = null;
    setIsProcessing(true);
    try {
      if (useLocalAi) {
        await ensureLocalModelsReady();
        const { record, runFolder } = await complementFromTextOnDevice(text, preFilled, onStage);
        lastRunFolder.current = runFolder;
        return record;
      }
      return await complementCrisis(preFilled, null, text);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao processar texto.');
      return null;
    } finally {
      setIsProcessing(false);
      setStageLabel(null);
      setDownloadProgress(null);
    }
  };

  // Grava o registro após mergeAiResultIntoCrisis na pasta da última execução local.
  // Sem execução local pendente (ex.: fluxo em nuvem), não faz nada.
  const saveMergedReport = async (merged: unknown): Promise<void> => {
    const runFolder = lastRunFolder.current;
    if (!runFolder) return;
    lastRunFolder.current = null;
    await saveRunJson(runFolder, 'relatorio_mesclado.json', merged);
  };

  return {
    useLocalAi,
    toggleLocalAi,
    onDeviceAvailable,
    audioAvailable: useLocalAi ? onDeviceAvailable : audioAvailable,
    isRecording: active.isRecording,
    recordSecs: active.recordSecs,
    micError: active.error,
    startRecording: active.startRecording,
    stopAndProcess,
    cancelRecording,
    submitText,
    saveMergedReport,
    isProcessing,
    stageLabel,
    downloadProgress,
    error,
  };
}
