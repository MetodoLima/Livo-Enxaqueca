import { Directory, File, Paths } from 'expo-file-system';
import { createDownloadResumable } from 'expo-file-system/legacy';
import { initLlama, type LlamaContext } from 'llama.rn';
import type { MigraineStructured } from './api';
import {
  markRuntimeMetrics,
  saveRunJson,
  saveRunText,
  startRuntimeMetrics,
  stopRuntimeMetrics,
} from './onDeviceDiagnostics';
import { buildExtractionMessages } from './extractionPrompts';
import { lerConfiguracaoLlm, type ConfiguracaoLlm } from './onDeviceExperiment';
import type { ModeloLocal } from './onDeviceModels';

// O modelo, o prompt e os parâmetros vêm de lerConfiguracaoLlm() (services/onDeviceExperiment.ts),
// a partir do catálogo em services/onDeviceModels.ts.
const modelsDir = new Directory(Paths.document, 'models');

function arquivoDoModelo(modelo: ModeloLocal): File {
  return new File(modelsDir, modelo.arquivo);
}

// Nome usado na pasta da execução e no arquivo da resposta bruta.
export function nomeDoModelo(modelo: ModeloLocal): string {
  return modelo.arquivo.replace(/\.gguf$/i, '');
}

let context: LlamaContext | null = null;
let arquivoCarregado: string | null = null;
// Duração do initLlama da última carga, gravada em metricas.json (tempo_carregamento_ms).
let duracaoUltimaCargaMs: number | null = null;

// true se há um contexto carregado (a bancada confere antes de cada repetição).
export function modeloCarregado(): boolean {
  return context !== null;
}

export function isModelDownloaded(config: ConfiguracaoLlm = lerConfiguracaoLlm()): boolean {
  return arquivoDoModelo(config.modelo).exists;
}

// A API nova (File.downloadFileAsync) não expõe progresso; usamos a legacy
// (createDownloadResumable) só para o download, que reporta bytes escritos/esperados.
export async function downloadModel(
  onProgress?: (fraction: number) => void,
  config: ConfiguracaoLlm = lerConfiguracaoLlm(),
): Promise<void> {
  if (!modelsDir.exists) {
    modelsDir.create({ intermediates: true });
  }

  const destino = arquivoDoModelo(config.modelo).uri;
  const resumable = createDownloadResumable(config.modelo.url, destino, {}, ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
    if (totalBytesExpectedToWrite > 0) {
      onProgress?.(totalBytesWritten / totalBytesExpectedToWrite);
    }
  });
  await resumable.downloadAsync();
}

export async function loadModel(config: ConfiguracaoLlm = lerConfiguracaoLlm()): Promise<void> {
  const arquivo = arquivoDoModelo(config.modelo);
  if (context && arquivoCarregado === arquivo.uri) return;
  if (context) await unloadModel();
  if (!arquivo.exists) {
    throw new Error('Modelo não baixado. Chame downloadModel() primeiro.');
  }

  const { n_ctx, n_gpu_layers, use_mlock } = config.parametros;
  // A medição de recursos começa quando o LLM sobe; o Whisper já foi liberado antes.
  await startRuntimeMetrics('carregamento');
  duracaoUltimaCargaMs = null;
  const inicioCarga = Date.now();
  context = await initLlama({ model: arquivo.uri, use_mlock, n_ctx, n_gpu_layers });
  duracaoUltimaCargaMs = Date.now() - inicioCarga;
  arquivoCarregado = arquivo.uri;
}

export async function unloadModel(): Promise<void> {
  // Encerra a medição se a extração não chegou a fazê-lo (ex.: erro na inferência).
  await stopRuntimeMetrics();
  await context?.release();
  context = null;
  arquivoCarregado = null;
  duracaoUltimaCargaMs = null;
}

