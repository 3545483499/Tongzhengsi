'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
require('../Web/import.js');
const { parse, suggest, toDataset, csv } = globalThis.TZSImport;
const dataset = (text, name) => toDataset(parse(text, name));

test('sample files and CSV round trips', () => {
  for (const name of ['电源负载阶跃.csv', '温室一日观测.json']) {
    const data = dataset(readFileSync(join(__dirname, '../Examples', name), 'utf8'), name);
    assert.equal(data.series.length, 3);
    assert.deepEqual(data.warnings, []);
    const exported = csv(data);
    assert.ok(exported.startsWith('\uFEFF'));
    assert.deepEqual(dataset(exported, '副本.csv'), data);
    assert.deepEqual(dataset(JSON.stringify(data)), data);
  }
});

test('quoted delimiters, escaped quotes, embedded line breaks, BOM, empty cells', () => {
  const t = parse(
    '\uFEFF\r\n时间,"测量, ""主"" (V)",备注\r\n08:00,"1,234.5","第 1 行\n第 2 行"\r\n09:00,,停机\r\n'
  );
  assert.deepEqual(t.rows[0], ['08:00', '1,234.5', '第 1 行\n第 2 行']);
  assert.deepEqual(suggest(t), { x: 0, ys: [1], labels: ['时间', '测量, "主"', '备注'], units: ['', 'V', ''] });
  const data = toDataset(t);
  assert.deepEqual(data.series[0].values, [1234.5, null]);
  assert.deepEqual(dataset(csv(data)), data);
});

test('text separator detection and blank column names', () => {
  for (const sep of ['\t', ',', ';', '，', '；', '  ']) {
    const table = parse(['Time', 'A', 'B'].join(sep) + '\r' + ['0', '1.5', '-2'].join(sep), 'scope.txt');
    assert.deepEqual(toDataset(table).series[1].values, [-2]);
  }
  const t = parse('\t温度\r\n08:00\t23.5\r\n09:00\t24.1', 'data.tsv');
  assert.equal(t.columns[0], '列 1');
  assert.deepEqual(toDataset(t).x, ['08:00', '09:00']);
  assert.equal(parse('[Time],y\n0,5').columns[0], '[Time]');
});

test('missing header and missing columns', () => {
  const t = parse('2026-05-21,1,2\n2026-05-22,3\n');
  assert.deepEqual(t.columns, ['列 1', '列 2', '列 3']);
  assert.equal(t.warnings.length, 2);
  assert.deepEqual(toDataset(t).series[1].values, [2, null]);
  assert.deepEqual(dataset('1.1\n2\n3\n').x, [1, 2, 3]);
});

test('automatic and explicit axis selection, leading zero identifiers', () => {
  const t = parse('温度（℃）,时间,压力 [kPa],压力 [kPa]\n21.4,001,100,102\n21.9,002,102,103');
  assert.deepEqual(suggest(t), {
    x: 1,
    ys: [0, 2, 3],
    labels: ['温度', '时间', '压力', '压力 · 2'],
    units: ['℃', '', 'kPa', 'kPa'],
  });
  assert.deepEqual(toDataset(t).x, ['001', '002']);
  assert.deepEqual(toDataset(t, { x: 0, ys: [2] }).x, [21.4, 21.9]);
  assert.deepEqual(
    toDataset(t, { x: -1, ys: [3, 0] }).series.map((s) => s.name),
    ['压力 · 2', '温度']
  );
});

test('numbers, significant symbols and missing-value markers', () => {
  const t = parse(
    'x,y,占比\n0,-1.2e-4,8%\n1,−.52,０％\n2,＋５．３,38％\n3,NA,60%\n4,0xFF,40%\n5,1e500,36%\n,7,50%'
  );
  const d = toDataset(t);
  assert.deepEqual(d.x, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(d.series[0].values, [-0.00012, -0.52, 5.3, null, null, null]);
  assert.equal(d.series[1].unit, '%');
  assert.deepEqual(d.series[1].values, [8, 0, 38, 60, 40, 36]);
  assert.ok(d.warnings.some((s) => s.includes('2 个非数字')));
  assert.ok(d.warnings.some((s) => s.includes('1 行')));
});

test('JSON canonical, nested, row, column and single-vector representations', () => {
  const columns = ['x', 'A', 'B'];
  const rows = [
    [0, 1, 2],
    [1, 3, null],
  ];
  for (const payload of [
    { columns, rows },
    [columns, ...rows],
    [
      { x: 0, A: 1, B: 2 },
      { A: 3, x: 1 },
    ],
    {
      data: [
        { x: 0, A: 1, B: 2 },
        { x: 1, A: 3 },
      ],
    },
    { x: [0, 1], A: [1, 3], B: [2, null] },
    {
      x: [0, 1],
      xLabel: 'x',
      series: [
        { name: 'A', values: [1, 3] },
        { name: 'B', values: [2, null] },
      ],
    },
  ]) {
    assert.deepEqual(parse(JSON.stringify(payload)), { columns, rows, warnings: [] });
  }
  assert.deepEqual(dataset('[0,0.25,-1]').series[0].values, [0, 0.25, -1]);
  assert.deepEqual(parse('[{"__proto__":1}, {"toString":2}]').rows, [
    [1, null],
    [null, 2],
  ]);
});

test('CSV export protects formula-like text without changing negative numbers', () => {
  const data = { xLabel: '=X', x: ['@SUM(A1)', -0.5, 'abc,def'], series: [{ name: '+B', values: [-5, 0, null] }] };
  const round = parse(csv(data));
  assert.deepEqual(round.columns, ["'=X", "'+B"]);
  assert.deepEqual(round.rows, [
    ["'@SUM(A1)", '-5'],
    ['-0.5', '0'],
    ['abc,def', null],
  ]);
});

test('malformed files and empty/inconsistent curves fail with actionable feedback', () => {
  for (const [txt, re] of [
    ['', /没有数据/],
    ['x,y', /表头/],
    ['"x,y', /双引号/],
    ['x,y\n1,2,3', /列数/],
    ['x,y\n"hi"x,2', /引号/],
    ['{"x":2', /JSON/],
    ['[]', /JSON/],
    ['{"a":[1],"b":[1,2]}', /长度/],
    ['[{"a":{"nested":1}}]', /文字/],
    ['[{"a":true}]', /文字/],
    ['[1e400]', /有限数字/],
    ['x,y\n\0,3', /编码/],
  ])
    assert.throws(() => parse(txt), re);
  const t = parse('x,y,z\n1,2,text\n2,4,stop');
  assert.throws(() => toDataset(t, { x: 0, ys: [2] }), /可绘制/);
  assert.throws(() => toDataset(t, { x: 0, ys: [0, 1] }), /重复/);
  assert.throws(() => toDataset(t, { x: 0, ys: [] }), /一列/);
  assert.throws(() => toDataset(t, { x: 3, ys: [1] }), /横轴/);
  assert.throws(() => toDataset(parse('x,y\n,1\n,2'), { x: 0, ys: [1] }), /行号/);
  assert.throws(() => csv({ x: [1], series: [{ values: [0, 1] }] }), /长度/);
});

test('limits exclude the header and reject oversize input', () => {
  const body = '1,2\n'.repeat(100000);
  assert.equal(parse('x,y\n' + body).rows.length, 100000);
  assert.throws(() => parse('x,y\n1,2\n' + body), /10 万行/);
  assert.throws(() => parse('0,'.repeat(256) + '0'), /256 列/);
  assert.throws(() => parse('中'.repeat(4 * 1024 * 1024)), /10 MiB/);
});
