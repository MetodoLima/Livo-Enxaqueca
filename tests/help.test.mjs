import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FAQ, TUTORIAL_STEPS, PAGE_TUTORIALS, RECORD_TUTORIAL_STEPS, getFaqCategory } from '../features/help/helpContent.ts';
import {
  canOfferTutorial, nextTutorialState, readTutorialState, tutorialKey, tutorialStartStep,
} from '../features/help/tutorialStorage.ts';

test('loads versioned progress for the current account', async () => {
  assert.equal(tutorialKey('a'), 'livo:tutorial:v1:a');
  assert.notEqual(tutorialKey('a'), tutorialKey('b'));
  const read = (value) => readTutorialState('a', async (key) => {
    assert.equal(key, tutorialKey('a'));
    return value;
  });
  assert.deepEqual(await read(null), { status: 'never_started' });
  for (const progress of [{ status: 'in_progress', step: 2 }, { status: 'in_progress', step: 8 }, { status: 'skipped' }, { status: 'completed' }]) {
    assert.deepEqual(await read(JSON.stringify(progress)), progress);
  }
  for (const invalid of ['bad', 'null', '{"status":"unknown"}', '{"status":"in_progress","step":9}']) {
    assert.equal(await read(invalid), null);
  }
  assert.equal(await readTutorialState('a', async () => { throw new Error('read failed'); }), null);
});

test('advances, returns, closes, skips and completes without leaving valid steps', () => {
  const n = (step, action) => nextTutorialState(step, action);
  assert.deepEqual(n(0, 'next'), { status: 'in_progress', step: 1 });
  assert.deepEqual(n(1, 'back'), { status: 'in_progress', step: 0 });
  assert.deepEqual(n(0, 'back'), { status: 'in_progress', step: 0 });
  assert.deepEqual(n(2, 'close'), { status: 'in_progress', step: 2 });
  assert.deepEqual(n(2, 'skip'), { status: 'skipped' });
  assert.deepEqual(n(6, 'next'), { status: 'in_progress', step: 7 });
  assert.deepEqual(n(8, 'next'), { status: 'completed' });
  assert.deepEqual(n(8, 'close'), { status: 'in_progress', step: 8 });
  assert.equal(n(9, 'next'), null);
  for (const status of ['never_started', 'in_progress', 'skipped', 'completed']) {
    assert.equal(tutorialStartStep({ status, step: 2 }), status === 'in_progress' ? 2 : 0);
  }
  assert.equal(tutorialStartStep({ status: 'in_progress', step: -1 }), 0);
});

test('only offers automatically after an observed setup and in a safe state', () => {
  const ready = {
    authenticated: true, setupCompleted: true, observedSetup: true, homeReady: true,
    unlocked: true, crisisReady: true, hasActiveCrisis: false, progress: { status: 'never_started' },
  };
  assert.equal(canOfferTutorial(ready), true);
  for (const key of ['authenticated', 'setupCompleted', 'observedSetup', 'homeReady', 'unlocked', 'crisisReady']) {
    assert.equal(canOfferTutorial({ ...ready, [key]: false }), false, key);
  }
  assert.equal(canOfferTutorial({ ...ready, hasActiveCrisis: true }), false);
  for (const progress of [undefined, null, { status: 'skipped' }, { status: 'completed' }, { status: 'in_progress', step: 1 }]) {
    assert.equal(canOfferTutorial({ ...ready, progress }), false);
  }
});

test('contains six FAQ categories, 25 answers and nine ordered tutorial steps', () => {
  assert.deepEqual(FAQ.map(({ id }) => id), ['account', 'crises', 'daily-history', 'insights', 'data', 'preferences']);
  assert.deepEqual(FAQ.map(({ items }) => items.length), [2, 7, 3, 4, 4, 5]);
  const entries = [...FAQ, ...FAQ.flatMap(({ items }) => items), ...Object.values(PAGE_TUTORIALS).flat()];
  assert.equal(new Set(entries.map(({ id }) => id)).size, entries.length);
  for (const { title, items } of FAQ) {
    assert.ok(title.trim());
    for (const { question, answer } of items) {
      assert.ok(question.trim());
      assert.ok(answer.trim());
    }
  }
  assert.deepEqual(TUTORIAL_STEPS.map(({ id }) => id), ['home-mood', 'home-note', 'home-send', 'home-habits', 'home-crisis', 'home-tabs', 'home-history', 'home-insights', 'home-profile']);
  assert.ok(TUTORIAL_STEPS.every(({ title, instruction, target }) => title.trim() && instruction.trim() && target.trim()));
});