// Modelos pequenos (1B) seguem instrução implícita muito pior que modelos maiores —
// por isso o prompt é explícito sobre a política de extração (não deduzir o que não
// foi dito) e inclui um exemplo curto, em vez de só descrever o formato do JSON.
const SYSTEM_PROMPT = `Você é um assistente médico que extrai dados estruturados de relatos de crise de enxaqueca.

Regras:
- Preencha cada campo APENAS com o que estiver explicitamente dito no relato. Não invente nem deduza informações que não foram mencionadas.
- Sintomas booleanos (nausea, vomito, fotofobia, fonofobia, aura, tontura): use true somente se o sintoma for citado; caso contrário, false.
- Campos de lista (qualidade_dor, medicamentos_tomados, fatores_desencadeantes, outros) sem informação devem ser uma lista vazia [] — nunca a palavra "null" como texto.
- Campos sem informação (localizacao, lado, inicio_estimado, nivel_incapacidade, resumo, intensidade_dor) devem usar o valor JSON null — nunca a palavra "null" como texto.

Responda APENAS com um JSON válido, sem nenhum texto antes ou depois, no formato:
{"intensidade_dor": number|null, "localizacao": "frontal"|"temporal"|"occipital"|"difusa"|null, "lado": "esquerdo"|"direito"|"bilateral"|null, "qualidade_dor": string[], "sintomas_associados": {"nausea": boolean, "vomito": boolean, "fotofobia": boolean, "fonofobia": boolean, "aura": boolean, "tontura": boolean, "outros": string[]}, "inicio_estimado": "<1h"|"1-4h"|">4h"|null, "medicamentos_tomados": string[], "fatores_desencadeantes": string[], "nivel_incapacidade": "leve"|"moderado"|"severo"|null, "resumo": string|null}

Exemplo — relato: "Tive uma crise com bastante náusea."
Resposta: {"intensidade_dor": null, "localizacao": null, "lado": null, "qualidade_dor": [], "sintomas_associados": {"nausea": true, "vomito": false, "fotofobia": false, "fonofobia": false, "aura": false, "tontura": false, "outros": []}, "inicio_estimado": null, "medicamentos_tomados": [], "fatores_desencadeantes": [], "nivel_incapacidade": null, "resumo": "Crise com náusea."}`;



const ENUM_LOCALIZACAO = ['frontal', 'temporal', 'occipital', 'difusa', 'atras_olhos'] as const;
const ENUM_LADO = ['esquerdo', 'direito', 'bilateral'] as const;
const ENUM_INICIO = ['<1h', '1-4h', '>4h'] as const;
const ENUM_NIVEL = ['leve', 'moderado', 'severo'] as const;

// Modelos pequenos às vezes escrevem a string "null" (às vezes dentro de um array,
// ex. ["null"]) em vez do valor JSON null ou de uma lista vazia. Sem essa checagem,
// código que assume o tipo declarado (string[], boolean, etc.) se comporta mal —
// ex.: [...'null'] vira ['n','u','l','l'] porque strings são iteráveis em JS.
function isNullish(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === 'string' && v.trim().toLowerCase() === 'null');
}

function toNullableEnum<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  if (typeof v !== 'string') return null;
  const normalized = v.trim().toLowerCase();
  return (allowed as readonly string[]).includes(normalized) ? (normalized as T) : null;
}

function toNullableNumber(v: unknown): number | null {
  if (isNullish(v)) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function toNullableText(v: unknown): string | null {
  if (isNullish(v)) return null;
  return typeof v === 'string' ? v.trim() : null;
}

function toBool(v: unknown): boolean {
  return v === true || v === 'true';
}

function toStringArray(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v.filter((x): x is string => typeof x === 'string' && !isNullish(x)).map((x) => x.trim());
  }
  if (typeof v === 'string' && !isNullish(v) && v.trim() !== '') {
    return [v.trim()];
  }
  return [];
}

// Reconstrói o objeto campo a campo em vez de confiar no shape que veio do JSON.parse —
// o `MigraineStructured` do JSON.parse é `any` por baixo dos panos, então nada garante
// em runtime que o modelo respeitou os tipos declarados no prompt.
function sanitizeStructured(raw: any): MigraineStructured {
  const s = raw?.sintomas_associados ?? {};
  return {
    intensidade_dor: toNullableNumber(raw?.intensidade_dor),
    localizacao: toNullableEnum(raw?.localizacao, ENUM_LOCALIZACAO),
    lado: toNullableEnum(raw?.lado, ENUM_LADO),
    qualidade_dor: toStringArray(raw?.qualidade_dor),
    sintomas_associados: {
      nausea: toBool(s.nausea),
      vomito: toBool(s.vomito),
      fotofobia: toBool(s.fotofobia),
      fonofobia: toBool(s.fonofobia),
      aura: toBool(s.aura),
      tontura: toBool(s.tontura),
      outros: toStringArray(s.outros),
    },
    inicio_estimado: toNullableEnum(raw?.inicio_estimado, ENUM_INICIO),
    medicamentos_tomados: toStringArray(raw?.medicamentos_tomados),
    fatores_desencadeantes: toStringArray(raw?.fatores_desencadeantes),
    nivel_incapacidade: toNullableEnum(raw?.nivel_incapacidade, ENUM_NIVEL),
    resumo: toNullableText(raw?.resumo),
  };
}

