import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const hookUrl = new URL('features/profile/usePdfExport.ts', root).href;
const repositoryUrl = new URL('repositories/local/crisisRepository.ts', root).href;
const stub = (code) => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true });
const stateKey = 'livo.test.report';
const state = {};
globalThis[Symbol.for(stateKey)] = state;
const files = new Map([['file:///report.pdf', 'printed PDF']]);
state.File = class {
  constructor(...parts) {
    this.uri = parts.join('/');
  }

  get exists() {
    return files.has(this.uri);
  }

  delete() {
    files.delete(this.uri);
  }

  copy(destination) {
    if (state.copyError) throw state.copyError;
    if (!this.exists || destination.exists) throw new Error('Invalid copy');
    files.set(destination.uri, files.get(this.uri));
  }
};

const testState = `globalThis[Symbol.for('${stateKey}')]`;

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@/db/owner' && context.parentURL === repositoryUrl) {
      return stub(`export const bancoDoUsuario = () => ${testState}.db`);
    }
    if (context.parentURL === hookUrl) {
      if (specifier === '@/repositories') return { url: repositoryUrl, shortCircuit: true };
      if (specifier === 'react') return stub('export const useState = (value) => [value, () => {}]');
      if (specifier === 'expo-file-system') {
        return stub(`export const Paths = { cache: 'file:///cache' }; export const File = ${testState}.File;`);
      }
      if (specifier === 'expo-print') {
        return stub(`export const printToFileAsync = (options) => { ${testState}.html = options.html; return { uri: 'file:///report.pdf' }; }`);
      }
      if (specifier === 'expo-sharing') {
        return stub(`export const shareAsync = (uri) => { ${testState}.shared = uri; }`);
      }
    }
    if (specifier.startsWith('@/')) {
      return next(new URL(specifier.slice(2) + '.ts', root).href, context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === new URL('types/crisis.ts', root).href) {
      const loaded = next(url, context);
      // Match the app compiler, which erases imports used only as types.
      const source = ts.transpileModule(String(loaded.source), {
        fileName: fileURLToPath(url),
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
      }).outputText;
      return { format: 'module', source, shortCircuit: true };
    }
    return next(url, context);
  },
});

let analytics;
let usePdfExport;
let migrations;
try {
  analytics = await import('../features/profile/reportAnalytics.ts');
  ({ usePdfExport } = await import('../features/profile/usePdfExport.ts'));
  ({ MIGRACOES: migrations } = await import('../db/schema.ts'));
} finally {
  hooks.deregister();
}

const { buildReportAnalytics, createReportPeriod } = analytics;
const date = (day, hour = 12) => new Date(2026, 10, day, hour);
const phase = (fields) => ({ sintomas: [], medicamentos: [], medicamentosLivres: [], fatores: [], ...fields });
const crisis = (id, inicioCrise, fases = [], fimCrise = null) => ({ id, inicioCrise, fimCrise, fases, enviado: false });
const weekPeriod = { desde: date(2), ate: date(22), months: 1 };

test('clamps days 29, 30 and 31 to the last day of the destination month', () => {
  for (const day of [29, 30, 31]) {
    const now = new Date(2026, 2, day, 14, 23, 12, 5);
    const period = createReportPeriod(1, now.getTime());
    assert.deepEqual(period.desde, new Date(2026, 1, 28, 14, 23, 12, 5));
    assert.deepEqual(period.ate, now);
  }
  assert.deepEqual(createReportPeriod(3, new Date(2024, 4, 31, 9).getTime()).desde, new Date(2024, 1, 29, 9));
  assert.deepEqual(createReportPeriod(12, new Date(2024, 1, 29, 9).getTime()).desde, new Date(2023, 1, 28, 9));
});

test('uses inclusive start-time limits and counts each eligible ID once', () => {
  const { desde, ate } = weekPeriod;
  const result = buildReportAnalytics([
    crisis('before', new Date(+desde - 1), [], date(4)),
    crisis('start', desde),
    crisis('start', date(9)),
    crisis('same-week', date(3)),
    crisis('end', ate, [], date(28)),
    crisis('after', new Date(+ate + 1)),
    crisis('future', date(30)),
    crisis('invalid', new Date(NaN)),
    crisis('missing', null),
  ], weekPeriod);
  assert.deepEqual(result.crises.map(({ id }) => id), ['start', 'same-week', 'end']);
  assert.deepEqual(result.timeline.map(({ key }) => key), ['2026-11-02', '2026-11-09', '2026-11-16']);
  assert.deepEqual(result.timeline.map(({ count }) => count), [2, 0, 1]);
  assert.equal(result.timeline.reduce((sum, bucket) => sum + bucket.count, 0), result.crises.length);
});

