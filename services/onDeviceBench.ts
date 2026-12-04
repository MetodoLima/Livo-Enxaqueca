import { Directory, File, Paths } from 'expo-file-system';
import type { MigraineStructured } from './api';
import {
  complementFromTextOnDevice,
  ensureLlmDownloaded,
  isLlmDownloaded,
  isLlmLoaded,
  unloadLlm,
  type OnDeviceStage,
} from './onDeviceComplement';
import { saveRunJson, toLocalIsoString } from './onDeviceDiagnostics';
import { montarConfiguracaoLlm } from './onDeviceExperiment';
import {
  LOCATIONS,
  MEDICATIONS,
  SIDES,
  SYMPTOMS,
  createEmptyCrisis,
  crisisToMigraineStructured,
  mergeAiResultIntoCrisis,
  type CrisisRecord,
  type LocationId,
  type MedicationId,
  type SideId,
  type SymptomId,
} from '@/types/crisis';

// Bancada de benchmark do LLM local (só em desenvolvimento; rota app/dev/bancada.tsx).
//
// Executa, sem passar pelas telas, a mesma análise que a tela da crise faz quando a pessoa
// cola um texto com a IA local ligada: monta a crise a partir de registro.json como o
// formulário faria, chama complementFromTextOnDevice (carga do modelo, prompt, inferência,
// sanitizer e descarga) e aplica mergeAiResultIntoCrisis. Os arquivos de cada execução vão
// para Download/Livo/run_*/, como no fluxo da tela.
//
// O script benchmarks/scripts/livo_teste_bancada.py controla a série pelos arquivos em
// files/bancada/ (pasta de documentos do app, acessível por "adb shell run-as"):
//   fila.json                   execuções a fazer, em ordem (o script monta e embaralha)
//   parar                       se existir, a bancada para depois da execução em curso
//   estado.json                 progresso, renovado a cada 5 s
//   resultados/<lote>/<n>.json  um arquivo por execução terminada (concluída ou falha)

export interface RegistroEntrada {
  intensidade_dor: number;
  localizacao?: string | null;
  lado?: string | null;
  sintomas_associados?: Record<string, unknown>;
  medicamentos_tomados?: string[];
}

export interface ItemDaFila {
  indice: number;
  modelo: string;
  prompt: string;
  entrada: string;
  registro: RegistroEntrada;
  relato: string;
  // Só na validação: a saída sanitizada de uma execução do fluxo da tela. A bancada aplica
  // a mesma mesclagem a ela e grava conferencia_mesclagem.json.
  conferencia_estruturada?: MigraineStructured;
}

export interface Fila {
  versao: 1;
  lote: string;
  serie?: string;
  pausa_ms?: number;
  salvar_entrada?: boolean;
  execucoes: ItemDaFila[];
}

export type StatusBancada = 'ocioso' | 'preparando' | 'executando' | 'pausa' | 'parado' | 'concluido' | 'erro';

export interface EstadoBancada {
  lote: string | null;
  status: StatusBancada;
  total: number;
  feitas: number;
  falhas: number;
  indice: number | null;
  item: string | null;
  fase: string | null;
  inicio_execucao_ms: number | null;
  atualizado_em_ms: number;
  mensagem: string | null;
  ultimos: { indice: number; item: string; status: string; duracao_ms: number; erro?: string }[];
}

export interface ResultadoExecucao {
  lote: string;
  indice: number;
  modelo: string;
  prompt: string;
  entrada: string;
  status: 'concluida' | 'falha';
  pasta: string | null;
  erro: string | null;
  inicio: string;
  fim: string;
  duracao_ms: number;
  // Havia contexto carregado antes desta execução (ex.: uma análise feita na tela)? Se sim,
  // a bancada o descarregou antes de começar.
  contexto_previo_descarregado: boolean;
}

const pastaBancada = new Directory(Paths.document, 'bancada');
const arquivoFila = new File(pastaBancada, 'fila.json');
const arquivoParar = new File(pastaBancada, 'parar');
const arquivoEstado = new File(pastaBancada, 'estado.json');

function escrever(arquivo: File, conteudo: unknown): void {
  if (!arquivo.parentDirectory.exists) arquivo.parentDirectory.create({ intermediates: true, idempotent: true });
  if (!arquivo.exists) arquivo.create();
  arquivo.write(JSON.stringify(conteudo, null, 2));
}

