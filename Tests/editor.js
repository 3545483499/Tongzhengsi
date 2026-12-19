// Exercise real WKWebView controls and the native page store in an isolated workspace.
const find = (s) => document.querySelector(s);
const all = (s) => Array.from(document.querySelectorAll(s));
const check = (ok, msg) => {
  if (!ok) throw Error(msg + ' · ' + find('#toast').textContent);
};
const pause = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (fn, message) => {
  for (let i = 0; i < 130; i++) {
    if (fn()) return;
    await pause(45);
  }
  check(false, message);
};
const click = (selector) => {
  const el = find(selector);
  check(el && !el.disabled && el.getClientRects().length, '没有可用操作 ' + selector);
  el.click();
};
const op = (key) => click('[data-op="' + key + '"]');
const insert = (kind) => click('[data-insert="' + kind + '"]');
const edit = (key, value, type = 'change') => {
  const input = find('[data-field="' + key + '"]');
  check(input && !input.disabled, '没有编辑项 ' + key);
  input.value = value;
  input.dispatchEvent(new Event(type, { bubbles: true }));
};
const draft = async () => {
  await window.flushDashboard();
  const items = await Mac.call('pagesLoad');
  const raw = items[state.active]?.text;
  check(raw, '没有本地页面');
  return JSON.parse(raw);
};
const activePage = (book) => book.pages.find((pg) => pg.id === book.active);
const now = async () => activePage((await draft()).draft);
const template = (kind, name) => {
  op('new-page');
  click('[data-template="' + kind + '"]');
  find('#pe-page-name').value = name;
  click('#modal [data-act=submit]');
  check(!find('#modal').open, '新建失败');
};
const block = (kind) => '.pg-block[data-kind="' + kind + '"]';
const mouse = (target, type, x, y, shiftKey = false) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      pointerId: 64,
      pointerType: 'mouse',
      isPrimary: true,
      clientX: x,
      clientY: y,
      bubbles: true,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      shiftKey,
    })
  );
const point = (selector) => {
  const rect = find(selector).getBoundingClientRect();
  return [rect.x + rect.width / 2, rect.y + rect.height / 2];
};
const drag = (selector, to) => {
  const origin = point(selector);
  mouse(find(selector), 'pointerdown', ...origin);
  mouse(window, 'pointermove', ...to);
  mouse(window, 'pointerup', ...to);
};
const errors = [];
window.addEventListener('error', (e) => errors.push(e.message));
const p = project(),
  current = p.id;
const original = await Mac.call('load');
click('#toolbar [data-act=page-edit]');
check(!!find('.pe-mode-edit'), '原看板不能进入编辑器');
check(all('.pg-block').length === p.cards.length + 1, '原看板布局不完整');
check(all('.pg-block .pg-body:not([inert])').length === 0, '编辑时误操作图形');
check(
  !find('.pg-block input:not([type=range]),.pg-block textarea,[contenteditable=true]'),
  '原始区域出现编辑控件'
);
op('exit');
check((await Mac.call('load')) === original, '打开编辑器改写工作区');
click('#toolbar [data-act=stage]');
await until(() => find('.st-edit-page'), '未进入全景看台');
await window.flushDashboard();
const baseline = await Mac.call('load');
click('.st-edit-page');
await pause(100);
check(find('.pg-graph canvas') && all('.pg-block').length === 9, '全景组件缺失');
const typeSelect = find('[data-field=type]');
check(typeSelect.querySelectorAll('option').length === 37&&typeSelect.querySelector('[value=density]'), '图形目录不完整');
op('gallery');
click('#modal [data-kind=ridgeline]');
click('#modal [data-act=submit]');
check(find('[data-field=type]').value === 'ridgeline', '工坊没有应用到当前组件');
op('undo');
edit('type', 'globe');
op('preview');
op('publish');
check(find('.pe-review')?.textContent.includes('经度'), '坐标缺失没有说明');
op('review');
check(find('[data-field=type]').value === 'globe', '未定位到出错组件');
op('undo');
edit('frame', 'top');
op('brush');
const otherChart = all('.pg-block[data-kind=chart] .pg-hit')[1];
mouse(otherChart, 'pointerdown', 0, 0);
mouse(window, 'pointerup', 0, 0);
check(
  find('[data-field=type]').value === 'radar' && find('[data-field=frame]').value === 'top',
  '格式刷改变内容或未应用'
);
op('undo');
op('undo');
const width = find('.pg-surface').getBoundingClientRect().width;
const edge = '.pe-selected [data-edge=se]',
  corner = point(edge);