test('builds chronological calendar-month buckets across a year boundary', () => {
  const desde = new Date(2026, 10, 15);
  const ate = new Date(2027, 1, 15);
  const result = buildReportAnalytics([crisis('one', ate)], { desde, ate, months: 3 });
  assert.deepEqual(result.timeline.map(({ key, count }) => [key, count]), [
    ['2026-11', 0], ['2026-12', 0], ['2027-01', 0], ['2027-02', 1],
  ]);
});

test('returns empty chart data without eligible crises', () => {
  assert.deepEqual(buildReportAnalytics([], weekPeriod), {
    crises: [], timeline: [], symptoms: [], medications: [], factors: [],
  });
});

test('counts normalized catalog symptoms once per crisis and preserves official labels', () => {
  const result = buildReportAnalytics([
    crisis('one', date(3), [
      phase({ sintomas: [' luz   incomoda ', ' FOTOfobia ', 'fotofobia', '', '   ', null, 17] }),
      phase({ sintomas: ['fotofobia', 'nausea'] }),
    ]),
    crisis('two', date(5), [phase({ sintomas: ['FOTOFOBIA', 'Tontura'] })]),
    crisis('three', date(6), [phase({})]),
  ], weekPeriod);
  assert.deepEqual(result.symptoms, [
    { label: 'Luz incomoda', count: 2 },
    { label: 'Náusea', count: 1 },
    { label: 'Tontura', count: 1 },
  ]);
});

test('combines medication sources without conflating distinct names', () => {
  const result = buildReportAnalytics([
    crisis('one', date(3), [
      phase({ medicamentosLivres: [' DIPIRONA ', 'Novalgina', ' Nenhum ', ''] }),
      phase({ medicamentos: [' dipirona ', 'nenhum'], medicamentosLivres: ['dipirona', '  novalgina  '] }),
    ]),
    crisis('two', date(5), [phase({ medicamentosLivres: ['DIPIRONA', 'Magnésio   quelato'] })]),
    crisis('three', date(6), [phase({})]),
  ], weekPeriod);
  assert.deepEqual(result.medications, [
    { label: 'Dipirona', count: 2 },
    { label: 'Magnésio quelato', count: 1 },
    { label: 'Novalgina', count: 1 },
  ]);
});

test('deduplicates factors by crisis, breaks ties alphabetically and limits the ranking to five', () => {
  const result = buildReportAnalytics([
    crisis('one', date(3), [
      phase({ fatores: ['Pouco  sono', 'Zinco', 'Vento', 'Fome', 'Calor', 'Álcool', ' Ruído ', '', 44] }),
      phase({ fatores: [' pouco sono ', 'POUCO SONO'] }),
    ]),
    crisis('two', date(5), [phase({ fatores: ['POUCO SONO'] })]),
    crisis('three', date(6), [phase({})]),
  ], weekPeriod);
  assert.deepEqual(result.factors.map(({ label, count }) => [label.toLocaleLowerCase('pt-BR'), count]), [
    ['pouco sono', 2], ['álcool', 1], ['calor', 1], ['fome', 1], ['ruído', 1],
  ]);
});

