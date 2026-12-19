'use strict';
// This dialog holds a working selection until the user confirms. It never
// delegates to the intake bridge or edits a source group, even in preview.
const TZSOrganizer = (() => {
  const A = TZSArrangement, C = TZSComparison;
  const commands = { edit: '应用到草稿', smart: '加入页面草稿', board: '保存到看板', read: '保存到本页' };
  const button = (key, label, attr = '') =>
    `<button type="button" data-oa="${key}" ${attr}>${label}</button>`;
  const tick = (key, label, on) => `<label><input type="checkbox" data-option="${key}" ${on ? 'checked' : ''}>${label}</label>`;
  function open({ page, item, focus, mode, copy = '', submit }) {
    const all = C.available(project().datasets);
    const follow = A.automatic(all, page.items);
    const config = A.options(item);
    const annotated = all.some(g => g.panelIndex !== -1);
    const unavailable = (config.refs || []).filter(ref => !all.some(g => g.id === A.key(ref)));
    let auto = !config.refs;
    // Manual selections retain their own order. Newly arrived choices are
    // discoverable at the bottom but do not enable themselves.
    const original = A.resolve(all, page.items, config.refs);
    const chosen = new Map(original.map(g => [g.id, g]));
    let entries = [...original, ...all.filter(g => !chosen.has(g.id))].map(g => {
      const columns = g.selected || g.group.indices;
      return { g, on: chosen.has(g.id), indices: columns.slice(),
        order: [...columns, ...g.group.indices.filter(i => !columns.includes(i))] };
    });
    let active = entries.find(entry => entry.g.id === focus) || entries[0];
    const count = () => entries.filter(row => row.on).length;
    const context = mode === 'board' ? '原看板' : mode === 'smart' ? '新页面草稿' : mode === 'edit' ? '页面草稿' : '当前页';
    const find = query => $(query, modal);
    const format = { cards: '卡片', compact: '紧凑', rows: '列表' };
    let busy = false;
    dialog(
      '编排变化对比',
      `<div class="oa-top"><div class="oa-scope">${icon('page',16)}${context}<strong title="${esc(page.name)}">${esc(page.name)}</strong></div>
        <span class="oa-source">${icon('lock',14)}原始数据只读</span></div>
      <div class="oa-main">
       <section class="oa-pane">
        <div class="oa-heading"><b>指标组</b><span class="oa-count" aria-live="polite"></span>
         ${button('all','全选')}${button('none','清空')}</div>
        ${all.length > 8 ? '<input class="oa-search" type="search" placeholder="搜索组、来源或指标" aria-label="搜索指标组">' : ''}
        <div class="oa-groups" role="group" aria-label="选择和排列指标组"></div>
       </section>
       <section class="oa-pane">
        <div class="oa-heading"><b class="oa-group-title"></b><span class="oa-field-count"></span>
         ${button('only','只看此组')}${button('fields','全选指标')}</div>
        <div class="oa-fields" role="group" aria-label="组内指标"></div>
       </section>
      </div>
      <div class="oa-state">
       ${button('auto',icon('refresh',14) + ' 跟随本页数据')}
       <span role="status"></span>
       ${tick('mute','隐藏整块',!!item?.mute)}
      </div>
      <div class="oa-presentation">
       <div role="group" aria-label="排布样式" class="oa-segment">${Object.entries(format).map(([key,title]) =>
         button('format',title,`data-format="${key}"`)).join('')}</div>
       <select data-option="columns" aria-label="每行指标数">${opts([[0,'自动列数'], ...[1,2,3,4,5,6].map(i => [i, i+' 列'])],config.columns)}</select>
       <div class="oa-baseline">
         <select data-option="baseline" aria-label="默认比较基准">${opts([['day','较前一日'],['mean','较前 N 次均值']],config.baseline)}</select>
         <input type="number" min="1" max="100000" step="1" aria-label="实测次数" data-option="window" value="${config.window}" required>
       </div>
       ${annotated ? tick('samples','样本数',config.samples) + tick('details','来源说明',config.details) : ''}
      </div>
      <section class="oa-preview" aria-label="排布预览"></section>`,
      commands[mode],
      async () => {
        if (busy) return;
        const mute = find('[data-option=mute]').checked;
        const selected = entries.filter(r => r.on).map(r => A.reference(r.g,r.indices));
        if (!mute && !selected.length && !unavailable.length) throw Error('请勾选至少一组，或选择「隐藏整块」。');
        const number = find('[data-option=window]');
        if (config.baseline === 'mean' && !C.validN(number.valueAsNumber)) {
          number.focus();
          throw Error('实测次数应为 1 至 100000 的整数。');
        }
        const duplicate = find('[data-option=copy]')?.checked;
        const name = duplicate ? find('#oa-copy-name').value.trim() : '';
        if (duplicate && !name) throw Error('请填写新页面的名称。');
        // Hiding an entire band keeps the previous references for restoration.
        const refs = auto ? null : selected.length || unavailable.length ? [...selected, ...unavailable] : config.refs;
        busy = true;
        const topic = duplicate && find('#oa-copy-mode').value === 'topic';
        if (topic && (!selected.length || unavailable.length))
          throw Error('专题页需要可用的指标组，请移除暂不可用的引用或保留原布局。');
        try { await submit({ ...config, refs, mute }, name, topic); }
        finally { busy = false; }
      },
      'oa-dialog'
    );
    const footer = find('.dialog-footer');
    footer.insertAdjacentHTML('afterbegin', copy ?
      `<div class="oa-save">${tick('copy','另存为新页',false)}
        <select id="oa-copy-mode" data-option="layout" aria-label="新页面布局" hidden>
          <option value="copy">复制原页布局</option><option value="topic">只用已选指标</option>
        </select>
        <input type="text" id="oa-copy-name" maxlength="48" aria-label="新页名称" value="${esc(copy)}" hidden></div>` :
      `<small>${mode === 'smart' ? '保留智能看板，加入可编辑的新页' : mode === 'edit' ? '保存并展示后生效，支持撤销' : '只修改此看板的显示方式'}</small>`);
    const groups = find('.oa-groups'), fields = find('.oa-fields'), preview = find('.oa-preview');
    const live = find('.oa-state span');
    const controls = find('.dialog-body');
    const search = find('.oa-search');
    const arrows = (n, length, name) => [-1,1].map(by => {
      const label = esc((by === 1 ? '下移' : '上移') + name);
      return button('move',icon(by === 1 ? 'down' : 'up',14),
        `data-by="${by}" title="${label}" aria-label="${label}" ${n+by < 0 || n+by >= length ? 'disabled' : ''}`);
    }).join('');
    const handle = '<span class="oa-grip" title="拖动排序" aria-hidden="true"><i></i></span>';
    function paint(resetFields = false) {
      find('#problem').hidden = true;
      const oldTop = groups.scrollTop;
      const oldFields = resetFields ? 0 : fields.scrollTop;
      const term = search?.value.trim().toLowerCase();
      const first = entries.find(r => r.on);
      const html = entries.map((r,n) => {
        const { g } = r;
        if (term && ![g.label, g.d.name, ...g.group.indices.map(i => g.d.series[i].name)].join(' ').toLowerCase().includes(term)) return '';
        return `<div class="oa-row${r === active ? ' is-current' : ''}" data-row="${n}" data-enabled="${r.on}">
          ${handle}<input type="checkbox" data-pick="group" aria-label="显示组 ${esc(g.label)}" ${r.on ? 'checked' : ''}>
          ${button('inspect',`<span><b>${esc(g.label)}</b>${first === r ? '<em>首组</em>' : ''}</span>
          <small>${esc(g.d.name)}</small>`,`title="${esc(g.d.name + ' · ' + g.group.title)}" aria-pressed="${r === active}"`)}
          ${arrows(n,entries.length,g.label)}</div>`;
      }).join('');
      groups.innerHTML = html + unavailable.map((ref,n) =>
        `<div class="oa-missing">${esc(dataFor(ref.dataId)?.name || '')} · ${ref.panel === -1 ? '日期表' : '第 ' + (ref.panel+1) + ' 图'}第 ${ref.group + 1} 组暂不可用 ${button('forget','移除引用',`data-n="${n}"`)}</div>`).join('') ||
        '<p class="oa-empty">没有匹配的指标组</p>';
      groups.scrollTop = oldTop;
      find('.oa-count').textContent = count() + ' / ' + all.length;
      find('.oa-group-title').textContent = active?.g.label || '组内指标';
      find('.oa-field-count').textContent = active ?
        (active.on ? active.indices.length : 0) + ' / ' + active.order.length : '';
      find('[data-oa=only]').disabled = find('[data-oa=fields]').disabled = !active;
      fields.innerHTML = active ? active.order.map((index,n) => {
        const name = seriesLabel(active.g.d.series[index]);
        const on = active.on && active.indices.includes(index);
        return `<div class="oa-row" data-row="${n}" data-enabled="${on}">
          ${handle}<label title="${esc(name)}"><input type="checkbox" data-pick="field" ${on ? 'checked' : ''}>
          <span>${esc(name)}</span></label>${arrows(n,active.order.length,name)}</div>`;
      }).join('') : '<p class="oa-empty">等待来源提供对比指标</p>';
      fields.scrollTop = oldFields;
      find('[data-oa=auto]').setAttribute('aria-pressed', String(auto));
      find('[data-oa=auto]').hidden = !follow.length;
      const muted = find('[data-option=mute]').checked;
      live.textContent = muted ? '本页不展示这块内容，保留设置。' : !first ?
        '选择指标组，或勾选「隐藏整块」。' : auto ?
        '自动包含本页来源的新增标注组。勾选或排序后固定选择。' :
        '按列表顺序展示，新增组需手选。拖动或用箭头排序。';
      if (unavailable.length) live.textContent = unavailable.length + ' 组暂不可用，默认保留引用。';
      const duplicate = find('[data-option=copy]')?.checked;
      const topic = duplicate && find('#oa-copy-mode').value === 'topic';
      if (duplicate && !unavailable.length) {
        const selected = entries.filter(r => r.on).map(r => ({ ...r.g, selected:r.indices }));
        live.textContent = topic ?
          `仅用勾选项生成 ${A.trends(selected).length} 张趋势图，保留本页样式。` :
          '只调整副本中的这块对比，其他图表按原样复制。';
      }
      find('[data-act=submit]').textContent = topic ? '生成专题页' : duplicate ? '另存并打开' : commands[mode];
      for (const b of $$('[data-oa=format]',modal)) b.setAttribute('aria-pressed', String(b.dataset.format === config.format));
      find('[data-option=columns]').disabled = config.format === 'rows';
      find('[data-option=window]').hidden = config.baseline !== 'mean';
      renderPreview();
    }
    function renderPreview() {
      const row = active?.on ? active : entries.find(e => e.on);
      preview.innerHTML = !row || find('[data-option=mute]').checked ?
        '<div class="oa-empty">此处不会展示读数，原始数据完整保留。</div>' :
        C.sample({ ...row.g, selected: row.indices },config);
    }
    function reorder(list, from, to) {
      if (from === to) return;
      auto = false;
      if (list === groups) {
        active = entries[from];
        entries = A.move(entries,from,to);
      } else {
        active.order = A.move(active.order,from,to);
        active.indices = active.order.filter(i => active.indices.includes(i));
      }
      paint();
      const row = $('[data-row="' + to + '"]',list);
      row?.scrollIntoView({ block:'nearest' });
      row?.querySelector('input')?.focus({preventScroll:true});
    }
    function ensure(r) {
      r.on = true;
      if (!r.indices.length) r.indices = r.order.slice();
    }
    function change(e) {
      const el = e.target;
      const pick = el.dataset.pick;
      if (pick) {
        auto = false;
        const n = +el.closest('[data-row]').dataset.row;
        if (pick === 'group') {
          active = entries[n];
          if (el.checked) ensure(active);
          else active.on = false;
        } else {
          const index = active.order[n];
          const selected = new Set(active.on ? active.indices : []);
          if (el.checked) selected.add(index);
          else selected.delete(index);
          active.indices = active.order.filter(i => selected.has(i));
          active.on = !!active.indices.length;
        }
        paint(pick === 'group');
        $('[data-row="' + n + '"] input',pick === 'group' ? groups : fields)?.focus({preventScroll:true});
        return;
      }
      const k = el.dataset.option;
      if (!k) return;
      if (k === 'copy' || k === 'layout') {
        const name = find('#oa-copy-name');
        const copying = find('[data-option=copy]').checked;
        name.hidden = find('#oa-copy-mode').hidden = !copying;
        if (copying) { name.focus(); name.select(); }
      } else if (k === 'window') {
        if (C.validN(el.valueAsNumber)) config.window = el.valueAsNumber;
      } else if (k !== 'mute') config[k] = el.type === 'checkbox' ? el.checked : k === 'columns' ? +el.value : el.value;
      paint();
    }
    controls.onchange = footer.onchange = change;
    controls.oninput = footer.oninput = () => { find('#problem').hidden = true; };
    if (search) search.oninput = () => paint();
    controls.onclick = e => {
      const b = e.target.closest('[data-oa]');
      if (!b) return;
      const op = b.dataset.oa, row = b.closest('[data-row]'), n = +row?.dataset.row;
      if (op === 'move') return reorder(row.parentElement,n,n + Number(b.dataset.by));
      if (op === 'inspect') active = entries[n];
      else if (op === 'format') config.format = b.dataset.format;
      else if (op === 'auto') {
        auto = true;
        unavailable.length = 0;
        entries = all.map(g => ({ g, on: follow.includes(g), indices: g.group.indices.slice(), order: g.group.indices.slice() }));
        active = entries.find(r => r.on) || entries[0];
        if (search) search.value = '';
        groups.scrollTop = 0;
      } else {
        auto = false;
        if (op === 'all') entries.forEach(ensure);
        if (op === 'none') for (const r of entries) r.on = false;
        if (op === 'only') { entries.forEach(r => r.on = false); ensure(active); unavailable.length = 0; }
        if (op === 'fields') { active.on = true; active.indices = active.order.slice(); }
        if (op === 'forget') unavailable.splice(+b.dataset.n,1);
      }
      paint(op === 'inspect' || op === 'auto');
      if (op === 'inspect') $('[data-row="' + n + '"] [data-oa=inspect]',groups)?.focus({preventScroll:true});
    };
    // Pointer capture works in WKWebView without native HTML drag payloads.
    controls.onpointerdown = e => {
      const handle = e.target.closest('.oa-grip');
      if (!handle || e.button !== 0) return;
      e.preventDefault();
      const row = handle.closest('[data-row]'), list = row.parentElement;
      const id = e.pointerId;
      let target = row;
      handle.setPointerCapture(id);
      row.classList.add('oa-moving');
      handle.onpointermove = ev => {
        const rect = list.getBoundingClientRect();
        if (ev.clientY < rect.top + 14) list.scrollTop -= 16;
        if (ev.clientY > rect.bottom - 14) list.scrollTop += 16;
        const next = document.elementFromPoint(ev.clientX,ev.clientY)?.closest('[data-row]');
        if (next && next.parentElement === list && next !== target) {
          target.classList.remove('oa-target');
          target = next;
          target.classList.add('oa-target');
        }
      };
      handle.onlostpointercapture = () => {
        row.classList.remove('oa-moving');
        target.classList.remove('oa-target');
        handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null;
      };
      handle.onpointerup = ev => {
        if (ev.pointerId === id) reorder(list,+row.dataset.row,+target.dataset.row);
      };
    };
    paint();
    if (page.skin) PageScene.theme(preview,page);
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-organize]');
    if (!button || view !== 'dashboard' || modal.open) return;
    const p = project();
    const item = PageRepo.get(p.id).boardComparison;
    const focus = button.closest('.dc-panel')?.querySelector('.dc-group')?.value;
    open({
      page:{name:p.name,items:p.cards}, item, focus, mode:'board',
      submit:async config => {
        await PageRepo.update(p.id,{boardComparison:config});
        close();
        if (p.id === state.active && view === 'dashboard') showPage();
        toast(config.mute ? '已隐藏，可在标题下方恢复' : '原看板排布已保存，个人页面不受影响');
      },
    });
    if (item?.mute) $('[data-option=mute]',modal).click();
  });
  return Object.freeze({ open });
})();
