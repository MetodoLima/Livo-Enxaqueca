import { File, Paths } from 'expo-file-system';
import { PROMPT_PADRAO, PROMPT_VARIANTS, type PromptVariant } from './extractionPrompts';
import { MODELO_PADRAO, MODELOS, type ModeloId, type ModeloLocal, type ParametrosModelo } from './onDeviceModels';

// Configuração do modelo local em cada execução. Sem o arquivo experimento.json na pasta
// de documentos do app, vale o padrão (PROMPT_PADRAO + MODELO_PADRAO). O arquivo é
// colocado pelo script de benchmarks (benchmarks/scripts) e define prompt, modelo e parâmetros:
// {"id": "...", "prompt": "A.2", "modelo": "spark-x2.6-1.7b", "parametros": {...},
//  "ultimo_uso": <ms desde 1970, no relógio do celular>}
//
// O experimento expira depois de 5 minutos sem uso: o arquivo é apagado e o app volta ao
// padrão. Assim, um teste interrompido (ex.: cabo desconectado) não deixa o app preso nele.
export interface ConfiguracaoLlm {
  experimento: string | null;
  prompt: PromptVariant;
  modeloId: ModeloId;
  modelo: ModeloLocal;
  parametros: ParametrosModelo;
  // Diagnóstico: grava também a entrada do modelo (relatorio_preenchido.json,
  // texto_digitado.txt e entrada_modelo.json) na pasta da execução. Só na validação da
  // bancada (benchmarks/scripts/livo_teste_bancada.py --validar); "salvar_entrada": true
  // no experimento.json.
  salvarEntrada: boolean;
}

const arquivoExperimento = new File(Paths.document, 'experimento.json');
const VALIDADE_MS = 5 * 60 * 1000;
// Intervalo mínimo entre renovações de ultimo_uso, para não regravar o arquivo a cada leitura.
const RENOVACAO_MS = 30 * 1000;

const TIPOS_PARAMETROS: Record<keyof ParametrosModelo, 'number' | 'boolean' | 'string[]'> = {
  n_ctx: 'number',
  n_gpu_layers: 'number',
  use_mlock: 'boolean',
  n_predict: 'number',
  temperature: 'number',
  top_k: 'number',
  top_p: 'number',
  penalty_repeat: 'number',
  enable_thinking: 'boolean',
  stop: 'string[]',
};

function erro(mensagem: string): Error {
  return new Error(`experimento.json inválido: ${mensagem}`);
}

function validarParametros(valor: unknown): Partial<ParametrosModelo> {
  if (valor === undefined) return {};
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    throw erro('"parametros" deve ser um objeto.');
  }
  for (const [chave, v] of Object.entries(valor)) {
    const tipo = TIPOS_PARAMETROS[chave as keyof ParametrosModelo];
    if (!tipo) throw erro(`parâmetro desconhecido "${chave}".`);
    const ok =
      tipo === 'string[]'
        ? Array.isArray(v) && v.every((item) => typeof item === 'string')
        : typeof v === tipo;
    if (!ok) throw erro(`"${chave}" deve ser ${tipo}.`);
  }
  return valor as Partial<ParametrosModelo>;
}

// Devolve os dados do experimento em vigor, ou {} se não houver arquivo ou se ele expirou.
function lerExperimentoEmVigor(): Record<string, unknown> {
  if (!arquivoExperimento.exists) return {};
  let dados: Record<string, unknown>;
  try {
    dados = JSON.parse(arquivoExperimento.textSync());
  } catch (e) {
    throw erro(e instanceof Error ? e.message : String(e));
  }

  const agora = Date.now();
  const ultimoUso = typeof dados.ultimo_uso === 'number' ? dados.ultimo_uso : 0;
  if (agora - ultimoUso > VALIDADE_MS) {
    arquivoExperimento.delete();
    return {};
  }
  if (agora - ultimoUso > RENOVACAO_MS) {
    arquivoExperimento.write(JSON.stringify({ ...dados, ultimo_uso: agora }));
  }
  return dados;
}

// Lida a cada chamada, para que o experimento possa mudar entre execuções sem recarregar o app.
export function lerConfiguracaoLlm(): ConfiguracaoLlm {
  return montarConfiguracaoLlm(lerExperimentoEmVigor());
}

// Mesma validação e mesmos padrões do experimento.json, a partir de dados já em memória.
// Usada pela bancada (services/onDeviceBench.ts), que recebe modelo e prompt na fila.
export function montarConfiguracaoLlm(dados: Record<string, unknown>): ConfiguracaoLlm {
  const prompt = (dados.prompt ?? PROMPT_PADRAO) as PromptVariant;
  if (!PROMPT_VARIANTS.includes(prompt)) {
    throw erro(`prompt "${String(dados.prompt)}" não existe. Use ${PROMPT_VARIANTS.join(', ')}.`);
  }

  const modeloId = (dados.modelo ?? MODELO_PADRAO) as ModeloId;
  const modelo = MODELOS[modeloId];
  if (!modelo) {
    throw erro(`modelo "${String(dados.modelo)}" não está em MODELOS. Use ${Object.keys(MODELOS).join(', ')}.`);
  }

  return {
    experimento: typeof dados.id === 'string' ? dados.id : null,
    prompt,
    modeloId,
    modelo,
    parametros: { ...modelo.parametros, ...validarParametros(dados.parametros) },
    salvarEntrada: dados.salvar_entrada === true,
  };
}
