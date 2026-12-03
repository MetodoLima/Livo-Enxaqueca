import { NativeModules } from 'react-native';

// Cada execução da IA local grava seus artefatos em Download/Livo/<pasta da execução>/.
// O módulo nativo fica em android/app/src/main/java/com/anonymous/livonative/DiagnosticFileModule.kt.
const { DiagnosticFile } = NativeModules;

export function createRunFolder(modelName: string): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `run_${modelName}_${timestamp}`;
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
  await saveRunText(runFolder, fileName, JSON.stringify(value, null, 2));
}
