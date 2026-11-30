import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compararComBaseline,
  diasComCrise,
  historicoInsuficiente,
  lerFaixaFrequencia,
  sonoPorTipoDeDia,
} from '../features/insights/baseline.ts';

test('reads the setup frequency label into a range', () => {
  assert.deepEqual(lerFaixaFrequencia('5 - 9 dias'), { min: 5, max: 9 });
  assert.equal(lerFaixaFrequencia('15 dias ou mais').max, Infinity);
  assert.equal(lerFaixaFrequencia('Não sei'), null);
  assert.equal(lerFaixaFrequencia(null), null);
});

test('compares the last 30 days against the setup range', () => {
  const faixa = { min: 5, max: 9 };
  assert.deepEqual(compararComBaseline(7, faixa), { direction: 'stable', pct: 0 });
  assert.deepEqual(compararComBaseline(12, faixa), { direction: 'up', pct: 33 });
  assert.deepEqual(compararComBaseline(2, faixa), { direction: 'down', pct: 60 });
  const aberta = lerFaixaFrequencia('15 dias ou mais');
  assert.equal(compararComBaseline(40, aberta).direction, 'stable');
  assert.deepEqual(compararComBaseline(9, aberta), { direction: 'down', pct: 40 });
});

test('flags short history as insufficient', () => {
  const agora = new Date(2026, 10, 30);
  assert.equal(historicoInsuficiente(null, agora), true);
  assert.equal(historicoInsuficiente(new Date(2026, 10, 1), agora), true);
  assert.equal(historicoInsuficiente(new Date(2026, 8, 1), agora), false);
});

test('expands a crisis into every local day it covers', () => {
  const dias = diasComCrise([
    { inicio: new Date(2026, 10, 3, 22, 0), fim: new Date(2026, 10, 5, 2, 0) },
    { inicio: new Date(2026, 10, 10, 8, 0), fim: null },
    { inicio: null, fim: null },
  ]);
  assert.deepEqual([...dias].sort(), ['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-10']);
});

test('splits sleep by crisis days and compares with the baseline', () => {
  const dias = new Set(['2026-11-01', '2026-11-02', '2026-11-03']);
  const registros = [
    { data: '2026-11-01', horas: 5 },
    { data: '2026-11-02', horas: 6 },
    { data: '2026-11-03', horas: 4 },
    { data: '2026-11-05', horas: 8 },
    { data: '2026-11-06', horas: 7 },
    { data: '2026-11-07', horas: 7.5 },
  ];
  const r = sonoPorTipoDeDia(registros, dias, 7);
  assert.equal(r.mediaComCrise, 5);
  assert.equal(r.mediaSemCrise, 7.5);
  assert.equal(r.deltaComCrise, -2);
  assert.equal(r.deltaSemCrise, 0.5);
  assert.equal(r.suficiente, true);

  const pouco = sonoPorTipoDeDia(registros.slice(0, 4), dias, 7);
  assert.equal(pouco.suficiente, false);
});
