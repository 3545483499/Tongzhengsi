// Run as the --smoke-test script of the debug build. Never touches the user's workspace.
const q = (s) => document.querySelector(s);
const qa = (s) => Array.from(document.querySelectorAll(s));
const check = (ok, message) => {
  if (!ok) throw Error(message);
};
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let lastAction = 'startup';
const press = (s) => {
  const el = q(s);
  check(el && !el.disabled, '没有可用控件 ' + s);
  lastAction = s;
  el.click();
};
const hit = (name, root = '') => press(root + ' [data-act="' + name + '"]');
const shown = async (selector) => {
  for (let i = 0; i < 65 && !q(selector); i++) await delay(65);
  check(q(selector), '未绘制 ' + selector + ' ' + q('#toast').textContent + ' ' + errors.join(','));
};
const read = async () => {
  await window.flushDashboard();
  return JSON.parse(await Mac.call('load'));
};
const raw = (a) => JSON.stringify(a.projects.map((p) => [p.id, p.name, p.demo, p.datasets]));
const before = raw(await read());
const errors = [];
window.addEventListener('error', (e) => errors.push(lastAction + ' · ' + e.message + ' ' + (e.error?.stack || '')));
hit('studio');
const kinds = qa('[data-kind]').map((node) => node.dataset.kind);
check(kinds.length === 31 && kinds.includes('density'), '进阶图形数量异常');
for (const kind of kinds) {
  if (kind === 'globe') continue;
  press('[data-kind="' + kind + '"]');
  await delay(32);
  check(
    q('#modal .viz-host canvas, #modal .viz-host svg :is(path,rect,circle,line), #modal .v-runner') &&
      !q('#modal .viz-message') &&
      !q('#modal [data-act="submit"]').disabled,
    kind + ' 预览异常 ' + q('#modal .viz-host').textContent.slice(0, 90)
  );
}
press('[data-kind=globe]');
check(q('#modal [data-act="submit"]').disabled, '普通温度读数被解释为经纬度');
const geo = Object.freeze({
  x: Object.freeze(['甲站', '<img onerror=throw>']),
  xLabel: '站点',
  series: Object.freeze([
    { name: '经度', unit: '°', values: Object.freeze([108, 122]) },
    { name: '纬度', unit: '°', values: Object.freeze([34, 27]) },
  ]),
});
const panel = document.createElement('div');
panel.style.cssText = 'width:490px;height:320px;position:absolute;top:0';
document.body.append(panel);
check(
  !Visual.mount(panel, { type: 'globe', indices: [0, 1] }, geo) &&
    panel.querySelector('canvas') &&
    !panel.querySelector('img'),
  '地球散点'
);
panel.remove();
press('[data-kind=network]');
press('[data-paint=azure]');
q('#v-title').value = '系数 · 只读';
q('#v-width').value = '1';
hit('submit', '#modal');
await delay(200);
let saved = await read();
const card = saved.projects[0].cards.at(-1);
check(card.type === 'network' && card.paint === 'azure' && card.width === 1, '新卡片未保存');
await shown('.advanced .plot svg');
hit('expand', '.advanced');
await delay(130);
await shown('.enlarged .advanced .plot svg');
hit('close', '#modal');
hit('card-menu', '.advanced');
hit('edit-card', '#popover');
check(q('#v-source').disabled, '原数据源未锁定');
press('[data-kind=aurora]');
hit('submit', '#modal');
await delay(200);
await shown('.advanced .plot canvas');
hit('stage');
await delay(160);
check(
  qa('.st-panel').length === 5 && q('.st-panel canvas') && q('.st-panel svg') && q('.v-runner'),
  '全景看台未显示'
);
hit('slot-studio', '.st-panel');
check(q('#v-source').disabled && q('#v-group').disabled, '分组没有锁定');
press('[data-kind=gauge]');
press('#v-series input[value="2"]');
hit('submit', '#modal');
check(
  q('.st-panel .st-type').value === 'gauge' && q('.st-panel small').textContent.includes('平均气温'),
  '单图选列失败'
);
saved = await read();
check(saved.projects[0].stage?.choices && saved.projects[0].openStage, '看台未保存');
await start();
check(q('.st-panel .st-type').value === 'gauge', '看台未恢复');
hit('slot-reset', '.st-panel');
check(q('.st-panel .st-type').value === 'aurora', '未恢复默认图');
for (let i of [1, 2, 0]) {
  press('[data-act=stage-tab][data-index="' + i + '"]');
  await delay(180);
  check(!q('.st-panel .viz-message'), '预设出错 ' + i);
}
hit('slot-expand', '.st-panel');
check(q('.st-large canvas'), '未能单图展开');
hit('close', '#modal');
hit('stage-cycle');
hit('stage-cycle');
hit('stage-back');
await delay(150);
check(!q('.st-wrap'), '返回看板失败');
await shown('.advanced .plot canvas');
check(before === raw(await read()), '原始数据被改变');
check(!errors.length, errors.join(','));
hit('stage');
await delay(820);
hit('stage-export');
for (let i = 0; i < 70 && document.body.classList.contains('taking'); i++) await delay(90);
check(q('#toast').textContent.includes('看台图片已导出'), '未能生成 PNG');
q('#toast').className = '';
return '31 renderers, studio, stage persistence and immutability OK';
