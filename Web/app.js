'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
function esc(v) {
  return String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}
const views = { dashboard: '数据看板', data: '原始数据', palette: '外观设置' };
const styles = {
  smooth: '平滑曲线',
  line: '折线图',
  area: '面积图',
  bar: '柱状图',
  step: '阶梯图',
  scatter: '散点图',
  metric: '指标卡',
};
const themes = { ming: '朱砂石青', jade: '青瓷月白', amber: '琥珀檀金', night: '玄青夜色' };
// Shared swatches for the main board, the editor and the local renderers.
const extraTones = document.createElement('style');
const toneRules = colors => colors.split(' ').map((hex, i) => '--color-' + (10 + i) + ':#' + hex).join(';');
extraTones.textContent = 'body{'+toneRules(TZSSeries.tones.light)+'}[data-theme="night"]{'+toneRules(TZSSeries.tones.dark)+'}';
document.head.append(extraTones);
const symbols = {
  auto: '自动',
  line: '折线',
  bar: '柱状',
  wave: '波形',
  bolt: '电压',
  chip: '芯片',
  temp: '温度',
  drop: '水滴',
  wind: '风速',
  sun: '日照',
  gauge: '仪表',
  leaf: '叶片',
};
function symbolPicker(value = 'auto') {
  return (
    '<div class="symbols">' +
    Object.entries(symbols)
      .map(
        ([key, label]) =>
          `<label title="${label}"><input type="radio" name="symbol" value="${key}" aria-label="${label}" ${key === value ? 'checked' : ''}><span>${key === 'auto' ? '自动' : icon(key, 18)}</span></label>`
      )
      .join('') +
    '</div>'
  );
}
function headingSymbol(c) {
  return c.symbol && c.symbol !== 'auto'
    ? '<i class="card-symbol" style="color:' + Chart.col(c) + '">' + icon(c.symbol, 20) + '</i>'
    : '<i class="ornament"></i>';
}
const modal = $('#modal'),
  menu = $('#popover'),
  page = $('#page'),
  scroller = $('#main-scroll');
let state,
  view = 'dashboard',
  hiddenSeries = {},
  zoom = {},
  saved = true,
  saveJob,
  saveError,
  notification;
const project = () => state.projects.find((p) => p.id === state.active);
const dataFor = (id) => project().datasets.find((d) => d.id === id);
const cardFor = (id) => project().cards.find((c) => c.id === id);
const hidden = (id) => (hiddenSeries[id] ??= new Set());
const ico = (name, act, title, extra = '') =>
  `<button class="ico" data-act="${act}" aria-label="${esc(title)}" title="${esc(title)}" ${extra}>${icon(name)}</button>`;
const btn = (name, act, label, cls = '', extra = '') =>
  `<button type="button" class="btn ${cls}" data-act="${act}" ${extra}>${name ? icon(name, 16) : ''}${label}</button>`;
const opts = (list, selected) =>
  list
    .map(([v, t]) => `<option value="${esc(v)}" ${selected == v ? 'selected' : ''}>${esc(t)}</option>`)
    .join('');
