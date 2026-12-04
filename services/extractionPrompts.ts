import { MEDICATIONS } from '@/types/crisis';
import type { MigraineStructured } from './api';

// Prompts do Apêndice A do documento de avaliação: A.2 (padrão), A.3 (intermediário)
// e A.4 (simples).
export type PromptVariant = 'A.2' | 'A.3' | 'A.4';
export const PROMPT_VARIANTS: readonly PromptVariant[] = ['A.2', 'A.3', 'A.4'];
export const PROMPT_PADRAO: PromptVariant = 'A.2';

const FORM_MEDICATION_IDS = MEDICATIONS.map(({ id }) => id).join('", "');

// A.2 — Prompt Padrão (era SYSTEM_PROMPT_V2 em onDeviceLlm.ts).
const PROMPT_A2 = `Extraia do relato os dados de uma crise de enxaqueca. Responda somente com um JSON válido, sem explicações.

- intensidade_dor: número de 0 a 10 dito pelo usuário ou correspondente à escala da interface: 0=sem dor/nenhuma dor; 2=leve/consigo ignorar; 4=incômoda/dificulta a concentração; 6=forte/difícil de ignorar; 8=muito intensa/quase incapacitante; 10=insuportável/pior dor possível. Se não houver intensidade, use null.
- localizacao: use "frontal" para testa ou frente da cabeça; "temporal" para têmporas; "occipital" para nuca ou parte posterior; "difusa" para toda a cabeça; "atras_olhos" para atrás dos olhos. Se não houver localização, use null.
- lado: use "esquerdo", "direito" ou "bilateral" conforme o relato. Se não houver lado, use null.
- qualidade_dor: registre somente uma descrição explícita de como é a dor (por exemplo, pulsante, pressão, pontada ou latejante). Intensidade, localização e lado não são qualidades da dor. Se o relato não descrever como é a dor, use obrigatoriamente [].
- sintomas_associados: cada campo é independente e mais de um pode ser true. Use true em nausea, vomito, fotofobia, fonofobia e tontura somente quando o respectivo sintoma for citado; caso contrário, false. Aura significa alteração visual transitória citada explicitamente, como flashes, pontos luminosos, linhas ou perda de parte da visão. Dor atrás dos olhos é localização e não é aura. Use aura=false se nenhuma alteração visual for relatada. Liste em outros somente sintomas adicionais citados; caso contrário use [].
Não use conhecimento médico para deduzir sintomas associados.
Exemplo — relato: "A dor estava forte e eu vomitei." Sintomas associados: {"nausea": false, "vomito": true, "fotofobia": false, "fonofobia": false, "aura": false, "tontura": false, "outros": []}
- inicio_estimado: use "<1h", "1-4h" ou ">4h" apenas quando o tempo relatado permitir a classificação. Caso contrário use null.
- medicamentos_tomados: compare primeiro cada medicamento citado com as opções da interface: "${FORM_MEDICATION_IDS}"; para correspondências, use exatamente esses identificadores. Se outro medicamento for citado, use o nome informado. Se o usuário disser que não tomou medicamento, use ["nenhum"]. Se não houver informação sobre medicamentos, use []. Mais de um medicamento pode aparecer na lista.
- fatores_desencadeantes: liste somente fatores que o usuário relacionou explicitamente ao início ou à piora da crise. Se nenhum for citado, use [].
- nivel_incapacidade: use "leve" se o usuário disser que mantém as atividades, "moderado" se relatar dificuldade e "severo" se disser que precisou parar ou ficou impedido. Se o impacto funcional não for citado, use null; não deduza este campo pela intensidade.
- resumo: escreva uma frase curta contendo somente os dados extraídos. Se o relato não tiver dado aproveitável, use null.

Formato obrigatório:
{"intensidade_dor": null, "localizacao": null, "lado": null, "qualidade_dor": [], "sintomas_associados": {"nausea": false, "vomito": false, "fotofobia": false, "fonofobia": false, "aura": false, "tontura": false, "outros": []}, "inicio_estimado": null, "medicamentos_tomados": [], "fatores_desencadeantes": [], "nivel_incapacidade": null, "resumo": null}`;

