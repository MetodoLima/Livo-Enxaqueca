import { crisisRepository, type Phase } from '@/repositories';
import { medicationLabel, symptomLabel } from '@/types/crisis';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { formatDuration, toLocalDateString } from '@/lib/format';
import { PDF_COLORS, pdfIntensityBackground } from '@/features/profile/pdfPresentation';
import {
  buildReportAnalytics,
  createReportPeriod,
  type RankingItem,
  type ReportPeriod,
  type TimelinePoint,
} from '@/features/profile/reportAnalytics';

const REGION_LABELS: Record<string, string> = {
  frontal: 'Frontal',
  temporal: 'Temporal',
  occipital: 'Occipital',
  atras_olhos: 'Atrás dos olhos',
  difusa: 'Difusa',
};

function formatDate(date: Date) {
  return date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

function formatDateTime(date: Date) {
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const NO_CRISES = 'Nenhuma crise registrada no período selecionado.';
const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]);
}

function textList(values: readonly unknown[]): string[] {
  return values.filter((value): value is string => typeof value === 'string' && value.trim() !== '');
}

function labelsHtml(values: string[]): string {
  return [...new Set(values)].map(escapeHtml).join(', ');
}

function timelineHtml(timeline: TimelinePoint[], weekly: boolean): string {
  if (!timeline.length) return `<div class="no-items">${NO_CRISES}</div>`;

  const left = 56;
  const right = 644;
  const top = 26;
  const bottom = 128;
  const largestCount = Math.max(...timeline.map(({ count }) => count));
  const tickStep = Math.max(1, Math.ceil(largestCount / 4));
  const maxTick = Math.ceil(largestCount / tickStep);
  const ceiling = Math.max(1, maxTick) * tickStep;
  const y = (count: number) => bottom - (count / ceiling) * (bottom - top);
  const points = timeline.map((point, index) => ({
    ...point,
    x: timeline.length === 1 ? (left + right) / 2 : left + index * (right - left) / (timeline.length - 1),
    y: y(point.count),
  }));
  const ticks = Array.from({ length: maxTick + 1 }, (_, index) => {
    const value = index * tickStep;
    return `<line x1="${left}" x2="${right}" y1="${y(value)}" y2="${y(value)}" stroke="${PDF_COLORS.line}" stroke-opacity="${value === 0 ? 1 : 0.35}"/>
      <text x="${left - 8}" y="${y(value) + 4}" text-anchor="end">${value}</text>`;
  }).join('');
  const line = points.length > 1
    ? `<polyline points="${points.map((point) => `${point.x},${point.y}`).join(' ')}" fill="none" stroke="${PDF_COLORS.pillText}" stroke-width="2.5"/>`
    : '';
  const markers = points.map((point) => `
    <circle cx="${point.x}" cy="${point.y}" r="3.5" fill="${PDF_COLORS.pillText}"/>
    <text x="${point.x}" y="${point.y - 8}" text-anchor="middle" font-weight="700">${point.count}</text>
    <text x="${point.x}" y="${bottom + 20}" text-anchor="middle">${escapeHtml(point.label)}</text>`).join('');

  return `<p class="chart-caption">Crises por ${weekly ? 'semana' : 'mês'}. Os intervalos nas extremidades podem ser parciais.</p>
    <svg class="timeline" xmlns="http://www.w3.org/2000/svg" width="700" height="158" viewBox="0 0 700 158" role="img" aria-label="Crises ao longo do tempo">
      <desc>${points.map(({ label, count }) => escapeHtml(`${label}: ${count}`)).join('; ')}</desc>
      <g font-size="11" fill="${PDF_COLORS.bodyText}">
        <line x1="${left}" x2="${left}" y1="${top}" y2="${bottom}" stroke="${PDF_COLORS.line}"/>
        ${ticks}${line}${markers}
      </g>
    </svg>`;
}