const selectedKeys = (box) => $$('input:checked', box).map((e) => +e.value);
function toast(message, error = false) {
  clearTimeout(notification);
  const el = $('#toast');
  el.textContent = message;
  el.className = 'show' + (error ? ' error' : '');
  notification = setTimeout(() => (el.className = ''), error ? 5800 : 2500);
}
function status() {
  const el = $('#saved');
  if (!el) return;
  el.innerHTML =
    icon(saveError ? 'reset' : 'saved', 15) +
    (saveError ? '保存失败，点击重试' : saved && !saveJob ? '已保存至本地' : '正在保存');
  el.classList.toggle('bad', !!saveError);
  el.title = saveError ? String(saveError) : '数据仅保存在这台 Mac 上';
}
function save() {
  saved = false;
  status();
  if (!saveJob) {
    saveJob = (async () => {
      await Promise.resolve();
      try {
        do {
          saved = true;
          const text = JSON.stringify(state);
          if (window.Mac) await Mac.call('save', { text });
          else localStorage.setItem('tzs.v1', text);
          saveError = null;
        } while (!saved);
      } catch (e) {
        saved = false;
        saveError = e;
        toast('未能保存 · ' + e.message, true);
      } finally {
        saveJob = null;
        status();
      }
    })();
  }
  return saveJob;
}
window.flushDashboard = async () => {
  if (Intake.pending) await Intake.pending;
  await PageEditor.flush();
  if (saveJob) await saveJob;
  if (saveError) await save();
  if (saveError) throw saveError;
};
function render(reset = false) {
  const p = project();
  document.body.dataset.theme = p.theme;
  document.body.classList.toggle('show-pages', view === 'pages');
  if (view !== 'pages' && $('#pe-shell')) PageEditor.reset();
  document.body.classList.toggle('show-stage', view === 'stage');
  if (view !== 'stage') Stage.stop();
  document.body.classList.toggle('collapsed', state.collapsed);
  $('#sidebar').innerHTML = `
 <div class="brand drag"><img src="gate.svg" alt=""><strong>通政司</strong></div>
 <div class="divider"><i></i></div>
 <nav><button data-act="${PageRepo.get().published ? 'page-read' : 'page-edit'}" class="pe-side-link">${icon('layers', 19)}${PageRepo.get().published ? '我的页面' : '页面编辑器'}${PageRepo.get().draft ? '<small>草稿</small>' : ''}</button>${Object.entries(
   views
 )
   .map(
     ([k, t]) =>
       `<button data-act="nav" data-key="${k}" class="${view === k ? 'on' : ''}">${icon(k, 19)}${t}</button>`
   )
   .join('')}</nav>
 <div class="project-heading">我的项目 <span class="source-lock" title="原始数据由外部数据源提供">${icon('lock', 13)}只读</span></div>
 <div class="projects">${state.projects.map((q) => `<div data-id="${q.id}" class="project ${p === q ? 'picked' : ''}"><button data-act="switch"><i style="background:${q.color}"></i><span title="${esc(q.name)}">${esc(q.name)}</span></button></div>`).join('')}</div>
 <div class="side-art drag"></div>
 <div class="bottom"><button data-act="guide">${icon('book', 18)}使用指南</button></div>`;
  $('#toolbar').innerHTML = `
 <div class="bar-left">${ico('panel', 'collapse', state.collapsed ? '展开侧栏' : '收起侧栏')}<em></em><strong>${views[view] || '全景看台'}</strong><button id="saved" data-act="retry"></button></div>
 <div class="actions si-toolbar">
 <div class="si-tools" role="group" aria-label="查看与外观">${view === 'dashboard' ? ico('palette', 'appearance', '调整外观 ⌘,') : btn('dashboard', 'back-board', '返回看板')}${btn('expand', 'stage', '全景看台', '', 'title="全景看台 ⌘G"')}</div>
 <div class="si-tools" role="group" aria-label="图表工具">${btn('wave', 'studio', '图表工坊', '', 'title="图表工坊 ⌘J"')}${btn('plus', 'chart', '添加图表')}</div>
 ${btn('edit', 'page-edit', PageRepo.get().draft ? '继续草稿' : '编辑页面', '', 'title="编辑页面 ⌘E"')}
 ${btn('magic', 'smart', '智能看板', 'primary', 'title="根据数据自动生成看板 ⌘K"' + (!p.datasets.length ? ' disabled' : ''))}</div>`;
  status();
  const active = $('.project.picked');
  if (active) active.scrollIntoView({ block: 'nearest' });
  showPage(reset);
}
function detail(d) {
  const a = Chart.scale(d);
  if (!a.date) return '';
  const str = (v) => String(v).slice(0, 10).replace(/[-/]/g, '.');
  const start = str(d.x[0]),
    end = str(d.x[d.x.length - 1]);
  return start === end ? start : start + '  –  ' + end;
}
function showPage(reset = false) {
  observer.disconnect();
  const p = project(),
    last = scroller.scrollTop;
  if (view === 'pages') return PageEditor.show();
  if (view === 'stage') return Stage.show(reset);
  const dates = p.datasets.filter((d) => Chart.scale(d).date);
  let range = '';
  if (dates.length) {
    const first = dates.reduce((d, r) => (Chart.scale(r).values[0] < Chart.scale(d).values[0] ? r : d));
    const final = dates.reduce((d, r) =>
      Chart.scale(r).values.at(-1) > Chart.scale(d).values.at(-1) ? r : d
    );
    const a = detail(first).split('  –  ')[0],
      b = detail(final).split('  –  ').at(-1);
    range = `<span>${icon('calendar', 15)}${esc(a === b ? a : a + ' 至 ' + b)}</span><i></i>`;
  }
  page.innerHTML = `<div class="hero drag"><div class="heading"><h1 title="${esc(p.name)}">${esc(p.name)}</h1>${p.demo ? '<b class="sample">示例</b>' : ''}</div>
 <div class="meta">${range}<span>${icon('data', 15)}${p.datasets.length} 组数据</span><i></i><span>${icon('line', 16)}${p.cards.filter((c) => c.type !== 'metric').length} 张图表</span></div></div><div class="content"></div>`;
  if (view === 'dashboard') board();
  else if (view === 'data') dataPage();
  else stylePage();
  scroller.scrollTop = reset ? 0 : last;
}
function commit(reset = false) {
  save();
  render(reset);
}
function clearViewState() {
  hiddenSeries = {};
  zoom = {};
}
function switchProject(id, keepSmart = false) {
  state.active = id;
  clearViewState();
  const p = project();
  if (keepSmart && p.datasets.length) {
    PageEditor.reset();
    view = 'pages';
    save();
    page.innerHTML = '<div class="si-wait" role="status">正在切换项目…</div>';
    PageEditor.openSmart(null, { landing: true });
    return;
  }
  view =
    PageRepo.personal(p) || PageRepo.automatic(p)
      ? 'pages'
      : p.datasets.length && (p.openStage ?? !p.cards.length)
        ? 'stage'
        : 'dashboard';
  commit(true);
}
function empty() {
  const available = project().datasets.length;
  return `<div class="empty sheet"><div class="empty-icon">${icon(available ? 'line' : 'lock', 28)}</div>
  <h2>${available ? '在看板上添加图表' : '等待数据接入'}</h2>
  <p>${available ? '选择已有数据，配置曲线或指标卡。' : '原始数据为只读，接收到新数据后将在这里展示。'}</p>
  ${available ? btn('plus', 'chart', '添加图表', 'primary') : btn('copy', 'copy-id', '复制项目 ID')}</div>`;
}
function board() {
  const p = project(),
    el = $('.content'),
    metrics = p.cards.filter((c) => c.type === 'metric'),
    plots = p.cards.filter((c) => c.type !== 'metric');
  if (!p.cards.length) {
    observer.disconnect();
    el.innerHTML = empty();
    return;
  }
  el.innerHTML = `<div class="widgets"><div class="metrics" style="--num:${Math.min(3, metrics.length)}">${metrics.map((c) => tile(c)).join('')}</div><div class="charts">${plots.map((c) => tile(c)).join('')}</div></div>`;
  TZSComparison.board(el, p);
  applyCSS(p.css);
  observe();
  $$('.xy-card .xy-host',el).forEach(mountXY);
}
function mountXY(host) {
  TZSXY.mount(host, cardFor(host.closest('article').dataset.card));
}
function tile(c, big = false) {
  const d = dataFor(c.dataId),
    metric = c.type === 'metric',
    h = hidden(c.id);
  const grip = big ? '' : 'draggable="true" title="拖动调整顺序"';
  const actions = big ? ico('x', 'close', '关闭') : ico('more', 'card-menu', '图表选项');
  if (TZSReports.panel(c, d)) return TZSReports.tile(c, d, big, h, grip, actions);
  if (metric)
    return `<article class="sheet metric" data-card="${c.id}" ${grip}>${Chart.metric(c, d)}${actions}</article>`;
  const half = !big && c.width === 1;
  if (c.type === 'xy') {
    const name = esc(c.title || TZSXY.title(c.axes));
    return `<article data-card="${c.id}" class="sheet chart xy-card ${half ? 'half' : ''} ${big ? 'big' : ''}">
      <div class="chart-head" ${grip}><h2>${headingSymbol(c)}<span title="${name}">${name}</span></h2>
      <div class="chart-actions">${big ? '' : btn('xy','edit-card','选轴','small')}
      ${ico('lock','xy-rows','核对配对明细')}${big ? '' : ico('expand','expand','放大查看')}${actions}</div></div>
      <div class="xy-host"></div></article>`;
  }
  const advanced = Visual.is(c.type);
  const legend = advanced ? Visual.legend(c, d, h) : Chart.legend(c, d, h);
  const many = c.indices.length > 9;
  const help = advanced ? Visual.views[c.type][2] : '拖动选区放大，双击还原';
  return `<article data-card="${c.id}" class="sheet chart ${advanced ? 'advanced' : ''} ${half ? 'half' : ''} ${big ? 'big' : ''}">
 <div class="chart-head" ${grip}><h2>${headingSymbol(c)}<span title="${esc(c.title)}">${esc(c.title)}</span></h2>
 ${many ? '' : `<div class="legends">${legend}</div>`}
 <div class="chart-actions">${zoom[c.id] ? btn('reset', 'unzoom', '还原', 'small') : half ? '' : Chart.ranges(c, d)}
 ${big ? '' : ico('expand', 'expand', '放大查看')}${actions}</div></div>
 ${many ? `<div class="legends many-lines">${legend}</div>` : ''}
 <div class="plot" aria-label="${esc(c.title + ' · 横轴 ' + d.xLabel)}"></div>
 ${big ? '<div class="caption">' + esc(d.name) + '　·　横轴 ' + esc(d.xLabel) + '　·　' + esc(help) + '</div>' : ''}</article>`;
}
function drawPlot(target) {
  if (!target.isConnected || !target.clientWidth || !target.clientHeight) return;
  const c = cardFor(target.closest('article').dataset.card);
  if (c && Visual.is(c.type)) Visual.draw(target, c, dataFor(c.dataId), hidden(c.id));
  else if (c) Chart.plot(target, c, dataFor(c.dataId), hidden(c.id), zoom[c.id]);
}
const observer = new ResizeObserver((entries) => entries.forEach(({ target }) => drawPlot(target)));
function watchPlot(el) {
  observer.observe(el);
  // WebKit may throttle resize notifications when the window loses focus.
  if (el.closest('.advanced')) drawPlot(el);
}
function observe() {
  observer.disconnect();
  $$('.plot').forEach(watchPlot);
}
function refreshCard(c) {
  $$('article[data-card="' + c.id + '"]').forEach((el) => {
    const plot = $('.plot', el);
    if (plot) observer.unobserve(plot);
    el.outerHTML = tile(c, el.classList.contains('big'));
  });
  $$('article[data-card="' + c.id + '"] .plot').forEach(watchPlot);
  $$('article[data-card="' + c.id + '"] .xy-host').forEach(mountXY);
}
document.addEventListener('zoom-chart', (e) => {
  const id = e.target.closest('article').dataset.card;
  zoom[id] = e.detail;
  refreshCard(cardFor(id));
});
function applyCSS(value) {
  $('#custom-css')?.remove();
  if (!value) return;
  const el = document.createElement('style');
  el.id = 'custom-css';
  try {
    el.textContent = safeDashboardCSS(value);
  } catch {
    toast('原有 CSS 包含不支持的样式，已暂用默认配色。可在外观设置中调整。', true);
    return;
  }
  page.append(el);
}