// A.3 — Prompt Intermediário.
const PROMPT_A3 = `Você é um assistente médico especializado em enxaqueca. Extraia do relato os dados de uma crise de enxaqueca, sem explicações.

Saída: JSON, sem nenhum texto antes ou depois, no formato:
{"intensidade_dor": número de 0 a 10|null, "localizacao": "frontal"|"temporal"|"occipital"|"difusa"|"atras_olhos"|null, "lado": "esquerdo"|"direito"|"bilateral"|null, "qualidade_dor": ("pulsante"|"pressão"|"pontada"|"latejante"|string)[], "sintomas_associados": {"nausea": boolean, "vomito": boolean, "fotofobia": boolean, "fonofobia": boolean, "aura": boolean, "tontura": boolean, "outros": string[]}, "inicio_estimado": "<1h"|"1-4h"|">4h"|null, "medicamentos_tomados": string[], "fatores_desencadeantes": string[], "nivel_incapacidade": "leve"|"moderado"|"severo"|null, "resumo": string|null}

Retorne o registro unificado em JSON, seguindo estas regras:
- Em listas (qualidade_dor, medicamentos_tomados, fatores_desencadeantes), adicione itens novos e não remova os existentes.
- Se o relato corrigir ou contradizer um valor do registro, use o valor do relato.
- Mantenha os valores já preenchidos que não foram alterados.
- Não invente dados que não estejam no registro nem no relato.
- Atualize o resumo com no máximo 15 palavras.`;

// A.4 — Prompt Simples. Já traz o registro e o relato no próprio texto.
const PROMPT_A4 = `Você é um assistente médico especializado em enxaqueca.

Registro atual do paciente (questionário):
{registro_atual}

Relato verbal adicional:
"{relato}"

Retorne o registro unificado em JSON, seguindo estas regras:
- Se o relato corrigir ou contradizer um valor do registro, use o valor do relato.
- Mantenha os valores já preenchidos que não foram alterados.
- Preencha campos null com informações do relato, quando houver.
- Em listas (qualidade_dor, medicamentos_tomados, fatores_desencadeantes), adicione itens novos e não remova os existentes.
- Não invente dados que não estejam no registro nem no relato.
- Atualize o resumo com no máximo 15 palavras.`;

const PROMPTS: Record<PromptVariant, string> = {
  'A.2': PROMPT_A2,
  'A.3': PROMPT_A3,
  'A.4': PROMPT_A4,
};

// Devolve o texto de um dos três prompts do Apêndice A.
export function getExtractionPrompt(variant: PromptVariant): string {
  return PROMPTS[variant];
}

export type ChatMessage = { role: 'system' | 'user'; content: string };

// Monta a mensagem de entrada do modelo com as três entradas: prompt, registro (o que
// já foi preenchido pelo formulário) e relato (transcrição do Whisper ou texto digitado).
// - A.4 tem os campos {registro_atual} e {relato} no próprio texto: vai como uma
//   única mensagem de usuário, já preenchida.
// - A.2 e A.3 vão como mensagem de sistema; registro e relato seguem na mensagem de
//   usuário, com os mesmos rótulos do A.4.
export function buildExtractionMessages(
  variant: PromptVariant,
  registro: MigraineStructured,
  relato: string,
): ChatMessage[] {
  const prompt = getExtractionPrompt(variant);
  const registroJson = JSON.stringify(registro);

  if (prompt.includes('{registro_atual}')) {
    // Função no replace: evita que "$" no relato seja lido como padrão de substituição.
    const content = prompt
      .replace('{registro_atual}', () => registroJson)
      .replace('{relato}', () => relato);
    return [{ role: 'user', content }];
  }

  return [
    { role: 'system', content: prompt },
    {
      role: 'user',
      content: `Registro atual do paciente (questionário):\n${registroJson}\n\nRelato verbal adicional:\n"${relato}"`,
    },
  ];
}
