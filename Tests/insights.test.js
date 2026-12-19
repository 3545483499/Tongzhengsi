'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { join } = require('node:path'),
  { readFileSync } = require('node:fs'),
  { runInThisContext } = require('node:vm');
const { randomUUID } = require('node:crypto');
globalThis.crypto ??= { randomUUID };
globalThis.document = { body: {} };
globalThis.ResizeObserver = globalThis.MutationObserver = class {
  observe() {}
};
for (const file of [
  'seed',
  'series',
  'layout-engine',
  'visual',
  'page-model',
  'insights',
  'chart',
  'smart-layout',
  'insight-charts',
]) {
  runInThisContext(readFileSync(join(__dirname, '../Web', file + '.js'), 'utf8'), { filename: file + '.js' });
}
function fixture(x, series, xLabel = '样本', report) {
  const ss = series.map(([name, values, unit = '']) =>
    Object.freeze({ name, values: Object.freeze(values), unit })
  );
  return Object.freeze({
    id: randomUUID(),
    name: '测试数据',
    xLabel,
    x: Object.freeze(x),
    series: Object.freeze(ss),
    report,
  });
}
function check(d) {
  const p = TZSInsights.immediate(d),
    seen = new Set();
  const layouts = p.groups.map((g, i) => {
    g.indices.forEach((k) => seen.add(k));
    const { book, reasons } = SmartLayout.build(d, p, i);
    assert(reasons.length);
    assert(book.pages.length <= 20 && book.pages.length);
    for (const pg of book.pages) {
      assert(PageGrid.valid(pg.items));
      assert.equal(PageModel.readable(pg), '');
      for (const q of pg.items) {
        assert(!('values' in q || 'rows' in q || 'cells' in q || 'value' in q || 'formula' in q));
        if (q.dataId) assert(q.dataId === d.id);
        if (q.indices)
          assert(q.indices.length && q.indices.length <= 20 && q.indices.every((k) => g.indices.includes(k)));
        if (q.kind === 'chart' && Visual.is(q.type)) assert.equal(Visual.check(q.type, d, q.indices), '');
        if (
          q.kind === 'rank' ||
          ['line', 'bar', 'scatter', 'heat', 'box', 'comet', 'aurora'].includes(q.type)
        )
          assert.equal(new Set(q.indices.map((k) => d.series[k].unit)).size, 1);
      }
    }
    return book.pages;
  });
  assert.equal(seen.size, d.series.length);
  return { p, layouts, items: layouts[p.initial][0].items };
}
test('Time, period and numeric axes require a strict, valid order', () => {
  const kind = (x, title) => check(fixture(x, [['读数', x.map((_, i) => i)]], title)).p.axis.kind;
  assert.equal(kind(['2026-02-28', '2026-03-01']), 'time');
  assert.equal(kind(['2026/2/28', '2026/3/1']), 'time');
  assert.equal(kind(['2026-02-29', '2026-03-01']), 'category');
  assert.equal(kind(['2026-10-01 01:00:00', '2026-10-01 04:00:00']), 'time');
  assert.equal(kind(['2026-02', '2026-04']), 'period');
  assert.equal(kind(['07:01', '07:03', '14:06']), 'clock');
  assert.equal(kind(['2025年2月3日', '2026年5月13日']), 'time');
  assert.equal(kind(['2026 Q2', '2026 Q3']), 'period');
  assert.equal(kind([1, 2, 4, 7]), 'numeric');
  assert.equal(kind([101, 102, 103], '订单编号'), 'category');
  assert.equal(kind([1,2,3], '采样序号'), 'numeric');
  assert.equal(kind([1,2,3], 'Sample Index'), 'numeric');
  assert.equal(kind([2,2,1], '采样序号'), 'unordered');
  assert.equal(kind([1,2,3], '设备序号'), 'category');
  assert.equal(kind([101, 102, 103], '门店'), 'category');
  assert.equal(kind([20260930, 20261001], '日期'), 'time');
  assert.equal(kind([20260930, 20261001], '批次号'), 'category');
  assert.equal(kind(['20260229', '20260301'], '观测日期'), 'category');
  assert.equal(Chart.scale(fixture(['2026-02-27'], [['当日', [2]]])).date, true);
  for (const name of ['身份证号', '用户ID', '批次号', '手机号码', 'UserID', 'order_code'])
    assert(
      check(fixture([1, 2], [[name, [20, 30]]])).items.every(
        (q) => !['stat', 'chart', 'rank'].includes(q.kind)
      )
    );
  assert.equal(kind([3, 3, 5]), 'unordered');
  assert.equal(kind(['2026-09-01', '2026-01-01']), 'unordered');
  assert.equal(kind(['a', 'a', 'b']), 'category');
});
test('Metric and ID columns, sparse segments, constants and coverage are distinct', () => {
  const d = fixture(
    [1, 2, 3, 4, 5, 6],
    [
      ['读数', [1, null, 0, null, -1, null]],
      ['user id', [1, 2, 3, 4, 5, 6]],
      ['备选', [null, null, null, null, null, null]],
    ]
  );
  const { p, items } = check(d);
  assert.equal(p.stats[0].count, 3);
  assert.equal(p.stats[0].mean, 0);
  assert.equal(p.stats[0].last, 4);
  assert.equal(p.stats[0].adjacent, 0);
  assert(p.stats[1].identifier && !p.stats[2].count);
  assert(items.some((q) => q.type === 'scatter'));
  assert(!items.some((q) => q.kind === 'metric'));
  assert(!items.some((q) => q.indices?.includes(1)));
  assert.strictEqual(TZSInsights.peek(d), p);
  const largest = Number.MAX_VALUE;
  const { p: bounded, items: fallback } = check(fixture([0, 1], [['读数', [-largest, largest]]]));
  assert.equal(bounded.stats[0].mean, 0);
  assert(!fallback.some((q) => q.kind === 'chart'));
});
test('Category, single record and coordinate data never imply a trend', () => {
  const shares = check(fixture(['甲', '乙', '丙'], [['市场份额', [20, 30, 50], '%']]));
  assert(shares.items.some((q) => q.type === 'donut'));
  for (const values of [
    [70, 30, 50],
    [70, 30, null],
    [0, -30, 100],
  ]) {
    assert(
      !check(fixture(['甲', '乙', '丙'], [['市场份额', values, '%']])).items.some((q) => q.type === 'donut')
    );
  }
  const one = check(
    fixture(
      ['本批次'],
      [
        ['一', [0]],
        ['二', [-5]],
      ]
    )
  );
  assert(one.items.some((q) => q.kind === 'rank') && !one.items.some((q) => q.kind === 'chart'));
  const d = fixture(['甲', '乙', '甲', '丁', '戊'], [['收入', [2, -5, 2, 0, null]]]);
  const cat = check(d);
  assert(cat.items.some((q) => q.kind === 'breakdown') && !cat.items.some((q) => q.type === 'line'));
  assert(cat.layouts[0].some((pg) => pg.items.some((q) => q.kind === 'rank')));
  const rank = (order) => InsightCharts.ranked({ order, indices: [0] }, d).list.map((q) => q.i);
  assert.deepEqual(rank('high'), [0, 2, 3, 1]);
  assert.deepEqual(rank('low'), [1, 3, 0, 2]);
  assert.deepEqual(rank('source'), [0, 1, 2, 3]);
  const geo = check(
    fixture(
      ['甲', '乙', '丙'],
      [
        ['人数', [1, 3, 0]],
        ['纬度', [32, 94, 31]],
        ['经度', [120, 115, null]],
      ]
    )
  );
  assert(geo.items.some((q) => q.type === 'globe'));
  assert.deepEqual(geo.p.coord, { x: 2, y: 1, valid: 1, invalid: 1 });
});
test('A saved chart gets the same axis as the generated page even on a cold start', () => {
  for (const x of [
    ['2026年一季度', '2026年第2季度', '2026年第四季度'],
    ['2026-1', '2026-2', '2026-4'],
    ['01:00', '02:00', '04:00'],
  ]) {
    const d = fixture(x, [['指标', [1, 2, 3]]]);
    const a = Chart.scale(d);
    assert.equal(TZSInsights.peek(d), undefined);
    assert(a.ordered);
    assert.equal((a.values[2] - a.values[0]) / (a.values[1] - a.values[0]), 3);
    const { p, items } = check(d);
    assert.equal(p.axis.regular, false);
    assert.strictEqual(a.values, p.axis.positions);
    assert(items.some((q) => q.type === 'line'));
  }
});
test('Repeated categories produce a separate statistical view with exact typed keys and missing measurements', () => {
  const d = fixture(
    ['乙', '甲', '甲', '乙', 1, '1'],
    [
      ['数量', [null, 4, 0, null, 6, -12]],
      ['差值', [-5, 4, 8, 2, 0, null]],
    ],
    '区域'
  );
  const original = JSON.stringify(d);
  const { p, layouts } = check(d);
  assert.equal(p.axis.unique, 4);
  const rows = TZSInsights.buckets(d);
  assert.equal(rows.length, 4);
  assert.deepEqual(
    rows.map((r) => r.label),
    ['乙', '甲', 1, '1']
  );
  assert.deepEqual(rows[0].cells[0], { mean: null, min: null, max: null, count: 0 });
  assert.deepEqual(rows[0].cells[1], { mean: -1.5, min: -5, max: 2, count: 2 });
  assert.equal(rows[1].cells[0].mean, 2);
  assert.equal(rows[0].total, 2);
  assert.notEqual(rows[2].caption, rows[3].caption);
  assert.equal(layouts[0][0].items.find((item) => item.kind === 'breakdown').method, 'mean');
  assert.equal(JSON.stringify(d), original);
  for (const [x, label] of [
    [['a', 'b', 'b'], '订单号'],
    [[1, 1, 2], '采样时间'],
    [Array.from({ length: 100 }, (_, i) => '项' + (i % 61)), '站点'],
  ]) {
    const t = fixture(x, [['读数', x.map((_, i) => i)]], label);
    assert.equal(TZSInsights.buckets(t), null);
  }
});
test('Pairing uses complete observations, rejects constants and handles inverse correlation', () => {
  const d = fixture(
    [0, 1, 2, 3, 4, 5, 6],
    [
      ['甲', [0, 1, 2, null, 4, 5, 6]],
      ['乙', [18, 15, 12, 9, 6, 3, null]],
      ['丙', Array(7).fill(3)],
    ]
  );
  const { p, layouts } = check(d);
  const pair = p.groups[0].pair;
  assert(pair.n === 5 && Math.abs(pair.r + 1) < 1e-8);
  assert(layouts[0].some((pg) => pg.items.some((q) => q.type === 'bubble')));
  const fewer = check(
    fixture(
      [1, 2, 3, 4],
      [
        ['甲', [1, 2, 3, 4]],
        ['乙', [2, 4, 6, 8]],
      ]
    )
  );
  assert.equal(fewer.p.groups[0].pair, null);
});
test('Wide sheets cover every field without passing the per-page or per-chart limits', () => {
  for (const varied of [true, false]) {
    const d = fixture(
      ['甲', '乙', '丙'],
      Array.from({ length: 255 }, (_, k) => ['测量 ' + k, [k, 0, -k], varied ? '单位' + k : 'V'])
    );
    const { p } = check(d);
    assert.equal(p.groups[0].kind, 'overview');
    assert(p.groups.every((g) => g.indices.length <= 6));
    const focused = TZSInsights.focus(d, p, 254);
    const result = SmartLayout.build(d, focused, focused.groups.length - 1);
    assert(
      result.book.pages.flatMap((pg) => pg.items).every((q) => !q.indices || q.indices.join(',') === '254')
    );
    assert(!p.groups.some((g) => g.kind === 'focus'));
  }
  const { p, items } = check(
    fixture(
      [1, 2],
      [
        ['小量', [1, 2], 'V'],
        ['大值', [1e6, 1e7], 'V'],
        ['热量', [10, 20], '°C'],
      ]
    )
  );
  assert.equal(p.groups.length, 4);
  assert(items.filter((q) => q.kind === 'chart').every((q) => q.indices.length === 1));
});
test('Empty reports keep their attachments, never import estimates as samples', () => {
  const report = {
    panels: [
      { kind: 'trend', groups: [{ indices: [0], title: '稀疏', estimates: [{ value: 110 }] }] },
      ...Array.from({ length: 19 }, () => ({ kind: 'matrix', title: '分布' })),
    ],
  };
  const d = fixture(['一', '二'], [['实测', [null, null]]], '记录', report);
  const { p, layouts } = check(d);
  assert.equal(p.valid, 0);
  assert.equal(layouts[0].flatMap((pg) => pg.items).filter((q) => q.kind === 'report').length, 19);
  assert(!JSON.stringify(layouts).includes('"value"'));
});
test('Million-cell request is shared, yields to input and caches the immutable result', async () => {
  const x = Array.from({ length: 100000 }, (_, i) => i);
  const d = fixture(
    x,
    Array.from({ length: 9 }, (_, i) => ['C' + i, x.map((j) => ((i + j) % 5 ? i + j : null)), 'V'])
  );
  const request = TZSInsights.request(d);
  assert.strictEqual(TZSInsights.request(d), request);
  let yielded = false;
  const timer = setTimeout(() => {
    yielded = true;
  }, 0);
  const result = await request;
  clearTimeout(timer);
  assert(yielded);
  assert.equal(result.valid, 720000);
  assert.strictEqual(TZSInsights.immediate(d), result);
  assert.strictEqual(check(d).p, result);
  assert.equal(d.series[0].values.at(-1), 99999);
});
test('Density grid accounts for every complete pair, including endpoints, nulls and negative values', () => {
  const model = TZSInsights.binPairs([1, 1, 2, null, 10, -9], [0, 0, 31, 13, 10, -2], 6, 6);
  assert.equal(model.paired, 5);
  assert.equal(
    model.bins.reduce((n, b) => n + b.count, 0),
    model.paired
  );
  assert.equal(model.peak, 2);
  assert.equal(model.bins[30].xMin, -9);
  assert.equal(TZSInsights.binPairs([null], [0], 5, 5), null);
  const x = Array.from({ length: 2000 }, (_, i) => i);
  const d = fixture(x, [
    ['温度', x, '°C'],
    ['电阻', x.map((t) => 300 - t), 'Ω'],
  ]);
  const { layouts } = check(d);
  assert(layouts[0].some((p) => p.items.some((q) => q.type === 'density')));
});

