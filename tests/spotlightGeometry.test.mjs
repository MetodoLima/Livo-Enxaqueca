import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutSpotlight, toSurface, sameGeometry } from '../features/help/spotlightGeometry.ts';

const viewport = { x: 17, y: 43, width: 360, height: 640 };
const safe = { x: 17, y: 70, width: 360, height: 593 };
const tabBar = { x: 17, y: 590, width: 360, height: 93 };
const target = (y, height = 48, x = 110) => ({ x, y, width: 110, height });
const run = (anchor, height = 150, options = {}) =>
  layoutSpotlight({ viewport, safe, target: anchor, tooltipHeight: height, ...options });

function invariants({ spotlight, tooltip }, usableBottom = 663) {
  assert.ok(tooltip.y >= safe.y);
  assert.ok(tooltip.y + tooltip.height <= usableBottom);
  if (!spotlight) return;
  const local = toSurface(spotlight, viewport);
  assert.ok(local.x >= 0 && local.y >= 0);
  assert.ok(local.x + local.width <= viewport.width);
  assert.ok(local.y + local.height <= viewport.height);
  assert.ok(tooltip.y + tooltip.height <= spotlight.y || tooltip.y >= spotlight.y + spotlight.height);
}

test('uses shared window coordinates and converts once at the surface', () => {
  const result = run(target(90));
  assert.deepEqual(result.spotlight, { x: 102, y: 82, width: 126, height: 64 });
  assert.deepEqual(toSurface(result.spotlight, viewport), { x: 85, y: 39, width: 126, height: 64 });
  assert.equal(result.side, 'below');
  invariants(result);
});

test('prefers below even when there is more space above and both fit', () => {
  assert.equal(run(target(395), 95).side, 'below');
  assert.equal(run(target(580)).side, 'above');
  assert.equal(run(target(72)).side, 'below');
});

test('respects Safe Area and real tab bar while highlighting tab targets', () => {
  const result = run(target(595), 120, { tabBar });
  assert.equal(result.side, 'above');
  assert.ok(result.spotlight);
  invariants(result, 590);
});

test('uses the safe area for exceptionally tall instructions', () => {
  const result = run(target(320), 800);
  assert.equal(result.spotlight, null);
  assert.equal(result.tooltip.height, safe.height - 24);
  invariants(result);
});

test('requests reposition before compact layout and clears partial or invalid hits', () => {
  const scroll = { x: 17, y: 90, width: 360, height: 470 };
  const partial = run(target(535), 150, { scroll });
  assert.equal(partial.spotlight, null);
  assert.ok(partial.scrollTargetY < 535);
  const reposition = run(target(345), 295, { scroll });
  assert.notEqual(reposition.scrollTargetY, null);
  for (const invalid of [null, target(NaN), target(800), target(89, 20), target(300, 0)]) {
    const result = run(invalid, 120, { scroll });
    assert.equal(result.spotlight, null);
    invariants(result);
  }
  assert.equal(run(target(72, 610)).spotlight, null);
});

test('clips padding at safe boundaries and points from tooltip toward target', () => {
  const below = run(target(70, 30, 17));
  assert.equal(below.spotlight.y, safe.y);
  assert.equal(below.spotlight.x, safe.x);
  assert.equal(below.arrow.direction, 'up');
  assert.equal(below.arrow.tipY, below.spotlight.y + below.spotlight.height);
  assert.ok(below.arrow.x >= below.tooltip.x);
  const above = run(target(620, 30));
  assert.equal(above.arrow.direction, 'down');
  assert.equal(above.arrow.tipY, above.spotlight.y);
  invariants(above);
});

test('compares native measurements with pixel tolerance, including tab and viewport', () => {
  const a = { viewport, safe, tabBar, target: target(140), scroll: null };
  assert.ok(sameGeometry(a, { ...a, target: target(140.4) }, 0.5));
  assert.ok(!sameGeometry(a, { ...a, target: target(145) }, 0.5));
  assert.ok(!sameGeometry(a, { ...a, tabBar: { ...tabBar, y: 580 } }, 0.5));
});

test('large text and reduced viewport keep the whole scrollable box above system navigation', () => {
  const small = { x: 12, y: 100, width: 276, height: 330 };
  const inset = { x: 20, y: 128, width: 260, height: 278 };
  const bar = { x: 12, y: 350, width: 276, height: 80 };
  const result = layoutSpotlight({
    viewport: small, safe: inset, tabBar: bar,
    target: { x: 52, y: 340, width: 90, height: 44 }, tooltipHeight: 920,
  });
  assert.equal(result.spotlight, null);
  assert.ok(result.tooltip.x >= inset.x);
  assert.ok(result.tooltip.x + result.tooltip.width <= inset.x + inset.width);
  assert.ok(result.tooltip.y >= inset.y);
  assert.ok(result.tooltip.y + result.tooltip.height < bar.y);
  assert.equal(result.arrow, null);
});

test('brings the hour explanation closer without shifting the spotlight or other steps', () => {
  const anchor = target(140, 125);
  const standard = run(anchor, 150);
  const hours = run(anchor, 150, { tooltipGap: 8 });
  assert.equal(hours.side, 'below');
  assert.deepEqual(hours.spotlight, standard.spotlight);
  assert.equal(hours.tooltip.y, standard.tooltip.y - 4);
  assert.equal(hours.tooltip.height, 150);
  invariants(hours);
});

test('gives a large target a complete explanation when neither side alone fits', () => {
  const anchor = target(160, 412);
  const result = run(anchor, 154);
  assert.equal(result.tooltip.height, 154);
  assert.equal(result.spotlight.height, anchor.height + 16);
  assert.equal(result.arrow, null);
  assert.ok(result.tooltip.y >= safe.y);
  assert.ok(result.tooltip.y + result.tooltip.height <= safe.y + safe.height);
});

test('uses the actual visible portion of a list taller than its scroll view', () => {
  const scroll = { x: 17, y: 144, width: 360, height: 380 };
  const result = run(target(195, 850), 148, { scroll });
  assert.equal(result.tooltip.height, 148);
  assert.equal(result.spotlight.y + result.spotlight.height, scroll.y + scroll.height);
  assert.ok(result.spotlight.height >= scroll.y + scroll.height - 195);
  assert.ok(result.scrollTargetY > 195);
});

test('uses the full safe area before falling back to internal scroll', () => {
  const result = run(target(320), 320);
  assert.equal(result.tooltip.height, 320);
  assert.ok(run(target(320), 800).tooltip.height < 800);
});
