'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('../Web/xy-data');

function table(id, x, columns, xLabel = '首列') {
  const series = columns.map((values, i) => Object.freeze({
    name: '指标' + i, unit: i ? '%' : '°C', values: Object.freeze(values),
  }));
  return Object.freeze({
    id, name: '观测站', x: Object.freeze(x), xLabel, series: Object.freeze(series),
  });
}
const ref = (dataId, index) => Object.freeze({ dataId, index });
const pair = (a, b) => Object.freeze([ref('a', a), ref('a', b)]);
const cross = Object.freeze([ref('a', 0), ref('b', 0)]);
function counts(result) {
  const { points, total, missing, unmatched, ambiguous } = result;
  assert.equal(points.length + missing + unmatched + ambiguous, total);
  return [total, points.length, missing, unmatched, ambiguous];
}

test('same-table coordinates use row identity, retain zero and negatives, and skip only missing pairs', () => {
  const d = table('a', ['K','K','K','','L','M'], [[0,-3,null,2,4,Infinity],[2,0,5,-1,null,7]]);
  const r = build([d], pair(0,1));
  assert.equal(r.error, '');
  assert.equal(r.cross, false);
  assert.deepEqual(counts(r), [6,3,3,0,0]);
  assert.deepEqual(r.axes, [
    {name:'指标0',unit:'°C',source:'观测站',kind:'number'},
    {name:'指标1',unit:'%',source:'观测站',kind:'number'},
  ]);
  assert.deepEqual(r.points, [
    {x:0,y:2,i:0,j:0,label:'K'}, {x:-3,y:0,i:1,j:1,label:'K'}, {x:2,y:-1,i:3,j:3,label:''},
  ]);
  assert.deepEqual(build([d], pair(1,0), 3).points, [{x:-1,y:2,i:3,j:3,label:''}]);
  assert.deepEqual(counts(build([d], pair(-1,0))), [6,3,3,0,0]);
});

test('first column can appear on either axis without losing labels, dates, units or category codes', () => {
  const d = table('a', ['1.25','0',-2,'3e1'], [[10,12,14,16]], '时间（秒）');
  const r = build([d], pair(0,-1));
  assert.deepEqual(r.axes[1], {name:'时间',unit:'秒',source:'观测站',kind:'number'});
  assert.deepEqual(r.points.map(p => p.y), [1.25,0,-2,30]);
  assert.equal(r.points[3].label, '3e1');
  for (const [x, kind] of [
    [['2024-02-29','2024-02-28'], 'date'],
    [['2026-02-29','2026-02-28'], 'category'],
    [['001','002'], 'category'],
    [['126000000000000000','126000000000000001'], 'category'],
    [['东门','西廊'], 'category'],
    [['1','2'], 'number'],
  ]) {
    const d = table('a', x, [[0,1]]);
    const r = build([d], pair(-1,0));
    assert.equal(r.axes[0].kind, kind);
    assert.deepEqual(r.points.map(p => p.x), kind === 'number' ? x.map(Number) : x);
    assert.deepEqual(build([d], pair(0,-1)).points.map(p => p.y), r.points.map(p => p.x));
  }
});

test('different tables match unique original keys, never positions or rounded coordinates', () => {
  const a = table('a', ['乙','甲',0,'01',' 甲','丙','丁','戊','己','庚','庚','','  '],
    [[10,11,0,13,14,15,null,17,18,19,20,21,22]]);
  const b = table('b', ['甲','丙','乙','0','1','丁','戊','己','己','庚','','  '],
    [[-1,0,2,3,4,5,null,7,8,9,10,11]]);
  const r = build([b,a], cross);
  assert.equal(r.error, '');
  assert.equal(r.cross, true);
  assert.deepEqual(counts(r), [13,4,2,4,3]);
  assert.deepEqual(r.points, [
    {x:10,y:2,i:0,j:2,label:'乙'}, {x:11,y:-1,i:1,j:0,label:'甲'},
    {x:0,y:3,i:2,j:3,label:'0'}, {x:15,y:0,i:5,j:1,label:'丙'},
  ]);
  // 丁 has a missing measurement in A, but the newly selected A key is present.
  assert.deepEqual(build([a,b], [ref('a',-1),ref('b',0)]).points.map(p=>p.x), ['乙','甲','0','丙','丁']);
  const inverted = build([a,b], [...cross].reverse());
  assert.deepEqual(inverted.points.map(p=>p.label), ['甲','丙','乙','0']);
  assert.deepEqual(inverted.points.map(p=>p.j), [1,5,0,2]);
});

