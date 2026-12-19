// Native smoke scenario, executed with an isolated workspace only.
const check = (condition, reason) => {
  if (!condition) throw Error(reason);
};
const find = (key) => document.querySelector(key);
const hit = (key) => {
  check(find(key), '找不到 ' + key);
  find(key).click();
};
const use = (name, parent = '') => hit(parent + ' [data-act="' + name + '"]');
const db = async () => {
  await window.flushDashboard();
  return JSON.parse(await Mac.call('load'));
};
const originals = (data) => JSON.stringify(data.projects.map((p) => [p.id, p.name, p.datasets]));
const first = await db(),
  raw = originals(first);
const expectLocked = async (key, payload) => {
  let blocked = false;
  try {
    await Mac.call(key, payload);
  } catch {
    blocked = true;
  }
  check(blocked, '未阻止 ' + key);
  check(originals(await db()) === raw, '原始数据发生变化');
};
check(!find('#f-picker,[data-act=import],[data-act=new],[data-act=remove-p]'), '仍有手动写入入口');
use('card-menu', '.metric');
use('edit-card', '#popover');
check(find('#source').disabled, '已有来源可编辑');
hit('.symbols [value=bolt]');
use('submit');
check((await db()).projects[0].cards[0].symbol === 'bolt', '指标图标');
use('card-menu', '.chart');
use('edit-card', '#popover');
hit('.types [value=bar]');
hit('.symbols [value=chip]');
use('submit');
check(!!find('.chart .card-symbol'), '图表图标');
check(
  (await db()).projects[0].cards.some((c) => c.symbol === 'chip' && c.type === 'bar'),
  '图表类型'
);
use('legend');
check(!!find('.legend.off'), '可切换图例');
use('expand');
check(!!find('dialog .plot'), '大图');
use('close', 'dialog');
use('card-menu', '.chart');
use('raw', '#popover');
check(!!find('#modal .source-lock') && !find('dialog input,dialog textarea,dialog [contenteditable]'), '表格只读');
use('close', 'dialog');
hit('[data-key=data]');
use('dataset-menu');
check(!find('[data-act=append],[data-act=replace],[data-act=remove-d]'), '数据操作入口未移除');
check(!!find('[data-act=csv],[data-act=json]'), '导出副本');
use('preview');
check(find('tbody tr') && !find('dialog input'), '显示原始读数');
use('close', 'dialog');
hit('[data-key=palette]');
hit('.theme[data-key=night]');
use('example-css');
use('save-css');
check(getComputedStyle(find('.widgets')).getPropertyValue('--color-1').trim() === '#ba4531', 'CSS 应用');
hit('.projects .project:nth-child(2) button');
use('card-menu', '.chart');
use('remove-c', '#popover');
use('submit');
hit('.projects .project:first-child button');
const current = await db();
check(originals(current) === raw, '调整样式、移除卡片后数据一致');
for (const change of [
  (d) => (d.projects[0].datasets[0].series[0].values[0] = 999),
  (d) => d.projects[0].datasets.pop(),
  (d) => d.projects.pop(),
  (d) => d.projects[0].datasets[0].x.push('追加'),
]) {
  const modified = JSON.parse(JSON.stringify(current));
  change(modified);
  await expectLocked('save', { text: JSON.stringify(modified) });
}
await expectLocked('seed', { text: JSON.stringify(first) });
await expectLocked('importBatch', { text: JSON.stringify(current), digest: 'not-a-claim' });
await expectLocked('open', {});
return '自定义图标、切换图表、CSS、表格只读、卡片移除、项目切换和原生写入拦截均通过';