test('keeps page tours and FAQ categories independent', () => {
  assert.deepEqual(PAGE_TUTORIALS.record.map(({ id }) => id), ['record-time-start', 'record-time-end', 'record-intensity', 'record-location', 'record-symptoms', 'record-medication']);
  assert.deepEqual(PAGE_TUTORIALS.active.map(({ id }) => id), ['active-edit', 'active-phase', 'active-end', 'active-finish']);
  assert.deepEqual(RECORD_TUTORIAL_STEPS.map(({ formStep }) => formStep), [1, 1, 2, 3, 4, 5]);
  assert.deepEqual(PAGE_TUTORIALS.history.map(({ id }) => id), ['history-month', 'history-day', 'history-summary']);
  assert.deepEqual(PAGE_TUTORIALS.insights.map(({ id }) => id), [
    'insights-frequency', 'insights-intensity', 'insights-duration', 'insights-trend',
    'insights-factors', 'insights-symptoms', 'insights-medications',
  ]);
  assert.doesNotMatch(PAGE_TUTORIALS.insights[4].instruction, /caus|provoca|diagnóstic/i);
  assert.doesNotMatch(PAGE_TUTORIALS.insights[6].instruction, /efic|melhor|recomend/i);
  assert.deepEqual(getFaqCategory('daily-history').items.map(({ id }) => id), ['daily-entry', 'voice', 'find-date']);
  assert.equal(getFaqCategory('unknown'), undefined);
  assert.deepEqual(nextTutorialState(4, 'next', 5), { status: 'completed' });
});

test('previewing record steps cannot update the draft or advance the real form', async () => {
  const { recordFormActions } = await import('../features/help/tutorialStorage.ts');
  const effects = [];
  const update = (patch) => effects.push(patch);
  const next = () => effects.push('next');
  const preview = recordFormActions(true, update, next);
  preview.onChange({ intensity: 4 });
  preview.onNext();
  assert.deepEqual(effects, []);
  const form = recordFormActions(false, update, next);
  form.onChange({ intensity: 4 });
  form.onNext();
  assert.deepEqual(effects, [{ intensity: 4 }, 'next']);
});


test('shows a text heading before the FAQ category links', () => {
  const screen = readFileSync(new URL('../features/help/HelpScreen.tsx', import.meta.url), 'utf8');
  assert.match(screen, /<Text[^>]*accessibilityRole="header"[^>]*>Perguntas frequentes<\/Text>\s*\{FAQ\.map/);
});

test('locks double taps and invalidates pending measurements on next, back and close', async () => {
  const { createTutorialTransition } = await import('../features/help/tutorialTransition.ts');
  const gate = createTutorialTransition();
  const first = gate.begin('first');
  assert.equal(gate.take('first'), false);
  assert.equal(gate.settle(first), true);
  assert.equal(gate.take('first'), true);
  assert.equal(gate.take('first'), false);
  const second = gate.begin('second');
  assert.equal(gate.isCurrent(first), false);
  assert.equal(gate.settle(first), false);
  const back = gate.begin('first');
  assert.equal(gate.settle(second), false);
  assert.equal(gate.settle(back), true);
  assert.equal(gate.take('first'), true);
  gate.cancel();
  assert.equal(gate.settle(back), false);
});

test('stabilization exhausts its frame budget even if no measurement returns', async () => {
  const { createMeasurementBudget, MEASUREMENT_FRAME_LIMIT } = await import('../features/help/tutorialTransition.ts');
  const budget = createMeasurementBudget();
  for (let frame = 0; frame < MEASUREMENT_FRAME_LIMIT; frame++) assert.equal(budget(), true);
  assert.equal(budget(), false);
  assert.equal(budget(), false);
});

test('tutorial steps leave close and navigation outside the emergency scroll area', () => {
  const overlay = readFileSync(new URL('../features/help/TutorialOverlay.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(overlay, /title="Pular"/);
  assert.match(overlay, /title="Já sei usar o Livo"[^\n]+handleAction\('skip'\)/);
  assert.match(overlay, /accessibilityLabel="Fechar tutorial"[^\n]+handleAction\('close'\)/);
  const scrollStart = overlay.indexOf('<ScrollView keyboardShouldPersistTaps');
  const scrollEnd = overlay.indexOf('</ScrollView>', scrollStart);
  assert.ok(scrollStart >= 0 && scrollEnd > scrollStart);
  assert.match(overlay, /sampled\.tooltipHeight > panel\.height/);
  assert.match(overlay.slice(scrollStart, scrollEnd), /Role para ler o restante/);
  assert.doesNotMatch(overlay.slice(scrollStart, scrollEnd), /<Button/);
  assert.match(overlay.slice(scrollEnd), /title="Voltar"[\s\S]+styles\.nextAction[\s\S]+\? 'Concluir' : 'Próximo'[\s\S]+handleAction\('next'\)/);
});
