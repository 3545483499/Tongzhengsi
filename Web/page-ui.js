'use strict';
const PageUI = (() => {
  const M = PageModel,
    G = PageGrid;
  const glyphs = {
    magic: 'M11 3l2.25 6.75L20 12l-6.75 2.25L11 21l-2.25-6.75L2 12l6.75-2.25L11 3zm8-1v6M16 5h6',
    home: 'M3 11l9-8 9 8M5 10v11h5v-7h4v7h5V10',
    chevron: 'M6 9l6 6 6-6',
    prev: 'M15 6l-6 6 6 6',
    next: 'M9 6l6 6-6 6',
    first: 'M6 5v14M17 6l-6 6 6 6',
    last: 'M18 5v14M7 6l6 6-6 6',
    stat: 'M4 4h16v16H4zM8 8h8M8 16h8M8 8l5 4-5 4',
    rank: 'M4 3v18M8 6h13M8 12h9M8 18h5',
    profile: 'M3 4h18v16H3zM3 9h18M9 9v11M12 17v-3M15 17v-6M18 17v-4',
    comparison: 'M4 19V9m5 10V4m6 15v-6m5 6V7M2 20h20',
    breakdown: 'M3 5h4v4H3zM3 15h4v4H3zM11 5h10M11 9h6M11 15h7M11 19h10',
    undo: 'M9 5L3 11l6 6M3 11h11a6 6 0 0 1 6 6v2',
    redo: 'M15 5l6 6-6 6M21 11H10a6 6 0 0 0-6 6v2',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    off: 'M3 3l18 18M5 6.5Q2 9 1 12c0 0 4 7 11 7q3 0 5-1.5M9 5.5q9-2 14 6.5l-3 4M9 9a4 4 0 0 0 5.5 5.5',
    unlock:
      '<rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M7.5 10V7a4.5 4.5 0 0 1 9 0M12 14v3"/>',
    layers: 'M2 8l10-5 10 5-10 5L2 8zm0 4 10 5 10-5M2 16l10 5 10-5',
    grid: 'M6 3v18M12 3v18M18 3v18M3 6h18M3 12h18M3 18h18',
    banner: 'M4 9V5h16v4M12 5v15M8 20h8',
    rule: 'M2 12h7l3-3 3 3h7M9 12l3 3 3-3',
    note: 'M5 3h14v12l-6 6H5V3zm8 18v-6h6M8 7h8M8 11h5',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
    minus: 'M5 12h14',
    fit: 'M3 8V3h5m8 0h5v5M3 16v5h5m13-5v5h-5M4 12h16m-13-3-3 3 3 3m10 0 3-3-3-3',
    shrink: 'M3 4h18M3 20h18M3 12h18M9 9l3-3 3 3M9 15l3 3 3-3',
    page: 'M5 3h9l5 5v13H5V3zm9 0v6h5M8 12h8M8 16h6',
    collect: 'M3 6h18v4H3V6zm0 7h8v5H3v-5zm11 0h7v5h-7z',
    folderOpen: 'M4 4h6l2 3h8v4m-16 8H2V4h2m0 15 3-8h15l-3 8H4Z',
    search: '<circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/>',
    report: 'M4 20V4h16v16H4zm3-4v-5m5 5V7m5 9v-3',
    alignLeft: 'M4 4v16M8 6h12v4H8zM8 14h7v4H8z',
    alignTop: 'M3 4h18M6 8h4v12H6zm8 0h4v8h-4z',
    alignRight: 'M20 4v16M4 6h12v4H4zM9 14h7v4H9z',
    alignBottom: 'M3 20h18M6 4h4v12H6zm8 4h4v8h-4z',
    arrange: 'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v5H3zM14 15h7v5h-7z',
    play: 'M6 3l15 9-15 9V3z',
    refresh: 'M4 10a8 8 0 1 1 0 5M4 4v6h6',
    paste: 'M8 5H4v16h16V5h-4M8 3h8v5H8zM8 13h8m-8 4h6',
    brush: 'M2 4h15v6H2zM17 7h4v6H9v3M7.5 16h3v6h-3z',
  };
  Object.assign(strokes, glyphs);
  function button(op, symbol, label = '', hint = '', extra = '', classes = '') {
    const tip = esc(hint || label);
    return `<button type="button" data-op="${op}" class="pe-btn ${classes}" aria-label="${tip}" title="${tip}" ${extra}>${symbol ? icon(symbol, 16) : ''}${label ? `<span>${label}</span>` : ''}</button>`;
  }
  function field(k, label, input, cls = '') {
    return `<label class="pe-field ${cls}"><span>${label}</span>${input}</label>`;
  }
  function select(k, list, val, label = '', extra = '') {
    const items = Array.isArray(list) ? list : Object.entries(list);
    return `<select aria-label="${esc(label || k)}" data-field="${k}" ${extra}>${opts(items, val)}</select>`;
  }
  function input(k, v, max, placeholder = '') {
    return `<input type="text" data-field="${k}" maxlength="${max}" value="${esc(v)}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false">`;
  }
  function numeric(k, label, v, min, max) {
    return field(
      k,
      label,
      `<input type="number" min="${min}" max="${max}" step="1" data-field="${k}" value="${v}">`
    );
  }
  function toggle(k, label, v) {
    return `<label class="pe-toggle"><input type="checkbox" data-field="${k}" ${v ? 'checked' : ''}><i></i>${label}</label>`;
  }
  function tabs(group, options, active) {
    return `<div class="pe-tabs">${Object.entries(options)
      .map(([id, [name, glyph]]) =>
        button(
          group,
          glyph,
          name,
          '',
          `data-key="${id}" aria-pressed="${id === active}"`,
          id === active ? 'is-on' : ''
        )
      )
      .join('')}</div>`;
  }
  function head(s) {
    if (s.mode === 'smart') return SmartUI.header(s);
    const edit = s.mode === 'edit',
      read = s.mode === 'read';
    const picker =
      read && state.projects.length > 1
        ? select(
            'project',
            state.projects.map((p) => [p.id, p.name]),
            state.active,
            '切换项目'
          )
        : `<span>${esc(project().name)}</span>`;
    const back = button('exit', 'left', read ? '返回看板' : edit ? '退出编辑' : '继续编辑', '');
    const banner = `<div class="pe-product"><img src="gate.svg" width="26" alt=""><strong>${edit ? '页面编辑器' : read ? '我的页面' : '页面预览'}</strong></div>`;
    const stateText = `<span class="pe-status" role="status"></span>`;
    const control = edit
      ? `<div class="pe-history">${button('undo', 'undo', '', '撤销 ⌘Z')}${button('redo', 'redo', '', '重做 ⇧⌘Z')}</div>`
      : '';
    const end = edit
      ? button('preview', 'eye', '预览', '全宽预览') +
        button('publish', 'check', '保存并展示', '保存并展示 ⌘S', '', 'pe-primary')
      : read
        ? button(
            'pin',
            s.home ? 'check' : 'page',
            s.home ? '项目首页' : '设为首页',
            s.home ? '恢复原来默认页' : '将自定义页面设为此项目首页'
          ) +
          button(
            'edit',
            'edit',
            PageRepo.get().draft ? '继续草稿' : '编辑页面',
            '编辑页面 ⌘E',
            '',
            'pe-primary'
          )
        : button('publish', 'check', '保存并展示', '保存并展示 ⌘S', '', 'pe-primary');
    return `<header class="pe-header drag"><div class="pe-header-left">${banner}${back}${control}</div>
    <div class="pe-header-id" title="${esc(project().name)}">${icon('folder', 14)}${picker}<i></i>${icon('lock', 13)}原始数据只读</div>
    <div class="pe-header-right">${edit ? stateText : ''}${(edit || read) && project().datasets.length ? button('smart', 'magic', edit ? '智能生成' : '智能看板', '自动选择图形与布局 ⌘K', '', 'si-trigger') : ''}${end}</div></header>`;
  }
  function pageTabs(s) {
    if (s.mode === 'smart') return SmartUI.tabs(s);
    const edit = s.mode === 'edit';
    const index = s.book.pages.findIndex((pg) => pg.id === s.book.active);
    const sorting =
      edit && s.book.pages.length > 1
        ? button('page-left', 'left', '', '当前页前移', index === 0 ? 'disabled' : '') +
          button('page-right', 'right', '', '当前页后移', index === s.book.pages.length - 1 ? 'disabled' : '')
        : '';
    return `<div class="pe-page-scroll">${s.book.pages.map((p, i) => button('tab', 'page', esc(p.name || '未命名页面'), i + 1 + '．' + (p.name || '未命名页面'), `data-id="${p.id}" aria-pressed="${p.id === s.book.active}"`, p.id === s.book.active ? 'is-on' : '')).join('')}</div>
     ${edit ? sorting + button('new-page', 'plus', '新页面', '选择模板或空白页', '', 'pe-addpage') + button('copy-page', 'copy', '复制此页', '复制当前页') + button('delete-page', 'delete', '', '删除当前页', s.book.pages.length === 1 ? 'disabled' : '') : (s.mode === 'read' ? '<div class="pe-view-actions">' +
       (s.book.pages[index].items.some(q => q.mute) ? button('hidden-items', 'off', '已隐藏', '打开图层，恢复隐藏组件') : '') +
       (project().datasets.length ? button('xy-new', 'xy', '二维图', '任选两列添加二维图') : '') +
       button('save-as', 'copy', '另存为', '将当前布局另存为独立页面') +
       (project().datasets.length ? button('to-stage', 'expand', '全景看台') : '') + button('to-source', 'lock', '原始数据') + '</div>' : '<small class="pe-hint">预览中 · 按 Esc 继续编辑</small>') + SmartUI.controls(s)}`;
  }
  function shell(s) {
    const edit = s.mode === 'edit';
    return `<div id="pe-shell" class="pe-mode-${s.mode}">${head(s)}
      ${
        edit
          ? `<div class="pe-work">
      <aside class="pe-left"></aside>
      <div class="pe-center">
        <div class="pe-tools">
         ${button('leftpanel', 'panel', '', '收放组件栏')}<div class="pe-tool-divider"></div>
         ${button('grid', 'grid', '网格', '显示或隐藏网格', '', 'is-on')}
         ${button('pack', 'shrink', '紧凑', '清除纵向空隙，保留所在列')}
         ${button('arrange', 'arrange', '整理', '按阅读顺序自动排列，锁定位置不动')}
         <div class="pe-space"></div>
         <div class="pe-zoom">${button('zoom-out', 'minus', '', '缩小画布')}${button('fit', '', '适配', '适配窗口宽度，双击切到 100%')}${button('zoom-in', 'plus', '', '放大画布')}</div>
         <div class="pe-tool-divider"></div>${button('rightpanel', 'panel', '', '收放属性栏', '', 'pe-mirror')}
        </div>
        <div class="pe-desk"><div class="pe-plane"><div class="pg-surface"></div><div class="pe-overlay"></div></div></div>
        <div class="pe-context"><span></span><small>Shift 多选　·　双击改标题</small>${button('copy', 'copy', '', '复制所选组件 ⌘C')}${button('paste', 'paste', '', '粘贴到此页 ⌘V')}${button('help', 'book', '', '使用说明与快捷键')}</div>
      </div>
      <aside class="pe-right"></aside></div><div class="pe-pages"></div>`
          : `<div class="pe-pages"></div><div class="pe-reader"><div class="pg-surface"></div></div>
      <div class="pe-flight">${button('prior', 'left', '', '上一页')}${button('present', 'shrink', '退出演示', '按 Esc 退出演示')}${button('next', 'right', '', '下一页')}</div>`
      }
     </div>`;
  }
  const groupTabs = { components: ['组件', 'dashboard'], layers: ['图层', 'layers'] };
  function sourcePicker(src) {
    if (!src.d) return '<div class="pe-hint">暂无数据，可先排版页眉与注记。</div>';
    const d = src.d,
      gs = Visual.groups(d),
      at = gs.findIndex((g) => g.indices.join() === src.indices.join());
    return `<div class="pe-bind"><label>${icon('lock', 13)}新组件的数据</label>
      ${select(
        'source',
        project().datasets.map((q) => [q.id, q.name]),
        d.id,
        '新组件的数据集'
      )}
      ${select(
        'group',
        [
          ...(at < 0 ? [[-1, '自选列 · ' + src.indices.length + ' 项']] : []),
          ...gs.map((g, i) => [i, g.title]),
        ],
        at,
        '新组件的指标分组'
      )}</div>`;
  }
  function thumb(k, report = null) {
    const advanced = Visual.is(k);
    const sym = k === 'report' ? 'report' : k;
    const base = M.types[k] || M.chartName(k);
    const name = report ? report.title : base;
    return `<button type="button" class="pe-insert ${advanced ? 'pe-advanced' : ''} ${report ? 'pe-appendix' : ''}" data-insert="${k}" ${report ? 'data-panel="' + report.index + '"' : ''} title="${esc(name + ' · 点击添加或拖入画布')}" draggable="false">
    ${advanced ? vizIcon(k) : icon(sym, 23)}<span>${esc(name)}</span></button>`;
  }
  function library(s) {
    const d = dataFor(s.sourceId),
      advanced = Object.keys(Visual.views);
    const compare = TZSComparison.available(project().datasets).length > 0;
    const groups = [['页面元素', ['banner', 'note', 'rule', 'clock']]];
    if (d) {
      groups.push(
        ['读数与明细', [...(compare ? ['comparison'] : []), 'xy', 'metric', 'stat', 'rank', 'profile', 'breakdown', 'table']],
        ['基础图形', M.chartKinds().filter((k) => !Visual.is(k))]
      );
      for (const label of new Set(advanced.map((k) => Visual.views[k][1])))
        groups.push([label, advanced.filter((k) => Visual.views[k][1] === label)]);
    }
    const search = s.search.trim().toLocaleLowerCase();
    const report = (d?.report?.panels || [])
      .map((v, index) => ({ index, ...v }))
      .filter((r) => r.kind !== 'trend' && ('报告附表' + r.title).toLowerCase().includes(search));
    const sections = groups.map(([label, keys]) => {
      const matches = keys.filter((k) =>
        (label + (M.types[k] || M.chartName(k)) + k + (k==='xy' ? '坐标轴横轴纵轴散点连线密度' : '')).toLowerCase().includes(search)
      );
      return matches.length
        ? `<div class="pe-section-title">${label}</div><div class="pe-choices">${matches.map((k) => thumb(k)).join('')}</div>`
        : '';
    });
    if (report.length)
      sections.splice(
        2,
        0,
        `<div class="pe-section-title">报告附表</div>${report.map((r) => thumb('report', r)).join('')}`
      );
    return sections.join('') || '<p class="pe-hint">没有匹配组件</p>';
  }
  function left(s, pg, source) {
    return (
      tabs('left', groupTabs, s.left) +
      (s.left === 'components'
        ? `${sourcePicker(source)}<div class="pe-search">${icon('search', 14)}<input type="search" value="${esc(s.search)}" placeholder="搜索组件或图形" aria-label="搜索组件" maxlength="50" autocomplete="off" spellcheck="false"></div><div class="pe-library">${library(s)}</div>`
        : `<div class="pe-layers"><div class="pe-section-title">当前页面　·　${pg.items.length}</div>
    ${
      pg.items
        .slice()
        .sort(G.sort)
        .map(
          (
            q
          ) => `<div class="pe-layer ${s.ids.includes(q.id) ? 'is-on' : ''} ${q.mute ? 'muted' : ''}" data-id="${q.id}">
     ${button('select', q.kind === 'chart' ? 'line' : q.kind, esc(M.titleFor(q)), M.gridName(q) + ' · ' + M.titleFor(q))}
     ${button('layer-lock', q.lock ? 'lock' : 'unlock', '', q.lock ? '解锁图层' : '锁定位置')}
     ${button('layer-mute', q.mute ? 'off' : 'eye', '', q.mute ? '显示图层' : '隐藏图层')}</div>`
        )
        .join('') || '<p class="pe-hint">从组件栏添加第一项</p>'
    }</div>`)
    );
  }
  function section(name, body, extra = '') {
    return `<section class="pe-props"><h4>${name}${extra}</h4>${body}</section>`;
  }
  function intro(s, q) {
    const fixed = s.ids.some(
      (id) => s.book.pages.find((p) => p.id === s.book.active).items.find((t) => t.id === id)?.lock
    );
    return `<div class="pe-prop-top"><strong>${s.ids.length > 1 ? '已选 ' + s.ids.length + ' 项' : esc(M.gridName(q))}</strong>
    <div>${s.ids.length === 1 ? button('brush', 'brush', '', '格式刷 · 仅复制本组件的外观') : ''}${button('lock', fixed ? 'lock' : 'unlock', '', fixed ? '解除锁定' : '锁定组件')}
    ${button('duplicate', 'copy', '', '复制组件 ⌘D')}${button('remove', 'delete', '', '移除组件', fixed ? 'disabled' : '')}</div></div>`;
  }
  function pageProps(pg) {
    return (
      section(
        '页面设置',
        field('name', '页面名称', input('name', pg.name, 48, '未命名页面')) +
          `<div class="pe-two">${field('font', '标题字体', select('font', M.font, pg.font, '标题字体'))}${field('texture', '背景纹理', select('texture', M.textures, pg.texture, '背景纹理'))}</div>`
      ) +
      section(
        '配色方案',
        `<div class="pe-skins">${Object.entries(M.skins)
          .map(
            ([id, skin]) =>
              `<button type="button" data-op="skin" data-key="${id}" title="${skin.name}" class="${id === pg.skin ? 'is-on' : ''}"><i style="background:${skin.colors.paper}">${[1, 2, 3].map((n) => `<b style="background:${skin.colors['color-' + n]}"></b>`).join('')}</i>${skin.name}</button>`
          )
          .join('')}</div>
      <div class="pe-paints">${Object.entries({ paper: '背景', card: '卡片', ink: '正文', accent: '主题' })
        .map(
          ([k, v]) =>
            `<label title="${v}"><input type="color" value="${M.look(pg)[k]}" data-field="tone-${k}">${v}</label>`
        )
        .join('')}</div>`
      ) +
      section(
        '布局',
        `<div class="pe-three">${numeric('gap', '间距', pg.gap, 4, 24)}${numeric('radius', '圆角', pg.radius, 0, 32)}${numeric('step', '行高', pg.step, 22, 36)}</div>
      <div class="pe-hint">12 列自适应网格，尺寸单位为像素。</div>
      ${button('css', 'code', 'CSS 样式变量', '微调色值、线色与尺寸', '', 'pe-wide-btn')}`
      ) +
      section(
        '快速操作',
        `<div class="pe-two">${button('new-page', 'plus', '套用模板', '用模板新建页面')}${button('copy-page', 'copy', '复制此页')}</div>`
      )
    );
  }
  function appearance(q) {
    return section(
      '外观',
      `<div class="pe-colors">${Array.from({ length: 9 }, (_, i) => `<button type="button" data-op="color" aria-label="起始颜色 ${i + 1}" title="起始颜色 ${i + 1}" style="--chip:${i}" class="${i === q.color ? 'is-on' : ''}" data-index="${i}">${i === q.color ? icon('check', 12) : ''}</button>`).join('')}</div>
      <div class="pe-two">${field('icon', '图标', select('icon', M.icons, q.icon, '图标'))}${field('frame', '边框', select('frame', M.frames, q.frame, '卡片样式'))}
      ${numeric('size', ['metric', 'stat', 'clock'].includes(q.kind) ? '读数字号' : q.kind === 'note' ? '正文字号' : '标题字号', q.size, 11, 54)}
      ${field('align', '对齐', select('align', M.modes, q.align, '文字对齐'))}</div>`
    );
  }
  function chartProps(q, d) {
    const base = M.chartKinds().filter((k) => !Visual.is(k)),
      advanced = Object.keys(Visual.views);
    const kinds = [
      ['基础', base],
      ...[...new Set(advanced.map((k) => Visual.views[k][1]))].map((s) => [
        s,
        advanced.filter((k) => Visual.views[k][1] === s),
      ]),
    ];
    const picker = `<select data-field="type" aria-label="展示图形">${kinds
      .map(
        ([name, keys]) =>
          `<optgroup label="${name}">${opts(
            keys.map((key) => [key, M.chartName(key)]),
            q.type
          )}</optgroup>`
      )
      .join('')}</select>`;
    const paints = Object.entries(Visual.paints).map(([k, val]) => [k, k === 'court' ? '页面配色' : val[0]]);
    const adv = Visual.is(q.type);
    const controls =
      toggle('legend', '图例', q.legend) +
      (!adv
        ? ''
        : (q.type !== 'globe' ? toggle('motion', '动效', q.motion) : '') +
          (!['race', 'heat', 'parallel', 'sankey', 'density'].includes(q.type)
            ? toggle('glow', '辉光', q.glow)
            : '') +
          (!['race', 'radial', 'ridgeline', 'parallel', 'bubble', 'gauge'].includes(q.type)
            ? toggle('labels', '数值', q.labels)
            : ''));
    const issue = adv ? Visual.check(q.type, d, q.indices, q.range) : '';
    return `<div class="pe-kind-row">${adv ? vizIcon(q.type) : icon(q.type, 28)}${picker}</div>
      ${issue ? `<div class="pe-issue">${esc(issue)}</div>` : ''}
      ${adv ? select('paint', paints, q.paint, '图表配色') : ''}<div class="pe-checks">${controls}</div>`;
  }
  function dataProps(q, d) {
    const limit = ['metric', 'stat'].includes(q.kind) ? 1 : q.kind === 'chart' ? Visual.limit(q.type) : TZSSeries.max;
    const switchable = q.kind !== 'report' && project().datasets.length > 1;
    const id = switchable
      ? select(
          'bind',
          project().datasets.map((t) => [t.id, t.name]),
          d.id,
          '引用数据集'
        )
      : `<span>${esc(d.name)}</span>`;
    const info = `<div class="pe-source" title="${esc(d.name)}">${icon('lock', 13)}${id}${button('raw', 'table', '', '查看原始数据')}</div>`;
    if (q.kind === 'report') return section('只读来源', info + toggle('table', '数值表模式', q.table));
    const groups = Visual.groups(d),
      at = groups.findIndex((g) => g.indices.join() === q.indices.join());
    const order = limit === 1 ? d.series.map((_,i) => i) :
      [...q.indices, ...d.series.map((_,i) => i).filter(i => !q.indices.includes(i))];
    const list = order.map(k => {
      const name = esc(seriesLabel(d.series[k])), at = q.indices.indexOf(k);
      const shift = (by, label) => button('column-shift', by === 1 ? 'down' : 'up', '', label + seriesLabel(d.series[k]),
        `data-key="${at}" data-by="${by}" ${q.indices[at + by] == null ? 'disabled' : ''}`);
      return `<div class="pe-column"><label title="${name}"><input type="${limit === 1 ? 'radio' : 'checkbox'}" name="pg-column" data-field="column" value="${k}" ${at >= 0 ? 'checked' : ''}><span>${name}</span></label>
        ${at >= 0 && q.indices.length > 1 ? shift(-1,'前移') + shift(1,'后移') : ''}</div>`;
    }).join('');
    return section(
      '显示列',
      info +
        ((groups.length > 1 || d.series.length > 1) && limit > 1
          ? select('columns', [[-1, '自选列'], ...groups.map((g, i) => [i, g.title])], at, '指标分组')
          : '') +
        `<div class="pe-column-list">${list}</div>` +
        (q.kind === 'breakdown'
          ? field('method', '分组统计', select('method', InsightCharts.methods, q.method, '分组统计')) +
            '<small class="pe-hint">按首列的重复分类统计，最多 60 类。在各列内比较条长。</small>'
          : q.kind === 'stat'
            ? field('method', '统计方式', select('method', InsightCharts.methods, q.method, '统计方式')) +
              '<small class="pe-hint">按整列实测值计算，缺测不计入均值。</small>'
            : q.kind === 'rank'
              ? field('order', '排列方式', select('order', InsightCharts.orders, q.order, '排列方式')) +
                '<small class="pe-hint">单列对比各行，多列对比最后一行的同单位指标。最多显示 8 项。</small>'
              : q.kind === 'profile'
                ? '<small class="pe-hint">按列统计全部记录，空缺不补零。</small>'
                : q.kind === 'metric'
                  ? '<small class="pe-hint">读取最后一行，缺测显示为 —。</small>'
                  : `<div class="pe-range">显示范围${select(
                      'range',
                      [...new Set([0, 7, 30, 60, 100, q.range])]
                        .filter((n) => n < d.x.length || n === q.range)
                        .map((n) => [n, n ? '末 ' + n + ' 行' : '全部']),
                      q.range,
                      '显示范围'
                    )}</div>`),
      `<small>${q.indices.length} / ${limit}</small>`
    );
  }
  function props(s, q) {
    const d = q.dataId && dataFor(q.dataId),
      [minW, minH] = G.kinds[q.kind];
    const position = section(
      '位置与尺寸',
      `<div class="pe-four">${numeric('x', '列', q.x + 1, 1, 13 - q.w)}${numeric('y', '行', q.y + 1, 1, G.maxRows - q.h + 1)}${numeric('w', '列宽', q.w, minW, 12 - q.x)}${numeric('h', '行数', q.h, minH, 64)}</div>`
    );
    return (
      intro(s, q) +
      (q.lock ? '<div class="pe-hint pe-locked">已锁定，解锁后可调整此组件。</div>' : '') +
      `<fieldset ${q.lock ? 'disabled' : ''}>` +
      section(
        '显示标题',
        input('title', q.title, 120, M.titleFor(q)) +
          (Object.hasOwn(q, 'text')
            ? `<textarea data-field="text" aria-label="${q.kind === 'banner' ? '副标题' : '注记内容'}" placeholder="${q.kind === 'banner' ? '副标题' : '注记内容'}" rows="3" maxlength="1200" spellcheck="false">${esc(q.text)}</textarea>`
            : '') +
          (q.kind === 'chart' && d ? chartProps(q, d) : ''),
        q.kind === 'chart' ? button('gallery', 'wave', '图表工坊', '全尺寸试图 ⌘J') : ''
      ) +
      (d ? dataProps(q, d) : '') +
      (q.kind === 'xy' ? section('二维图 · ' + TZSXY.modes[q.mode],
        '<div class="pe-xy-list">' + q.axes.map((ref,i) =>
          `<span title="${esc(dataFor(ref.dataId)?.name + ' · ' + TZSXY.label(ref))}">${i?'Y':'X'}　${esc(TZSXY.label(ref))}<br><small>${esc(dataFor(ref.dataId)?.name)}</small></span>`
        ).join('') + '</div>' + button('xy-edit','xy','调整坐标轴','选择数据表、指标及展示方式','','pe-primary') +
        button('xy-raw','lock','配对明细')) : '') +
      (q.kind === 'comparison' ? section('本页指标',
        button('organize', 'arrange', '选择指标与排布', '勾选指标、排序和设置默认对比方式', '', 'pe-primary') +
        '<small class="pe-hint">' + (q.refs ? '手选 ' + q.refs.length + ' 组，按首组打开' : '自动跟随本页引用的数据') + '</small>' +
        (q.w === 12 ? toggle('fit', '展示时按内容调整高度', q.fit) :
          '<small class="pe-hint">窄卡片可滚动。拉满 12 列可自动适应内容。</small>')) : '') +
      appearance(q) +
      position +
      '</fieldset>'
    );
  }
  function multi(s, pg) {
    const selected = pg.items.filter((q) => s.ids.includes(q.id));
    const fixed = selected.some((q) => q.lock);
    const names = {
      left: '左边对齐',
      right: '右边对齐',
      top: '顶部对齐',
      bottom: '底部对齐',
      across: '水平分布',
      down: '垂直分布',
      width: '相同宽度',
      height: '相同高度',
    };
    return (
      intro(s, selected[0]) +
      (selected.length===2 && selected.every(q => q.kind === 'metric') ?
        section('两个指标',button('xy-metrics','xy','生成二维图','先选的指标作 X 轴，后选的作 Y 轴','','pe-primary') +
          '<small class="pe-hint">按选择顺序设为 X 和 Y 轴，可预览和互换。保留两张指标卡。</small>') : '') +
      section(
        '对齐和分布',
        `<div class="pe-two">${Object.entries(names)
          .map(([key, v]) =>
            button(
              'align',
              ['left', 'right', 'top', 'bottom'].includes(key)
                ? 'align' + key[0].toUpperCase() + key.slice(1)
                : '',
              v,
              v,
              `data-key="${key}" ${fixed ? 'disabled' : ''}`
            )
          )
          .join('')}</div>
     <div class="pe-hint">以首个选中项为尺寸基准。选中项不能重叠，锁定项保持原位。</div>`
      ) +
      section(
        '所选组件',
        selected
          .map((q) =>
            button(
              'select',
              q.kind === 'chart' ? 'line' : q.kind,
              esc(M.titleFor(q)),
              M.titleFor(q),
              `data-id="${q.id}"`,
              'pe-wide-btn'
            )
          )
          .join('')
      )
    );
  }
  function right(s, pg) {
    const q = pg.items.find((q) => q.id === s.ids[0]);
    return (
      tabs('right', { item: ['组件', 'settings'], page: ['页面', 'page'] }, s.right) +
      `<div class="pe-properties">${s.right === 'page' ? pageProps(pg) : !q ? '<div class="pe-hint pe-prompt">点选画布上的组件来编辑样式</div>' : s.ids.length > 1 ? multi(s, pg) : props(s, q)}</div>`
    );
  }
  return { button, shell, head, left, right, library, pageTabs, select, input };
})();
