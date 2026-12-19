'use strict';
function studio(existing, source, initial = {}, slot = null, pageSlot = null) {
  const p = project();
  if (!p.datasets.length) return toast('等待自动接入数据后再选择图表。');
  let d = dataFor(existing?.dataId) || source || p.datasets[0];
  const seed = Object.keys(initial).length ? initial : existing || {};
  const catalog = Visual.views;
  let type = Visual.is(seed.type) ? seed.type : Visual.groups(d)[0]?.geo ? 'globe' : 'aurora';
  let paint = seed.paint || (p.theme === 'night' ? 'bright' : 'court');
  let category = '全部',
    memory = [];
  const types = Object.keys(catalog);
  const categories = ['全部', ...new Set(types.map((k) => catalog[k][1]))];
  const swatch = (key) =>
    `<button type="button" title="${Visual.paints[key][0]}" data-paint="${key}">${Visual.palette({
      paint: key,
    })
      .slice(0, 4)
      .map((color) => `<i style="background:${color}"></i>`)
      .join('')}${Visual.paints[key][0]}</button>`;
  const notices = (type) => catalog[type][2];
  const check = (k, label, value) =>
    `<label><input type="checkbox" id="v-${k}" ${value ? 'checked' : ''}>${label}</label>`;
  dialog(
    '图表工坊 <span class="source-lock">' + icon('lock', 13) + ' 原始数据只读</span>',
    `<div class="v-studio">
    <section class="v-catalog">
     <div class="v-tabs">${categories.map((k) => `<button type="button" data-tab="${k}">${k}</button>`).join('')}</div>
     <div class="v-library">${types.map((t) => `<button type="button" data-kind="${t}" title="${esc(notices(t))}">${vizIcon(t)}<span>${catalog[t][0]}</span></button>`).join('')}</div>
    </section>
    <section class="v-config">
      <div class="v-controls">
       <label>数据来源<select id="v-source" ${existing || slot || pageSlot ? 'disabled' : ''}>${opts(
         p.datasets.map((r) => [r.id, r.name]),
         d.id
       )}</select></label>
       <label>指标分组<select id="v-group" ${slot ? 'disabled' : ''}></select></label>
      </div>
      <div class="v-sample ${slot ? 'ink-stage' : ''}">
       <div class="v-summary"><strong id="v-graphic"></strong><small id="v-rows"></small></div>
       <div class="viz-host"></div>
       <div id="v-note"></div>
      </div>
      <div class="v-field"><div class="v-summary">显示列 <small id="v-count"></small></div><div id="v-series"></div></div>
      <div id="v-swatches" ${slot ? 'hidden' : ''}>${Object.keys(Visual.paints).map(swatch).join('')}</div>
      <div class="v-options">${check('motion', '动效', seed.motion !== false)}${check('glow', '辉光', seed.glow !== false)}${check('labels', '数值标签', seed.labels)}</div>
      <div class="v-fields" ${slot || pageSlot ? 'hidden' : ''}>
       <label>图表标题<input type="text" id="v-title" maxlength="60" value="${esc(seed.title || '')}"></label>
       <label>图标<select id="v-symbol">${opts(Object.entries(symbols), seed.symbol || 'auto')}</select></label>
       <label>宽度<select id="v-width">${opts(
         [
           [2, '整行'],
           [1, '半行'],
         ],
         seed.width || 2
       )}</select></label>
      </div>
    </section></div>`,
    pageSlot
      ? pageSlot.create
        ? '添加到页面'
        : '应用到组件'
      : slot
        ? '应用到本屏'
        : existing
          ? '保存样式'
          : '添加到看板',
    submit,
    'v-dialog'
  );
  const host = $('.viz-host', modal),
    fields = $('#v-series'),
    group = $('#v-group');
  if (pageSlot) {
    const sample = $('.v-sample', modal);
    sample.classList.add('pg-surface');
    PageScene.theme(sample, pageSlot.page);
    sample.dataset.texture = 'plain';
    for (const [key, value] of Object.entries(PageModel.look(pageSlot.page))) {
      if (!key.startsWith('color-')) continue;
      for (const target of [fields, $('#v-swatches')]) target.style.setProperty('--' + key, value);
    }
    $('#v-swatches button[data-paint=court]').lastChild.textContent = '页面';
  }
  const checked = () =>
    slot ? slot.group.indices.filter((k) => selectedKeys(fields).includes(k)) : selectedKeys(fields);
  const title = () => $('#v-title').value.trim() || $('#v-title').placeholder;
  function config() {
    return {
      ...makeCard(
        d,
        title(),
        type,
        checked(),
        pageSlot ? seed.color || 0 : 0,
        +$('#v-width').value,
        pageSlot ? seed.range || 0 : existing?.range || 0
      ),
      symbol: $('#v-symbol').value,
      ...(slot ? { colorKeys: checked().map((k) => slot.group.indices.indexOf(k)) } : {}),
      paint,
      motion: $('#v-motion').checked,
      glow: $('#v-glow').checked,
      labels: $('#v-labels').checked,
    };
  }
  function submit() {
    const c = config(),
      issue = Visual.check(c.type, d, c.indices, c.range);
    if (issue) throw new Error(issue);
    if (pageSlot) {
      const { type, indices, motion, glow, labels, paint } = c;
      close();
      pageSlot.apply({ type, indices, motion, glow, labels, paint });
      return;
    }
    if (slot) {
      const { type, indices, motion, glow, labels } = c;
      close();
      slot.apply({ type, indices, motion, glow, labels });
      return;
    }
    if (existing) {
      c.id = existing.id;
      Object.assign(existing, c);
      delete hiddenSeries[c.id];
      delete zoom[c.id];
    } else p.cards.push(c);
    if (view === 'stage') p.openStage = false;
    view = 'dashboard';
    close();
    commit();
    $('[data-card="' + c.id + '"]').scrollIntoView({ block: 'nearest' });
  }
  function tabs() {
    $$('.v-tabs button', modal).forEach((el) => el.classList.toggle('picked', el.dataset.tab === category));
    $$('[data-kind]', modal).forEach((el) => {
      el.hidden = category !== '全部' && catalog[el.dataset.kind][1] !== category;
      el.classList.toggle('picked', el.dataset.kind === type);
      el.setAttribute('aria-pressed', String(el.dataset.kind === type));
    });
  }
  function previewChart() {
    $('#problem').hidden = true;
    const keys = checked();
    const desc = keys.length === 1 ? d.series[keys[0]].name : d.name;
    $('#v-title').placeholder = (desc + ' · ' + catalog[type][0]).slice(0, 60);
    $('#v-graphic').textContent = catalog[type][0];
    const c = config(),
      cap = Visual.limit(type);
    $('#v-rows').textContent =
      (d.report ? '仅实测　' : '') +
      (c.range ? '末 ' + c.range + ' 行' : d.x.length + ' 行') +
      ' · ' +
      d.xLabel;
    $('#v-count').textContent =
      '已选 ' + keys.length + ' / ' + cap + (Visual.oneUnit(type) ? ' · 同单位' : '');
    const note = $('#v-note');
    note.textContent = notices(type);
    note.title = note.textContent;
    const colors = Visual.palette(c);
    $$('#v-series label').forEach((row, i) => {
      const index = keys.indexOf(+$('input', row).value);
      row.style.setProperty('--tone', index < 0 ? 'var(--thin)' : colors[index]);
    });
    const matching = Visual.groups(d).findIndex((g) =>
      slot ? g.title === slot.group.title : g.indices.join() === keys.join()
    );
    group.value = String(matching);
    $$('#v-swatches button').forEach((el) => el.classList.toggle('picked', el.dataset.paint === paint));
    $$('.v-options input').forEach((input) => {
      const on =
        input.id === 'v-motion'
          ? type !== 'globe'
          : input.id === 'v-glow'
            ? !['race', 'heat', 'parallel', 'sankey', 'density'].includes(type)
            : !['race', 'radial', 'ridgeline', 'parallel', 'bubble', 'gauge'].includes(type);
      input.parentElement.hidden = !on;
    });
    const issue = Visual.mount(host, c, d);
    if (issue) note.textContent = '请检查所选数据列，或选择其他图形。';
    $('[data-act=submit]', modal).disabled = !!issue;
  }
  function setFields(keys, reset = true) {
    if (reset) memory = keys.slice();
    const chosen = keys.slice(0, Visual.limit(type));
    fields.innerHTML = fieldList(d.series.map(seriesLabel), chosen);
    if (slot)
      $$('label', fields).forEach((label, k) => {
        if (!slot.group.indices.includes(k)) label.remove();
      });
    previewChart();
  }
  function choose(next) {
    const prior = checked();
    type = next;
    tabs();
    let current = memory.length > prior.length ? memory.slice() : prior;
    if (Visual.oneUnit(type) && current.length) {
      const unit = d.series[current[0]].unit;
      current = current.filter((k) => d.series[k].unit === unit);
    }
    if (current.length < Visual.minimum(type)) {
      const group =
        slot?.group ||
        Visual.groups(d).find(
          (g) => g.indices.includes(current[0]) && g.indices.length >= Visual.minimum(type)
        );
      if (group) current = group.indices;
    }
    setFields(current, false);
  }
  function init(indices) {
    const choices = Visual.groups(d);
    const index = Visual.preferred(d, choices);
    group.innerHTML = opts([[-1, '自选列'], ...choices.map((g, i) => [i, g.title])], index);
    setFields(indices?.length ? indices : choices[index].indices);
  }
  $('#v-source').onchange = (e) => {
    d = dataFor(e.target.value);
    if (Visual.groups(d)[0]?.geo) type = 'globe';
    else if (type === 'globe') type = 'aurora';
    tabs();
    init();
  };
  group.onchange = () => {
    const g = Visual.groups(d)[+group.value];
    if (g) setFields(g.indices);
    else fields.querySelector('input')?.focus();
  };
  fields.onchange = (e) => {
    if (e.target.checked && Visual.limit(type) === 1) {
      $$('input', fields).forEach((input) => (input.checked = input === e.target));
    } else if (checked().length > Visual.limit(type)) {
      e.target.checked = false;
      return problem(new Error('本图最多选择 ' + Visual.limit(type) + ' 列，请先取消一列。'));
    }
    memory = checked();
    previewChart();
  };
  $('.v-options', modal).onchange = previewChart;
  $('.v-studio', modal).onclick = (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const item = button.dataset;
    if (item.kind) choose(item.kind);
    if (item.tab) {
      category = item.tab;
      tabs();
      $('.v-library', modal).scrollTop = 0;
    }
    if (item.paint) {
      paint = item.paint;
      previewChart();
    }
  };
  tabs();
  init(seed.indices);
  const target = $('[data-kind="' + type + '"]', modal);
  target.scrollIntoView({ block: 'nearest' });
  target.focus({ preventScroll: true });
}