test('Display sampling retains extrema without joining isolated points across missing records', () => {
  const code = readFileSync(join(__dirname, '../Web/chart.js'), 'utf8');
  const sample = runInThisContext(
    '(()=>{ const sampled=new WeakMap();' +
      code.match(/  function reduceSamples\([^]*?\n  \}/)[0] +
      ';return reduceSamples;})()'
  );
  const raw = Array.from({ length: 100000 }, (_, i) => (i % 3 ? i % 7 : null));
  raw[2345] = -185;
  raw[93760] = 400;
  Object.freeze(raw);
  for (const budget of [55, 380, 1800]) {
    const retained = sample(raw, 0, raw.length - 1, budget);
    assert(retained.length <= 8 * budget);
    assert(retained.includes(2345) && retained.includes(93760));
    assert.strictEqual(sample(raw, 0, raw.length - 1, budget), retained);
    let prev = -1;
    for (const i of retained) {
      if (i === null) {
        prev = -1;
        continue;
      }
      assert(i > prev && raw[i] != null);
      if (prev >= 0) assert(raw.slice(prev + 1, i).every(Number.isFinite));
      prev = i;
    }
  }
  assert.deepEqual(sample(raw, 2344, 2348, 55), [2344, 2345, null, 2347, 2348]);
});
test('A varied family of legal inputs always produces nonoverlapping, correctly bound layouts', () => {
  let seed = 72;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let iteration = 0; iteration < 140; iteration++) {
    const n = [1, 2, 3, 5, 9, 18, 92, 241][iteration % 8];
    const x = Array.from({ length: n }, (_, i) =>
      iteration % 3 === 0 ? '分类 ' + i : iteration % 3 === 1 ? i : Math.floor(i / 2)
    );
    const m = 1 + Math.floor(rand() * 14);
    const ss = Array.from({ length: m }, (_, k) => [
      k % 8 === 4 ? '订单号' : '字段' + k,
      x.map((_, row) => (rand() < 0.4 ? null : k % 4 === 0 ? k + 1 : k % 4 === 1 ? row : rand() * 50 - 4)),
      ['mV', 'V', '°C', ''][iteration % 4 === 1 ? 0 : Math.floor(rand() * 4)],
    ]);
    const report =
      iteration % 5
        ? undefined
        : {
            panels: [
              { kind: 'trend', groups: [{ title: '报告指标', indices: ss.slice(0, 9).map((_, i) => i) }] },
            ],
          };
    const d = fixture(x, ss, '样本', report);
    check(d);
  }
});

