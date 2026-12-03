import { NativeModules } from 'react-native';

// Cada execução da IA local grava seus artefatos em Download/Livo/<pasta da execução>/.
// O módulo nativo fica em android/app/src/main/java/com/anonymous/livonative/DiagnosticFileModule.kt.
const { DiagnosticFile, RuntimeMetrics } = NativeModules;

// Datas no horário local do aparelho, com o deslocamento do fuso. toISOString() e
// JSON.stringify dariam o horário em UTC (18:59Z para 15:59 em Fortaleza).
const pad = (n: number, width = 2) => String(n).padStart(width, '0');

function localParts(date: Date) {
  const offset = -date.getTimezoneOffset();
  const abs = Math.abs(offset);
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    hh: pad(date.getHours()),
    mm: pad(date.getMinutes()),
    ss: pad(date.getSeconds()),
    ms: pad(date.getMilliseconds(), 3),
    sign: offset >= 0 ? '+' : '-',
    offH: pad(Math.floor(abs / 60)),
    offM: pad(abs % 60),
  };
}

// ISO 8601 local, ex.: 2026-12-03T12:53:32.110-03:00.
export function toLocalIsoString(date: Date): string {
  const p = localParts(date);
  return `${p.date}T${p.hh}:${p.mm}:${p.ss}.${p.ms}${p.sign}${p.offH}:${p.offM}`;
}

// Versão segura para nome de pasta, ex.: 2026-12-03T15-59-01-438-0300.
function localTimestampForPath(date = new Date()): string {
  const p = localParts(date);
  return `${p.date}T${p.hh}-${p.mm}-${p.ss}-${p.ms}${p.sign}${p.offH}${p.offM}`;
}

export function createRunFolder(modelName: string): string {
  return `run_${modelName}_${localTimestampForPath()}`;
}

// O diagnóstico não pode derrubar o complemento: uma falha ao gravar (Android < 10,
// módulo nativo ausente, armazenamento cheio) só é registrada no log.
export async function saveRunText(runFolder: string, fileName: string, content: string): Promise<void> {
  try {
    await DiagnosticFile.saveTextFile(runFolder, fileName, content);
  } catch (e) {
    console.warn(`Falha ao salvar ${runFolder}/${fileName}`, e);
  }
}

export async function saveRunJson(runFolder: string, fileName: string, value: unknown): Promise<void> {
  // O replacer recebe a data já convertida por Date.toJSON (UTC); o valor original
  // está em this[key], e é dele que sai o horário local.
  const json = JSON.stringify(
    value,
    function (this: Record<string, unknown>, key: string, converted: unknown) {
      const original = this[key];
      return original instanceof Date ? toLocalIsoString(original) : converted;
    },
    2,
  );
  await saveRunText(runFolder, fileName, json);
}

// Medição de RAM, memória gráfica e temperatura enquanto o LLM está carregado
// (android/.../RuntimeMetricsModule.kt). Assim como a gravação, uma falha aqui só é
// registrada no log e não interrompe o complemento.
export async function startRuntimeMetrics(phase: string): Promise<void> {
  try {
    await RuntimeMetrics.start(phase);
  } catch (e) {
    console.warn('Falha ao iniciar a medição de recursos', e);
  }
}

export async function markRuntimeMetrics(phase: string): Promise<void> {
  try {
    await RuntimeMetrics.mark(phase);
  } catch (e) {
    console.warn('Falha ao marcar fase da medição de recursos', e);
  }
}

export async function stopRuntimeMetrics(): Promise<unknown | null> {
  try {
    return (await RuntimeMetrics.stop()) ?? null;
  } catch (e) {
    console.warn('Falha ao encerrar a medição de recursos', e);
    return null;
  }
}
