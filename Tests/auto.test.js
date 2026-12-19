'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { runInThisContext } = require('node:vm');
const schema = require('../Examples/tzs-v1.schema.json');
const reportSchema = require('../Examples/tzs-v2.schema.json');
const source = (name) => readFileSync(join(__dirname, '../Web', name), 'utf8');

// Use the actual workspace factories and grouping rules without launching a WebView.
globalThis.crypto ??= { randomUUID };
runInThisContext(source('seed.js'));
runInThisContext(source('app.js').match(/^function groupCharts\([^]*?^}/m)[0]);
require('../Web/import.js');
require('../Web/series.js');
require('../Web/reports.js');
require('../Web/auto.js');
const { plan } = globalThis.TZSAuto;
const digest = (text) => createHash('sha256').update(text).digest('hex');
const send = (state, request) => {
  const text = typeof request === 'string' ? request : JSON.stringify(request);
  return plan(state, text, digest(text));
};
function freeze(state) {
  if (state && typeof state === 'object') {
    for (const v of Object.values(state)) freeze(v);
    Object.freeze(state);
  }
  return state;
}
const existing = makeProject('已有', '#dc7864');
const start = freeze({ version: 1, active: existing.id, projects: [existing], collapsed: false });
const defaults = freeze(schema.examples[0]);
const ask = (changes = {}, state = start) => send(state, { ...defaults, ...changes });
test('published v2 schema example is consumable by the actual importer', () => {
  for (const request of reportSchema.examples) {
    const { next, result } = send(start, request);
    assert.equal(result.status, 'imported');
    const data = next.projects.find(p => p.id === result.projectId).datasets[0];
    assert.deepEqual(data.report, request.report);
    assert.deepEqual(data.series[1].values, [51,54]);
  }
});
const reject = (code, changes, state = start) =>
  assert.throws(() => ask(changes, state), { code, requestId: changes.requestId ?? defaults.requestId });

test('v2 may opt in to suffix groups without rebinding existing series or creating cards', () => {
  const group = indices => ({ title: '来源', indices, cells: [indices.map(() => ({note: '样本'}))] });
  const old = {
    version: 2, mode: 'snapshot', requestId: 'initial', project: existing.name, dataset: '观测',
    columns: ['日期', '原列 (V)'], rows: [['2026-05-12', 7]],
    report: {panels: [{kind: 'trend', title: '趋势', caption: '', width: 2, groups: [group([0])]}]},
  };
  const base = freeze(send(start, old).next);
  const req = structuredClone(old);
  req.requestId = 'extended';
  req.columns.push('比例 (%)', '均值 (%)');
  req.rows[0].push(0, 80);
  req.report.panels[0].groups.push({...group([1,2]), showNotes: true});
  const refused = (proposal, code = 'INVALID_REPORT') =>
    assert.throws(() => send(base, proposal), { code });
  refused(req, 'COLUMN_MISMATCH');
  reject('UNKNOWN_FIELD', {extendGroups: true});
  for (const bad of [1, false, 'true', null]) refused({...req, extendGroups: bad}, 'INVALID_FLAG');
  req.extendGroups = true;
  for (const col of ['其他 (V)', '原列 (A)']) {
    const changed = structuredClone(req);
    changed.columns[1] = col;
    refused(changed, 'COLUMN_MISMATCH');
  }
  for (const mutate of [
    g => g.pop(), g => g.reverse(), g => g[0].indices = [1], g => g[1] = group([2,1]),
    g => g[1] = group([0,1]), g => g[1] = group([1]), g => g[1].showNotes = 1,
    g => g[1].html = '<b>', g => g.push(group([2])),
  ]) {
    const bad = structuredClone(req);
    mutate(bad.report.panels[0].groups);
    refused(bad);
  }
  const next = freeze(send(base, req).next);
  assert.deepEqual(next.projects[0].cards, base.projects[0].cards);
  assert.equal(next.projects[0].datasets[0].id, base.projects[0].datasets[0].id);
  assert.equal(next.projects[0].datasets[0].series.length, 3);
  assert.equal(send(next, req).result.status, 'duplicate');
  assert.equal(send(next, {...req, requestId:'refresh'}).result.status, 'imported');
  assert.throws(() => send(next, {...old, extendGroups:true, requestId:'shorten'}), {code:'COLUMN_MISMATCH'});
  assert.equal(send(start, req).next.projects[0].cards.length, 1);
});