test('export filters marked rows, escapes data and prints the same active crisis in the charts and history', async (t) => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  for (const migration of migrations) sqlite.exec(migration);
  state.db = { getAllAsync: (sql, params) => sqlite.prepare(sql).all(...params) };
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);

  const exportPdf = usePdfExport().exportPdf;
  await exportPdf(1, 'Paciente');
  assert.equal(Date.now.mock.callCount(), 1);
  assert.match(state.html, /Nenhuma crise registrada no período selecionado\./);
  assert.match(state.html, /Nenhum sintoma registrado\./);
  assert.match(state.html, /Nenhum medicamento registrado\./);
  assert.match(state.html, /Nenhum fator registrado\./);
  assert.doesNotMatch(state.html, /<svg|NaN|Infinity|width:\s*-/);

  const insertCrisis = sqlite.prepare('insert into crise_enxaqueca (id, inicio_crise, updated_at, synced, deleted_at) values (?, ?, ?, 0, ?)');
  const iso = new Date(now).toISOString();
  insertCrisis.run('active', iso, iso, null);
  insertCrisis.run('excluded', iso, iso, iso);
  insertCrisis.run('future', new Date(now + 1).toISOString(), iso, null);
  const insertPhase = sqlite.prepare(`insert into registro_crise
    (id, crise_id, intensidade_dor, regiao_dor, resumo, sintomas, medicamentos_livres, fatores, updated_at, deleted_at)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  insertPhase.run('active', 'active', 4, '<região>', '<resumo>', '["<sintoma>"]', '["<medicamento>"]', '["<fator>"]', iso, null);
  insertPhase.run('deleted', 'active', 10, null, 'FASE EXCLUÍDA', '["FASE EXCLUÍDA"]', '[]', '[]', iso, iso);
  insertPhase.run('parent', 'excluded', 10, null, 'CRISE EXCLUÍDA', '[]', '[]', '[]', iso, null);
  insertPhase.run('future', 'future', 10, null, 'CRISE FUTURA', '[]', '[]', '[]', iso, null);

  await exportPdf(1, `Ana & <B> " C '`);
  assert.match(state.html, /Ana &amp; &lt;B&gt; &quot; C &#39;/);
  for (const label of ['região', 'resumo', 'sintoma', 'medicamento', 'fator']) {
    assert.ok(state.html.includes(`&lt;${label}&gt;`));
    assert.ok(!state.html.includes(`<${label}>`));
  }
  assert.match(state.html, /<svg[\s\S]*<circle/);
  assert.match(state.html, /Histórico de Crises \(1\)/);
  assert.match(state.html, /Intensidade 4\/10/);
  assert.doesNotMatch(state.html, /EXCLUÍDA|CRISE FUTURA|NaN|Infinity|width:\s*-/);
  assert.match(state.shared, /^file:\/\/\/cache\/relatorio-.*\.pdf$/);

  insertCrisis.run('second', iso, iso, null);
  insertPhase.run('second', 'second', 4, null, null, '["<sintoma>", "Aura"]', '[]', '[]', iso, null);
  await exportPdf(1, 'Paciente');
  assert.match(state.html, /Histórico de Crises \(2\)/);
  assert.match(state.html, /width: 100%"><\/span><\/span>\s*<strong class="ranking-count">2<\/strong>/);
  assert.match(state.html, /width: 50%"><\/span><\/span>\s*<strong class="ranking-count">1<\/strong>/);
});

test('shares a sanitized PDF filename using the exact dates displayed in the report', async (t) => {
  state.db = { getAllAsync: () => [] };
  t.mock.method(Date, 'now', () => new Date(2026, 10, 30, 12).getTime());
  const { exportPdf } = usePdfExport();
  const cases = [
    ['Herik', 'Herik'],
    ['Herik Mario', 'Herik-Mario'],
    ['Hérik Mário', 'Herik-Mario'],
    ['  Hérik   Mário  ', 'Herik-Mario'],
    [' /\\Hérik:*?"<>|Mário-- ', 'Herik-Mario'],
    ['', 'Paciente'],
    [null, 'Paciente'],
    [' /:*? ', 'Paciente'],
  ];
  for (const [name, expected] of cases) {
    await exportPdf(3, name);
    assert.equal(state.shared, `file:///cache/relatorio-${expected}-30-08-2026-30-11-2026.pdf`);
    assert.equal(files.get(state.shared), 'printed PDF');
    assert.match(state.html, /Período: 30 de agosto de 2026 — 30 de novembro de 2026/);
  }
});

test('replaces a cached report with the same filename', async (t) => {
  state.db = { getAllAsync: () => [] };
  t.mock.method(Date, 'now', () => new Date(2026, 10, 30, 12).getTime());
  const { exportPdf } = usePdfExport();
  await exportPdf(3, 'Herik');
  const firstUri = state.shared;
  files.set(firstUri, 'stale PDF');
  await exportPdf(3, 'Herik');
  assert.equal(state.shared, firstUri);
  assert.equal(files.get(firstUri), 'printed PDF');
});

test('shares the original PDF when copying fails', async (t) => {
  state.db = { getAllAsync: () => [] };
  state.copyError = new Error('Cache indisponível');
  t.after(() => { delete state.copyError; });
  const warn = t.mock.method(console, 'warn', () => {});
  await usePdfExport().exportPdf(3, 'Herik');
  assert.equal(state.shared, 'file:///report.pdf');
  assert.equal(warn.mock.callCount(), 1);
});