drag(edge, [corner[0] - width / 12, corner[1] + width / 25]);
await pause();
let selected = (await now()).items.find((q) => q.kind === 'chart');
check(selected.w === 7 && selected.h === 15, '缩放取整错误');
op('undo');
op('redo');
op('undo');
check((await now()).items.find((q) => q.kind === 'chart').w === 8, '撤销重做');
const source = block('metric') + ' .pg-hit';
const cells = all(source).map((q) => q.getBoundingClientRect());
mouse(find('.pe-desk'), 'pointerdown', cells[0].left - 2, cells[0].top - 1);
mouse(window, 'pointermove', cells[1].left + 40, cells[1].bottom - 3);
mouse(window, 'pointerup', cells[1].left + 40, cells[1].bottom - 3);
check(all('.pe-selected').length === 2, '框选失败');
mouse(find('.pe-desk'), 'pointerdown', 5, 5);
mouse(window, 'pointerup', 5, 5);
drag(source, point('.pg-block:nth-of-type(3) .pg-hit'));
await pause();
check((await now()).items.filter((q) => q.kind === 'metric')[0].x === 4, '同尺寸组件没有交换');
const second = find('.pg-block:nth-of-type(3) .pg-hit');
mouse(second, 'pointerdown', ...point('.pg-block:nth-of-type(3) .pg-hit'), true);
check(all('.pe-selected').length === 2, '多选失败');
click('[data-op=align][data-key=top]');
op('copy');
const before = (await now()).items;
template('blank', '第二页');
op('paste');
const copies = (await now()).items;
check(copies.length === 2 && copies[1].x - copies[0].x === 4, '跨页粘贴改变相对位置');
check(
  copies.every((q) => !before.some((t) => q.id === t.id)),
  '组件 ID 重复'
);
op('lock');
check(find('[data-op=remove]').disabled, '锁定后仍可删除');
op('lock');
op('page-left');
check(find('[data-op=tab]').textContent === '第二页', '页面前移失败');
op('page-right');
insert('note');
edit('title', '<img src="x">', 'input');
edit('text', '注记 <b>abc</b>', 'input');
check(
  !find('.pg-block img,.pg-block p b') && find('.pg-block p').textContent.includes('<b>abc</b>'),
  '注记被当作 HTML'
);
insert('clock');
check(find('.pg-time').textContent.length === 8, '本机时钟');
insert('table');
check(find('.pg-table-scroll td'), '只读表格空白');
insert('line');
edit('type', 'radar');
edit('title', '横向对比', 'input');
check((await now()).items.at(-1).type === 'radar', '图形切换没有保存');
op('lock');
check(find('[data-field=title]').matches(':disabled'), '已锁定的标题仍可修改');
op('lock');
op('raw');
check(find('#modal').open && !find('#modal input,#modal textarea'), '原始明细出现编辑框');
click('#modal [data-act=close]');
click('[data-op=left][data-key=layers]');
op('layer-mute');
const count = (await now()).items.length;
op('preview');
check(all('.pg-block').length === count - 1, '没有隐藏图层');
check(!find('.pe-reader .pg-hit'), '预览保留编辑遮罩');
click('.pg-block[data-kind=chart] [data-pg=enlarge]');
check(find('#modal .pg-large'), '不能放大图表');
click('#modal [data-act=close]');
op('present');
check(find('.pe-present'), '不能进入演示');
document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check(!find('.pe-present'), '不能退出演示');
op('exit');
op('layer-mute');
click('[data-op=right][data-key=page]');
click('[data-op=skin][data-key=amber]');
op('css');
find('#pe-style').value = '.page {--ink:#201827;--color-1:#86416a;--radius:16px}';
click('#modal [data-act=submit]');
check(!find('#modal').open && (await now()).radius === 16, '应用 CSS 失败');
op('exit');
op('keep');
await until(() => find('.st-edit-page'), '无法保留草稿');
check((await draft()).draft.pages.length === 2, '草稿未写入');
click('.st-edit-page');
check(all('[data-op=tab]').length === 2, '未恢复草稿');
op('publish');
await until(() => find('.pe-mode-read'), '保存并展示失败');
const saved = await draft();
check(saved.home && saved.published.pages.length === 2 && !saved.draft, '没有分离草稿和已发布页面');
check(
  !/("values"|"rows"|"series"|"report"|"datasets"|"cells")\s*:/.test(JSON.stringify(saved)),
  '页面混入原始读数'
);
op('edit');
op('copy-page');
op('exit');
op('discard');
await until(() => find('.pe-mode-read'), '放弃失败');
check(!(await draft()).draft, '没有清除草稿');
await start();
await until(() => find('.pe-mode-read'), '重启未载入项目首页');
check(all('[data-op=tab]').length === 2 && all('.pg-block').length === count, '重启布局不一致');
check((await Mac.call('load')) === baseline, '整个页面编辑流程改写了原始工作区文件');
check(Object.isFrozen(project().datasets[0].series[0].values), '原始值未冻结');
const edits = JSON.parse(baseline);
edits.projects.find((t) => t.id === current).datasets[0].series[0].values[0] = 88888;
let blocked = false;
try {
  await Mac.call('save', { text: JSON.stringify(edits) });
} catch {
  blocked = true;
}
check(blocked, '普通保存通道允许修改数值');
const bad = JSON.parse(JSON.stringify(saved));
bad.published.pages[0].items[1].values = [2, 3];
blocked = false;
try {
  await Mac.call('pagesSave', { projectId: current, text: JSON.stringify(bad) });
} catch {
  blocked = true;
}
check(blocked, '原生页面通道接受了原始值');
check((await Mac.call('load')) === baseline, '拒绝写入后工作区改变');
op('pin');
await until(() => find('[data-op=pin]').textContent.includes('设为首页'), '无法移除首页');
edit('project', state.projects.find((item) => item.id !== current).id);
await until(() => state.active !== current, '不能切换项目');
check(!PageRepo.get().published && !PageRepo.get().draft, '项目间页面混用');
click('.project[data-id="' + current + '"] button');
await until(() => find('.st-edit-page'), '未恢复原项目看台');
click('.st-edit-page');
click('[data-op=tab]');
mouse(find(block('chart') + ' .pg-hit'), 'pointerdown', ...point(block('chart') + ' .pg-hit'));
mouse(window, 'pointerup', 0, 0);
await pause(80);
check(!errors.length, errors.join(' '));
return '页面拖放、换位、属性、跨页复用、草稿、预览、发布、重启、项目隔离与双通道只读通过';