let submitAction = null;
function dialog(title, content, confirm = '', submit = null, size = '') {
  menu.hidden = true;
  submitAction = submit;
  modal.className = size;
  modal.innerHTML = `<div class="dialog-head"><h2>${title}</h2>${ico('x', 'close', '关闭')}</div>
 <div class="dialog-body">${content}</div><div id="problem" role="alert" hidden></div>
 ${confirm ? `<div class="dialog-footer">${btn('', 'close', '取消')}${btn('', 'submit', confirm, 'primary')}</div>` : ''}`;
  if (!modal.open) modal.showModal();
  $('.dialog-body', modal).scrollTop = 0;
  const focus = $('input[type=text]:not([readonly]),textarea', modal);
  if (focus) {
    focus.focus();
    focus.select();
  }
}
function problem(e) {
  const message = e.message || String(e);
  if (!modal.open || !$('#problem')) return toast(message, true);
  $('#problem').textContent = message;
  $('#problem').hidden = false;
}
function close() {
  modal.close();
  modal.innerHTML = '';
  submitAction = null;
  observe();
}
function confirmRemove(title, body, action) {
  dialog(
    title,
    `<p class="warn-text">${esc(body)}</p>`,
    '确认移除',
    () => {
      action();
      close();
      commit();
      toast('已移除卡片，原始数据已保留');
    },
    'compact'
  );
}
function popup(anchor, labels, id) {
  menu.innerHTML = labels
    .map(
      ([sym, act, t]) =>
        `<button data-act="${act}" data-id="${id}" class="${sym === 'delete' ? 'danger' : ''}">${icon(sym, 16)}${t}</button>`
    )
    .join('');
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  menu.style.left =
    Math.max(
      6,
      Math.min(
        innerWidth - menu.offsetWidth - 12,
        anchor.closest('#sidebar') ? r.right + 5 : r.right - menu.offsetWidth
      )
    ) + 'px';
  menu.style.top =
    (r.bottom + menu.offsetHeight < innerHeight - 12 ? r.bottom + 4 : r.top - menu.offsetHeight - 4) + 'px';
}
function swatches(list, selected) {
  return `<div class="swatches">${list.map((color, i) => `<label style="--tone:${color}"><input type="radio" aria-label="颜色 ${i + 1}" name="tone" value="${i}" ${i === selected ? 'checked' : ''}><b>${icon('check', 17)}</b></label>`).join('')}</div>`;
}
function fieldList(names, selected, except = -1) {
  return names
    .map(
      (t, i) =>
        `<label class="inline" title="${esc(t)}" ${except === i ? 'hidden' : ''}><input type="checkbox" value="${i}" ${selected.includes(i) && except !== i ? 'checked' : ''}><span>${esc(t)}</span></label>`
    )
    .join('');
}
const seriesLabel = (s) => s.name + (s.unit ? ' (' + s.unit + ')' : '');
function linePickerHeader() {
  return `<div class="line-pick"><span>显示的曲线</span><small id="line-count" aria-live="polite"></small>
    <button type="button" id="line-all">全选</button><button type="button" id="line-clear">清空</button></div>
    <span id="hint"></span>`;
}
function updatePicker(d, metric = false) {
  const inputs = $$('#ys input');
  const selected = selectedKeys($('#ys')).map(k => d.series[k]);
  const total = selected.length, cap = TZSSeries.max;
  $('#line-count').textContent = metric ? '' : '已选 ' + total + ' / ' + cap;
  const all = $('#line-all'), clear = $('#line-clear');
  all.hidden = clear.hidden = metric;
  all.textContent = inputs.length > cap ? '选前 ' + cap + ' 条' : '全选';
  all.disabled = inputs.every((el, i) => el.checked === (i < cap));
  clear.disabled = !total;
  for (const el of inputs) el.disabled = !metric && total >= cap && !el.checked;
  for (const button of [all, clear]) button.onclick = () => {
    inputs.forEach((el, i) => (el.checked = button === all && i < cap));
    $('#ys').dispatchEvent(new Event('change', { bubbles: true }));
  };
  const notes = [];
  if (metric) notes.push('显示最后一行的读数');
  else if (total >= cap && inputs.length > cap) notes.push('已达上限，更换时请先取消一条');
  if (new Set(selected.map(s => s.unit)).size > 1) notes.push('单位不同，将共用同一个纵轴');
  $('#hint').textContent = notes.join(' · ');
  $('[data-act=submit]', modal).disabled = !total;
  return selected;
}
function xyForm(source, existing, keys = [], initialTitle = '') {
  const p = project(), d = source || dataFor(existing?.dataId) || p.datasets[0];
  if (!d) return toast('请先接入一份数据。');
  const repo = PageRepo.get();
  const pages = !existing && !PageRepo.failed() ? (repo.draft || repo.published)?.pages || [] : [];
  TZSXY.open({
    d, keys, initialTitle, item: existing, board: true, pages,
    action: existing ? '保存' : '添加到看板', destination: '数据看板',
    submit: (patch, pageId) => {
      if (pageId) return PageEditor.appendXY(patch, pageId);
      const c = existing || makeCard(d, '', 'xy', []);
      Object.assign(c, patch, {dataId:patch.axes[0].dataId});
      if (!existing) p.cards.push(c);
      close();
      view = 'dashboard';
      commit();
      $('[data-card="' + c.id + '"]').scrollIntoView({block:'nearest'});
    },
  });
}
function chartForm(existing, source) {
  const p = project();
  if (!p.datasets.length) {
    toast('当前项目暂无可用数据，等待外部数据接入。');
    return;
  }
  let d = source || dataFor(existing?.dataId) || p.datasets[0];
  if (existing && TZSReports.panel(existing, d)) return TZSReports.form(existing, d);
  const kind = Object.hasOwn(styles, existing?.type) ? existing.type : 'line';
  dialog(
    existing ? '调整卡片样式' : '添加图表',
    `
 <label class="field">数据来源 <span class="source-lock">${icon('lock', 12)}只读</span><select id="source" ${existing ? 'disabled' : ''}>${opts(
   p.datasets.map((r) => [r.id, r.name]),
   d.id
 )}</select></label>
 <div class="field">展示方式 <button class="v-link" data-act="open-gallery">图表工坊 · ${Object.keys(Visual.views).length} 种进阶图形 ${icon('right', 14)}</button>${existing ? '' : '<button class="xy-from-form">' + icon('xy',16) + '二维图 · 自选 X / Y</button>'}<div class="types">${Object.entries(
   styles
 )
   .map(
     ([k, t]) =>
       `<label><input type="radio" name="kind" value="${k}" ${kind === k ? 'checked' : ''}><span>${icon(k, 21)}${t}</span></label>`
   )
   .join('')}</div></div>
 <div class="field">${linePickerHeader()}<div id="ys" class="checks"></div></div>
 <div class="form-grid"><label class="field">标题<input type="text" maxlength="60" id="ctitle" value="${esc(existing?.title)}"></label>
 <label class="field" id="width">卡片宽度<select>${opts(
   [
     [2, '整行'],
     [1, '半行'],
   ],
   existing?.width || 2
 )}</select></label></div>
 <div class="field">卡片图标${symbolPicker(existing?.symbol)}</div>
 <div class="field">起始颜色${swatches(
   Array.from({ length: 9 }, (_, i) => 'var(--color-' + (i + 1) + ')'),
   existing?.color || 0
 )}</div>`,
    existing ? '保存' : '添加到看板',
    () => {
      const type = $('[name=kind]:checked').value;
      const keys = selectedKeys($('#ys'));
      if (!keys.length) throw new Error('请选择数值列。');
      if (keys.length > (type === 'metric' ? 1 : TZSSeries.max))
        throw new Error('每张图表最多选择 ' + TZSSeries.max + ' 列，指标卡只能选择 1 列。');
      const title = $('#ctitle').value.trim() || $('#ctitle').placeholder;
      const c = makeCard(d, title, type, keys, +$('[name=tone]:checked').value, +$('#width select').value);
      c.symbol = $('[name=symbol]:checked').value;
      if (existing) {
        c.id = existing.id;
        if (c.dataId === existing.dataId && type !== 'metric') c.range = existing.range;
        Object.assign(existing, c);
        delete hiddenSeries[c.id];
        delete zoom[c.id];
      } else p.cards.push(c);
      view = 'dashboard';
      close();
      commit();
      $('[data-card="' + c.id + '"]').scrollIntoView({ block: 'nearest' });
    },
    'wide'
  );
  if (!existing) $('.xy-from-form').onclick = () => xyForm(d,null,selectedKeys($('#ys')),$('#ctitle').value);
  $('[data-act=open-gallery]').onclick = () => {
    const selected = selectedKeys($('#ys'));
    const initial = {
      indices: selected,
      title: $('#ctitle').value,
      symbol: $('[name=symbol]:checked').value,
      width: +$('#width select').value,
    };
    studio(existing, d, initial);
  };
  function config() {
    const metric = $('[name=kind]:checked').value === 'metric';
    if (metric)
      $$('#ys input:checked')
        .slice(1)
        .forEach((e) => (e.checked = false));
    $('#width').hidden = metric;
    const sel = updatePicker(d, metric);
    $('#ctitle').placeholder = sel.length === 1 ? sel[0].name : d.name;
  }
  function fields(indices) {
    $('#ys').innerHTML = fieldList(d.series.map(seriesLabel), indices);
    config();
  }
  fields(existing?.indices || [0]);
  $('#source').onchange = (e) => {
    d = dataFor(e.target.value);
    fields([0]);
  };
  $('.types').onchange = config;
  $('#ys').onchange = (e) => {
    if (e.target.checked && $('[name=kind]:checked').value === 'metric')
      $$('#ys input').forEach((s) => (s.checked = s === e.target));
    config();
  };
}

