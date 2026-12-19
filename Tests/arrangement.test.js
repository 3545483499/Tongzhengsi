'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInThisContext } = require('node:vm');
const { randomUUID } = require('node:crypto');
for (const name of ['series','layout-engine','reports','comparison','arrangement']) require('../Web/' + name);
const A = TZSArrangement, C = TZSComparison;
globalThis.uid = randomUUID;
globalThis.Visual = { limit: () => 20, is: () => false };
runInThisContext(readFileSync(join(__dirname,'../Web/page-model.js'),'utf8'));

function dataset(id, order = 0) {
  const x = ['2026-02-28','2026-03-01'];
  const series = ['A','B','C','D'].map((name,i) => ({
    name:id + name, unit:i === 1 ? 'kPa' : '°C', values:[i, i * 2],
  }));
  const indices = [1,2,3,0];
  const group = {
    title:'日观测', indices,
    comparison:{label:'总览', note:'样本', order, digits:2},
    cells:x.map(() => indices.map(k => ({note:'数据' + k, samples:10 + k}))),
  };
  return { id, name:id, x, series, report:{panels:[{
    kind:'trend', title:'观测', width:2, caption:'', dailyTicks:true, groups:[group],
  }]}};
}
const page = () => {
  const pg = PageModel.sheet('示例');
  pg.items = [
    PageModel.component('banner', {}),
    { id:uid(), kind:'chart', dataId:'A', x:0, y:4, w:12, h:12 },
    { id:uid(), kind:'chart', dataId:'B', x:0, y:18, w:12, h:12, mute:true },
  ];
  return pg;
};
test('a saved choice survives changes to names, sort order and newly introduced groups', () => {
  const a=dataset('A'), b=dataset('B',1), c=dataset('C',2);
  const refs=TZSReports.freeze([A.reference(C.groups([a,b])[1],[3,0])]);
  b.report.panels[0].groups[0].comparison={label:'新标签',note:'说明',digits:2,order:20};
  const items=page().items;
  const all=C.groups([b,c,a]);
  assert.deepEqual(A.resolve(all,items,null).map(g=>g.d.id),['A']);
  const selected=A.resolve(all,items,refs);
  assert.equal(selected.length,1);
  assert.equal(selected[0].label,'新标签');
  assert.deepEqual(selected[0].selected,[3,0]);
  assert.deepEqual(A.resolve(C.groups([a,c]),items,refs),[]);
  assert.deepEqual(A.resolve(all,items,[{...refs[0],indices:[12]}]),[]);
});
test('field order follows source indices and keeps measurement annotations attached', () => {
  const d=dataset('A');
  TZSReports.validate(d.report,d);
  TZSReports.freeze(d);
  const [g]=C.groups([d]);
  const [manual]=A.resolve([g],[],[A.reference(g,[3,0,1])]);
  const rows=C.readings(manual,d.x[1],'day',1);
  assert.deepEqual(rows.map(r=>[r.value,r.delta,r.note,r.samples]),[
    [6,3,'数据3',13],[0,0,'数据0',10],[2,1,'数据1',11],
  ]);
  assert.deepEqual(A.trends([manual]).map(q=>q.indices),[[3,0],[1]]);
  assert.deepEqual(g.group.indices,[1,2,3,0]);
});
test('muting collapses just the comparison band and removal does not regenerate it', () => {
  const p={datasets:[dataset('A')]}, pg=page();
  const band=A.materialize(pg,p);
  assert.ok(PageGrid.valid(pg.items));
  assert.equal(band.y,4);
  assert.equal(pg.items[2].y,4+band.h);
  band.mute=true;
  assert.deepEqual(A.presented(pg).items.map(q=>q.y),[0,4,18]);
  assert.equal(pg.items[2].y,4+band.h);
  pg.items=pg.items.filter(q=>q!==band);
  A.materialize(pg,p);
  assert.equal(pg.items.length,3);
});
test('creating a topic splits units and only saves structural references', () => {
  const p=TZSReports.freeze({datasets:[dataset('A'),dataset('B')],name:'监测站'});
  const pg=TZSReports.freeze(page());
  const refs=C.groups(p.datasets).map(g=>A.reference(g,[1,0,3]));
  const topic=A.topic(pg,'独立页',{...A.defaults(),refs,mute:false},p);
  assert.ok(PageGrid.valid(topic.items));
  assert.deepEqual(topic.items.filter(q=>q.kind==='chart').map(q=>q.indices),[[1],[0,3],[1],[0,3]]);
  assert.equal(topic.items.filter(q=>q.mute).length,0);
  assert.equal(topic.items.length,6);
  assert.doesNotMatch(JSON.stringify(topic),/"(cells|values|data|rows|estimate|samplesCount)":/);
  assert.throws(()=>A.topic(pg,'缺少来源',{refs}, {datasets:[]}),/可用/);
});
test('list movement is immutable and never creates missing selections', () => {
  const a=Object.freeze(['first','second','last']);
  assert.deepEqual(A.move(a,2,0),['last','first','second']);
  assert.deepEqual(A.move(a,-1,0),a);
  assert.deepEqual(A.move(a,1,3),a);
});
test('ordinary calendar tables are opt-in, validate dates and split 21 columns into 20 + 1', () => {
  const x=['2026-02-28','2026-02-28','2026-03-01'];
  const table={ id:'daily', name:'日测', x, series:Array.from({length:21}, (_,i)=>({
    name:'温度'+i, unit:'°C', values:[3,i,i*2],
  })) };
  TZSReports.freeze(table);
  assert.equal(C.groups([table]).length,0);
  const list=C.available([table]);
  assert.deepEqual(list.map(g=>g.group.indices.length),[20,1]);
  assert.deepEqual(A.automatic(list,[{dataId:'daily'}]),[]);
  const ref=A.reference(list[1]);
  assert.equal(ref.panel,-1);
  assert.equal(C.readings(A.resolve(list,[],[ref])[0],x.at(-1),'day',1)[0].delta,20);
  for(const bad of [[1,2],['2026-02-30'],['2026-02-01','2025-12-31'],['2026-01-01T12:00']])
    assert.deepEqual(C.available([{...table,x:bad}]),[]);
});

test('visible two-axis plots track both sources on boards and personal pages', () => {
  const axes=[{dataId:'A',index:1},{dataId:'B',index:0}];
  const groups=C.groups([dataset('A'),dataset('B'),dataset('C')]);
  for (const item of [{kind:'xy', axes},{type:'xy',dataId:'A',axes}]) {
    assert.deepEqual(A.automatic(groups,[item]).map(g=>g.d.id).sort(),['A','B']);
    assert.equal(A.automatic(groups,[{...item,mute:true}]).length,0);
  }
});