export function lerFila(): Fila | null {
  if (!arquivoFila.exists) return null;
  const fila = JSON.parse(arquivoFila.textSync()) as Fila;
  if (fila.versao !== 1 || typeof fila.lote !== 'string' || !Array.isArray(fila.execucoes)) {
    throw new Error('bancada/fila.json em formato desconhecido.');
  }
  return fila;
}

export function lerEstadoGravado(): EstadoBancada | null {
  try {
    return arquivoEstado.exists ? (JSON.parse(arquivoEstado.textSync()) as EstadoBancada) : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------- crise a partir do registro

// Mesmo resultado do formulário preenchido pelo script de interface (livo_teste.py) com
// registro.json: escala de dor, localização e, depois dela, o lado; sintomas na ordem da
// tela; medicamentos tocados na ordem de registro.json, depois "Não tomei nenhum remédio" e
// depois os personalizados, com as regras de features/crisis/components/MedicationPicker.tsx.
// O formulário não tem campo para gatilhos: triggers fica vazio.
function nomeNormalizado(nome: string): string {
  return nome.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function criseDoRegistro(registro: RegistroEntrada): CrisisRecord {
  const crise = createEmptyCrisis();
  crise.intensity = registro.intensidade_dor;

  if (registro.localizacao) {
    if (!LOCATIONS.some((l) => l.id === registro.localizacao)) {
      throw new Error(`registro.json: localização "${registro.localizacao}" não existe no formulário.`);
    }
    crise.location = registro.localizacao as LocationId;
    if (registro.lado) {
      if (!SIDES.some((s) => s.id === registro.lado)) {
        throw new Error(`registro.json: lado "${registro.lado}" não existe no formulário.`);
      }
      crise.side = registro.lado as SideId;
    }
  }

  const sintomas = registro.sintomas_associados ?? {};
  crise.symptoms = SYMPTOMS.filter((s) => !!sintomas[s.id]).map((s) => s.id as SymptomId);

  const regulares = MEDICATIONS.filter((m) => m.id !== 'nenhum');
  const catalogoPorNome = new Map<string, MedicationId>(regulares.map((m) => [nomeNormalizado(m.label), m.id]));
  const ehRegular = (id: string) => regulares.some((m) => m.id === id);
  const lista = registro.medicamentos_tomados ?? [];
  let medicamentos: MedicationId[] = [];
  let personalizados: string[] = [];

  for (const id of lista.filter(ehRegular)) {
    const semNenhum: MedicationId[] = medicamentos.filter((m) => m !== 'nenhum');
    medicamentos = semNenhum.includes(id as MedicationId)
      ? semNenhum.filter((m) => m !== id)
      : [...semNenhum, id as MedicationId];
  }
  if (lista.includes('nenhum')) {
    medicamentos = ['nenhum'];
    personalizados = [];
  }
  for (const nome of lista.filter((m) => m !== 'nenhum' && !ehRegular(m))) {
    const aparado = nome.trim();
    const chave = nomeNormalizado(aparado);
    const conhecido = catalogoPorNome.get(chave);
    const jaTem = personalizados.some((p) => nomeNormalizado(p) === chave);
    if (!chave || jaTem || (conhecido && medicamentos.includes(conhecido))) continue;
    medicamentos = medicamentos.filter((m) => m !== 'nenhum');
    personalizados = [...personalizados, aparado];
  }
  crise.medications = medicamentos;
  crise.customMedications = personalizados;
  return crise;
}

// --------------------------------------------------------------------------- execução

const ROTULOS_FASE: Record<OnDeviceStage, string> = {
  'downloading-stt': 'baixando Whisper',
  'downloading-llm': 'baixando modelo',
  loading: 'carregando modelo',
  transcribing: 'transcrevendo',
  extracting: 'inferência',
};

type Ouvinte = (estado: EstadoBancada) => void;

const esperar = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function registroAposMesclagem(
  crise: CrisisRecord,
  patch: Partial<CrisisRecord>,
): Omit<CrisisRecord, 'aiComplement'> {
  const { aiComplement: _, ...mesclado } = { ...crise, ...patch };
  return mesclado;
}

function mensagemDeErro(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

class Bancada {
  private estado: EstadoBancada = {
    lote: null,
    status: 'ocioso',
    total: 0,
    feitas: 0,
    falhas: 0,
    indice: null,
    item: null,
    fase: null,
    inicio_execucao_ms: null,
    atualizado_em_ms: Date.now(),
    mensagem: null,
    ultimos: [],
  };
  private ouvintes = new Set<Ouvinte>();
  private rodando = false;
  private pulso: ReturnType<typeof setInterval> | null = null;

  obterEstado(): EstadoBancada {
    return this.estado;
  }

  estaRodando(): boolean {
    return this.rodando;
  }

  assinar(ouvinte: Ouvinte): () => void {
    this.ouvintes.add(ouvinte);
    return () => this.ouvintes.delete(ouvinte);
  }

  private atualizar(patch: Partial<EstadoBancada>): void {
    this.estado = { ...this.estado, ...patch, atualizado_em_ms: Date.now() };
    try {
      escrever(arquivoEstado, this.estado);
    } catch (e) {
      console.warn('Bancada: falha ao gravar estado.json', e);
    }
    this.ouvintes.forEach((o) => o(this.estado));
  }

  pedirParada(): void {
    escrever(arquivoParar, { pedido_em: Date.now() });
    this.atualizar({ mensagem: 'Parada pedida: a bancada para depois da execução em curso.' });
  }

  // Botão da rota: desfaz um pedido de parada e continua a fila gravada.
  async retomar(): Promise<void> {
    if (arquivoParar.exists) arquivoParar.delete();
    await this.iniciar();
  }

  private devePararAntes(lote: string): string | null {
    if (arquivoParar.exists) return 'Parada pedida.';
    try {
      if (lerFila()?.lote !== lote) return 'A fila foi substituída por outra.';
    } catch (e) {
      return mensagemDeErro(e);
    }
    return null;
  }

  // Executa a fila gravada em files/bancada/fila.json. Ignora o pedido se já houver uma
  // fila em execução, ou se "lote" foi informado e não é o da fila gravada.
  async iniciar(lote?: string): Promise<void> {
    if (this.rodando) return;
    let fila: Fila | null;
    try {
      fila = lerFila();
    } catch (e) {
      this.atualizar({ status: 'erro', mensagem: mensagemDeErro(e) });
      return;
    }
    if (!fila) {
      this.atualizar({ status: 'ocioso', mensagem: 'Nenhuma fila em files/bancada/fila.json.' });
      return;
    }
    if (lote && fila.lote !== lote) {
      this.atualizar({ mensagem: `O lote pedido (${lote}) não é o da fila gravada (${fila.lote}).` });
      return;
    }

    this.rodando = true;
    this.pulso = setInterval(() => this.atualizar({}), 5000);
    const pastaResultados = new Directory(pastaBancada, 'resultados', fila.lote);
    this.atualizar({
      lote: fila.lote,
      status: 'preparando',
      total: fila.execucoes.length,
      feitas: 0,
      falhas: 0,
      indice: null,
      item: null,
      fase: null,
      inicio_execucao_ms: null,
      mensagem: null,
      ultimos: [],
    });

    try {
      pastaResultados.create({ intermediates: true, idempotent: true });
      await this.baixarModelosQueFaltam(fila);

      // Uma fila retomada pelo app (ex.: rota aberta de novo) pula o que já tem resultado.
      const feitos = new Set(pastaResultados.list().map((a) => a.name));
      let feitas = 0;
      let falhas = 0;
      for (const item of fila.execucoes) {
        const nome = `${String(item.indice).padStart(5, '0')}.json`;
        if (feitos.has(nome)) {
          feitas += 1;
          continue;
        }
        const motivo = this.devePararAntes(fila.lote);
        if (motivo) {
          this.atualizar({ status: 'parado', indice: null, item: null, fase: null, mensagem: motivo });
          return;
        }
        if (feitas > 0 && fila.pausa_ms) {
          this.atualizar({ status: 'pausa', fase: `pausa de ${Math.round(fila.pausa_ms / 1000)} s` });
          await esperar(fila.pausa_ms);
        }

        const rotulo = `${item.modelo} + ${item.prompt} + ${item.entrada}`;
        this.atualizar({
          status: 'executando',
          indice: item.indice,
          item: rotulo,
          fase: 'preparando',
          inicio_execucao_ms: Date.now(),
        });
        const resultado = await this.executar(fila, item);
        escrever(new File(pastaResultados, nome), resultado);
        feitas += 1;
        if (resultado.status === 'falha') falhas += 1;
        this.atualizar({
          feitas,
          falhas,
          fase: null,
          inicio_execucao_ms: null,
          ultimos: [
            {
              indice: item.indice,
              item: rotulo,
              status: resultado.status,
              duracao_ms: resultado.duracao_ms,
              ...(resultado.erro ? { erro: resultado.erro } : {}),
            },
            ...this.estado.ultimos,
          ].slice(0, 20),
        });
      }
      this.atualizar({ status: 'concluido', indice: null, item: null, fase: null, mensagem: 'Fila concluída.' });
    } catch (e) {
      this.atualizar({ status: 'erro', fase: null, mensagem: mensagemDeErro(e) });
    } finally {
      if (this.pulso) clearInterval(this.pulso);
      this.pulso = null;
      this.rodando = false;
      this.atualizar({});
    }
  }

  // Downloads ficam fora das repetições: os pesos são baixados uma vez e permanecem.
  private async baixarModelosQueFaltam(fila: Fila): Promise<void> {
    const modelos = [...new Set(fila.execucoes.map((e) => e.modelo))];
    for (const modelo of modelos) {
      const config = montarConfiguracaoLlm({ modelo });
      if (isLlmDownloaded(config)) continue;
      this.atualizar({ fase: `baixando ${modelo}` });
      await ensureLlmDownloaded(config, (fracao) => {
        this.estado = { ...this.estado, fase: `baixando ${modelo} ${Math.round(fracao * 100)}%` };
        this.ouvintes.forEach((o) => o(this.estado));
      });
    }
  }

  private async executar(fila: Fila, item: ItemDaFila): Promise<ResultadoExecucao> {
    const inicio = new Date();
    let pasta: string | null = null;
    // Nunca reaproveita contexto: se algo ficou carregado, descarrega antes de começar.
    const contextoPrevio = isLlmLoaded();
    try {
      if (contextoPrevio) await unloadLlm();
      // Mesmo id de experimento do fluxo da tela (livo_teste.py), para configuracao.json igual.
      const config = montarConfiguracaoLlm({
        id: `${item.modelo}_${item.prompt}`,
        modelo: item.modelo,
        prompt: item.prompt,
        salvar_entrada: fila.salvar_entrada === true,
      });
      const crise = criseDoRegistro(item.registro);
      const preenchido = crisisToMigraineStructured(crise);
      // A tela envia text.trim() (features/crisis/ActiveCrisisScreen.tsx).
      const { record, runFolder } = await complementFromTextOnDevice(
        item.relato.trim(),
        preenchido,
        (fase) => this.atualizar({ fase: ROTULOS_FASE[fase] }),
        config,
        (p) => {
          pasta = p;
        },
      );
      this.atualizar({ fase: 'mesclando' });
      const patch = mergeAiResultIntoCrisis(crise, record.structured);
      await saveRunJson(runFolder, 'relatorio_mesclado.json', registroAposMesclagem(crise, patch));
      if (item.conferencia_estruturada) {
        const patchConferencia = mergeAiResultIntoCrisis(crise, item.conferencia_estruturada);
        await saveRunJson(runFolder, 'conferencia_mesclagem.json', registroAposMesclagem(crise, patchConferencia));
      }
      return this.resultado(fila, item, 'concluida', pasta, null, inicio, contextoPrevio);
    } catch (e) {
      return this.resultado(fila, item, 'falha', pasta, mensagemDeErro(e), inicio, contextoPrevio);
    } finally {
      // complementFromTextOnDevice já descarrega; isto cobre falhas antes dele.
      if (isLlmLoaded()) await unloadLlm().catch(() => {});
    }
  }

  private resultado(
    fila: Fila,
    item: ItemDaFila,
    status: 'concluida' | 'falha',
    pasta: string | null,
    erro: string | null,
    inicio: Date,
    contextoPrevio: boolean,
  ): ResultadoExecucao {
    const fim = new Date();
    return {
      lote: fila.lote,
      indice: item.indice,
      modelo: item.modelo,
      prompt: item.prompt,
      entrada: item.entrada,
      status,
      pasta,
      erro,
      inicio: toLocalIsoString(inicio),
      fim: toLocalIsoString(fim),
      duracao_ms: fim.getTime() - inicio.getTime(),
      contexto_previo_descarregado: contextoPrevio,
    };
  }
}

export const bancada = new Bancada();
