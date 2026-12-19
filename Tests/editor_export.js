// Debug-only showcase built from the bundled simulated data. Tests both the
// entire page PNG and selection on returning to the editor.
const q = (selector) => document.querySelector(selector);
const all = (selector) => Array.from(document.querySelectorAll(selector));
const ensure = (v, msg) => {
  if (!v) throw Error(msg + ' ' + q('#toast').textContent);
};
const click = (s) => {
  ensure(q(s) && !q(s).disabled, '控件不可用 ' + s);
  q(s).click();
};
const op = (name) => click('[data-op="' + name + '"]');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const field = (k, v, phase = 'change') => {
  const el = q('[data-field="' + k + '"]');
  ensure(el, '缺少属性 ' + k);
  el.value = v;
  el.dispatchEvent(new Event(phase, { bubbles: true }));
};
const prop = (which, name, mark) => {
  click('[data-op=left][data-key=layers]');
  all('.pe-layer [data-op=select]')[which].click();
  field('title', name, 'input');
  if (mark) field('icon', mark);
};
const template = (kind, title) => {
  op('new-page');
  click('[data-template="' + kind + '"]');
  q('#pe-page-name').value = title;
  click('#modal [data-act=submit]');
  ensure(!q('#modal').open, '新建失败');
};
click('#toolbar [data-act=stage]');
await window.flushDashboard();
const original = await Mac.call('load');
click('.st-edit-page');
click('[data-op=right][data-key=page]');
field('name', '气温总览', 'input');
prop(0, '御苑气象志');
field('text', '御苑环境监测　·　模拟观测　·　2026 年 4 至 5 月', 'input');
prop(1, '最高气温', 'sun');
prop(2, '最低气温', 'temp');
prop(3, '平均气温', 'wave');
prop(4, '每日气温走势', 'line');
prop(5, '首末日对照', 'gauge');
prop(6, '温度山峦', 'wave');
prop(7, '环形温度日历', 'calendar');
prop(8, '逐日温度排序', 'bar');
click('[data-op=left][data-key=components]');
template('analysis', '温度分析');
prop(0, '御苑气象志');
field('text', '每日气温　·　模拟观测　·　2026 年 4 至 5 月', 'input');
prop(1, '最高气温', 'sun');
prop(2, '最低气温', 'temp');
prop(3, '平均气温', 'wave');
prop(4, '气温轨迹', 'line');
prop(5, '逐日温度分布', 'calendar');
prop(6, '温度相关性', 'gauge');
prop(7, '观测明细', 'table');
click('[data-op=right][data-key=page]');
click('[data-op=skin][data-key=court]');
op('preview');
await pause(1000);
const pane = q('.pe-reader');
pane.scrollTop = pane.scrollHeight;
const offset = pane.scrollTop;
ensure(offset > 0 && q('.pg-table-scroll tbody tr:last-child'), '未生成跨屏页面');
op('image');
for (let i = 0; i < 100 && PageEditor.busy; i++) await pause(80);
ensure(q('#toast').textContent.includes('已导出') && !PageEditor.busy, '整页图片导出失败');
ensure(
  Math.abs(pane.scrollTop - offset) < 2 && !document.body.classList.contains('taking'),
  '导出后没有恢复视图'
);
op('exit');
template('report', '观测简报');
click('[data-op=tab]');
prop(4, '每日气温走势', 'line');
click('[data-op=left][data-key=components]');
await window.flushDashboard();
ensure(original === (await Mac.call('load')), '改变了原始工作区');
ensure(q('.pe-selected canvas') && all('.pg-block').length === 9, '画布不完整');
await pause(3100);
return '自定义页面、跨屏导出、图层与工作区隔离通过';