test('v1 example creates a second project without activating it', () => {
  const { next, result } = ask();
  const [created, untouched] = next.projects;
  assert.equal(next.active, existing.id);
  assert.equal(untouched, existing);
  assert.equal(next.version, 1);
  assert.equal(created.name, defaults.project);
  assert.equal(created.cards.length, 1);
  assert.equal(created.autoHome, true);
  assert.deepEqual(created.cards[0].indices, [0, 1]);
  assert.equal(created.cards[0].dataId, created.datasets[0].id);
  assert.deepEqual(created.datasets[0].series[1], { name: '通道 B', unit: 'mV', values: [1.1, null, -0.5] });
  assert.deepEqual(result, {
    status: 'imported',
    requestId: defaults.requestId,
    projectId: created.id,
    project: defaults.project,
    dataset: defaults.dataset,
    mode: 'append',
    rows: 3,
    totalRows: 3,
  });
});

test('exact project addressing and explicit creation only', () => {
  reject('PROJECT_NOT_FOUND', { createProject: undefined });
  reject('INVALID_PROJECT', { project: undefined });
  reject('INVALID_PROJECT', { projectId: existing.id });
  reject('INVALID_PROJECT', { project: undefined, projectId: existing.id, createProject: false });
  reject('INVALID_PROJECT', { project: undefined, projectId: 'bad', createProject: undefined });
  reject('PROJECT_NOT_FOUND', { project: undefined, projectId: randomUUID(), createProject: undefined });
  reject('AMBIGUOUS_PROJECT', { project: existing.name }, { ...start, projects: [existing, { ...existing }] });
  const { next, result } = ask({
    project: undefined,
    createProject: undefined,
    projectId: existing.id.toUpperCase(),
  });
  assert.equal(result.projectId, existing.id);
  assert.equal(next.projects.length, 1);
  assert.equal(next.projects[0].datasets.length, 1);
  const byName = ask({ project: existing.name, createProject: true });
  assert.equal(byName.result.projectId, existing.id);
});

test('create, append and replace keep IDs, customizations and the original input state', () => {
  reject('DATASET_NOT_FOUND', { mode: 'replace' });
  const initial = ask({ mode: 'create' }).next;
  const p = initial.projects[0];
  p.cards[0].title = '定制标题';
  p.cards[0].range = 2;
  p.css = '.chart{border-width:2px}';
  freeze(initial);
  const target = { requestId: 'next' };
  reject('DATASET_EXISTS', { ...target, mode: 'create' }, initial);
  const { next, result } = ask(target, initial);
  assert.equal(result.totalRows, 6);
  assert.equal(result.rows, 3);
  assert.equal(next.projects[0].cards[0], p.cards[0]);
  assert.equal(next.projects[0].css, p.css);
  assert.deepEqual(next.projects[0].datasets[0].x, [0, 0.1, 0.2, 0, 0.1, 0.2]);
  assert.deepEqual(next.projects[0].datasets[0].series[1].values, [1.1, null, -0.5, 1.1, null, -0.5]);
  const replaced = ask({ requestId: 'again', mode: 'replace', rows: [[3, 44, 55]] }, freeze(next));
  const updated = replaced.next.projects[0];
  assert.equal(updated.datasets[0].id, p.datasets[0].id);
  assert.equal(updated.cards.length, 1);
  assert.equal(updated.cards[0].id, p.cards[0].id);
  assert.equal(updated.cards[0].title, '定制标题');
  assert.equal(updated.cards[0].range, 0);
  assert.deepEqual(updated.datasets[0].x, [3]);
  assert.equal(replaced.result.totalRows, 1);
});