function tableHTML(cols, rows) {
  return `<div class="table-wrap"><table><thead><tr>${cols.map((n) => '<th>' + esc(n) + '</th>').join('')}</tr></thead><tbody>${rows.map((row) => '<tr>' + row.map((v) => '<td>' + esc(v ?? '—') + '</td>').join('') + '</tr>').join('')}</tbody></table></div>`;
}
function groupCharts(d) {
  const groups = new Map();
  d.series.forEach((s, i) => {
    if (!groups.has(s.unit)) groups.set(s.unit, []);
    groups.get(s.unit).push(i);
  });
  const list = [];
  for (const keys of groups.values()) {
    const groupsBySize = TZSSeries.chunks(keys);
    for (const [i, indices] of groupsBySize.entries()) {
      const s = d.series[indices[0]];
      const suffix = groupsBySize.length > 1 ? ' · ' + (i + 1) + '/' + groupsBySize.length : '';
      const label = (indices.length === 1 ? s.name : d.name + (s.unit ? ' · ' + s.unit : '')) + suffix;
      list.push(makeCard(d, label, 'line', indices, list.length % 6));
    }
  }
  return list;
}
async function output(name, text) {
  name = name.replace(/[:/\\]/g, '-');
  if (window.Mac) return await Mac.call('export', { name, text });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return true;
}
function dataPage() {
  const p = project();
  $('.content').innerHTML = p.datasets.length
    ? `<div class="data-list">${p.datasets
        .map(
          (d) => `
 <section class="sheet dataset" data-id="${d.id}">
 <div class="row"><div><h2>${esc(d.name)}</h2><p>${d.x.length.toLocaleString()} 行　·　${d.series.length} 个数值列　·　横轴 ${esc(d.xLabel)}</p></div>
 <div class="actions">${d.report ? ico('reset', 'report-restore', '恢复报告图表') : ''}${ico('download', 'dataset-menu', '导出副本')}${btn('table', 'preview', '只读查看')}${btn('xy', 'xy-new', '二维图', '', 'title="自选横轴和纵轴，可跨表配对"')}${btn('plus', 'from-set', '添加图表')}${btn('magic', 'smart-data', '生成看板', 'si-action')}</div></div>
 <div class="tags">${d.series
   .slice(0, 12)
   .map((s) => '<span>' + esc(seriesLabel(s)) + '</span>')
   .join('')}${d.series.length > 12 ? '<span>另 ' + (d.series.length - 12) + ' 列</span>' : ''}</div>
 </section>`
        )
        .join('')}</div>`
    : empty();
  {
    $('.content').insertAdjacentHTML('afterbegin', Intake.strip());
    Intake.update();
  }
}
function preview(d, start = 0, chosen = [], locate = false) {
  // Keep the visible table bounded on both axes. The export action uses the
  // entire dataset regardless of the page or field range being inspected.
  const groups = [],
    width = 12,
    rowsPerPage = 100;
  const keys = d.series.map((_, i) => i);
  const current = chosen.filter((k) => d.series[k]);
  if (current.length && (current.length < keys.length || current.some((k,i) => i !== k)))
    groups.push(['当前组件 · ' + current.length + ' 列', current]);
  for (let i = 0; i < keys.length; i += width) {
    const part = keys.slice(i, i + width);
    groups.push([
      keys.length <= width
        ? '全部 ' + keys.length + ' 列'
        : i + 1 + '–' + (i + part.length) + ' 列 · ' + d.series[i].name,
      part,
    ]);
  }
  const last = Math.floor((d.x.length - 1) / rowsPerPage);
  let offset = PageGrid.bound(Math.floor(start / rowsPerPage), 0, last),
    which = 0;
  dialog(
    esc(d.name) + ' <span class="source-lock">' + icon('lock', 13) + '只读</span>',
    `<div class="row si-raw-options"><span>${d.x.length.toLocaleString('zh-CN')} 行　·　${keys.length} 个数值列</span>
      ${
        groups.length > 1
          ? '<select aria-label="切换显示列" id="si-raw-columns">' +
            opts(
              groups.map(([name], i) => [i, name]),
              0
            ) +
            '</select>'
          : ''
      }</div>
      <div class="si-raw-table"></div>
      <div class="row"><div class="si-raw-nav">${[
        ['first', '首页'],
        ['prev', '上一页'],
        ['next', '下一页'],
        ['last', '末页'],
      ]
        .map(
          ([k, label], i) =>
            (i === 2 ? '<span role="status"></span>' : '') +
            `<button class="ico" title="${label}" aria-label="${label}" data-view-page="${k}">${icon(k)}</button>`
        )
        .join('')}</div>
      <div class="xy-raw-buttons">${view === 'data' || view === 'dashboard' || (PageEditor.active() && !$('.pe-mode-preview'))
        ? '<button class="btn" id="xy-from-raw">' + icon('xy',16) + '二维图</button>' : ''}
      ${btn('download', 'csv', '导出完整 CSV', '', 'data-id="' + d.id + '"')}</div></div>`,
    '',
    null,
    'preview'
  );
  const host = $('.si-raw-table', modal),
    nav = $('.si-raw-nav', modal),
    picker = $('#si-raw-columns', modal);
  const create = $('#xy-from-raw',modal);
  if (create) create.onclick = () => {
    const keys = groups[which][1];
    if (PageEditor.active()) return PageEditor.newXY({d,keys});
    xyForm(d,null,keys);
  };
  function show() {
    const begin = offset * rowsPerPage,
      end = Math.min(begin + rowsPerPage, d.x.length);
    const part = groups[which][1];
    const rows = d.x.slice(begin, end).map((v, i) => [v, ...part.map((k) => d.series[k].values[begin + i])]);
    host.innerHTML = tableHTML([d.xLabel, ...part.map((k) => seriesLabel(d.series[k]))], rows);
    if (locate && start >= begin && start < end) {
      const tr = $('tbody',host).rows[start - begin];
      tr.setAttribute('aria-current','true');
      tr.scrollIntoView({block:'center',inline:'nearest'});
    }
    $('span', nav).textContent = begin + 1 + ' – ' + end + ' / ' + d.x.length;
    $$('button', nav).forEach((b, i) => (b.disabled = i < 2 ? !offset : offset === last));
  }
  nav.onclick = (e) => {
    const action = e.target.closest('button')?.dataset.viewPage;
    if (!action) return;
    offset = PageGrid.bound({ first: 0, prev: offset - 1, next: offset + 1, last }[action], 0, last);
    show();
  };
  if (picker)
    picker.onchange = () => {
      which = +picker.value;
      show();
    };
  show();
  if (start === d.x.length - 1 && start > 0) {
    const scroll = $('.table-wrap', host);
    scroll.scrollTop = scroll.scrollHeight;
  }
}