function rankingHtml(items: RankingItem[], emptyMessage: string): string {
  if (!items.length) return `<div class="no-items">${escapeHtml(emptyMessage)}</div>`;

  const maxCount = items[0].count;
  return `<p class="chart-caption">Número de crises com o item registrado</p>
    ${items.map(({ label, count }) => `
      <div class="ranking-row">
        <span>${escapeHtml(label)}</span>
        <span class="ranking-track" aria-hidden="true"><span class="ranking-bar" style="width: ${(count / maxCount) * 100}%"></span></span>
        <strong class="ranking-count">${count}</strong>
      </div>`).join('')}`;
}

function hasIntensity(value: number | null): value is number {
  return value !== null && Number.isFinite(value);
}

function historyHtml(fases: Phase[], inicio: Date, fim: Date | null): string {
  const maxIntensity = fases.map((fase) => fase.intensidadeDor).filter(hasIntensity)
    .reduce((max, value) => Math.max(max, value), -1);
  const sintomas = labelsHtml(fases.flatMap((fase) => textList(fase.sintomas).map(symptomLabel)));
  const medicamentos = labelsHtml(fases.flatMap((fase) => [
    ...textList(fase.medicamentos).map(medicationLabel),
    ...textList(fase.medicamentosLivres),
  ]));
  const fatores = labelsHtml(fases.flatMap((fase) => textList(fase.fatores)));
  const regioes = labelsHtml(fases.flatMap((fase) => fase.regiaoDor
    ? [Object.hasOwn(REGION_LABELS, fase.regiaoDor) ? REGION_LABELS[fase.regiaoDor] : fase.regiaoDor]
    : []));
  const resumo = fases.find((fase) => fase.resumo)?.resumo;
  const color = pdfIntensityBackground(maxIntensity);

  return `
      <div class="crisis-item">
        <div class="crisis-header">
          <div>
            <div class="crisis-date">${escapeHtml(formatDateTime(inicio))}</div>
            <div class="crisis-duration">Duração: ${escapeHtml(formatDuration(inicio, fim))}</div>
          </div>
          ${maxIntensity >= 0 ? `<div class="intensity-badge" style="background:${color}">Intensidade ${maxIntensity}/10</div>` : ''}
        </div>
        ${regioes ? `<div class="crisis-row"><strong>Localização:</strong> ${regioes}</div>` : ''}
        ${sintomas ? `<div class="crisis-row"><strong>Sintomas:</strong> ${sintomas}</div>` : ''}
        ${medicamentos ? `<div class="crisis-row"><strong>Medicamentos:</strong> ${medicamentos}</div>` : ''}
        ${fatores ? `<div class="crisis-row"><strong>Fatores registrados:</strong> ${fatores}</div>` : ''}
        ${resumo ? `<div class="crisis-row resumo">${escapeHtml(resumo)}</div>` : ''}
      </div>`;
}

function validEnd(date: Date | null): Date | null {
  return date && Number.isFinite(date.getTime()) ? date : null;
}

