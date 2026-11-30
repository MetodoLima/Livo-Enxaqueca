export type Direcao = 'up' | 'down' | 'stable';

export interface FaixaFrequencia {
  min: number;
  max: number;
}

export const MIN_DIAS_POR_GRUPO = 3;
export const DIAS_MIN_HISTORICO = 60;

const FAIXAS: Record<string, FaixaFrequencia> = {
  '1 - 4 dias': { min: 1, max: 4 },
  '5 - 9 dias': { min: 5, max: 9 },
  '10 - 14 dias': { min: 10, max: 14 },
  '15 dias ou mais': { min: 15, max: Number.POSITIVE_INFINITY },
};

export function lerFaixaFrequencia(rotulo: string | null | undefined): FaixaFrequencia | null {
  if (!rotulo) return null;
  return FAIXAS[rotulo.trim().toLowerCase()] ?? null;
}

// A faixa do setup mede dias com dor por mês; aqui ela é comparada com a contagem de
// crises dos últimos 30 dias. Dentro da faixa é estável; fora dela, o percentual é a
// distância até o limite mais próximo.
export function compararComBaseline(
  ultimos30: number,
  faixa: FaixaFrequencia,
): { direction: Direcao; pct: number } {
  if (ultimos30 > faixa.max) {
    return { direction: 'up', pct: Math.round(((ultimos30 - faixa.max) / faixa.max) * 100) };
  }
  if (ultimos30 < faixa.min) {
    return { direction: 'down', pct: Math.round(((faixa.min - ultimos30) / faixa.min) * 100) };
  }
  return { direction: 'stable', pct: 0 };
}

export function historicoInsuficiente(primeiraCrise: Date | null, agora: Date): boolean {
  if (!primeiraCrise) return true;
  return agora.getTime() - primeiraCrise.getTime() < DIAS_MIN_HISTORICO * 24 * 60 * 60 * 1000;
}

function dataLocal(d: Date): string {
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

// Dias locais cobertos por [inicio, fim] de cada crise. Crise sem fim conta só o dia de início.
export function diasComCrise(crises: { inicio: Date | null; fim: Date | null }[]): Set<string> {
  const dias = new Set<string>();
  for (const { inicio, fim } of crises) {
    if (!inicio) continue;
    const ultimo = fim && fim >= inicio ? fim : inicio;
    const cursor = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate());
    const limite = dataLocal(ultimo);
    while (dataLocal(cursor) <= limite) {
      dias.add(dataLocal(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
  }
  return dias;
}

export interface SonoInsight {
  base: number;
  mediaComCrise: number | null;
  mediaSemCrise: number | null;
  diasComCrise: number;
  diasSemCrise: number;
  deltaComCrise: number | null;
  deltaSemCrise: number | null;
  suficiente: boolean;
}

const arredonda = (n: number) => Math.round(n * 10) / 10;

export function sonoPorTipoDeDia(
  registros: { data: string; horas: number }[],
  diasDeCrise: Set<string>,
  base: number,
): SonoInsight {
  const com = registros.filter((r) => diasDeCrise.has(r.data)).map((r) => r.horas);
  const sem = registros.filter((r) => !diasDeCrise.has(r.data)).map((r) => r.horas);
  const media = (xs: number[]) =>
    xs.length > 0 ? arredonda(xs.reduce((a, b) => a + b, 0) / xs.length) : null;

  const mediaComCrise = media(com);
  const mediaSemCrise = media(sem);

  return {
    base,
    mediaComCrise,
    mediaSemCrise,
    diasComCrise: com.length,
    diasSemCrise: sem.length,
    deltaComCrise: mediaComCrise === null ? null : arredonda(mediaComCrise - base),
    deltaSemCrise: mediaSemCrise === null ? null : arredonda(mediaSemCrise - base),
    suficiente: com.length >= MIN_DIAS_POR_GRUPO && sem.length >= MIN_DIAS_POR_GRUPO,
  };
}