test('byte-identical retry after save and reload is idempotent, conflicting payload is rejected', () => {
  for (const id of ['a', '0', 'constructor', 'toString', '__proto__', 'a'.repeat(96)]) {
    const first = ask({ requestId: id });
    const saved = freeze(JSON.parse(JSON.stringify(first.next)));
    const again = ask({ requestId: id }, saved);
    assert.equal(again.next, saved);
    assert.deepEqual(again.result, { ...first.result, status: 'duplicate' });
    reject('REQUEST_CONFLICT', { requestId: id, mode: 'replace' }, saved);
    const changedWhitespace = JSON.stringify({ ...defaults, requestId: id }, null, 2);
    assert.throws(() => send(saved, changedWhitespace), { code: 'REQUEST_CONFLICT', requestId: id });
  }
});

test('v1 envelope validates types and rejects unsupported fields', () => {
  assert.throws(() => send(start, '{'), { code: 'INVALID_JSON' });
  assert.throws(() => send(start, '[]'), { code: 'INVALID_REQUEST' });
  for (const requestId of [undefined, '', 'a'.repeat(97), '含汉字', 'request.1', false, 1, 'abc\n']) {
    assert.throws(() => ask({ requestId }), { code: 'INVALID_REQUEST_ID' });
  }
  reject('UNSUPPORTED_VERSION', { version: '1' });
  reject('INVALID_FLAG', { autoChart: 0 });
  reject('INVALID_FLAG', { createProject: 'true' });
  reject('UNKNOWN_FIELD', { rows2: [] });
  reject('UNKNOWN_FIELD', { ['__proto__']: true });
  reject('INVALID_MODE', { mode: 'upsert' });
  reject('INVALID_PROJECT', { project: ' 用户' });
  reject('INVALID_PROJECT', { project: 'a'.repeat(41) });
  reject('INVALID_DATASET', { dataset: '' });
  reject('INVALID_DATASET', { dataset: 'a'.repeat(61) });
  assert.throws(() => plan(start, JSON.stringify(defaults), null), {
    code: 'INVALID_DIGEST',
    requestId: defaults.requestId,
  });
});

test('strict value types and complete rows, no silent conversions or omissions', () => {
  for (const columns of [
    [],
    ['x'],
    ['x', 'y', 'y'],
    ['x', ' '],
    ['x', 1],
    ['x', 'a'.repeat(101)],
    Array(257).fill('a'),
  ])
    reject('INVALID_COLUMNS', { columns });
  for (const rows of [[], '1,2,3']) reject('INVALID_ROWS', { rows });
  for (const rows of [[1], [[1, 2]], [[1, 2, 3, 4]]]) reject('ROW_WIDTH', { rows });
  for (const x of [null, '', '\n', false, {}, []]) reject('INVALID_X', { rows: [[x, 1, 2]] });
  for (const v of ['1', '−2', '33%', true, {}, []]) reject('INVALID_VALUE', { rows: [[0, v, 1]] });
  reject('EMPTY_SERIES', {
    rows: [
      [1, null, 1],
      [2, null, 2],
    ],
  });
  assert.throws(() => send(start, JSON.stringify(defaults).replace('3.2', '1e999')), { code: 'INVALID_VALUE' });
  const { next } = ask({
    columns: ['时刻', '室内（℃）', '湿度 [%]'],
    rows: [
      ['001', 1, null],
      ['2', null, 45],
      [' A ', 2, 30],
    ],
  });
  const d = next.projects[0].datasets[0];
  assert.deepEqual(d.x, ['001', '2', ' A ']);
  assert.deepEqual(
    d.series.map((s) => s.unit),
    ['℃', '%']
  );
  assert.equal(next.projects[0].cards.length, 2);
});

test('updates reject a different X label, series, unit or field order', () => {
  const state = freeze(ask().next);
  const [x, a, b] = defaults.columns;
  for (const columns of [
    ['x', a, b],
    [x, '不同 (mV)', b],
    [x, '通道 A (V)', b],
    [x, b, a],
    [x, b],
  ]) {
    for (const mode of ['replace', 'append'])
      reject('COLUMN_MISMATCH', { requestId: 'other', columns, mode }, state);
  }
});