function buildHtml(report: ReturnType<typeof buildReportAnalytics>, userName: string, period: ReportPeriod): string {
  const { crises, timeline, symptoms, medications, factors } = report;
  const { desde, ate, months } = period;
  const total = crises.length;

  const intensities = crises.flatMap((crisis) => crisis.fases.map((fase) => fase.intensidadeDor)).filter(hasIntensity);
  const avgIntensity = intensities.length
    ? (intensities.reduce((sum, value) => sum + value, 0) / intensities.length).toFixed(1)
    : '—';

  const durations = crises.flatMap(({ inicioCrise, fimCrise }) => {
    const end = validEnd(fimCrise);
    return end ? [(end.getTime() - inicioCrise.getTime()) / 3_600_000] : [];
  });
  const avgDuration = durations.length
    ? (durations.reduce((sum, hours) => sum + hours, 0) / durations.length).toFixed(1)
    : '—';

  const crisesPerMonth = months > 0 ? (total / months).toFixed(1) : '—';
  const crisisRows = crises.map(({ fases, inicioCrise, fimCrise }) =>
    historyHtml(fases, inicioCrise, validEnd(fimCrise))).join('');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Helvetica Neue', Arial, sans-serif; background: ${PDF_COLORS.page}; color: ${PDF_COLORS.bodyText}; padding: 28px; font-size: 13px; line-height: 1.5; }
  .header { background: ${PDF_COLORS.header}; color: ${PDF_COLORS.headerText}; padding: 24px 28px; border-radius: 12px; margin-bottom: 28px; }
  .app-name { font-size: 26px; font-weight: 700; color: ${PDF_COLORS.brand}; letter-spacing: 1px; }
  .report-subtitle { font-size: 14px; color: ${PDF_COLORS.headerMuted}; margin-top: 4px; }
  .header-meta { margin-top: 14px; font-size: 11px; color: ${PDF_COLORS.headerMuted}; display: flex; flex-wrap: wrap; gap: 16px; }
  .section { margin-bottom: 28px; }
  .section-title { font-size: 12px; font-weight: 700; color: ${PDF_COLORS.bodyText}; text-transform: uppercase; letter-spacing: 0.6px; border-bottom: 2px solid ${PDF_COLORS.brand}; padding-bottom: 6px; margin-bottom: 14px; }
  .stats-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
  .stat-card { background: ${PDF_COLORS.statCard}; border: 1px solid ${PDF_COLORS.line}; border-radius: 10px; padding: 14px 10px; text-align: center; }
  .stat-value { font-size: 22px; font-weight: 700; color: ${PDF_COLORS.bodyText}; }
  .stat-label { font-size: 10px; color: ${PDF_COLORS.statLabel}; margin-top: 2px; text-transform: uppercase; letter-spacing: 0.3px; }
  .chart-section { break-inside: avoid; page-break-inside: avoid; }
  .chart-caption { font-size: 11px; color: ${PDF_COLORS.subtleText}; margin-bottom: 8px; }
  .timeline { display: block; width: 100%; height: auto; }
  .ranking-row { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr) minmax(30px, auto); align-items: center; gap: 12px; margin-bottom: 6px; font-size: 12px; overflow-wrap: anywhere; }
  .ranking-track { height: 10px; display: block; border: 1px solid ${PDF_COLORS.line}; border-radius: 3px; overflow: hidden; }
  .ranking-bar { display: block; height: 100%; background: ${PDF_COLORS.pillText}; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .ranking-count { text-align: right; }
  .no-items { font-size: 12px; color: ${PDF_COLORS.subtleText}; font-style: italic; }
  .crisis-item { border: 1px solid ${PDF_COLORS.line}; border-radius: 10px; padding: 14px; margin-bottom: 10px; background: ${PDF_COLORS.card}; }
  .crisis-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; }
  .crisis-date { font-size: 13px; font-weight: 700; color: ${PDF_COLORS.bodyText}; }
  .crisis-duration { font-size: 11px; color: ${PDF_COLORS.subtleText}; margin-top: 2px; }
  .intensity-badge { color: ${PDF_COLORS.badgeText}; padding: 4px 10px; border-radius: 12px; font-size: 11px; font-weight: 700; white-space: nowrap; }
  .crisis-row { margin-top: 5px; font-size: 11px; color: ${PDF_COLORS.subtleText}; }
  .crisis-row strong { color: ${PDF_COLORS.bodyText}; }
  .resumo { color: ${PDF_COLORS.subtleText}; font-style: italic; margin-top: 8px; padding-top: 8px; border-top: 1px solid ${PDF_COLORS.line}; }
  .no-data { text-align: center; padding: 32px; color: ${PDF_COLORS.subtleText}; font-style: italic; }
  .footer { margin-top: 36px; padding-top: 14px; border-top: 1px solid ${PDF_COLORS.line}; font-size: 10px; color: ${PDF_COLORS.subtleText}; text-align: center; }
