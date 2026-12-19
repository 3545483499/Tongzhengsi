'use strict';
const Stage = (() => {
  let timer, pageIndex, tileCards, activeGroup;
  // An incoming dataset is prepended to the project. Keep the live screen
  // bound to its current source, even before the first style change.
  const sessions = new Map();
  // Old layouts used the ordinal of a nine-column group as part of each
  // tile's storage key. Never transfer those choices to a different set.
  function groupOptions(d, cfg) {
    const current = Visual.groups(d);
    const legacy = Visual.groups(d, true);
    const key = g => [g.geo || false, g.panelIndex, g.groupIndex, ...g.indices].join('/');
    const ids = new Map(legacy.map((g, i) => [key(g), i]));
    const choices = current.map(g => ({
      ...g, id: ids.get(key(g)) ?? 1000 + g.indices[0],
    }));
    const used = new Set(choices.map(g => g.id));
    const remembered = Object.keys(cfg.choices || {});
    legacy.forEach((g, i) => {
      if (!used.has(i) && ((cfg.dataset === d.id && cfg.group === i) ||
        remembered.some(id => id.startsWith(d.id + '.' + i + '.'))))
        choices.push({ ...g, id: i, title: g.title + ' · 旧分组' });
    });
    const selected = cfg.lineSets?.[d.id];
    if (Array.isArray(selected) && selected.length && selected.length <= TZSSeries.max &&
        new Set(selected).size === selected.length && selected.every(i=>Number.isInteger(i) && d.series[i]))
      choices.push({ id: -1, title: '自选 · ' + selected.length + ' 项', indices: selected.slice() });
    return choices;
  }
  function savedGroup(d) {
    const cfg = project().stage;
    return cfg?.dataset === d.id ? groupOptions(d,cfg).find(g => g.id === cfg.group) : null;
  }
  function chooseLines(d) {
    const p = project(), cfg = p.stage || {};
    dialog('全景看台 · 选择曲线',
      `<div class="field">${linePickerHeader()}<div id="ys" class="checks">${fieldList(d.series.map(seriesLabel), activeGroup.indices)}</div></div>
        <p class="hint">总览主图可同时显示 ${TZSSeries.max} 条曲线。需要相同单位的副图只取与第一条同单位的列。</p>`,
      '在总览查看', () => {
        const indices = selectedKeys($('#ys'));
        if (!indices.length || indices.length > TZSSeries.max) throw Error('请选择 1 至 ' + TZSSeries.max + ' 条曲线。');
        const match = groupOptions(d,cfg).find(g=>!g.geo && g.indices.join()===indices.join());
        const next = { ...cfg, dataset:d.id, group:match?.id ?? -1, tab:0 };
        if (!match) {
          next.lineSets = { ...cfg.lineSets, [d.id]:indices };
          next.choices = { ...cfg.choices };
          for (const key of Object.keys(next.choices)) if (key.startsWith(d.id + '.-1.')) delete next.choices[key];
        }
        close();
        stop();
        p.stage = next;
        commit(true);
      }, 'wide');
    $('#ys').onchange = () => updatePicker(d);
    updatePicker(d);
  }
  let readyForCapture = 0;
  const presets = ['总览', '分布', '空间'];
  function stop() {
    clearInterval(timer);
    timer = null;
    pageIndex = null;
  }
  function open() {
    if (!project().datasets.length) return toast('请先通过自动接入提供数据。');
    project().openStage = true;
    view = 'stage';
    commit(true);
  }
  function leave() {
    stop();
    project().openStage = false;
    view = 'dashboard';
    commit(true);
  }
  function spark(values) {
    const start = Math.max(0, values.length - 48),
      rows = values.slice(start),
      ns = rows.filter(Number.isFinite);
    const lo = Math.min(...ns),
      hi = Math.max(...ns);
    const X = (i) => 2 + (92 * i) / Math.max(1, rows.length - 1);
    const Y = (v) => (hi === lo ? 18 : 31 - (26 * (v - lo)) / (hi - lo));
    const path = rows
      .map((v, i) =>
        Number.isFinite(v) ? (i && Number.isFinite(rows[i - 1]) ? 'L' : 'M') + X(i) + ',' + Y(v) : ''
      )
      .join('');
    return `<svg viewBox="0 0 98 36" aria-hidden="true"><path d="${path}" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" fill="none"/>${rows.map((v, i) => (Number.isFinite(v) && (i === rows.length - 1 || (!Number.isFinite(rows[i - 1]) && !Number.isFinite(rows[i + 1]))) ? `<circle cx="${X(i)}" cy="${Y(v)}" r="2.35" fill="currentColor"/>` : '')).join('')}</svg>`;
  }
  function readings(d, keys, colors) {
    const list = keys.slice(0, 4);
    const last = d.x.at(-1);
    const selected = TZSReports.group(activeGroup, d);
    return `<div class="st-values" style="--count:${list.length}">${list
      .map((k, i) => {
        const s = d.series[k],
          v = s.values.at(-1),
          prev = s.values.at(-2);
        const group = selected || d.report?.panels.flatMap(p=>p.groups || []).find(g=>g.indices.includes(k));
        const col = group?.indices.indexOf(k);
        const meta = j => group?.showNotes ? group.cells.at(j)?.[col] : null;
        const detail = meta(-1)?.note;
        const delta = Number.isFinite(v) && Number.isFinite(prev) &&
          meta(-1)?.samples !== 0 && meta(-2)?.samples !== 0 ? v - prev : null;
        const fmt = (n) => (Number.isFinite(n) ? String(+n.toPrecision(6)) : '—');
        const sign = !Number.isFinite(delta) ? '' : delta > 0 ? '↑ ' : delta < 0 ? '↓ ' : '→ ';
        const value = sign + (delta == null ? '' : fmt(Math.abs(delta)) +
          (group?.showNotes && s.unit === '%' ? ' 个百分点' : ''));
        return `<div class="st-value" style="--tone:${colors[i]}" title="${esc([s.name, last, Number.isFinite(v) ? v + s.unit : '缺测', delta == null ? '' : '较上一行 ' + value].join('　'))}">
        <div><label><i></i>${esc(s.name)}</label><strong>${fmt(v)} <small>${esc(s.unit)}</small>${detail ?
          `<small class="st-value-note" title="${esc(detail)}">${esc(detail)}</small>` : ''}</strong></div>
        <div>${spark(s.values)}<small>${!Number.isFinite(delta) ? '末行 ' + esc(String(last).slice(0, 10)) : (Chart.scale(d).date ? '较上次 ' : '较上行 ') + value}</small></div></div>`;
      })
      .join('')}</div>`;
  }
  function card(d, type, keys, paint) {
    return {
      type,
      dataId: d.id,
      indices: keys.slice(0, Visual.limit(type)),
      paint,
      title: Visual.views[type][0],
      motion: true,
      glow: true,
    };
  }
  function slotKeys(type, d, keys) {
    if (activeGroup.geo && Visual.oneUnit(type)) return keys.slice(0, 2);
    if (Visual.oneUnit(type)) return keys.filter(k => d.series[k].unit === d.series[keys[0]].unit);
    return keys.slice(0, Visual.limit(type));
  }
  function makeSlots(config, d, keys) {
    const multi = keys.length > 1;
    const pick = (...types) =>
      types.find((t) => !Visual.check(t, d, slotKeys(t, d, keys))) || types.at(-1);
    const pages = [
      ['aurora', pick('radar', multi ? 'box' : 'gauge'), 'ribbon3d', 'radial', multi ? 'race' : 'histogram'],
      ['heat', pick('bubble', 'box'), 'histogram', pick('calendar', 'radial'), 'ridgeline'],
      ['bars3d', pick('parallel', 'gauge'), 'stars3d', 'ribbon3d', 'comet'],
    ];
    if (activeGroup.geo) {
      pages[0] = ['globe', 'bubble', 'histogram', 'comet', 'box'];
      pages[1] = ['heat', 'globe', 'histogram', 'radial', 'ridgeline'];
    }
    const custom = config.choices?.[d.id + '.' + (config.group || 0) + '.' + pageIndex] || {};
    return pages[pageIndex].map((t, i) => {
      const slot = custom[i],
        paint = config.paint || 'bright';
      if (Visual.is(slot?.type) && slot.indices?.every((k) => keys.includes(k))) {
        return {
          ...card(d, slot.type, slot.indices, paint),
          ...slot,
          colorKeys: slot.indices.map((k) => keys.indexOf(k)),
          custom: true,
        };
      }
      const type = Visual.is(slot) ? slot : t;
      const value = card(d, type, slotKeys(type, d, keys), paint);
      value.custom = Visual.is(slot) || (Visual.oneUnit(type) && value.indices.length < keys.length);
      if (
        activeGroup.geo &&
        keys.length === 3 &&
        (Visual.limit(value.type) === 1 || (!slot && value.type === 'comet'))
      )
        value.indices = [keys[2]];
      value.colorKeys = value.indices.map((k) => keys.indexOf(k));
      return value;
    });
  }
  const border = `<svg aria-hidden="true" class="st-rule" viewBox="0 0 200 24" preserveAspectRatio="none" fill="none" stroke="currentColor"><path d="M0 13H140l6-6h9v6h-5V9m7 4h17l7-7 7 7-7 7-7-7M27 17h112l-5 4H87M65 9h71"/><path d="M175 13h12l-6-3-6 3M191 13h8"/></svg>`;
  function panel(c, i, d) {
    const kind = Visual.views[c.type][0];
    const key =
      c.indices.length === 1
        ? d.series[c.indices[0]].name
        : c.custom
          ? c.indices.map((k) => d.series[k].name).join(' · ')
          : '';
    const caption = key ? `<small title="${esc(key)}">${esc(key)}</small>` : '';
    const list = Object.entries(Visual.views);
    const groups = [...new Set(list.map(([, a]) => a[1]))]
      .map(
        (label) =>
          `<optgroup label="${label}">${opts(
            list.filter(([, a]) => a[1] === label).map(([t, a]) => [t, a[0]]),
            c.type
          )}</optgroup>`
      )
      .join('');
    return `<section class="st-panel" data-slot="${i}"><div class="st-panel-top"><i></i>
      <select class="st-type" data-slot="${i}" aria-label="切换第 ${i + 1} 张图" style="width:${kind.length + 1.65}em">${groups}</select>
      ${caption}
      <div class="st-tools">${c.custom ? ico('reset', 'slot-reset', '恢复此位置的默认图表') : ''}${ico('palette', 'slot-studio', '选择该图显示的指标与样式')}${ico('expand', 'slot-expand', '放大查看')}</div></div>
      <div class="viz-host" aria-label="${kind}"></div></section>`;
  }
  function show(reset) {
    const p = project();
    const cfg = p.stage || {};
    if (!timer) pageIndex = cfg.tab || 0;
    const d = dataFor(cfg.dataset) || dataFor(sessions.get(p.id)) || p.datasets[0];
    if (!d) {
      view = 'dashboard';
      return render(reset);
    }
    sessions.set(p.id, d.id);
    const choices = groupOptions(d, cfg);
    const group = (cfg.dataset === d.id && choices.find(g => g.id === cfg.group)) ||
      choices[Visual.preferred(d, choices)],
      selected = group.id,
      keys = group.indices;
    const paint = cfg.paint || 'bright';
    const colors = Visual.palette({ paint });
    const dates = detail(d);
    const caption = dates || d.xLabel;
    const badge = d.report ? '实测只读' : p.demo ? '示例只读' : '原始只读';
    const config = { ...cfg, dataset: d.id, group: selected };
    activeGroup = group;
    tileCards = makeSlots(config, d, keys);
    const active = pageIndex;
    const title = p.name;
    const top = reset ? 0 : scroller.scrollTop;
    page.innerHTML = `<div class="ink-stage st-wrap" data-paint="${paint}">
    <header class="st-mast drag">
      <div class="st-nav"><button data-act="stage-back" title="返回数据看板">${icon('left', 15)}返回看板</button>
      <button class="st-smart" data-act="smart" title="智能看板 ⌘K">${icon('magic', 16)}智能看板</button>
      <button class="st-edit-page" data-act="page-edit" title="编辑页面 ⌘E">${icon('edit', 16)}${PageRepo.get().draft ? '继续草稿' : '编辑页面'}</button></div>
      <div class="st-title">${border}<h1 title="${esc(title)}">${esc(title)}</h1><b>通<br>政</b>${border}</div>
      <div class="st-nav st-right">
      <button data-act="stage-paint" title="切换配色">${icon('sun', 16)}${Visual.paints[paint][0]}</button>
      <button data-act="stage-cycle" title="每 15 秒切换一屏" class="${timer ? 'selected' : ''}">${timer ? 'Ⅱ 暂停' : '▷ 轮播'}</button>
      <button data-act="fullscreen" title="切换全屏">${icon('expand', 16)}全屏</button></div>
    </header>
    <div class="st-controls">
      <div class="st-sources">
      <select id="st-project" aria-label="项目" title="选择项目">${opts(
        state.projects.map((q) => [q.id, q.name]),
        p.id
      )}</select>
      <select id="st-data" aria-label="数据来源" title="${esc(d.name)}">${opts(
        p.datasets.map((o) => [o.id, o.name]),
        d.id
      )}</select>
      <select id="st-group" aria-label="指标分组" title="${esc(group.title)}">${opts(
        choices.map(g => [g.id, g.title]),
        selected
      )}</select>
      ${d.series.length > 1 ? `<button class="st-lines" data-act="stage-lines" title="在总览中查看最多 20 条曲线">${icon('line',15)}选线</button>` : ''}
      </div>
      <div class="st-meta"><span title="${esc(caption)}">${esc(caption)}</span>${d.x.length} 行 <span>${icon('lock', 12)}${badge}</span></div>
      <div class="st-tabs">${presets.map((label, i) => `<button data-act="stage-tab" data-index="${i}" class="${active === i ? 'selected' : ''}">${label}</button>`).join('')}</div>
    </div>
    ${readings(d, keys, colors)}
    <div class="st-panels">${tileCards.map((c, i) => panel(c, i, d)).join('')}</div>
    <div class="st-foot"><img src="gate.svg" alt="">通政司<span></span>${keys.length>9?'<div class="st-key-list">':''}${keys.map((k, i) => `<label title="${esc(seriesLabel(d.series[k]))}"><i style="background:${colors[i]}"></i>${esc(seriesLabel(d.series[k]))}</label>`).join('')}${keys.length>9?'</div>':''}<span></span>${PageRepo.get().published ? btn('layers', 'page-read', '我的页面') : ''}${btn('wave', 'studio', '图表工坊')}${btn('lock', 'view-source', '原始数据')}${window.Mac ? btn('download', 'stage-export', '导出图片') : ''}</div>
    </div>`;
    const update = (changes) => {
      if (Intake.write) {
        render();
        toast('正在接收数据，请稍后再试');
        return;
      }
      project().stage = { ...config, ...changes };
      commit();
    };
    $('#st-project').onchange = (e) => {
      if (Intake.write) {
        e.target.value = state.active;
        return;
      }
      stop();
      state.active = e.target.value;
      clearViewState();
      if (project().datasets.length) project().openStage = true;
      else view = 'dashboard';
      commit(true);
    };
    $('#st-data').onchange = (e) => {
      const next = dataFor(e.target.value);
      update({ dataset: next.id, group: groupOptions(next, cfg)[Visual.preferred(next)].id });
    };
    $('#st-group').onchange = (e) => update({ group: +e.target.value });
    $$('.st-type').forEach((select) => {
      const index = +select.dataset.slot;
      for (const option of select.options) {
        const type = option.value;
        const incompatible = Visual.minimum(type) > slotKeys(type, d, keys).length;
        if (incompatible) {
          option.disabled = true;
          option.textContent += ' (需' + Visual.minimum(type) + '列)';
        }
      }
      select.onchange = () => {
        const key = d.id + '.' + selected + '.' + pageIndex;
        const proposed = activeGroup.geo && Visual.limit(select.value) === 1 && keys.length === 3
          ? [keys[2]] : slotKeys(select.value, d, keys);
        const issue = Visual.check(select.value, d, proposed);
        if (issue) {
          select.value = tileCards[index].type;
          return toast(issue, true);
        }
        const options = { ...config.choices };
        options[key] = { ...options[key], [index]: select.value };
        update({ choices: options });
      };
    });
    $$('.st-panel .viz-host').forEach((el, i) => Visual.mount(el, tileCards[i], d));
    readyForCapture = performance.now() + 900;
    scroller.scrollTop = top;
  }
  async function exportPNG() {
    if (!window.Mac || document.body.classList.contains('taking')) return;
    document.body.classList.add('taking');
    try {
      TZSECharts.prepareImage(page);
      const remaining = readyForCapture - performance.now();
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (view !== 'stage' || modal.open) return;
      const name = Array.from(project().name).slice(0, 44).join('') + ' - ' + presets[pageIndex] + '.png';
      const ok = await Mac.call('stageImage', { name });
      if (ok) toast('看台图片已导出');
    } finally {
      document.body.classList.remove('taking');
    }
  }
  function act(key, el) {
    const p = project(),
      cfg = p.stage || {};
    switch (key) {
      case 'stage-export':
        return exportPNG();
      case 'stage-lines':
        return chooseLines(dataFor(tileCards[0].dataId));
      case 'studio':
        return studio(null, dataFor(tileCards[0].dataId), {
          type:activeGroup.geo?'globe':'aurora', indices:activeGroup.indices,
        });
      case 'stage':
        return open();
      case 'stage-back':
        return leave();
      case 'stage-tab':
        stop();
        p.stage = { ...cfg, tab: +el.dataset.index };
        return commit();
      case 'stage-paint':
        p.stage = { ...cfg, paint: cfg.paint === 'neon' ? 'bright' : 'neon' };
        return commit();
      case 'stage-cycle':
        if (timer) {
          const tab = pageIndex;
          stop();
          p.stage = { ...cfg, tab };
          return commit();
        }
        timer = setInterval(() => {
          if (view !== 'stage') return stop();
          if (
            !document.hidden &&
            !modal.open &&
            !Intake.write &&
            !document.body.classList.contains('taking')
          ) {
            pageIndex = (pageIndex + 1) % presets.length;
            show(false);
          }
        }, 15000);
        return show(false);
      case 'fullscreen':
        if (window.Mac) return Mac.call('fullscreen');
        return document.fullscreenElement
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen();
      case 'slot-reset':
      case 'slot-expand':
      case 'slot-studio': {
        const c = tileCards[+el.closest('section').dataset.slot],
          d = dataFor(c.dataId);
        if (key !== 'slot-expand') {
          const group = +$('#st-group').value,
            slot = +el.closest('section').dataset.slot;
          const token = d.id + '.' + group + '.' + pageIndex;
          const apply = (choice) => {
            const options = { ...cfg.choices };
            options[token] = { ...options[token] };
            if (choice) options[token][slot] = choice;
            else delete options[token][slot];
            p.stage = { ...cfg, dataset: d.id, group, choices: options };
            commit();
          };
          if (key === 'slot-reset') return apply();
          return studio(null, d, c, { group: activeGroup, apply });
        }
        dialog(
          esc(d.name) + '　·　' + c.title,
          `<div class="ink-stage st-big"><div class="viz-host"></div><div class="legends${c.indices.length>9?' many-lines':''}">${Visual.legend(c, d, new Set(), false)}</div><div class="caption">${Visual.views[c.type][2]}</div></div>`,
          '',
          null,
          'st-large'
        );
        const hidden = new Set();
        const legend = $('.legends', modal);
        if (c.indices.length > 9) {
          for (const b of $$('[data-index]', legend)) {
            b.removeAttribute('tabindex');
            if (Visual.minimum(c.type) === 1) b.title += '　·　Shift 点击单看或恢复全部';
          }
          legend.onclick = e => {
            const target = e.target.closest('[data-index]');
            if (!target) return;
            TZSSeries.toggle(c.indices, hidden, +target.dataset.index, e.shiftKey && Visual.minimum(c.type) === 1);
            for (const b of $$('[data-index]', legend)) {
              const off = hidden.has(+b.dataset.index);
              b.classList.toggle('off', off);
              b.setAttribute('aria-pressed', String(!off));
            }
            Visual.mount($('.viz-host', modal), c, d, hidden);
          };
        }
        return Visual.mount($('.viz-host', modal), c, d, hidden);
      }
    }
  }
  // Hand off only the visible column references and chart choices.
  function composition() {
    if (!document.querySelector('.st-wrap') || !tileCards?.length) return null;
    return {
      dataId: tileCards[0].dataId,
      indices: activeGroup.indices.slice(),
      title: activeGroup.title,
      tab: presets[pageIndex],
      cards: tileCards.map((c) => ({
        type: c.type,
        indices: c.indices.slice(),
        motion: c.motion,
        glow: c.glow,
        labels: c.labels,
      })),
    };
  }
  return { show, stop, act, composition, savedGroup, spark };
})();
