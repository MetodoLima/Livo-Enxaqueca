// Catálogo dos modelos de linguagem locais: arquivo GGUF, URL de download, tamanho e
// parâmetros padrão de carga e geração. Os três primeiros são candidatos da Tabela 4 do
// documento de avaliação; o Spark-X2.6 é o modelo usado até agora no app.
export type ModeloId = 'gemma-3-1b' | 'qwen2.5-1.5b' | 'lfm3-1.7b' | 'spark-x2.6-1.7b';

export interface ParametrosModelo {
  // Carga (initLlama)
  n_ctx: number;
  n_gpu_layers: number;
  use_mlock: boolean;
  // Geração (completion)
  n_predict: number;
  temperature: number;
  top_k?: number;
  top_p?: number;
  penalty_repeat?: number;
  enable_thinking?: boolean;
  stop?: string[];
}

export interface ModeloLocal {
  nome: string;
  arquivo: string;
  url: string;
  tamanhoBytes: number;
  parametros: ParametrosModelo;
}

// Valores da Tabela 5 do documento de avaliação, mais penalty_repeat e enable_thinking,
// iguais para todos os modelos. penalty_repeat 1.1 é o recomendado pelo Qwen2.5 e pelo
// LFM3; enable_thinking só tem efeito nos modelos cujo chat template o usa (LFM3, Spark).
const PARAMETROS_TABELA_5: ParametrosModelo = {
  n_ctx: 2048,
  n_gpu_layers: 99, // ignorado sem GPU/OpenCL compatível; llama.rn cai para CPU
  use_mlock: true,
  n_predict: 512,
  temperature: 0.1,
  top_k: 40,
  top_p: 0.95,
  penalty_repeat: 1.1,
  enable_thinking: false, // sem efeito no gemma e no qwen
};

// Configuração anterior: Gemma 3 1B Instruct Q4_K_M (~770MB).
// const MODEL_URL =
//   'https://huggingface.co/bartowski/google_gemma-3-1b-it-GGUF/resolve/main/google_gemma-3-1b-it-Q4_K_M.gguf';
// const MODEL_FILENAME = 'google_gemma-3-1b-it-Q4_K_M.gguf';

// Tokens de parada usados pelo Gemma. O LFM3 encerra pela marca de fim registrada
// no próprio GGUF, portanto esta configuração fica desativada enquanto ele estiver ativo.
// const STOP_WORDS = ['<end_of_turn>', '<eos>'];

export const MODELOS: Record<ModeloId, ModeloLocal> = {
  'gemma-3-1b': {
    nome: 'Gemma 3 1B',
    arquivo: 'google_gemma-3-1b-it-Q4_K_M.gguf',
    url: 'https://huggingface.co/bartowski/google_gemma-3-1b-it-GGUF/resolve/main/google_gemma-3-1b-it-Q4_K_M.gguf',
    tamanhoBytes: 806_058_496,
    // Configuração do Gemma:
    // stop: STOP_WORDS,
    parametros: { ...PARAMETROS_TABELA_5, stop: ['<end_of_turn>', '<eos>'] },
  },
  'qwen2.5-1.5b': {
    nome: 'Qwen2.5 1.5B',
    arquivo: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    tamanhoBytes: 1_117_320_736,
    parametros: PARAMETROS_TABELA_5,
  },
  'lfm3-1.7b': {
    nome: 'LFM3 1.7B',
    arquivo: 'LFM3-1.7B-Q4_K_M.gguf',
    url: 'https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/resolve/main/LFM3-1.7B-Q4_K_M.gguf',
    tamanhoBytes: 1_099_627_808,
    parametros: PARAMETROS_TABELA_5,
  },
  'spark-x2.6-1.7b': {
    nome: 'Spark-X2.6 1.7B',
    arquivo: 'Spark-X2.6-1.7B-Q4_K_M.gguf',
    url: 'https://huggingface.co/bartowski/Spark-X2.6-1.7B-GGUF/resolve/main/Spark-X2.6-1.7B-Q4_K_M.gguf',
    tamanhoBytes: 1_088_465_824,
    parametros: PARAMETROS_TABELA_5,
  },
};

export const MODELO_PADRAO: ModeloId = 'spark-x2.6-1.7b';

// Tamanho para os textos da interface, ex.: ~806MB, ~1,09GB.
export function formatarTamanho(bytes: number): string {
  if (bytes < 1e9) return `~${Math.round(bytes / 1e6)}MB`;
  return `~${(bytes / 1e9).toFixed(2).replace('.', ',')}GB`;
}