</style>
</head>
<body>
  <div class="header">
    <div class="app-name">LIVO</div>
    <div class="report-subtitle">Relatório de Crises de Enxaqueca</div>
    <div class="header-meta">
      <span>Paciente: ${escapeHtml(userName)}</span>
      <span>Período: ${escapeHtml(formatDate(desde))} — ${escapeHtml(formatDate(ate))}</span>
      <span>Gerado em: ${escapeHtml(formatDateTime(ate))}</span>
    </div>
  </div>

  <div class="section">
    <div class="section-title">Resumo do Período</div>
    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-value">${total}</div>
        <div class="stat-label">Total de crises</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${crisesPerMonth}</div>
        <div class="stat-label">Crises por mês</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${avgIntensity}</div>
        <div class="stat-label">Intensidade média</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${avgDuration === '—' ? '—' : avgDuration + 'h'}</div>
        <div class="stat-label">Duração média</div>
      </div>
    </div>
  </div>

  <div class="section chart-section">
    <h2 class="section-title">Crises ao longo do tempo</h2>
    ${timelineHtml(timeline, months === 1)}
  </div>

  <div class="section chart-section">
    <h2 class="section-title">Sintomas mais frequentes</h2>
    ${rankingHtml(symptoms, 'Nenhum sintoma registrado.')}
  </div>

  <div class="section chart-section">
    <h2 class="section-title">Medicamentos mais registrados durante crises</h2>
    ${rankingHtml(medications, 'Nenhum medicamento registrado.')}
  </div>

  <div class="section chart-section">
    <h2 class="section-title">Fatores mais registrados</h2>
    ${rankingHtml(factors, 'Nenhum fator registrado.')}
  </div>

  <div class="section">
    <div class="section-title">Histórico de Crises (${total})</div>
    ${total === 0 ? `<div class="no-data">${NO_CRISES}</div>` : crisisRows}
  </div>

  <div class="footer">
    Gerado pelo aplicativo Livo • ${escapeHtml(formatDate(ate))} • Este documento é apenas informativo e não substitui orientação médica profissional.
  </div>
</body>
</html>`;
}

function filenameSegment(name: string): string {
  return name.trim()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '') || 'Paciente';
}

function filenameDate(date: Date): string {
  return toLocalDateString(date).split('-').reverse().join('-');
}

function namedPdfUri(uri: string, userName: string, { desde, ate }: ReportPeriod): string {
  try {
    const filename = `relatorio-${filenameSegment(userName)}-${filenameDate(desde)}-${filenameDate(ate)}.pdf`;
    const source = new File(uri);
    const destination = new File(Paths.cache, filename);
    if (destination.uri === source.uri) return uri;
    if (destination.exists) destination.delete();
    source.copy(destination);
    return destination.uri;
  } catch {
    console.warn('Não foi possível copiar o PDF com o nome do relatório. Compartilhando o arquivo original.');
    return uri;
  }
}

export function usePdfExport() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const exportPdf = async (months: number, userName: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const period = createReportPeriod(months, Date.now());
      const crises = await crisisRepository.list({
        desde: period.desde,
        ate: period.ate,
        ordem: 'desc',
        excluirDeletados: true,
      });
      const report = buildReportAnalytics(crises, period);
      const patientName = userName ?? 'Paciente';
      const html = buildHtml(report, patientName, period);

      const { uri } = await Print.printToFileAsync({ html, base64: false });
      await Sharing.shareAsync(namedPdfUri(uri, patientName, period), {
        mimeType: 'application/pdf',
        dialogTitle: 'Exportar relatório de crises',
        UTI: 'com.adobe.pdf',
      });
    } catch (err: any) {
      setError(err?.message ?? 'Erro ao gerar PDF');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  return { exportPdf, loading, error };
}
