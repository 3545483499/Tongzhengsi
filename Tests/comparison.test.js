'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../Web/series.js');
require('../Web/reports.js');
require('../Web/comparison.js');
const { groups, measure, previous, localDay, validN } = TZSComparison;

function data() {
  const x = ['2024-02-26', '2024-02-28', '2024-02-29', '2024-03-01', '2024-03-02'];
  const series = [
    { name: '甲', unit: '分', values: [0, 2, null, 4, 90] },
    { name: '乙', unit: '分', values: [5, null, 3, 0, 90] },
    { name: '丙', unit: '分', values: [9, 2, 2, 3, 90] },
    { name: '丁', unit: '分', values: [0, 0, 0, 0, 0] },
  ];
  const group = {
    title: '读数', indices: [0, 1, 2, 3],
    comparison: { label: '来源标注', order: 1, digits: 2, note: '说明' },
    cells: x.map((_, i) => series.map(s => s.values[i] === null ? null : { note: 'n', samples: 1 })),
    estimates: [{ date: x[2], cells: [{ value: 80, note: '试算' }, null, null, null] }],
  };
  group.cells[2][2].samples = 0; // Displayed historic window. No fresh measurement.
  return {
    id: 'data', x, series,
    report: { panels: [{ kind: 'trend', title: '趋势', caption: '', width: 2, dailyTicks: true, groups: [group] }] },
  };
}
const validate = d => TZSReports.validate(d.report, d);
function choices() {
  const d = data();
  validate(d);
  TZSReports.freeze(d);
  return groups([d])[0];
}

test('only explicit metadata enables a group, independent of names, without changing its structure', () => {
  const raw = data(), old = data(), newer = data();
  delete raw.report;
  const g = old.report.panels[0].groups[0];
  delete g.comparison;
  for (const row of g.cells) for (const cell of row) if (cell) delete cell.samples;
  validate(old);
  assert.deepEqual(groups([raw, old]), []);
  TZSReports.validate(newer.report, newer, old.report);
  const d = data();
  d.id = 'new';
  d.report.panels[0].groups[0].comparison.order = 0;
  assert.deepEqual(groups([newer, d]).map(g => g.d.id), ['new', 'data']);
  assert.equal(newer.report.panels.length, 1);
});

test('yesterday is the exact calendar day, never the latest row or a projection', () => {
  const x = choices();
  const rows = measure(x, '2024-03-01', 'day', 5);
  assert.deepEqual(rows.map(r => r.delta), [null, -3, null, 0]);
  assert.equal(rows[0].count, 0);
  assert.equal(rows[1].value, 0);
  assert.equal(rows[1].base, 3);
  assert.equal(rows[3].base, 0);
  assert.deepEqual(measure(x, '2024-02-28', 'day', 5).map(r=>r.delta), [null,null,null,null]);
  assert.deepEqual(measure(x, '2024-02-29', 'day', 5).map(r=>r.value), [null,3,null,0]);
  assert.equal(measure(x, '2024-02-27', 'day', 5)[0].value, null);
  assert.equal(measure(x, '2024-02-27', 'day', 5)[0].base, 0);
});

test('each series uses the previous N valid samples, with counts and no current or future leakage', () => {
  const x = choices();
  const pre = JSON.stringify(x.d);
  const rows = measure(x, '2024-03-01', 'mean', 5);
  assert.deepEqual(rows.map(r=>r.count), [2,2,2,3]);
  assert.deepEqual(rows.map(r=>r.base), [1,4,5.5,0]);
  assert.deepEqual(rows.map(r=>r.delta), [3,-4,-2.5,0]);
  assert.equal(rows[0].first, '2024-02-26');
  assert.equal(rows[0].last, '2024-02-28');
  assert.deepEqual(measure(x, '2024-03-01', 'mean', 1).map(r=>r.base), [2,3,2,0]);
  assert.deepEqual(measure(x, '2024-02-26', 'mean', 1).map(r=>r.delta), [null,null,null,null]);
  assert.equal(measure(x, '2024-03-03', 'mean', 10)[0].delta, null);
  assert.equal(JSON.stringify(x.d), pre);
});

test('local today, month boundaries and repeated dates', () => {
  assert.equal(localDay(new Date(2026,11,31,0,1)), '2026-12-31');
  assert.equal(previous('2024-03-01'), '2024-02-29');
  assert.equal(previous('2025-03-01'), '2025-02-28');
  assert.equal(previous('2025-01-01'), '2024-12-31');
  const d = data();
  delete d.report.panels[0].groups[0].estimates;
  d.x[4] = d.x[3];
  validate(d);
  const x = groups([d])[0];
  assert.equal(measure(x, d.x[3], 'mean', 2)[0].value, 90);
  assert.equal(measure(x, d.x[3], 'mean', 2)[0].base, 1);
  assert.equal(measure(x, d.x[3], 'day', 5)[1].base, 3);
});

test('strict validation rejects malformed options and untrusted fields', () => {
  for (const mutate of [
    (c,g,d) => d.x[2] = '2025-02-29',
    (c,g,d) => d.x[4] = '2023-01-01',
    (c,g,d) => d.report.panels[0].dailyTicks = false,
    (c,g) => g.cells[0][1].samples = -1,
    (c,g) => g.cells[0][1].samples = '1',
    (c,g) => g.cells[2][0] = { note: '', samples: 2 },
    (c,g) => delete g.comparison,
    c => c.digits = -1, c => c.order = .1, c => c.label = '',
    c => c.note = 'a'.repeat(121), c => c.callback = 'alert(1)',
  ]) {
    const d = data(), g = d.report.panels[0].groups[0];
    mutate(g.comparison,g,d);
    assert.throws(() => validate(d), { code: 'INVALID_REPORT' });
  }
  for (const n of [0, -1, 1.25, NaN, 100001, Infinity, null, '3']) {
    assert.equal(validN(n), false);
    assert.throws(() => measure(choices(), '2024-03-01', 'mean', n));
  }
  assert.equal(validN(1),true);
  assert.equal(validN(100000),true);
});
