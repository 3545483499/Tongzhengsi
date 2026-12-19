// Offline renderer workload only. Synthetic source lives in this debug page's
// memory and is not passed to either storage channel.
const assert = (ok, what) => {
  if (!ok) throw Error(what);
};
const before = await Mac.call('load');
const x = Array.from({ length: 100000 }, (_, i) => i);
const d = {
  name: '多通道信号',
  id: uid(),
  xLabel: '样本',
  x,
  series: Array.from({ length: 9 }, (_, k) => ({
    name: '通道 ' + (k + 1),
    unit: 'A',
    values: x.map((v, i) => ((i + k) % 3 ? Math.sin(i / 312) * 5 + Math.cos(i / 129 + k) : null)),
  })),
};
const pr = makeProject('性能测试', '#356');
pr.datasets = [d];
pr.autoHome = true;
state = lockSources({ active: pr.id, projects: [pr], collapsed: false });
const frame = () => new Promise((r) => requestAnimationFrame(r));
const t = performance.now();
const profile = await TZSInsights.request(d),
  a = performance.now();
assert(profile.stats[0].count === 66666, '记录数');
const groupIndex = profile.groups.findIndex(g => g.kind === 'measure' && g.indices.length === d.series.length);
assert(groupIndex >= 0, '九列同单位有序数据被拆开');
await PageEditor.openSmart(d.id, { index: groupIndex });
const b = performance.now();
await frame();
await frame();
const nodes = $$('.pg-graph svg *').length;
const chartBefore = $('.pg-graph svg');
assert(nodes > 10 && nodes < 200, '稀疏图形节点过多');
assert(!$('.pg-graph').innerHTML.includes('NaN'), '坐标无效');
$('.pg-block[data-kind=metric] [data-pg=raw]').click();
assert($('.si-raw-nav span').textContent.includes('100000'), '跳到末页');
$('.si-raw-nav [data-view-page=first]').click();
assert($('#modal tbody td').textContent === '0', '跳到首页');
$('.si-raw-nav [data-view-page=next]').click();
assert($('#modal tbody td').textContent === '100', '下一页');
$('#modal [data-act=close]').click();
const relation = $$('[data-op=tab]').find((b) => b.textContent.includes('关联分析'));
assert(relation, '大数据关联分析缺失');
relation.click();
await frame();
await frame();
const count = Number($('.pg-graph [data-paired]')?.dataset.paired);
assert(count === profile.groups[groupIndex].pair.n, '二维密度遗漏配对读数');
assert(!$('.pg-graph').innerHTML.includes('NaN'), '密度图坐标无效');
const turns = [],
  synchronous = [];
for (let i = 0; i < 4; i++) {
  $('[data-op=tab]:last-child').click();
  await frame();
  await frame();
  const now = performance.now();
  $('[data-op=tab]').click();
  synchronous.push(Math.round(performance.now() - now));
  await frame();
  await frame();
  turns.push(Math.round(performance.now() - now));
}
assert(before === (await Mac.call('load')), '性能测试写入了工作区');
assert(chartBefore === $('.pg-graph svg'), '切页重建了未变更的曲线');
assert(
  [...$$('.si-rank-line strong')].every((el) => el.scrollWidth <= el.clientWidth + 1),
  '长读数被截断'
);
await PageEditor.openSmart(d.id, { focus: 0 });
await frame();
const bins = $$('.pg-graph [data-frequency]');
assert(
  bins.length > 1 && bins.reduce((n, el) => n + Number(el.dataset.frequency), 0) === profile.stats[0].count,
  '全量频数分箱不完整'
);
assert(
  d.series[0].values[0] === null && d.series[0].values[1] === Math.sin(1 / 312) * 5 + Math.cos(1 / 129),
  '统计变动了原始数据'
);
assert(before === (await Mac.call('load')), '统计分布更改了工作区');
return (
  '100 万格 WKWebView · 分析 ' +
  Math.round(a - t) +
  ' ms · 生成布局与图形 ' +
  Math.round(b - a) +
  ' ms · 图形节点 ' +
  nodes +
  ' · 切回同步耗时 ' +
  synchronous.join(' / ') +
  ' ms · 含两帧等待 ' +
  turns.join(' / ') +
  ' ms'
);