test('20 条同单位曲线保留顺序，21 条另起一组，所有页面均可保存', () => {
  const x = Array.from({length: 15}, (_, i) => i + 100);
  for (const n of [9, 10, 19, 20, 21, 40, 41, 255]) {
    const series = Array.from({length:n}, (_,k) => ['探头'+k,x.map(i => 40 + (k%10) + Math.sin(i + k)), 'V']);
    const d = fixture(x, series);
    const {p,items} = check(d);
    const g = p.groups[p.initial];
    const line = items.find(q => q.kind === 'chart');
    assert.equal(g.indices.length,Math.min(n,20));
    assert.deepEqual(line.indices,g.indices);
    if (n > 9) assert.equal(line.w,12);
    assert.deepEqual(p.groups.flatMap(g=>g.indices), series.map((_,i)=>i));
    assert.deepEqual(Visual.groups(d).map(g=>g.indices),p.groups.map(g=>g.indices));
    if (n===20) {
      const legacy = Visual.groups(d,true);
      assert.deepEqual(legacy.map(g=>g.indices.length),[9,9,2]);
      assert.equal(Visual.groups(d)[0].indices.length,20);
      const saved = {kind:'measure',indices:[6,7,8,9,10,11]};
      const augmented = TZSInsights.restoreGroup(d,p,saved);
      assert.equal(p.groups.length,1);
      assert.deepEqual(augmented.groups.at(-1).indices,saved.indices);
      const old = SmartLayout.build(d,augmented,augmented.groups.length-1);
      assert.deepEqual(old.book.pages[0].items.find(q=>q.kind==='chart').indices,saved.indices);
      for (const type of ['line','smooth','area','step','scatter','comet','aurora','stream','mixed','ridgeline','ribbon3d']) {
        assert.equal(Visual.limit(type),20);
        assert.deepEqual(PageModel.chooseColumns(type,d,g.indices),g.indices);
      }
      for (const paint of Object.keys(Visual.paints)) {
        const c = {color:7,indices:g.indices,paint};
        assert.equal(new Set(Visual.palette(c)).size,20);
        assert.equal(new Set(g.indices.map(k=>Chart.col(c,k))).size,20);
      }
    }
  }
  assert.equal(Visual.limit('gauge'),1);
  assert.equal(Visual.limit('density'),2);
  assert.equal(Visual.limit('globe'),3);
});
test('20 列有标注的单行快照、分类和趋势可用，单看与恢复不改变选择', () => {
  const indices = Array.from({length:20},(_,k)=>k);
  const report = {panels:[{kind:'trend',groups:[{title:'同单位',indices}]}]};
  for (const x of [[1], ['a','b','a','b'], [1,2,3,4,5,6]]) {
    const d = fixture(x, indices.map(k=>['探头'+k,x.map((_,i)=>17+Math.cos(k+i)),'V']), '观测', report);
    for (const pg of check(d).layouts.flat()) {
      for (const q of pg.items) assert(q.color>=0 && q.color<=8);
    }
  }
  const hidden = new Set();
  TZSSeries.toggle(indices,hidden,19,true);
  assert.deepEqual(indices.filter(k=>!hidden.has(k)),[19]);
  TZSSeries.toggle(indices,hidden,19,true);
  assert.equal(hidden.size,0);
  assert.equal(indices.length,20);
});