const sampleCSS = `.widgets {
  --color-1: #ba4531;
  --color-2: #167e75;
  --radius: 6px;
  --gap: 22px;
}
.chart { border-top: 3px solid var(--color-2); }
.metric-value { font-size: 32px; }`;
function stylePage() {
  const p = project();
  $('.content').innerHTML = `<div class="sheet settings">
 <h2>看板配色</h2>
 <p>样式仅应用于当前项目。卡片右上角的「···」可切换图标和展示方式，原始数据保持只读。</p>
 <div class="themes">${Object.entries(themes)
   .map(
     ([k, t]) => `
 <button data-act="theme" data-key="${k}" class="theme ${p.theme === k ? 'chosen' : ''}">
 <span data-theme="${k}" class="mini"><b></b><i>${icon('smooth', 34)}</i><i>${icon('bar', 28)}</i><i>${icon('line', 30)}</i></span>
 <span>${t}${p.theme === k ? icon('saved', 16) : ''}</span>
 </button>`
   )
   .join('')}</div>
 <div class="row"><h2>自定义 CSS</h2><div class="actions">${btn('code', 'example-css', '填入示例', 'small')}${btn('reset', 'clear-css', '清空', 'small')}</div></div>
 <p>支持 .widgets、.sheet、.chart、.plot、.metric 等选择器。可调整卡片、字体和曲线颜色。</p>
 <textarea id="css" spellcheck="false" maxlength="15000" placeholder="${esc(sampleCSS)}">${esc(p.css)}</textarea>
 <div class="row"><span class="hint">变量 --color-1 至 --color-20 控制曲线颜色。</span>${btn('check', 'save-css', '应用并查看', 'primary')}</div>
 </div>`;
}
function guide() {
  dialog(
    '使用指南',
    `<div class="guide">
 <h3>智能看板　⌘K</h3><p>选择数据集或指标组，按 ⌘F 查找单个指标。用左右方向键切页，点击「选图依据」核对计算方式。顶部房屋图标可以记住首页和配色。「编辑此页」会把副本加入草稿，旁边的箭头可以勾选多页。</p>
 <h3>一　只读数据</h3><p>在左侧切换项目。按 ⌘I 可浏览原始读数、复制项目 ID 或导出数据副本。外部采集程序通过自动导入接口更新数据，看板只保存展示设置。</p>
 <h3>二维图　任选两列</h3><p>在「原始数据」或「我的页面」点「二维图」，分别选择 X、Y 两轴。也可在编辑器中按住 Shift 选中两张指标卡，再点「生成二维图」。同表按行配对，跨表只匹配两边均唯一的相同首列值。点击图上的点或锁形按钮可核对原始行。</p>
 <h3>二　更换图表和图标</h3><p>点击卡片右上角「··· → 调整样式」，可切换展示方式、卡片图标、颜色和宽度。按 ⌘T 从现有数据中添加图表。拖动标题栏或指标卡可换位，移除卡片会保留底层数据。</p>
 <h3>三　读数和缩放</h3><p>点击图例显示或隐藏曲线，悬停查看读数。水平拖动绘图区可放大选区，双击还原。指标卡显示最后一行，与上一行比较。</p>
 <h3>四　只读图表</h3><p>可切换曲线并按日期查看读数、样本量与缺测标注。缺测留空。样式只改变展示，移除的报告图表可从「原始数据」恢复。</p>
 <h3>五　全景看台与图表工坊</h3><p>按 ⌘G 进入全景看台，点击图名可随时换图。右上角可轮播、全屏或切换配色。在看台下方可将本屏导出为 PNG。按 ⌘J 打开图表工坊，选择数值列并预览，保存后在看板上查看。进阶图只读取实测数据，含试算和附表的原报告保留在看板中。三维图可拖动旋转、滚动缩放、双击复位。</p>
 <h3>六　页面编辑器</h3><p>按 ⌘E 打开编辑器，点选或拖入组件。点右侧「页面」调整配色和 CSS，按 ⌘S 保存并展示。页面和草稿独立保存，默认设为本项目首页。选择「返回看板」可继续使用原来的看板。</p>
 <h3>七　自定义 CSS</h3><p>在「外观设置」中选择主题，或使用示例修改曲线配色、边框、间距和字体。点击「应用并查看」保存到当前项目。</p>
 </div>`,
    '',
    null,
    'wide'
  );
}
function expandChart(c) {
  modal.className = 'enlarged';
  modal.innerHTML = '<div class="widgets">' + tile(c, true) + '</div>';
  modal.showModal();
  if (c.type === 'xy') mountXY($('.xy-host',modal));
  observe();
}
function changeOrder(id, other) {
  const list = project().cards,
    a = list.findIndex((c) => c.id === id),
    b = list.findIndex((c) => c.id === other);
  if (a < 0 || b < 0 || a === b || (list[a].type === 'metric') !== (list[b].type === 'metric')) return;
  [list[a], list[b]] = [list[b], list[a]];
  commit();
}
async function act(key, el, shift = false) {
  const p = project(),
    id = el?.dataset.id || el?.closest('[data-id]')?.dataset.id;
  const c = cardFor(el?.closest('article')?.dataset.card || id),
    d = dataFor(id);
  const index = +(el?.dataset.index || 0);
  if ($('#problem')) $('#problem').hidden = true;

  if (['page-edit', 'page-read', 'page-undo', 'page-redo', 'page-publish'].includes(key))
    return PageEditor.command(key);
  switch (key) {
    case 'smart-data':
      return PageEditor.openSmart(d?.id);
    case 'smart':
      return PageEditor.command('smart');
    case 'smart-find':
      return PageEditor.command('smart-find');
    case 'studio':
      if (view === 'stage') return Stage.act('studio', el);
      return studio();
    case 'new-render':
      return studio(null, dataFor(c.dataId), { indices: c.indices });
    case 'change-render':
      return studio(c);
    case 'basic-style':
      return chartForm(c);
    case 'stage':
      return Stage.act(view === 'stage' ? 'stage-back' : 'stage', el);
    case 'stage-back':
    case 'stage-lines':
    case 'stage-tab':
    case 'stage-cycle':
    case 'stage-paint':
    case 'slot-studio':
    case 'stage-export':
    case 'slot-reset':
    case 'slot-expand':
    case 'fullscreen':
      return Stage.act(key, el);
    case 'retry':
      if (saveError) save();
      break;
    case 'collapse':
      state.collapsed = !state.collapsed;
      commit();
      break;
    case 'nav':
      view = el.dataset.key;
      render(true);
      break;
    case 'switch':
      switchProject(id);
      break;
    case 'guide':
      guide();
      break;
    case 'view-source':
    case 'appearance':
    case 'back-board':
      view = key === 'view-source' ? 'data' : key === 'appearance' ? 'palette' : 'dashboard';
      render(true);
      break;
    case 'copy-id':
      if (window.Mac) await Mac.call('copyText', { text: p.id });
      else await navigator.clipboard.writeText(p.id);
      toast('项目 ID 已复制');
      break;
    case 'chart':
      chartForm();
      break;
    case 'xy-new':
      return xyForm(d);
    case 'xy-rows':
      return TZSXY.inspect(c);
    case 'from-set':
      chartForm(null, d);
      break;
    case 'expand':
      expandChart(c);
      break;
    case 'card-menu':
      popup(
        el,
        [
          ['palette', 'edit-card', c.type === 'xy' ? '调整坐标轴与样式' : '调整样式'],
          ...(c.type === 'xy' ? [] : TZSReports.panel(c, dataFor(c.dataId))
            ? [['wave', 'new-render', '另建进阶图表']]
            : Visual.is(c.type)
              ? [['line', 'basic-style', '换为基础图表']]
              : [['wave', 'change-render', '换为进阶图表']]),
          ...(c.type === 'metric' ? [] : [['panel', 'resize', c.width === 1 ? '设为整行' : '设为半行']]),
          ['copy', 'copy', '创建副本'],
          c.type === 'xy' ? ['lock', 'xy-rows', '核对配对明细'] : ['lock', 'raw', '查看原始数据'],
          ['delete', 'remove-c', '移除卡片'],
        ],
        c.id
      );
      break;
    case 'edit-card':
      if (c.type === 'xy') xyForm(null, c);
      else if (Visual.is(c.type)) studio(c);
      else chartForm(c);
      break;
    case 'resize':
      c.width = c.width === 1 ? 2 : 1;
      commit();
      break;
    case 'copy':
      p.cards.splice(p.cards.indexOf(c) + 1, 0, { ...c, id: uid(), title: (c.title || (c.type === 'xy' ? TZSXY.title(c.axes) : '')) + ' 副本' });
      commit();
      break;
    case 'raw':
      preview(dataFor(c.dataId));
      break;
    case 'remove-c':
      confirmRemove('移除卡片', '从看板移除「' + (c.title || (c.type === 'xy' ? TZSXY.title(c.axes) : '')) + '」？源数据将保留。', () => {
        p.cards.splice(p.cards.indexOf(c), 1);
      });
      break;
    case 'report-restore':
      TZSReports.restore(d);
      break;
    case 'report-sample':
      TZSReports.inspect(c, dataFor(c.dataId), +$('[data-query]', el.closest('article')).value);
      break;
    case 'report-group':
      TZSReports.select(c, dataFor(c.dataId), index);
      break;
    case 'report-lines':
      TZSReports.chooseLines(c, dataFor(c.dataId), !!el.closest('.big'));
      break;
    case 'estimates':
      c.hideEstimates = Boolean(index);
      c.range = 0;
      delete zoom[c.id];
      save();
      refreshCard(c);
      break;
    case 'legend': {
      const h = hidden(c.id);
      TZSSeries.toggle(c.indices, h, index, shift && Visual.minimum(c.type) === 1);
      refreshCard(c);
      break;
    }
    case 'range':
      c.range = index;
      save(); // Also clear the temporary zoom.
    case 'unzoom':
      delete zoom[c.id];
      refreshCard(c);
      break;
    case 'dataset-menu':
      popup(
        el,
        [
          ['download', 'csv', '导出 CSV'],
          ['code', 'json', '导出 JSON'],
        ],
        id
      );
      break;
    case 'preview':
      preview(d);
      break;
    case 'csv':
      await output(d.name + '.csv', TZSImport.csv(d));
      break;
    case 'json':
      await output(
        d.name + '.json',
        JSON.stringify(
          { xLabel: d.xLabel, x: d.x, series: d.series, ...(d.report ? { report: d.report } : {}) },
          null,
          2
        )
      );
      break;
    case 'theme': {
      const draft = $('#css').value;
      p.theme = el.dataset.key;
      commit();
      $('#css').value = draft;
      break;
    }
    case 'example-css':
      $('#css').value = sampleCSS;
      break;
    case 'clear-css':
      $('#css').value = '';
      break;
    case 'save-css': {
      const value = $('#css').value.trim();
      safeDashboardCSS(value);
      p.css = value;
      view = 'dashboard';
      commit(true);
      break;
    }
    case 'submit':
      if (submitAction) await submitAction();
      break;
    case 'close':
      close();
      break;
  }
}
async function command(key, el, shift = false) {
  if (Intake.write) await Intake.write.catch(() => {});
  act(key, el, shift).catch(problem);
}
document.addEventListener('click', (e) => {
  const target = e.target.closest('button[data-act]');
  menu.hidden = true;
  if (target && !target.disabled) command(target.dataset.act, target, e.shiftKey);
});
// Highlight on hover without throwing away the SVG, re-sampling or saving.
function traceLegend(e) {
  const b = e.target.closest?.('.many-lines button');
  if (!b || b.contains(e.relatedTarget) || b.getAttribute('aria-pressed') === 'false') return;
  const host = b.parentElement.parentElement.querySelector('.plot, .pg-graph, .viz-host');
  if (!host) return;
  const key = b.dataset.index ?? b.dataset.series;
  const enter = e.type === 'pointerover' || e.type === 'focusin';
  for (const path of $$('[data-curve], [data-estimate]', host)) {
    const chosen = (path.dataset.curve ?? path.dataset.estimate) === key;
    path.classList.toggle('curve-dim', enter && !chosen);
    path.classList.toggle('curve-focus', enter && chosen);
  }
  if (host.firstElementChild?.hasAttribute('_echarts_instance_')) {
    const chart = window.echarts?.getInstanceByDom(host.firstElementChild);
    chart?.dispatchAction({ type:enter ? 'highlight' : 'downplay', seriesId:'curve-' + key });
  }
}
for (const event of ['pointerover', 'pointerout', 'focusin', 'focusout'])
  document.addEventListener(event, traceLegend);
