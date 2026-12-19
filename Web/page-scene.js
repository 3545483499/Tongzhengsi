'use strict';
// The same surface is used for editing and for presentation. The editable
// overlay captures pointer input in edit mode. Text is escaped in both modes.
const PageScene = (() => {
  const M = PageModel;
  const current = new WeakMap(),
    legacy = new Map();
  const navigators = new WeakMap();
  const suspended = new WeakMap();
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) if (target.isConnected) legacy.get(target)?.();
  });
  let tick;
  function clean() {
    for (const el of legacy.keys())
      if (!el.isConnected) {
        observer.unobserve(el);
        legacy.delete(el);
      }
    if (tick && !document.querySelector('.pg-time')) {
      clearInterval(tick);
      tick = null;
    }
  }
  new MutationObserver(clean).observe(document.body, { childList: true, subtree: true });
  // Basic SVG plots and tables have no animation loops. Temporarily detach
  // their observers with the surface so going back restores zoom and scroll.
  // A cached root can be collected without retaining it in the live map.
  function suspend(root) {
    const held = [];
    for (const [target, resize] of legacy) {
      if (!root.contains(target)) continue;
      observer.unobserve(target);
      legacy.delete(target);
      held.push([target, resize]);
    }
    for (const tip of $$('.tooltip', root)) tip.hidden = true;
    for (const cross of $$('.crosshair', root)) cross.replaceChildren();
    suspended.set(root, held);
  }
  function resume(root) {
    for (const [target, resize] of suspended.get(root) || []) {
      if (!target.isConnected) continue;
      legacy.set(target, resize);
      observer.observe(target);
    }
    suspended.delete(root);
  }
  function clock() {
    const now = new Date(),
      part = (n) => String(n).padStart(2, '0');
    const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(part).join(':');
    const date =
      now.getFullYear() +
      ' 年 ' +
      (now.getMonth() + 1) +
      ' 月 ' +
      now.getDate() +
      ' 日　周' +
      '日一二三四五六'[now.getDay()];
    for (const node of $$('.pg-time')) {
      node.textContent = time;
      node.nextElementSibling.textContent = date;
    }
  }
  function theme(el, p) {
    el.dataset.skin = p.skin;
    el.dataset.texture = p.texture;
    el.dataset.dark = String(M.skins[p.skin].dark);
    el.dataset.font = p.font;
    for (const [k, v] of Object.entries(M.look(p))) el.style.setProperty('--' + k, v);
    for (const k of ['radius', 'step', 'gap']) el.style.setProperty('--pg-' + k, p[k] + 'px');
  }
  const title = (q) => esc(M.titleFor(q));
  const act = (type, label, glyph, attr = '') =>
    `<button type="button" data-pg="${type}" title="${label}" aria-label="${label}" ${attr}>${icon(glyph, 16)}</button>`;
  const mark = (q) =>
    q.icon === 'none' ? '' : q.icon === 'auto' ? '<i class="pg-jewel"></i>' : icon(q.icon, 19);
  const num = (v) => (Number.isFinite(v) ? String(+v.toPrecision(7)) : '—');
  function describe(q, d) {
    if (q.kind === 'xy') return TZSXY.describe(q.axes);
    if (q.kind === 'report') return d.report.panels[q.panel]?.title || d.name;
    const cols = q.indices.map((k) => seriesLabel(d.series[k])).join('、');
    return d.name + '　·　' + cols;
  }
  function heading(q, d, editing, large) {
    const help = describe(q, d) + (q.range ? ' · 末 ' + q.range + ' 行' : '');
    return `<div class="pg-block-head"><h3 title="${title(q)}">${mark(q)}<span>${title(q)}</span></h3>
    <div class="pg-data-buttons">${q.range ? `<small>末 ${q.range} 行</small>` : ''}
    ${q.kind === 'xy' && !editing && !large && !q.lock && !$('.pe-mode-preview') ?
       '<button class="xy-change" data-op="xy-edit" title="调整二维图的坐标轴和样式">选轴</button>' : ''}
    ${editing ? icon('lock', 13) : act('raw', esc(help) + ' · 原始数据', 'lock') + (large ? '' : act('enlarge', '放大查看', 'expand'))}
    </div></div>`;
  }
  function metric(q, d, editing) {
    const s = d.series[q.indices[0]],
      v = s.values.at(-1),
      before = s.values.at(-2);
    const diff = Number.isFinite(v) && Number.isFinite(before) ? v - before : null;
    const change = Number.isFinite(diff)
      ? diff === 0
        ? '持平'
        : (diff > 0 ? '↑ ' : '↓ ') + num(Math.abs(diff))
      : '';
    const axis = String(d.x.at(-1));
    return `<div class="pg-metric-title"><label title="${title(q)}">${mark(q)}<span>${title(q)}</span></label>${editing ? icon('lock', 13) : act('raw', esc(describe(q, d)) + ' · 原始数据', 'lock')}</div>
    <div class="pg-stat"><strong title="${esc(axis + ' · ' + seriesLabel(s) + '　' + (v ?? '缺测'))}">${num(v)}<small>${esc(s.unit)}</small></strong>${s.values.length > 1 ? Stage.spark(s.values) : ''}</div>
    <div class="pg-meta"><span title="${esc(s.name + ' · ' + axis)}">${esc(q.title && q.title !== s.name ? s.name + ' · ' + axis : axis)}</span><span>${change ? esc('较上行 ' + change) : v == null ? '缺测' : ''}</span></div>`;
  }
  function keysFor(q) {
    const palette = Visual.is(q.type) ? Visual.palette(q) : q.indices.map((k, i) => Chart.col(q, i));
    return q.indices.map((key, i) => ({ key, color: palette[i] }));
  }
  function table(host, q, d, editing) {
    const n = d.x.length,
      first = q.range ? Math.max(0, n - q.range) : 0;
    const segment = 60,
      maxIndex = Math.floor((n - first - 1) / segment);
    let index = maxIndex;
    // Pages are numbered from the beginning, with the most recent rows at the bottom.
    function draw() {
      const end = n - (maxIndex - index) * segment,
        last = Math.max(first, end - segment);
      const td = (v, tag = 'td') => `<${tag} title="${esc(v ?? '缺测')}">${esc(v ?? '—')}</${tag}>`;
      let html = `<div class="pg-table-scroll"><table><thead><tr>${td(d.xLabel, 'th')}${q.indices.map((k) => td(seriesLabel(d.series[k]), 'th')).join('')}</tr></thead><tbody>`;
      for (let i = last; i < end; i++)
        html += '<tr>' + td(d.x[i]) + q.indices.map((k) => td(d.series[k].values[i])).join('') + '</tr>';
      html += '</tbody></table></div>';
      host.innerHTML =
        html +
        `<div class="pg-table-meta">${icon('lock', 12)}<span></span>
        ${n - first > segment && !editing ? act('prev-table', '上一页', 'left', index ? '' : 'disabled') + act('next-table', '下一页', 'right', end === n ? 'disabled' : '') : ''}</div>`;
      const wrap = $('.pg-table-scroll', host),
        label = $('.pg-table-meta span', host);
      const rows = $$('tbody tr', wrap),
        head = $('th', wrap);
      let follow = end === n,
        autoTop = null,
        previousHeight = 0,
        scrollUpdate = 0;
      function showVisible() {
        if (!wrap.isConnected) return;
        const height = rows[0]?.parentElement.offsetHeight / rows.length || 1;
        const lo = Math.max(0, Math.round(wrap.scrollTop / height));
        const hi = Math.min(
          rows.length - 1,
          Math.round((wrap.scrollTop + wrap.clientHeight - head.offsetHeight) / height) - 1
        );
        const text = hi < lo ? '共 ' + n + ' 行' : `可见 ${last + 1 + lo}–${last + 1 + hi} / 共 ${n} 行`;
        if (label.textContent !== text) label.textContent = text;
      }
      function resizeTable() {
        const space = wrap.clientHeight - head.offsetHeight;
        if (previousHeight !== space && space > 0) {
          previousHeight = space;
          const slots = Math.max(1, Math.floor(space / Math.max(21, head.offsetHeight - 1)));
          const exact = space / slots;
          wrap.style.setProperty('--row-h', Math.min(42, exact) + 'px');
        }
        if (follow) {
          wrap.scrollTop = wrap.scrollHeight;
          autoTop = wrap.scrollTop;
        }
        showVisible();
      }
      wrap.addEventListener(
        'scroll',
        () => {
          // During initial layout WebKit can report the earlier scroll event
          // after the row height has changed. Only a manual move ends follow.
          if (wrap.scrollTop !== autoTop) {
            follow = end === n && wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 2;
            autoTop = null;
          }
          if (!scrollUpdate)
            scrollUpdate = requestAnimationFrame(() => {
              scrollUpdate = 0;
              showVisible();
            });
        },
        { passive: true }
      );
      legacy.set(wrap, resizeTable);
      observer.observe(wrap);
      resizeTable();
    }
    navigators.set(host, (dir) => {
      index = PageGrid.bound(index + dir, 0, maxIndex);
      draw();
    });
    draw();
  }
  // Fit whole rows between the heading and footer. Partial numbers along the
  // bottom edge of a screenshot can otherwise look like a complete reading.
  function fitSummary(wrap) {
    if (!wrap) return;
    const count = $$('tr', wrap).length;
    let before = -1;
    function resize() {
      const space = wrap.clientHeight;
      if (space <= 0 || space === before) return;
      before = space;
      const minRow = wrap.classList.contains('si-summary') ? 20 : 23;
      const slots = Math.min(count, Math.max(1, Math.floor(space / minRow)));
      // Integer heights keep fractional rounding from clipping the last row in WebKit.
      wrap.style.setProperty('--si-row', Math.min(46, Math.floor(space / slots)) + 'px');
    }
    legacy.set(wrap, resize);
    observer.observe(wrap);
    resize();
  }
  function chart(el, q, d, editing, large) {
    const advanced = Visual.is(q.type),
      hidden = new Set();
    const show = q.legend || large;
    if (show) {
      const legend = document.createElement('div');
      legend.className = 'pg-legend' + (q.indices.length > 9 ? ' many-lines' : '');
      legend.innerHTML = keysFor(q)
        .map(
          ({ key, color }) =>
            `<button data-series="${key}" aria-pressed="true" style="--key-color:${color}" title="${esc(seriesLabel(d.series[key]))}${Visual.minimum(q.type)===1 ? '　·　Shift 点击单看或恢复全部' : ''}"><i></i><span>${esc(seriesLabel(d.series[key]))}</span></button>`
        )
        .join('');
      el.append(legend);
    }
    const host = document.createElement('div');
    host.className = 'viz-host pg-graph' + (advanced ? '' : ' pg-basic');
    host.setAttribute('aria-label', M.titleFor(q) + ' · ' + describe(q, d));
    el.append(host);
    if (!show && q.indices.length === 1 && q.type !== 'histogram') {
      const caption = document.createElement('small');
      caption.className = 'pg-chart-note';
      caption.textContent = seriesLabel(d.series[q.indices[0]]);
      el.append(caption);
      caption.hidden = q.title === d.series[q.indices[0]].name;
    }
    const config = { ...q, motion: !editing && q.motion };
    let zoomed = null,
      previousSize = '';
    const render = (resize = false) => {
      if (!host.isConnected) return;
      if (!advanced) {
        const size = host.clientWidth + 'x' + host.clientHeight;
        if (resize && previousSize === size) return;
        previousSize = size;
      }
      if (advanced) Visual.mount(host, config, d, hidden);
      else Chart.plot(host, config, d, hidden, zoomed);
    };
    if (!advanced) {
      legacy.set(host, () => render(true));
      observer.observe(host);
      host.addEventListener('zoom-chart', (ev) => {
        ev.stopPropagation();
        zoomed = ev.detail;
        render();
      });
    }
    if (!editing && show)
      $('.pg-legend', el).onclick = (e) => {
        const b = e.target.closest('[data-series]');
        if (!b) return;
        const k = +b.dataset.series;
        TZSSeries.toggle(q.indices, hidden, k, e.shiftKey && Visual.minimum(q.type) === 1);
        for (const item of $$('[data-series]', el)) {
          const off = hidden.has(+item.dataset.series);
          item.classList.toggle('pg-off', off);
          item.setAttribute('aria-pressed', String(!off));
        }
        render();
      };
    render();
  }
  function content(el, q, editing, large = false, pg = null) {
    const d = q.dataId && dataFor(q.dataId);
    el.innerHTML = '';
    el.style.setProperty('--tone', `var(--color-${q.color + 1})`);
    el.style.setProperty('--size', q.size + 'px');
    el.dataset.frame = q.frame;
    el.dataset.align = q.align;
    el.dataset.kind = q.kind;
    el.classList.toggle('pg-is-muted', q.mute);
    const body = document.createElement('div');
    body.className = 'pg-body';
    if (editing) body.setAttribute('inert', '');
    el.append(body);
    if (
      q.dataId &&
      (!d || q.indices?.some((k) => !d.series[k]) || (q.kind === 'report' && !d.report?.panels[q.panel]))
    ) {
      body.innerHTML = '<div class="viz-message">原数据暂不可用</div>';
    } else if (q.kind === 'banner' || q.kind === 'rule') {
      body.innerHTML = `<div class="pg-headline"><i></i><h2 title="${title(q)}">${q.icon === 'auto' || q.icon === 'none' ? '' : mark(q)}<span>${title(q)}</span>${q.kind === 'banner' && q.icon !== 'none' ? '<b>通<br>政</b>' : ''}</h2><i></i></div>${q.text ? `<div class="pg-subtitle" title="${esc(q.text)}">${esc(q.text)}</div>` : ''}`;
    } else if (q.kind === 'clock') {
      body.innerHTML = `<label>${mark(q)}${esc(q.title || '本机时间')}</label><strong class="pg-time"></strong><small></small>`;
      clock();
      if (!tick) tick = setInterval(clock, 1000);
    } else if (q.kind === 'note') {
      body.innerHTML = `<h3>${mark(q)}<span>${title(q)}</span><em>注记</em></h3><p>${esc(q.text)}</p>`;
    } else if (q.kind === 'comparison') {
      const choices = TZSArrangement.resolve(TZSComparison.available(project().datasets), pg.items, q.refs);
      const action = editing || el.closest('.pe-mode-preview') ? '' : '编排';
      body.append(TZSComparison.panel(project().id + ':' + pg.id + ':' + q.id, choices, q, action));
    } else if (q.kind === 'metric') {
      body.innerHTML = metric(q, d, editing);
    } else if (q.kind === 'stat') {
      body.innerHTML = InsightCharts.stat(
        q,
        d,
        mark(q),
        editing ? icon('lock', 13) : act('raw', esc(describe(q, d)) + ' · 原始数据', 'lock')
      );
    } else {
      body.innerHTML = heading(q, d, editing, large);
      if (q.kind === 'xy') {
        const host = document.createElement('div');
        host.className = 'xy-host';
        body.append(host);
        TZSXY.mount(host,q,!editing);
      }
      if (q.kind === 'rank') body.insertAdjacentHTML('beforeend', InsightCharts.rank(q, d));
      if (q.kind === 'profile') body.insertAdjacentHTML('beforeend', InsightCharts.profile(q, d));
      if (q.kind === 'breakdown') body.insertAdjacentHTML('beforeend', InsightCharts.breakdown(q, d));
      if (q.kind === 'profile' || q.kind === 'breakdown') fitSummary($('.pg-table-scroll', body));
      if (q.kind === 'chart') chart(body, q, d, editing, large);
      if (q.kind === 'report') {
        const panel = d.report.panels[q.panel];
        const wrap = document.createElement('div');
        wrap.className = 'pg-report rs-panel';
        wrap.innerHTML = TZSReports.panelBody(
          { ...q, panelIndex: q.panel, indices: [], display: q.table ? 'table' : 'visual' },
          d,
          panel
        );
        body.append(wrap);
      } else if (q.kind === 'table') {
        const wrap = document.createElement('div');
        wrap.className = 'pg-data-table';
        body.append(wrap);
        table(wrap, q, d, editing);
      }
    }
    if (q.kind === 'stat' || q.kind === 'metric') {
      const value = $('.pg-stat strong', body);
      if (value) {
        const len = (value.firstChild?.textContent || '').length;
        if (len > 6) body.dataset.digits = len > 9 ? 'long' : 'medium';
      }
    }
    if (editing) {
      el.insertAdjacentHTML(
        'beforeend',
        `<div class="pg-hit" tabindex="0" role="button" aria-label="${esc(M.gridName(q) + ' · ' + M.titleFor(q))}" title="${esc(q.lock ? '图层已锁定' : '拖动调整位置，双击修改标题，按住 Shift 多选')}"></div><span class="pg-flag">${q.mute ? '已隐藏 ' : ''}${q.lock ? icon('lock', 13) : ''}</span>
      ${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((d) => `<b data-edge="${d}"></b>`).join('')}`
      );
    }
  }
  function position(el, q) {
    el.style.left = `calc(${(q.x / 12) * 100}% + var(--pg-gap) / 2)`;
    el.style.top = `calc(${q.y} * var(--pg-step) + var(--pg-gap) / 2)`;
    el.style.width = `calc(${(q.w / 12) * 100}% - var(--pg-gap))`;
    el.style.height = `calc(${q.h} * var(--pg-step) - var(--pg-gap))`;
  }
  function layout(el, p, editing, force = false) {
    const signature = JSON.stringify([p.skin, p.font, p.colors, p.gap, p.step, p.radius]);
    const previous = current.get(el);
    const all = force || !previous || previous.signature !== signature || previous.editing !== editing;
    current.set(el, { signature, editing });
    theme(el, p);
    const items = p.items.filter((q) => editing || !q.mute);
    const byId = new Map($$('.pg-block', el).map((w) => [w.dataset.uid, w]));
    for (const [id, w] of byId) if (!items.some((q) => q.id === id)) w.remove();
    for (const [index, q] of items.entries()) {
      let node = byId.get(q.id);
      if (!node) {
        node = document.createElement('section');
        node.className = 'pg-block';
        node.dataset.uid = q.id;
      }
      if (el.children[index] !== node) el.insertBefore(node, el.children[index] || null);
      position(node, q);
      const { x, y, w, h, ...props } = q;
      // Editing a heading must not reallocate canvases, rebuild 3D geometry,
      // reset an in-progress playback or scroll a long table back to the end.
      const headerOnly = ['chart', 'xy', 'report', 'table', 'rank', 'profile', 'breakdown'].includes(q.kind);
      if (headerOnly) delete props.title;
      const key = JSON.stringify(props);
      const source = ['comparison','xy'].includes(q.kind) ? project().datasets : q.dataId ? dataFor(q.dataId) : null;
      const scope = q.kind === 'comparison' ? [p.id, ...TZSArrangement.visible(items)].join('/') : '';
      const old = current.get(node);
      if (all || !old || old.key !== key || old.source !== source || old.scope !== scope) {
        content(node, q, editing, false, p);
        current.set(node, { key, source, scope, title: q.title });
      } else if (headerOnly && old.title !== q.title) {
        const label = M.titleFor(q),
          head = $('.pg-block-head h3', node);
        if (head) {
          head.title = label;
          $('span', head).textContent = label;
          $('.pg-hit', node)?.setAttribute('aria-label', M.gridName(q) + ' · ' + label);
          $('.pg-graph', node)?.setAttribute('aria-label', label + ' · ' + describe(q, source));
          const caption = $('.pg-chart-note', node);
          if (caption) caption.hidden = q.title === source.series[q.indices[0]].name;
        }
        old.title = q.title;
      }
      node.classList.toggle('pg-fixed', q.lock);
    }
    const rows = Math.max(editing ? 32 : 1, ...items.map((q) => q.y + q.h));
    el.style.height = editing ? rows * p.step + 'px' : `calc(${rows * p.step}px + var(--dc-delta, 0px))`;
    if (!items.length) {
      if (!$('.pg-empty', el))
        el.insertAdjacentHTML(
          'beforeend',
          `<div class="pg-empty">${icon('dashboard', 36)}<b>${editing ? '开始设计这一页' : '暂无可见组件'}</b><span>${editing ? '从左侧拖入组件，或点击组件自动放置' : '在页面编辑器里添加组件或显示已隐藏图层'}</span></div>`
        );
    } else $('.pg-empty', el)?.remove();
    return rows * p.step;
  }
  function expand(q, p) {
    if (!['chart', 'xy', 'report', 'table', 'rank', 'profile', 'breakdown'].includes(q.kind)) return;
    const d = dataFor(q.dataId);
    dialog(
      esc(M.titleFor(q)) + ' <span class="source-lock">' + icon('lock', 13) + ' 原始数据只读</span>',
      `<div class="pg-surface pg-large"><section class="pg-block" data-uid="${q.id}"></section></div>
     <div class="pg-expanded-source">${esc(describe(q, d))}${q.kind === 'chart' ? '　·　' + esc(Visual.views[q.type]?.[2] || '拖动选区放大，双击还原') : ''}</div>`,
      '',
      null,
      'pg-dlg-large'
    );
    const el = $('.pg-surface', modal);
    theme(el, p);
    content($('.pg-block', el), q, false, true);
  }
  function interact(button, p) {
    const q = p.items.find((q) => q.id === button.closest('[data-uid]')?.dataset.uid);
    if (!q) return;
    const dir = button.dataset.pg;
    if (dir === 'raw') {
      if (q.kind === 'xy') return TZSXY.inspect(q);
      const d = dataFor(q.dataId);
      preview(d, d.x.length - 1, q.indices);
    } else if (dir === 'enlarge') expand(q, p);
    else navigators.get(button.closest('.pg-data-table'))?.(dir === 'next-table' ? 1 : -1);
  }
  return { layout, theme, position, content, interact, expand, suspend, resume };
})();
