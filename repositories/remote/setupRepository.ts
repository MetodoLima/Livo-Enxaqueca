import { supabase } from '@/lib/supabase';
import type { SetupAnswer, SetupBaseline, SetupQuestion, SetupRepository } from '@/repositories/types';

type PerguntaRow = {
  id: number;
  texto: string;
  tipo: string;
  passo_setup: number;
  opcoes_pergunta: { id: number; texto: string }[] | null;
};

function toQuestion(row: PerguntaRow): SetupQuestion {
  return {
    id: row.id,
    texto: row.texto,
    tipo: row.tipo,
    passoSetup: row.passo_setup,
    opcoes: (Array.isArray(row.opcoes_pergunta) ? row.opcoes_pergunta : []).map((o) => ({
      id: o.id,
      texto: o.texto,
    })),
  };
}

type BaselineRow = {
  valor_numero: number | null;
  perguntas_setup: { passo_setup: number; tipo: string } | { passo_setup: number; tipo: string }[] | null;
  opcoes_pergunta: { texto: string } | { texto: string }[] | null;
};

const PASSO_FREQUENCIA = 1;
const PASSO_SONO = 4;

function um<T>(valor: T | T[] | null): T | null {
  return Array.isArray(valor) ? (valor[0] ?? null) : valor;
}

function toRow(resposta: SetupAnswer): Record<string, unknown> {
  const row: Record<string, unknown> = {
    user_id: resposta.usuarioId,
    pergunta_id: resposta.perguntaId,
  };

  if (resposta.valorNumero !== undefined) row.valor_numero = resposta.valorNumero;
  if (resposta.valorTexto !== undefined) row.valor_texto = resposta.valorTexto;
  if (resposta.valorBooleano !== undefined) row.valor_booleano = resposta.valorBooleano;
  if (resposta.opcaoId !== undefined) row.opcao_id = resposta.opcaoId;
  if (resposta.valorAcimaMax !== undefined) row.valor_acima_max = resposta.valorAcimaMax;
  if (resposta.valorAbaixoMin !== undefined) row.valor_abaixo_min = resposta.valorAbaixoMin;

  return row;
}

export const setupRepository: SetupRepository = {
  async listQuestions(): Promise<SetupQuestion[]> {
    const { data, error } = await supabase
      .from('perguntas_setup')
      .select('id, texto, tipo, passo_setup, opcoes_pergunta(id, texto)');

    if (error) throw error;
    if (!data) throw new Error('Falha ao buscar perguntas.');
    return (data as PerguntaRow[]).map(toQuestion);
  },

  async listMedicationNames(usuarioId: number): Promise<string[]> {
    const { data, error } = await supabase
      .from('respostas_setup')
      .select('valor_texto, perguntas_setup!inner()')
      .eq('user_id', usuarioId)
      .eq('perguntas_setup.passo_setup', 7)
      .eq('perguntas_setup.tipo', 'text')
      .is('deleted_at', null)
      .not('valor_texto', 'is', null)
      .order('id', { ascending: true });

    if (error) throw error;
    return (data ?? []).flatMap(({ valor_texto }) =>
      typeof valor_texto === 'string' && valor_texto.trim() ? [valor_texto] : [],
    );
  },

  async saveAnswers(respostas: SetupAnswer[]): Promise<void> {
    if (respostas.length === 0) return;

    const { error } = await supabase.from('respostas_setup').insert(respostas.map(toRow));
    if (error) throw error;
  },

  async getBaseline(): Promise<SetupBaseline> {
    const { data, error } = await supabase
      .from('respostas_setup')
      .select('valor_numero, perguntas_setup(passo_setup, tipo), opcoes_pergunta(texto)')
      .order('id', { ascending: false });

    if (error) throw error;

    let faixaFrequencia: string | null = null;
    let horasSonoBase: number | null = null;

    for (const linha of (data ?? []) as unknown as BaselineRow[]) {
      const pergunta = um(linha.perguntas_setup);
      if (!pergunta) continue;

      if (pergunta.passo_setup === PASSO_FREQUENCIA && faixaFrequencia === null) {
        faixaFrequencia = um(linha.opcoes_pergunta)?.texto ?? null;
      }
      if (pergunta.passo_setup === PASSO_SONO && pergunta.tipo === 'range' && horasSonoBase === null) {
        horasSonoBase = linha.valor_numero === null ? null : Number(linha.valor_numero);
      }
    }

    return { faixaFrequencia, horasSonoBase };
  },
};