document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('#popover')) menu.hidden = true;
  if (
    e.button === 0 &&
    !e.target.closest('button, input, select, textarea') &&
    e.target.closest('#toolbar,.drag')
  )
    window.Mac?.call('drag').catch(problem);
});
document.addEventListener('keydown', (e) => {
  if (!modal.open && !e.isComposing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    return command('smart');
  }
  if (!modal.open && !e.isComposing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    return command('smart-find');
  }
  if (e.key === 'Escape') menu.hidden = true;
  if (e.key === 'Enter' && modal.open && e.target.matches('input[type=text]')) {
    e.preventDefault();
    command('submit');
  }
});
modal.addEventListener('cancel', (e) => {
  e.preventDefault();
  close();
});
modal.addEventListener('click', (e) => {
  if (e.target !== modal) return;
  const rect = modal.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
    close();
});
window.addEventListener('resize', () => (menu.hidden = true));
scroller.addEventListener('scroll', () => (menu.hidden = true));
let dragging = null;
function resetDrag() {
  dragging = null;
  $$('.over,.moving').forEach((el) => el.classList.remove('over', 'moving'));
}
document.addEventListener('dragstart', (e) => {
  const el = e.target.closest('article');
  if (!el || modal.open || Intake.write) {
    e.preventDefault();
    return;
  }
  dragging = el.dataset.card;
  e.dataTransfer.setData('text/plain', dragging);
  e.dataTransfer.effectAllowed = 'move';
  el.classList.add('moving');
});
document.addEventListener('dragover', (e) => {
  e.preventDefault();
  if (dragging) {
    const el = e.target.closest('article');
    $$('.over').forEach((q) => q.classList.remove('over'));
    if (
      el &&
      el.dataset.card !== dragging &&
      el.classList.contains('metric') === (cardFor(dragging).type === 'metric')
    ) {
      el.classList.add('over');
      e.dataTransfer.dropEffect = 'move';
    }
  } else e.dataTransfer.dropEffect = 'none';
});
document.addEventListener('dragend', resetDrag);
document.addEventListener('drop', (e) => {
  e.preventDefault();
  const el = e.target.closest('article'),
    from = dragging;
  resetDrag();
  if (from) {
    if (el) changeOrder(from, el.dataset.card);
    return;
  }
  if (e.dataTransfer.files.length) toast('原始数据只读，文件未导入。');
});
window.addEventListener('mac-command', (e) => {
  if (modal.open) return;
  if (PageEditor.active()) {
    try {
      Promise.resolve(PageEditor.command(e.detail)).catch(problem);
    } catch (error) {
      problem(error);
    }
  } else command(e.detail);
});
// The dashboard owns cards and layout. Data arrays are immutable snapshots.
// A validated intake event supplies a new snapshot instead of mutating it.
function lockSources(snapshot) {
  for (const p of snapshot.projects) {
    for (const data of p.datasets) {
      if (Object.isFrozen(data)) continue;
      if (data.report) TZSReports.freeze(data.report);
      Object.freeze(data.x);
      for (const series of data.series) {
        Object.freeze(series.values);
        Object.freeze(series);
      }
      Object.freeze(data.series);
      Object.freeze(data);
    }
    Object.freeze(p.datasets);
    for (const field of ['id', 'name', 'datasets', 'demo']) {
      if (Object.hasOwn(p, field)) Object.defineProperty(p, field, { writable: false, configurable: false });
    }
  }
  Object.freeze(snapshot.projects);
  return snapshot;
}
async function start() {
  try {
    PageEditor.reset();
    TZSComparison.reset();
    const raw = window.Mac ? await Mac.call('load') : localStorage.getItem('tzs.v1');
    state = lockSources(raw ? JSON.parse(raw) : firstRun());
    if (raw) await PageRepo.load();
    view = 'dashboard';
    if (PageRepo.personal(project()) || PageRepo.automatic(project())) view = 'pages';
    else if (project()?.datasets.length && (project().openStage ?? !project().demo)) view = 'stage';
    render();
    if (!raw) {
      if (window.Mac) await Mac.call('seed', { text: JSON.stringify(state) });
      else await save();
    }
    await window.Mac?.call('ready');
    const source = project()?.datasets[0];
    if (source) TZSInsights.request(source).catch(() => {});
  } catch (e) {
    page.innerHTML =
      '<div class="sheet empty"><h2>工作区未能载入</h2><p>' + esc(e.message || e) + '</p></div>';
  }
}
start();