test('automatic cards only on initial creation and subject to limits', () => {
  const initial = ask({ autoChart: false }).next;
  assert.deepEqual(initial.projects[0].cards, []);
  assert.equal(initial.projects[0].autoHome, false);
  const updated = ask({ requestId: 'next', autoChart: true }, freeze(initial));
  assert.deepEqual(updated.next.projects[0].cards, []);
  const columns = ['x', ...Array.from({ length: 21 }, (_, i) => '温度 (' + i + ')')];
  const rows = [columns.map((_, i) => i)];
  const wide = ask({ columns, rows }).next.projects[0];
  assert.equal(wide.cards.length, 20);
  assert.equal(wide.datasets[0].series.length, 21);
  assert.equal(wide.autoHome, true);
  assert.equal(ask({ columns, rows, autoChart: false }).next.projects[0].datasets[0].series.length, 21);
});

test('capacity limits include previous rows when appending', () => {
  const rows = Array(100000).fill([0, 1, 2]);
  const full = ask({ rows }).next;
  assert.equal(full.projects[0].datasets[0].x.length, 100000);
  reject('DATA_LIMIT', { requestId: 'next' }, full);
  reject('DATA_LIMIT', { rows: rows.concat([[1, 2, 3]]) });
  const columns = Array.from({ length: 11 }, (_, i) => 's' + i);
  const cells = Array(90909).fill(Array(11).fill(1));
  const table = ask({ columns, rows: cells }).next;
  reject('DATA_LIMIT', { requestId: 'next', columns, rows: [cells[0]] }, table);
});

test('同单位曲线按 20 条分图，所有列保持原顺序且再次接收不重排卡片', () => {
  for (const count of [9, 10, 19, 20, 21, 39, 40, 41, 255]) {
    const ids = Array.from({length: count}, (_, i) => i);
    const batch = {columns: ['日期', ...ids.map(i => '测点' + i + ' (V)')], rows: [['2026-03-01', ...ids]]};
    const created = ask(batch).next;
    const p = created.projects[0];
    assert.equal(p.cards.length, Math.ceil(count / 20));
    assert(p.cards.every((c, i) => c.indices.length === Math.min(20, count - i * 20)));
    assert.deepEqual(p.cards.flatMap(c => c.indices), ids);
    assert.equal(p.datasets[0].series.at(-1).values[0], count - 1);
    const update = ask({...batch, requestId:'again',mode:'append'},freeze(created)).next;
    assert.deepEqual(update.projects[0].cards, p.cards);
  }
});

test('v2 趋势 20 列、跨组查看、试算及分组上限', () => {
  const ids = Array.from({length:21}, (_,i) => i);
  const group = (indices) => ({
    title:'组'+indices[0], indices,
    cells:[indices.map(k => ({note:'实测'+k}))],
    estimates:[{date:'2026-04-02', cells:indices.map(k=>({value:k+2, note:'试算'+k}))}],
  });
  const request = groups => ({
    version:2, mode:'snapshot', requestId:'twenty', project:existing.name, dataset:'测试',
    columns:['日期', ...ids.map(i=>'测点 '+i+' (V)')], rows:[['2026-04-01',...ids]],
    report:{panels:[{kind:'trend',width:2,title:'数值',caption:'',dailyTicks:true,groups}]},
  });
  for (const bad of [ids, [], [0,0], [21], [false]])
    assert.throws(() => send(start, request([group(bad)])), {code:'INVALID_REPORT'});
  const result = send(start, request([group(ids.slice(0,20)),group([20])]));
  const p = freeze(result.next.projects[0]), d = p.datasets[0], card = p.cards[0];
  assert.equal(card.indices.length,20);
  const custom = {...card, indices:[20,4,19,0], groupIndex:-1, followData:false};
  assert.deepEqual(TZSReports.refresh(custom,d), custom);
  const data = TZSReports.projectDates(custom,d);
  for (const k of custom.indices) {
    assert.equal(TZSReports.reading(custom,data,0,k).note,'实测'+k);
    assert.equal(TZSReports.reading(custom,data,1,k).estimate.value,k+2);
    assert.equal(TZSReports.reading(custom,data,1,k).note,'试算'+k);
    assert.equal(data.series[k].values[1],null);
    assert.equal(d.series[k].values.length,1);
  }
  const other = structuredClone(d);
  other.report.panels[0].groups[1].cells[0][0].note = '新快照';
  assert.equal(TZSReports.reading(custom,other,0,20).note,'新快照');
  assert.equal(TZSReports.reading(custom,d,0,20).note,'实测20');
});
