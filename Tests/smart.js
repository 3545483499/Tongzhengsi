// Run inside a debug WKWebView with a fresh, disposable native workspace.
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => {
  if (!ok) throw Error(msg + ' ' + $('#toast').textContent + ' ' + ($('#problem')?.textContent || ''));
};
const until = async (fn, msg) => {
  for (let i = 0; i < 150; i++) {
    if (fn()) return;
    await pause(50);
  }
  check(false, msg);
};
const click = (selector) => {
  const el = $(selector);
  check(el && !el.disabled, '无控件 ' + selector);
  el.click();
};
const op = (name) => click('[data-op="' + name + '"]');
const field = (name, val, phase = 'change') => {
  const el = $('[data-field="' + name + '"]');
  check(el, '未找到属性 ' + name);
  el.value = val;
  el.dispatchEvent(new Event(phase, { bubbles: true }));
};
const errors = [];
window.addEventListener('error', (e) => errors.push(e.message));
window.addEventListener('unhandledrejection', (e) => errors.push(e.reason?.message));
const cache = () => Mac.call('pagesLoad');
const snapshot = () => Mac.call('load');
const original = await snapshot(),
  pid = state.active;
check(!(await cache())[pid], '测试工作区非空');
click('#toolbar [data-act=smart]');
await until(() => $('.pe-mode-smart .pg-surface'), '打开智能看板');
check($('.pg-block[data-kind="profile"]') && $$('.pg-block[data-kind="chart"]').length === 2, '概览主图');
check(!$('.pg-block input,.pg-block textarea,[contenteditable=true]'), '原始读数可编辑');
check($('.pe-mode-smart [data-field=smart-group] option').textContent.includes('概览'), '没有指标分组');
op('why');
check($('.si-analysis table') && $('.si-analysis').textContent.includes('实测覆盖'), '没有选图依据');
op('smart-raw');
check($('#modal table') && !$('#modal textarea'), '原始明细不可用');
click('#modal [data-act=close]');
const tabNames = () => $$('[data-op=tab]').map((x) => x.textContent);
check(tabNames().includes('关联分析'), '关联页');
$$('[data-op=tab]')[1].click();
check($('.pg-graph') && !$('.viz-message'), '关联图不可用');
$$('[data-op=tab]')[2].click();
check($('.pg-data-table') && $('.si-summary'), '数据核验');
field('smart-group', '1');
click('[data-op=tab]');
field('smart-skin', 'dusk');
check($('.pg-surface').dataset.skin === 'dusk', '临时换色');
check($('.si-rank') && $('.pg-graph'), '同单位比较');
click('.pg-block[data-kind=rank] [data-pg=enlarge]');
check($('.pg-large .si-rank-line'), '放大条形比较');
click('#modal [data-act=close]');
op('present');
check($('.pe-present'), '演示');
click('.pe-flight [data-op=present]');
await window.flushDashboard();
check((await snapshot()) === original && !(await cache())[pid], '自动浏览写入持久化数据');
op('choose-pages');
check($$('.si-choice input:checked').length > 1, '没有多选');
click('#modal [data-act=submit]');
check($('.pe-mode-edit') && tabNames().length > 1, '整组编辑');
const initial = tabNames().length;
op('publish');
await until(() => $('.pe-mode-read'), '发布');
await window.flushDashboard();
const first = (await cache())[pid].text;
check(!JSON.parse(first).draft, '发布保留了草稿');
check(!/\\?"(?:values|stats|data|cells|rows|formula)\\?"\s*:/.test(first), '误存原始数据或计算结果');
op('edit');
click('[data-op=right][data-key=page]');
field('name', '第一笔', 'input');
field('name', '已修改', 'input');
op('smart');
await until(() => $('.pe-mode-smart'), '编辑内生成');
op('exit');
check($('.pe-mode-edit') && $('[data-field=name]').value === '已修改', '进入智能页丢失编辑进度');
op('undo');
check(
  $('[data-field=name]').value !== '第一笔' && $('[data-field=name]').value !== '已修改',
  '标题连续撤销失效'
);
op('redo');
check($('[data-field=name]').value === '已修改', '标题重做失败');
op('smart');
await until(() => $('.pe-mode-smart'), '重新生成');
field('smart-group', '2');
check($('.pg-block[data-kind=stat]'), '单列统计卡');
op('adopt');
check(tabNames().length === initial + 1, '没有追加草稿');
op('undo');
check(tabNames().length === initial, '不能一键撤销追加');
op('redo');
check(tabNames().length === initial + 1, '不能重做追加');
click('[data-op=left][data-key=layers]');
const statPos = $$('.pg-block').findIndex((e) => e.dataset.kind === 'stat');
$$('.pe-layer [data-op=select]')[statPos].click();
field('method', 'coverage');
check($('.si-method') && Array.from($$('.si-method')).some((e) => e.textContent === '完整率'), '统计方式');
op('publish');
await until(() => $('.pe-mode-read'), '追加发布');
await window.flushDashboard();
check((await snapshot()) === original, '编辑写入了工作区');
const saved = JSON.parse((await cache())[pid].text);
check(saved.published.pages.length === initial + 1 && saved.home, '发布页数量错');
const keep = saved.published.pages[0].name;
op('smart');
await until(() => $('.pe-mode-smart'), '已发布页面进入自动页');
op('adopt');
op('exit');
op('discard');
await until(() => $('.pe-mode-read'), '放弃修改后返回');
check(tabNames().length === initial + 1 && tabNames()[0] === keep, '放弃追加影响已发布的页面');
await start();
check($('.pe-mode-read') && tabNames().length === initial + 1, '个人首页被自动页替换');
await window.flushDashboard();
check((await snapshot()) === original, '重启改变了原始数据');
check(!errors.length, errors.join(','));
op('smart');
await until(() => $('.pe-mode-smart'), '重新打开自动看板');
field('smart-group', '1');
field('smart-skin', 'court');
click('[data-op=tab]');
op('smart-home');
click('#modal input[value=smart]');
click('#modal [data-act=submit]');
await until(() => !modal.open, '保存智能首页');
await window.flushDashboard();
await start();
await until(() => $('.pe-mode-smart'), '重启智能首页');
check($('[data-field=smart-group]').value === '1', '丢失记住的指标组');
check((await snapshot()) === original, '智能首页写入原始工作区');
check(
  JSON.stringify(JSON.parse((await cache())[pid].text).published) === JSON.stringify(saved.published),
  '智能首页覆盖手工页面'
);
await pause(2750);
return '智能看板的分组、关联、换色、只读核验、多页加入、草稿、撤销重做、保存重启通过';
