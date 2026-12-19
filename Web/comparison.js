'use strict';
// Annotated trend groups can appear automatically. Ordinary dated tables are
// opt-in from the editor. Only observed rows can enter either baseline.
((root) => {
  const preferences = new Map();
  const limit = 100000;
  const finite = Number.isFinite;
  const validN = n => Number.isInteger(n) && n > 0 && n <= limit;
  const pad = n => String(n).padStart(2, '0');
  const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const previous = day => new Date(Date.parse(day + 'T00:00:00Z') - 86400000).toISOString().slice(0,10);

  function groups(datasets) {
    const choices = [];
    for (const d of datasets) {
      for (const [i, panel] of (d.report?.panels || []).entries()) {
        if (panel.kind !== 'trend') continue;
        for (const [j, group] of panel.groups.entries()) {
          if (group.comparison) choices.push({
            id: d.id + '/' + i + '/' + j, d, group, panelIndex: i, groupIndex: j, ...group.comparison,
          });
        }
      }
    }
    return choices.sort((a,b) => a.order - b.order);
  }
  const dailyTables = new WeakMap();
  function tableChoices(d) {
    if (d.report || !d.x?.length) return [];
    if (dailyTables.has(d)) return dailyTables.get(d);
    const daily = d.x.every((v,i) => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) &&
      (!i || d.x[i-1] <= v) && finite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v);
    const parts = daily ? TZSSeries.chunks(d.series.map((_,i) => i)) : [];
    const choices = parts.map((indices,i) => {
      const label = d.name + (parts.length > 1 ? ` · ${i+1}/${parts.length}` : '');
      return { id: d.id + '/-1/' + i, d, panelIndex:-1, groupIndex:i, digits:null, label, note:'',
        group:{ title:label, indices, cells:[], showNotes:true } };
    });
    if (Object.isFrozen(d)) dailyTables.set(d,choices);
    return choices;
  }
  const available = datasets => [...groups(datasets), ...datasets.flatMap(tableChoices)];

  function measure({ d, group }, day, mode, n) {
    if (!validN(n) || !['mean','day'].includes(mode)) throw Error('对比方式或次数无效。');
    const prior = previous(day);
    // The last entry is the day's reading. Exclude the entire selected day
    // (including earlier submissions that day) from either baseline.
    const current = d.x.lastIndexOf(day);
    let start = d.x.length - 1;
    while (start >= 0 && d.x[start] >= day) start--;
    return group.indices.map((index, col) => {
      const series = d.series[index];
      const meta = i => group.cells[i]?.[col];
      const read = i => {
        const value = series.values[i];
        return finite(value) && meta(i)?.samples !== 0 ? value : null;
      };
      const value = read(current);
      let base = null, count = 0, first, last;
      if (mode === 'day') {
        if (start >= 0 && d.x[start] === prior) {
          base = read(start);
          if (base !== null) { count = 1; first = last = prior; }
        }
      } else {
        for (let i = start; i >= 0 && count < n; i--) {
          const x = read(i);
          if (x === null) continue;
          if (!count) last = d.x[i];
          first = d.x[i];
          count++;
          const diff = x - base;
          base = count === 1 ? x : finite(diff) ? base + diff / count : base * ((count - 1) / count) + x / count;
        }
      }
      const delta = value === null || base === null ? null : value - base;
      return {
        name: series.name, unit: series.unit, samples: meta(current)?.samples, note: meta(current)?.note,
        value, base, count, first, last, priorNote: mode === 'day' && count ? meta(start)?.note : '',
        delta: finite(delta) ? delta : null,
      };
    });
  }

  // Round for presentation only. Keep extra precision when averaging creates
  // a fractional step and distinguish a small change from a genuinely flat result.
  function fixed(v, digits) {
    if (digits === null) return String(Number(Math.abs(v).toPrecision(8)));
    const factor = 10 ** digits;
    const rounded = Math.round((Math.abs(v) + Number.EPSILON * Math.abs(v)) * factor) / factor;
    return finite(rounded) ? rounded.toFixed(digits) : Math.abs(v).toFixed(digits);
  }
  const signed = (v, digits) => (v < 0 ? '−' : '') + fixed(v, digits);
  function tile(row, digits, mode, n, showNotes, config) {
    const { name, unit, value, base, delta, count, samples } = row;
    const percent = showNotes && unit === '%';
    const mean = mode === 'mean';
    let precision = digits !== null && mean && count > 1 && Math.abs(Math.abs(base) - Number(fixed(base, digits))) > 1e-10
      ? Math.max(3, digits + 1) : digits;
    if (delta !== null && Math.abs(delta) > 1e-12) {
      while (precision < 8 && Number(fixed(delta, precision)) === 0) precision++;
    }
    const ref = mean ? `均值 (${count}/${n} 次)` : '前一日';
    const earlier = base === null ? (mean ? '无历史实测' : '前一日缺测') :
      ref + '　' + signed(base, precision) + (percent ? '%' : '');
    const tip = [name, config.details && row.note, earlier, config.details && row.priorNote];
    if (mean && count) tip.push(`${row.first} 至 ${row.last}，实测 ${count} 次`);
    const current = value === null ? '<strong class="dc-blank">缺测</strong>' :
      `<strong>${signed(value,digits)}</strong><small>${esc(unit)}</small>`;
    let change = '';
    if (delta !== null) {
      const magnitude = fixed(delta, precision);
      const same = Number(magnitude) === 0;
      const dir = same ? 'even' : delta > 0 ? 'up' : 'down';
      change = `<b data-direction="${dir}">${same ? '持平' : (delta > 0 ? '+' : '−') + magnitude +
        (percent ? ' 个百分点' : '')}</b>`;
    }
    return `<li title="${esc(tip.filter(Boolean).join('\n'))}">
      <div class="dc-label"><span>${esc(name)}</span>${!config.samples || samples == null || value === null ? '' : `<small>n=${samples}</small>`}</div>
      <div class="dc-number">${current}${change}</div>
      <div class="dc-before">${esc(earlier)}</div>
      ${config.details && showNotes && row.note ? `<div class="dc-detail">${esc(row.note)}</div>` : ''}
    </li>`;
  }

  // Select AFTER measuring the producer's full group. Cell metadata is indexed
  // by its original group position, not by the order of the visible series.
  function readings(choice, day, mode, n) {
    const rows = measure(choice, day, mode, n);
    return choice.selected ? choice.selected.map(i => rows[choice.group.indices.indexOf(i)]) : rows;
  }
  function sample(choice, config) {
    const today = localDay();
    let i = choice.d.x.length - 1;
    while (i >= 0 && choice.d.x[i] > today) i--;
    const day = choice.d.x[i] || today;
    const rows = readings(choice, day, config.baseline, config.window);
    const count = Math.min(config.columns || 5, rows.length);
    return `<div class="oa-preview-label"><b>${esc(choice.label)}</b><span>${day}</span></div>
      <div class="dc-panel" data-format="${config.format}"><div class="dc-body">
      <ul data-count="${rows.length}" data-columns="${config.columns || 'auto'}" style="--dc-count:${count}">
       ${rows.map(row => tile(row,choice.digits,config.baseline,config.window,choice.group.showNotes,config)).join('')}
      </ul>${config.details && choice.note ? `<div class="dc-note">${esc(choice.note)}</div>` : ''}</div></div>`;
  }
  const arrangeButton = label => `<button type="button" class="dc-organize" data-organize
    title="选择指标组、调整顺序和样式">${icon('arrange', 15)}${label}</button>`;
  // Preferences are transient per page and per instance. A new saved default
  // takes effect immediately without resetting controls on a data refresh.
  function panel(id, choices, config = {}, action = '编排') {
    const style = TZSArrangement.options(config);
    const signature = JSON.stringify([style.refs, style.baseline, style.window]);
    const cached = preferences.get(id);
    const prefs = cached && cached.signature === signature ? cached :
      { mode: style.baseline, n: style.window, date: 'auto', folded: false, signature };
    if (preferences.size > 300) preferences.delete(preferences.keys().next().value);
    preferences.set(id, prefs);
    const el = document.createElement('section');
    el.className = 'dc-panel';
    el.dataset.format = style.format;
    const title = config.title || '变化对比';
    const glyph = !config.icon || config.icon === 'auto' ? '<i></i>' :
      config.icon === 'none' ? '' : icon(config.icon, 18);
    const heading = `<h3 title="${esc(title)}">${glyph}<span>${esc(title)}</span></h3>`;
    const organize = action && !config.lock ? arrangeButton(action) : '';
    el.setAttribute('aria-label', title);
    if (!choices.length) {
      el.innerHTML = `<div class="dc-head">${heading}${organize}</div>
        <div class="dc-unavailable">${config.refs ? '所选对比组暂未提供，已保留本页选择。' : '本页没有可自动匹配的对比组。'}${organize ? '可在编排中重新选择。' : ''}</div>`;
      return el;
    }
    const find = query => el.querySelector(query);
    const labels = new Map();
    for (const g of choices) labels.set(g.label, (labels.get(g.label) || 0) + 1);
    const labelFor = g => labels.get(g.label) === 1 ? g.label : g.label + ' · ' + g.d.name;
    let choice = choices.find(g => g.id === prefs.group) || choices[0];
    el.innerHTML = `<div class="dc-head">
      ${heading}
      ${choices.length <= (choices.some(c => c.group.showNotes) ? 4 : 3) ? `<div class="dc-tabs" role="group" aria-label="对比指标组">${choices.map(g =>
        `<button type="button" data-choice="${esc(g.id)}" title="${esc(g.d.name + ' · ' + g.group.title)}">${esc(labelFor(g))}</button>`
      ).join('')}</div>` : ''}
      <select class="dc-group" aria-label="对比指标组">${opts(choices.map(g => [g.id, labelFor(g)]), choice.id)}</select>
      ${organize}
      <div class="dc-date">${icon('calendar', 15)}<select aria-label="对比日期"></select></div>
      <div class="dc-pick" role="group" aria-label="比较基准">
        <button type="button" data-dc="day"></button>
        <div class="dc-window">
          <button type="button" data-dc="mean"><span>较前</span><span>次均值</span></button>
          <input type="number" aria-label="历史实测次数" title="输入 1 至 ${limit} 之间的整数" min="1" max="${limit}" step="1" required value="${prefs.n}">
        </div>
      </div>
      <div class="dc-actions">
        <button type="button" class="dc-raw">${icon('lock', 14)}</button>
        <button type="button" class="dc-fold">${icon('right', 16)}</button>
      </div>
    </div>
    <div class="dc-body" aria-live="polite"><ul></ul><div class="dc-note"></div></div>`;
    const daySelect = find('.dc-date select'), input = find('input');
    const fold = find('.dc-fold'), dayButton = find('[data-dc=day]'), meanButton = find('[data-dc=mean]');
    let today, latest;
    function dates() {
      today = localDay();
      const dates = [...new Set(choice.d.x.filter(v => v <= today))].reverse();
      latest = dates[0] || today;
      const options = [['auto', latest === today ? '今日 · ' + today : '最近 · ' + latest]];
      if (latest !== today) options.push(['today', '今日 · ' + today]);
      for (const day of dates) if (day !== latest) options.push([day, day]);
      daySelect.innerHTML = opts(options, options.some(o => o[0] === prefs.date) ? prefs.date : 'auto');
    }
    function update() {
      const mode = prefs.mode, n = prefs.n, mean = mode === 'mean';
      const day = daySelect.value === 'auto' ? latest : daySelect.value === 'today' ? today : daySelect.value;
      const raw = find('.dc-raw'), position = choice.d.x.lastIndexOf(day);
      raw.disabled = position < 0;
      raw.title = choice.d.name + ' · ' + day + (raw.disabled ? ' 暂无记录' : ' · 查看原始行');
      raw.setAttribute('aria-label',raw.title);
      raw.onclick = () => preview(choice.d,position,choice.selected || choice.group.indices,true);
      dayButton.textContent = day === today ? '较昨日' : '较前一日';
      dayButton.setAttribute('aria-pressed', String(!mean));
      meanButton.setAttribute('aria-label', `较前 ${n} 次均值`);
      meanButton.setAttribute('aria-pressed', String(mean));
      for (const button of el.querySelectorAll('[data-choice]')) {
        button.setAttribute('aria-pressed', String(button.dataset.choice === choice.id));
      }
      fold.setAttribute('aria-expanded', String(!prefs.folded));
      fold.setAttribute('aria-label', fold.title = (prefs.folded ? '展开' : '收起') + '变化对比');
      find('.dc-body').hidden = prefs.folded;
      const rows = readings(choice, day, mode, n);
      const list = find('ul');
      list.dataset.count = rows.length;
      list.dataset.columns = style.columns || 'auto';
      list.style.setProperty('--dc-count', Math.min(rows.length, style.columns || 6));
      list.innerHTML = rows.map(row => tile(row, choice.digits, mode, n, choice.group.showNotes, style)).join('');
      const notes = [];
      if (style.refs?.length > choices.length) notes.push(`${style.refs.length - choices.length} 组暂不可用，已保留选择。`);
      if (daySelect.value === 'auto' && latest !== today) notes.push('今日暂无记录，已显示最近一次。');
      if (!rows.some(r => r.value !== null)) notes.push(day === today ? '今日暂无实测。' : '所选日期暂无实测。');
      if (mean) {
        notes.push(`不含所选日，逐项取此前 ${n} 次实测。${rows.some(r => r.count < n) ? '不足时按已有次数计算。' : ''}`);
      } else {
        const prior = previous(day);
        notes.push(`基准日 ${prior}${choice.d.x.includes(prior) ? '。' : ' 无记录，不跨日补值。'}`);
      }
      if (style.details && choice.note) notes.push(choice.note);
      find('.dc-note').textContent = notes.join('　');
      el.dispatchEvent(new Event('comparison-resize'));
    }
    function choose(key) {
      choice = choices.find(g => g.id === key);
      find('.dc-group').value = choice.id;
      prefs.group = choice.id;
      dates();
      update();
    }
    find('.dc-group').onchange = e => choose(e.target.value);
    for (const button of el.querySelectorAll('[data-choice]')) button.onclick = () => choose(button.dataset.choice);
    daySelect.onchange = () => { prefs.date = daySelect.value; update(); };
    dayButton.onclick = () => { prefs.mode = 'day'; update(); };
    meanButton.onclick = () => { prefs.mode = 'mean'; update(); };
    input.onfocus = () => { prefs.mode = 'mean'; update(); };
    input.oninput = () => {
      if (validN(input.valueAsNumber)) {
        prefs.mode = 'mean';
        prefs.n = input.valueAsNumber;
        update();
      } else {
        find('.dc-note').textContent = input.title + '，当前按 ' + prefs.n + ' 次显示。';
      }
    };
    input.onblur = () => { input.value = String(prefs.n); update(); };
    input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
    fold.onclick = () => { prefs.folded = !prefs.folded; update(); };
    el.addEventListener('comparison-clock', () => {
      if (today !== localDay()) { dates(); update(); }
    });
    dates();
    update();
    watchDate();
    return el;
  }

  // One timer for an opted-in page left open across local midnight or sleep.
  let midnight;
  // Called only at workspace bootstrap, never for a live data replacement.
  function reset() {
    preferences.clear();
    clearTimeout(midnight);
    midnight = null;
    window.removeEventListener('focus', refreshDay);
  }
  function watchDate() {
    if (midnight) return;
    const next = new Date();
    next.setHours(24, 0, 0, 50);
    midnight = setTimeout(refreshDay, Math.max(100, next - Date.now()));
    window.addEventListener('focus', refreshDay, { once: true });
  }
  function refreshDay() {
    clearTimeout(midnight);
    midnight = null;
    window.removeEventListener('focus', refreshDay);
    const active = document.querySelectorAll('.dc-panel');
    if (active.length) {
      for (const el of active) el.dispatchEvent(new Event('comparison-clock'));
      watchDate();
    }
  }

  function board(el, p) {
    const options = PageRepo.get(p.id).boardComparison;
    const groupsHere = TZSArrangement.resolve(options?.refs ? available(p.datasets) : groups(p.datasets), p.cards, options?.refs);
    if (options?.mute) {
      document.querySelector('.hero .meta')?.insertAdjacentHTML('beforeend', arrangeButton('显示变化对比'));
    } else if (groupsHere.length || options?.refs) el.prepend(panel('board:' + p.id, groupsHere, options));
  }

  const layouts = new WeakMap();
  function reader(surface, p, pg, action) {
    layouts.get(surface)?.();
    if (pg.managed) return fitBands(surface, pg);
    const items = pg.items;
    const visible = items.filter(q => !q.mute);
    const sources = TZSArrangement.visible(visible);
    const choices = groups(p.datasets.filter(d => sources.has(d.id)));
    if (!choices.length) return;
    const banner = visible.find(q => q.kind === 'banner' && q.y === 0 && q.w === 12);
    const offset = banner?.h || 0;
    const el = panel(p.id + ':' + pg.id, choices, {}, action);
    el.style.setProperty('--dc-offset', offset);
    const blocks = Array.from(surface.querySelectorAll('.pg-block')).filter(
      block => block.dataset.uid !== banner?.id
    );
    for (const block of blocks) block.classList.add('dc-after');
    surface.append(el);
    const fit = () => {
      const height = el.offsetHeight;
      if (height) surface.style.setProperty('--dc-extra', `calc(${height}px + var(--pg-gap))`);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    el.addEventListener('comparison-resize', fit);
    fit();
    layouts.set(surface, () => {
      observer.disconnect();
      el.remove();
      for (const block of blocks) block.classList.remove('dc-after');
      surface.style.removeProperty('--dc-extra');
      layouts.delete(surface);
    });
  }

  // Only full-width bands can grow without obscuring a neighbouring layer.
  // Track their measured height as a display offset, never a layout mutation.
  function fitBands(surface, pg) {
    const bands = pg.items.filter(q => q.kind === 'comparison' && !q.mute && q.w === 12 && q.fit);
    if (!bands.length) return;
    const blocks = new Map(Array.from(surface.querySelectorAll('.pg-block'), el => [el.dataset.uid, el]));
    const fit = () => {
      const css = getComputedStyle(surface);
      const step = parseFloat(css.getPropertyValue('--pg-step'));
      const gap = parseFloat(css.getPropertyValue('--pg-gap'));
      const offsets = bands.map(q => {
        const block = blocks.get(q.id), body = block.querySelector('.pg-body');
        const height = body.querySelector('.dc-panel').offsetHeight + body.offsetHeight - body.clientHeight;
        block.style.height = height + 'px';
        return { y: q.y, delta: height + gap - q.h * step };
      });
      for (const q of pg.items) if (blocks.has(q.id)) {
        blocks.get(q.id).style.marginTop = offsets.reduce((sum,b) => b.y < q.y ? sum + b.delta : sum, 0) + 'px';
      }
      surface.style.setProperty('--dc-delta', offsets.reduce((sum,b) => sum + b.delta, 0) + 'px');
    };
    const observer = new ResizeObserver(fit);
    const elements = bands.map(q => blocks.get(q.id).querySelector('.dc-panel'));
    for (const el of elements) {
      observer.observe(el);
      el.addEventListener('comparison-resize', fit);
    }
    observer.observe(surface);
    fit();
    layouts.set(surface, () => {
      observer.disconnect();
      for (const el of elements) el.removeEventListener('comparison-resize', fit);
      for (const node of blocks.values()) node.style.removeProperty('margin-top');
      surface.style.removeProperty('--dc-delta');
      layouts.delete(surface);
    });
  }

  root.TZSComparison = Object.freeze({ reset, groups, available, measure, readings, sample, previous, localDay, validN, panel, board, reader });
})(globalThis);
