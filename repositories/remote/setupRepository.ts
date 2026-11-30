import { supabase } from '@/lib/supabase';
import type { SetupAnswer, SetupQuestion, SetupRepository } from '@/repositories/types';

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
};