test('range limits only X and cannot hide duplicate matches or backfill from older records', () => {
  const a = table('a', ['K','z','b','K','a'], [[1,2,3,4,5]]);
  const b = table('b', ['a','K','z','b','b'], [[6,7,8,9,10]]);
  const r = build([a,b], cross, 3);
  assert.deepEqual(counts(r), [3,1,0,0,2]);
  assert.deepEqual(r.points, [{x:5,y:6,i:4,j:0,label:'a'}]);
  assert.deepEqual(counts(build([a,b],cross,500)), [5,2,0,0,3]);
  const updated = table('b', ['K','a'], [[-1,11]]);
  assert.deepEqual(build([a,updated],cross,1).points, [{x:5,y:11,i:4,j:1,label:'a'}]);
  assert.equal(r.points[0].y, 6);
});

test('invalid references and empty matches are explained without inventing fallback columns', () => {
  const a = table('a', ['K'], [[1],[null]]);
  const b = table('b', ['k'], [[2]]);
  for (const refs of [null, [], [ref('a',0)], pair(0,0), pair(-1,-1), pair(-2,0),
    pair(0,2), pair('1',0), pair(null,0), cross, [null,ref('a',0)]]) {
    const r = build([a],refs);
    assert.ok(r.error);
    assert.deepEqual(r.points, []);
  }
  assert.ok(build([a,a],pair(0,1)).error);
  assert.ok(build([a],pair(-1,0),-1).error);
  assert.match(build([table('a',[],[[]])],pair(-1,0)).error, /没有记录/);
  assert.match(build([a],pair(0,1)).error, /缺测/);
  assert.match(build([a,b],cross).error, /唯一配对/);
});

test('100,000-row cross-table pairing retains the original row references for every point', () => {
  const n = 100000, xs = Array.from({length:n},(_,i)=>i), reversed = xs.slice().reverse();
  const a = table('a',xs,[reversed]), b = table('b',reversed,[xs]);
  const r = build([a,b],cross);
  assert.deepEqual(counts(r), [n,n,0,0,0]);
  assert.deepEqual(r.points[9],{x:n-10,y:n-10,i:9,j:n-10,label:'9'});
  assert.deepEqual(r.points.at(-1),{x:0,y:0,i:n-1,j:0,label:String(n-1)});
});

test('picker availability matches the actual join for every replacement axis', () => {
  const a=table('a',['A','B','C','D','E','F'],[[1,null,3,4,5,null],[null,2,3,null,null,4],[null,null,null,null,null,null]]);
  const b=table('b',['F','D','D','B','C','A'],[[0,2,3,null,5,null],[0,7,null,6,null,8]]);
  for (const axes of [pair(0,1),pair(1,1),cross,[ref('b',-1),ref('a',0)]]) {
    for (const range of [0,3]) {
      const datasets=[a,b], r=build(datasets,axes,range,true);
      for (const k of [0,1]) {
        const source=datasets.find(d=>d.id===axes[k].dataId);
        for (let i=-1;i<source.series.length;i++) {
          const changed=axes.slice();
          if(axes[1-k].dataId===source.id && axes[1-k].index===i) continue;
          changed[k]=ref(source.id,i);
          assert.equal(r.counts[k][i+1],build(datasets,changed,range).points.length);
        }
      }
    }
  }
  assert.equal(build([a],pair(0,2)).axes.length,2);
  assert.equal(build([a],pair(0,0),0,true).axes.length,0);
});