function fallbackStructured(): MigraineStructured {
  return {
    intensidade_dor: null,
    localizacao: null,
    lado: null,
    qualidade_dor: [],
    sintomas_associados: {
      nausea: false,
      vomito: false,
      fotofobia: false,
      fonofobia: false,
      aura: false,
      tontura: false,
      outros: [],
    },
    inicio_estimado: null,
    medicamentos_tomados: [],
    fatores_desencadeantes: [],
    nivel_incapacidade: null,
    resumo: null,
  };
}

function extractBalancedJsonObject(raw: string): string | null {
  const start = raw.indexOf('{');
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < raw.length; i += 1) {
    const char = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return raw.slice(start, i + 1);
  }

  return null;
}

function removeTrailingCommas(raw: string): string {
  let result = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i += 1) {
    const char = raw[i];
    if (inString) {
      result += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') inString = true;
    if (char === ',') {
      let next = i + 1;
      while (/\s/.test(raw[next] ?? '')) next += 1;
      if (raw[next] === '}' || raw[next] === ']') continue;
    }
    result += char;
  }

  return result;
}

function parseStructuredJson(raw: string): MigraineStructured {
  const withoutFences = raw.replace(/```json|```/gi, '').trim();
  const balanced = extractBalancedJsonObject(withoutFences);
  const candidates = [raw.trim(), withoutFences, balanced, balanced && removeTrailingCommas(balanced)]
    .filter((value): value is string => !!value)
    .filter((value, index, values) => values.indexOf(value) === index);

  for (const candidate of candidates) {
    try {
      return sanitizeStructured(JSON.parse(candidate));
    } catch {
      // tenta a próxima estratégia
    }
  }

  return fallbackStructured();
}

// Entradas do modelo: o prompt escolhido, o registro preenchido pelo formulário e o
// relato (transcrição ou texto digitado).
export async function extractStructuredFromText(
  relato: string,
  registro: MigraineStructured,
  runFolder: string,
  config: ConfiguracaoLlm = lerConfiguracaoLlm(),
): Promise<MigraineStructured> {
  if (!context) {
    throw new Error('Modelo on-device não carregado. Chame loadModel() primeiro.');
  }

  const { n_ctx, n_gpu_layers, use_mlock, ...geracao } = config.parametros;

  // Configuração efetivamente usada (prompt + modelo + parâmetros), já com os padrões do
  // catálogo aplicados aos parâmetros que o experimento não definiu.
  await saveRunJson(runFolder, 'configuracao.json', {
    experimento: config.experimento,
    prompt: config.prompt,
    modelo: {
      id: config.modeloId,
      nome: config.modelo.nome,
      arquivo: config.modelo.arquivo,
      url: config.modelo.url,
    },
    parametros: config.parametros,
  });

  const messages = buildExtractionMessages(config.prompt, registro, relato);
  // Só na validação da bancada; fica fora da fase de inferência medida (antes do mark).
  if (config.salvarEntrada) await saveRunJson(runFolder, 'entrada_modelo.json', { messages });

  await markRuntimeMetrics('inferencia');
  const result = await context.completion({ messages, ...geracao });

  const recursos = await stopRuntimeMetrics();

  // Resposta bruta em .txt: permite ver quando o modelo não gerou um JSON válido.
  await saveRunText(runFolder, `${nomeDoModelo(config.modelo)}.txt`, result.text);
  await saveRunJson(runFolder, 'metricas.json', {
    experimento: config.experimento,
    prompt: config.prompt,
    modelo: config.modeloId,
    // Tempos separados: carga (initLlama), prefill (avaliação do prompt) e decode (geração).
    tempo_carregamento_ms: duracaoUltimaCargaMs,
    latencia_prefill_ms: result.timings.prompt_ms,
    latencia_decode_ms: result.timings.predicted_ms,
    vazao_tokens_por_segundo: result.timings.predicted_per_second,
    timings: result.timings,
    tokens_predicted: result.tokens_predicted,
    tokens_evaluated: result.tokens_evaluated,
    tokens_cached: result.tokens_cached,
    truncated: result.truncated,
    stopped_eos: result.stopped_eos,
    stopped_word: result.stopped_word,
    stopped_limit: result.stopped_limit,
    stopping_word: result.stopping_word,
    context_full: result.context_full,
    interrupted: result.interrupted,
    backend: {
      gpu: context.gpu,
      reasonNoGPU: context.reasonNoGPU,
      devices: context.devices,
      androidLib: context.androidLib,
      systemInfo: context.systemInfo,
    },
    recursos,
  });

  const structured = parseStructuredJson(result.text);
  await saveRunJson(runFolder, 'saida_sanitizada.json', structured);
  return structured;
}
