'use strict';
// An XY view is a pair of column references. Only the plot and inspector
// receive temporary paired readings. The form emits presentation fields only.
const TZSXY = (() => {
  const modes = { scatter: '散点', path: '连线', density: '密度' };
  const axisName = ['X', 'Y'];
  const count = n => n.toLocaleString('zh-CN');
  const mounts = new Map();
  function dispose(el) {
    mounts.get(el)?.();
    mounts.delete(el);
  }
  new MutationObserver(() => {
    for (const el of mounts.keys()) if (!el.isConnected) dispose(el);
  }).observe(document.body, { childList: true, subtree: true });

  function initial(d, keys = []) {
    if (!d?.series.length) throw Error('没有可用的数值列。');
    const first = keys.find(i => d.series[i]) ?? 0;
    const second = keys.find(i => i !== first && d.series[i]) ?? (first ? 0 : 1);
    return (d.series.length > 1 ? [first, second] : [-1, first]).map(index => ({ dataId: d.id, index }));
  }
  function label(ref, unit = true) {
    const d = dataFor(ref.dataId);
    if (!d) return '来源暂缺';
    if (ref.index === -1) return d.xLabel;
    const field = d.series[ref.index];
    return field ? (unit ? seriesLabel(field) : field.name) : '指标暂缺';
  }
  const title = axes => PageModel.capped(axes.map(r => label(r, false)).join(' × '));
  const describe = axes => axes.map((ref, k) =>
    axisName[k] + '　' + (dataFor(ref.dataId)?.name || '未知来源') + ' · ' + label(ref)).join('　/　');
  const data = q => TZSXYData.build(project().datasets, q.axes, q.range);
  function issue(r, mode) {
    if (r.error) return r.error;
    if (!r.points.length) return '所选范围没有可配对的读数。';
    if (mode === 'density' && !r.axes.every(a => a.kind === 'number')) return '密度图需要两个数值轴，请选择散点或连线。';
    return '';
  }
  const pending = r => r.axes.length === 2 && !r.points.length;
  function stats(r) {
    const parts = [r.cross ? '按首列匹配' : '按行配对', count(r.points.length) + ' / ' + count(r.total) + ' 对'];
    if (r.missing) parts.push('缺测 ' + count(r.missing));
    if (r.unmatched) parts.push('未匹配 ' + count(r.unmatched));
    if (r.ambiguous) parts.push('重复键 ' + count(r.ambiguous));
    return parts.join('　·　');
  }
  function draw(host, q, r, interactive, onPoint) {
    dispose(host);
    host.replaceChildren();
    const message = issue(r, q.mode);
    if (message) {
      host.innerHTML = `<div class="xy-empty">${icon('xy',32)}<span>${esc(message)}</span></div>`;
      return;
    }
    const style = getComputedStyle(host);
    const css = k => style.getPropertyValue('--' + k).trim();
    const colors = Object.fromEntries(['ink', 'muted', 'grid', 'accent', 'card'].map(k => [k, css(k)]));
    const cleanup = TZSXYPlot.render(host, r, {
      ...colors, color: css('color-' + (q.color + 1)), mode: q.mode, interactive, onPoint,
    });
    mounts.set(host, cleanup);
  }
  function mount(host, q, interactive = true) {
    const r = data(q);
    const info = stats(r);
    host.innerHTML = `<div class="xy-canvas" role="img" aria-label="${esc(describe(q.axes))}"></div>
      <div class="xy-summary" title="${esc(info)}">${esc(info)}</div>`;
    draw($('.xy-canvas',host), q, r, interactive, point => {
      if (interactive && !document.body.classList.contains('taking')) inspect(q, point, r);
    });
  }
  // A point may refer to two different source rows. Keep both row numbers
  // and let the reader open either actual table without changing a value.
  function inspect(q, point = null, result = null) {
    if (Intake.write) return toast('来源正在更新，请稍后再核对。');
    result ||= data(q);
    const refs = q.axes, rows = result.points, perPage = 60;
    const tables = refs.map(ref => dataFor(ref.dataId));
    if (!rows.length) return toast(result.error || '当前没有可核对的配对。');
    const selected = point ? rows.findIndex(p => p.i === point.i && p.j === point.j) : -1;
    let start = Math.floor(Math.max(0,selected) / perPage) * perPage;
    dialog('配对明细 <span class="source-lock">' + icon('lock',13) + '原始数据只读</span>',
      `<div class="xy-sources">${refs.map((a,k) => `<span>${axisName[k]}　${esc(dataFor(a.dataId).name)}</span>`).join('')}</div>
       <div class="table-wrap"><table><thead><tr><th>${esc(dataFor(refs[0].dataId).xLabel)}</th>
       ${refs.map((a,k) => `<th>${axisName[k]} · ${esc(label(a))}</th>`).join('')}<th>核对原始行</th></tr></thead>
       <tbody></tbody></table></div>
       <div class="row"><span class="xy-meta">${esc(stats(result))}</span>
        <div class="si-raw-nav"><button class="ico" aria-label="上一页">${icon('prev')}</button><span></span>
        <button class="ico" aria-label="下一页">${icon('next')}</button></div></div>`,
      '', null, 'preview xy-detail');
    const body = $('tbody',modal), nav = $('.si-raw-nav',modal);
    const buttons = $$('button',nav);
    const raw = (r, k) => {
      const ref = refs[k], d = tables[k], i = k ? r.j : r.i;
      return ref.index === -1 ? d.x[i] : d.series[ref.index].values[i];
    };
    function show() {
      const end = Math.min(rows.length,start + perPage);
      body.innerHTML = rows.slice(start,end).map((r,i) => {
        const links = (result.cross ? [0,1] : [0]).map(k =>
          `<button type="button" data-xy-origin="${k}" data-row="${k ? r.j : r.i}">${result.cross ? axisName[k] + ' ' : ''}第 ${1 + (k ? r.j : r.i)} 行</button>`);
        return `<tr ${i+start===selected?'aria-current="true"':''}><td>${esc(r.label)}</td>
          <td>${esc(raw(r,0))}</td><td>${esc(raw(r,1))}</td><td>${links.join(' ')}</td></tr>`;
      }).join('');
      $('.table-wrap',modal).scrollTop=0;
      $('[aria-current]',body)?.scrollIntoView({block:'center'});
      $('span',nav).textContent = (start+1) + ' – ' + end + ' / ' + rows.length;
      buttons[0].disabled = start===0;
      buttons[1].disabled = end===rows.length;
    }
    body.onclick = e => {
      const b = e.target.closest('[data-xy-origin]');
      if (!b) return;
      const d = tables[+b.dataset.xyOrigin];
      const keys = refs.filter(a => a.dataId===d.id && a.index>=0).map(a => a.index);
      preview(d,+b.dataset.row,keys,true);
    };
    buttons.forEach((b,i) => b.onclick = () => { start += (i ? 1 : -1)*perPage; show(); });
    show();
  }
  // Report groups can overlap. Show each source column once, even when
  // it belongs to several groups, and retain all group names for search.
  function choices(d) {
    const groups = new Map();
    for (const panel of d.report?.panels || []) for (const g of panel.groups || []) {
      for (const index of g.indices) {
        if (!groups.has(index)) groups.set(index, new Set());
        groups.get(index).add(g.title);
      }
    }
    return [[-1, '首列 · ' + d.xLabel], ...d.series.map((field,i) => {
      const group = [...(groups.get(i) || [])].join(' / ');
      return [i, seriesLabel(field) + (group ? '　·　' + group : '')];
    })];
  }
  function open({d, keys, seed, item, sheet, submit, action, destination = '', pages = [], board = false, initialTitle = ''}) {
    if (Intake.write) return toast('来源正在更新，请稍后再选。');
    const projectId = state.active;
    const axes = (item?.axes || seed || initial(d,keys)).map(a => ({...a}));
    let mode = item?.mode || 'scatter', color = item?.color ?? 0, range = item?.range || 0, result, busy = false;
    const ranges = [0, 10, 20, 30, 60, 100, 500, 1000];
    if (!ranges.includes(range)) ranges.push(range);
    const scope = pages.length ? `<label class="xy-destination">添加到
       <select id="xy-dest">${opts([['','数据看板'], ...pages.map(p => [p.id,'我的页面 · ' + p.name])],'')}</select></label>` :
      `<span class="xy-save-scope" title="${esc(destination)}">${esc(destination)}</span>`;
    dialog(
      (item ? '编辑二维图' : '新建二维图') + ' <span class="source-lock">' + icon('lock',13) + ' 原始数据只读</span>',
      `<div class="xy-panel">
        <div class="xy-inputs">
          <div class="xy-row"><b>选择坐标轴</b><button type="button" id="xy-swap" title="交换横纵轴">${icon('exchange',15)}交换 X / Y</button></div>
          ${axisName.map((axis,k) => `<section class="xy-axis" data-axis="${k}">
            <div class="xy-row"><b><i>${axis}</i>${k ? '纵轴' : '横轴'}</b>
            <input type="search" placeholder="搜索列名或单位" aria-label="搜索 ${axis} 轴指标" hidden></div>
            <select class="xy-source" aria-label="${axis} 轴数据表"></select>
            <select class="xy-field" aria-label="${axis} 轴指标"></select>
          </section>`).join('')}
          <label class="xy-range">取值范围<select id="xy-range">${opts(ranges.map(n => [n,n ? 'X 表最近 ' + n + ' 行' : '全部记录']),range)}</select></label>
        </div>
        <div class="xy-right">
          <div class="xy-row"><div class="xy-modes" role="group" aria-label="绘图方式">${Object.entries(modes).map(([k,name]) =>
            `<button type="button" data-xy-mode="${k}" title="${k==='path'?'按 X 表行序连接，缺测处断开':k==='density'?'仅适用于两个数值轴': '每对读数对应一个点'}">${icon(k==='path'?'line':k==='density'?'arrange':'xy',15)}${name}</button>`).join('')}</div>
            <small class="xy-count" aria-live="polite"></small></div>
          <div class="xy-live"><div class="xy-canvas"></div><div class="xy-readout"></div></div>
          <div class="xy-row xy-label"><label for="xy-title">图表标题</label><input type="text" id="xy-title" maxlength="120" value="${esc(item?.title || initialTitle)}"></div>
          <div class="xy-row xy-color"><span>图表颜色</span>${swatches(Array.from({length:9},(_,k) => 'var(--color-' + (k+1) + ')'),color)}</div>
        </div>
      </div><div class="xy-hint" role="status"></div>`,
      action, async () => {
        if (busy) return;
        if (inputs.some(el => $('.xy-field',el).value==='')) throw Error('请在搜索结果中选择指标。');
        if (projectId !== state.active) throw Error('项目已切换，请重新选列。');
        const error = issue(result, mode);
        if (error && !pending(result)) throw Error(error);
        const patch = { axes: axes.map(a => ({...a})), mode, color, range, title: $('#xy-title').value.trim() };
        busy = true;
        try {
          const dest = $('#xy-dest')?.value || '';
          if (board && !dest) patch.symbol = $('[name=symbol]:checked',modal)?.value || 'auto';
          await submit(patch, dest);
        } finally { busy = false; }
      }, 'xy-dialog'
    );
    const footer = $('.dialog-footer',modal);
    footer.insertAdjacentHTML('afterbegin', scope);
    const plot = $('.xy-live',modal), canvas = $('.xy-canvas',plot), info = $('.xy-readout',plot);
    const inputs = $$('.xy-axis',modal), actionButton = $('[data-act=submit]',modal);
    if (sheet) {
      for (const area of [plot, $('.xy-color .swatches',modal)])
        for (const [k,v] of Object.entries(PageModel.look(sheet))) area.style.setProperty('--' + k,v);
    }
    if (board && item) {
      $('.xy-right',modal).insertAdjacentHTML('beforeend',`<div class="xy-row xy-symbol"><span>卡片图标</span>${symbolPicker(item.symbol)}</div>`);
    }
    const pickDest = $('#xy-dest');
    if (pickDest) pickDest.onchange = () => { actionButton.textContent = pickDest.value ? '加入页面草稿' : action; };
    const refreshLists = [];
    function axis(k) {
      const root = inputs[k], ref = axes[k];
      const source = $('.xy-source',root), field = $('.xy-field',root), search = $('input',root);
      const d = dataFor(ref.dataId);
      source.innerHTML = opts(project().datasets.map(t => [t.id, t.name]),ref.dataId);
      source.title = d.name;
      source.disabled = project().datasets.length===1;
      const columns = choices(d);
      search.hidden = columns.length <= 12;
      search.value = '';
      function filter() {
        const needle = search.value.trim().toLowerCase();
        const found = columns.filter(([,name]) => name.toLowerCase().includes(needle));
        // A filter never implicitly selects a different column.
        const hasCurrent = found.some(([i]) => i === ref.index);
        const other = axes[1-k];
        field.innerHTML = opts(found.map(([index,name]) => {
          const pairs = result?.counts?.[k]?.[index+1];
          const countLabel = other.dataId === ref.dataId && other.index === index
            ? '已作 ' + axisName[1-k] + ' 轴' : pairs != null ? count(pairs) + ' 对' : '';
          return [index,name + (countLabel ? '　·　' + countLabel : '')];
        }),ref.index);
        if (!hasCurrent) {
          field.insertAdjacentHTML('afterbegin',`<option value="" disabled>${found.length ? '选择匹配指标 · ' + found.length + ' 项' : '没有匹配项'}</option>`);
          field.value = '';
        }
        field.title = field.selectedOptions[0]?.textContent || '';
        paintState();
      }
      source.onchange = () => {
        ref.dataId = source.value;
        ref.index = axes[1-k].dataId === source.value && axes[1-k].index === 0
          ? (dataFor(source.value).series.length > 1 ? 1 : -1) : 0;
        axis(k);
        rebuild();
      };
      field.onchange = () => {
        if (field.value === '') return;
        ref.index = +field.value;
        search.value = '';
        rebuild();
      };
      refreshLists[k] = search.oninput = filter;
    }
    function paintState() {
      const incomplete = inputs.some(el => $('.xy-field',el).value==='');
      plot.classList.toggle('incomplete',incomplete);
      $('.xy-count',modal).hidden = incomplete;
      actionButton.disabled = !result || (!!issue(result,mode) && !pending(result)) || incomplete;
    }
    function redraw() {
      $('#problem',modal).hidden = true;
      const r = result;
      const numerical = r.axes?.length===2 && r.axes.every(a => a.kind==='number');
      for (const b of $$('[data-xy-mode]',modal)) {
        b.setAttribute('aria-pressed',b.dataset.xyMode===mode);
        b.disabled = b.dataset.xyMode==='density' && !numerical;
      }
      $('#xy-title').placeholder = title(axes);
      const paired = !issue(r,mode);
      const legend = r.cross ? '跨表按首列原文精确匹配，两侧都唯一才配对' : '同一行的两个读数配成一个点';
      const note = mode==='path' ? '按 X 表行序连线，缺测处断开' : mode==='density' ? '色深表示格内点数' : '点击图中的点可查看原始行号';
      $('.xy-hint',modal).textContent = legend + '。' + (paired ? note + '。' :
        pending(r) ? '可先保存空图，接入匹配的实测值后将自动绘制。' : '');
      $('.xy-count',modal).textContent = count(r.points.length) + ' 对有效读数';
      const caption = stats(r);
      info.textContent = caption;
      info.title = caption;
      draw(canvas,{ mode, color }, r, true, p => {
        info.textContent = (r.cross ? 'X 行 ' + (p.i+1) + ' · Y 行 ' + (p.j+1) : '第 ' + (p.i+1) + ' 行') +
          '　' + p.label + '　·　X ' + p.x + '　·　Y ' + p.y;
        info.title = info.textContent;
      });
      paintState();
    }
    function rebuild() {
      result = TZSXYData.build(project().datasets, axes, range, true);
      refreshLists.forEach(refresh => refresh());
      if (mode==='density' && result.axes?.some(a => a.kind!=='number')) mode = 'scatter';
      redraw();
    }
    $('#xy-swap').onclick = () => { axes.reverse(); axis(0); axis(1); rebuild(); };
    $('#xy-range').onchange = e => { range = +e.target.value; rebuild(); };
    for (const b of $$('[data-xy-mode]',modal)) b.onclick = () => { mode = b.dataset.xyMode; redraw(); };
    $('.xy-color',modal).onchange = e => { color = +e.target.value; redraw(); };
    axis(0); axis(1); rebuild();
    $('.xy-field',inputs[0]).focus({preventScroll:true});
  }
  return { open, initial, data, issue, label, describe, title, inspect, mount, modes };
})();
