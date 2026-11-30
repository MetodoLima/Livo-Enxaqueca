import { toLocalDateString } from '@/lib/format';
import type { Crisis, Phase } from '@/repositories/types';
import { MEDICATIONS, SYMPTOMS, medicationLabel, symptomLabel } from '@/types/crisis';

export interface ReportPeriod {
  desde: Date;
  ate: Date;
  months: number;
}

export interface TimelinePoint {
  key: string;
  label: string;
  count: number;
}

export interface RankingItem {
  label: string;
  count: number;
}

type ChartLabel = { label: string; official: boolean };
type EligibleCrisis = Crisis & { inicioCrise: Date };

const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'short' });
const collator = new Intl.Collator('pt-BR');
const symptomsByLabel = new Map<string, string>(SYMPTOMS.map(({ label }) => [label.toLocaleLowerCase('pt-BR'), label]));
const medicationIds = new Set<string>(MEDICATIONS.map(({ id }) => id));
const symptomIds = new Set<string>(SYMPTOMS.map(({ id }) => id));

export function createReportPeriod(months: number, now: number): ReportPeriod {
  const ate = new Date(now);
  const desde = new Date(now);
  desde.setDate(1);
  desde.setMonth(desde.getMonth() - months);
  const lastDay = new Date(desde.getFullYear(), desde.getMonth() + 1, 0).getDate();
  desde.setDate(Math.min(ate.getDate(), lastDay));
  return { desde, ate, months };
}

function eligibleCrises(crises: readonly Crisis[], { desde, ate }: ReportPeriod): EligibleCrisis[] {
  const unique = new Map<string, EligibleCrisis>();
  for (const crisis of crises) {
    const start = crisis.inicioCrise;
    if (start && start >= desde && start <= ate && !unique.has(crisis.id)) {
      unique.set(crisis.id, { ...crisis, inicioCrise: start });
    }
  }
  return [...unique.values()];
}

function intervalStart(date: Date, weekly: boolean): Date {
  if (!weekly) return new Date(date.getFullYear(), date.getMonth(), 1);
  const daysSinceMonday = (date.getDay() + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSinceMonday);
}

function intervalKey(date: Date, weekly: boolean): string {
  const day = toLocalDateString(date);
  return weekly ? day : day.slice(0, 7);
}

function shortMonth(date: Date): string {
  return monthName.format(date).replace('.', '');
}

function weekLabel(start: Date, end: Date): string {
  const day = (date: Date) => String(date.getDate()).padStart(2, '0');
  const firstMonth = start.getMonth() === end.getMonth() ? '' : ` ${shortMonth(start)}`;
  return `${day(start)}${firstMonth}–${day(end)} ${shortMonth(end)}`;
}

function buildCrisisTimeline(crises: EligibleCrisis[], period: ReportPeriod): TimelinePoint[] {
  if (!crises.length) return [];
  const weekly = period.months === 1;
  const counts = new Map<string, number>();
  for (const crisis of crises) {
    const key = intervalKey(intervalStart(crisis.inicioCrise, weekly), weekly);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const timeline: TimelinePoint[] = [];
  for (let start = intervalStart(period.desde, weekly); start <= period.ate;) {
    const key = intervalKey(start, weekly);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    timeline.push({
      key,
      label: weekly ? weekLabel(start, end) : `${shortMonth(start)}/${key.slice(2, 4)}`,
      count: counts.get(key) ?? 0,
    });
    start = weekly
      ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7)
      : new Date(start.getFullYear(), start.getMonth() + 1, 1);
  }
  return timeline;
}

function literalLabel(label: string): ChartLabel {
  return { label, official: false };
}

function catalogSymptom(label: string, key: string): ChartLabel {
  const official = symptomIds.has(key) ? symptomLabel(key) : symptomsByLabel.get(key);
  return official ? { label: official, official: true } : literalLabel(label);
}

function catalogMedication(label: string, key: string): ChartLabel {
  return medicationIds.has(key) ? { label: medicationLabel(key), official: true } : literalLabel(label);
}

function compareLabels(left: string, right: string): number {
  return collator.compare(left, right) || (left < right ? -1 : Number(left > right));
}

function preferredLabel(current: ChartLabel | undefined, candidate: ChartLabel): ChartLabel {
  return !current || candidate.official ? candidate : current;
}

function collectLabels(
  target: Map<string, ChartLabel>,
  values: readonly unknown[],
  resolve: (label: string, key: string) => ChartLabel = literalLabel,
  ignoredKey?: string,
): void {
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const label = value.trim().replace(/\s+/g, ' ');
    const key = label.toLocaleLowerCase('pt-BR');
    if (!key || key === ignoredKey) continue;
    const resolved = resolve(label, key);
    const resolvedKey = resolved.label.toLocaleLowerCase('pt-BR');
    target.set(resolvedKey, preferredLabel(target.get(resolvedKey), resolved));
  }
}

function buildRanking(
  crises: EligibleCrisis[],
  collectPhase: (target: Map<string, ChartLabel>, phase: Phase) => void,
): RankingItem[] {
  const totals = new Map<string, ChartLabel & { count: number }>();
  for (const crisis of crises) {
    const perCrisis = new Map<string, ChartLabel>();
    for (const phase of crisis.fases) collectPhase(perCrisis, phase);
    for (const [key, candidate] of perCrisis) {
      const current = totals.get(key);
      totals.set(key, { ...preferredLabel(current, candidate), count: (current?.count ?? 0) + 1 });
    }
  }

  return [...totals.values()]
    .sort((a, b) => b.count - a.count || compareLabels(a.label, b.label))
    .slice(0, 5)
    .map(({ label, count }) => ({ label, count }));
}

export function buildReportAnalytics(input: readonly Crisis[], period: ReportPeriod) {
  const crises = eligibleCrises(input, period);
  return {
    crises,
    timeline: buildCrisisTimeline(crises, period),
    symptoms: buildRanking(crises, (labels, phase) => collectLabels(labels, phase.sintomas, catalogSymptom)),
    medications: buildRanking(crises, (labels, phase) => {
      collectLabels(labels, phase.medicamentos, catalogMedication, 'nenhum');
      collectLabels(labels, phase.medicamentosLivres, literalLabel, 'nenhum');
    }),
    factors: buildRanking(crises, (labels, phase) => collectLabels(labels, phase.fatores)),
  };
}
