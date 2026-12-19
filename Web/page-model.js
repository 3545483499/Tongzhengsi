'use strict';
// Source arrays and report cells are never part of a page. The only connections
// to data are local source IDs, a list of existing columns or a report panel.
const PageModel = (() => {
  const G = PageGrid,
    clone = (value) => JSON.parse(JSON.stringify(value));
  const skin = (name, dark, base, tones) => ({
    name,
    dark,
    colors: Object.fromEntries(
      [
        'paper',
        'card',
        'ink',
        'muted',
        'grid',
        'accent',
        ...Array.from({ length: TZSSeries.max }, (_, i) => 'color-' + (i + 1)),
      ].map((key, i) => [key, '#' + [base, tones, TZSSeries.tones[dark ? 'dark' : 'light']].join(' ').split(' ')[i]])
    ),
  });
  const skins = {
    court: skin(
      '朱砂宣纸',
      false,
      'f3efe5 fffdf8 242f30 66716e e1ded2 ab392f',
      'c34935 197c7b bf872e 477ab6 9d6195 658936 96513f 4e7479 485187'
    ),
    jade: skin(
      '青瓷月白',
      false,
      'e7f2ed f9fdfb 133633 566f6a d5e5e0 177771',
      '188577 668a39 3e76ab b0505a bd862f 8c619e 515894 9b5d32 2d6b6f'
    ),
    amber: skin(
      '琥珀檀金',
      false,
      'f2e7d4 fffaf1 432e26 7e6558 e4d9c7 9a492b',
      'ae482c 73633a c78a23 297974 a05374 727e42 53568b 985d48 327296'
    ),
    dusk: skin(
      '玄青鎏金',
      true,
      '061d25 0e2c36 f1f5ef a5bfbe 2c4b54 eecd96',
      '4de4cf f5bf6f 6aa6ff ff8976 c49afb 92d887 ec88b3 49c5ef dbcd8a'
    ),
    indigo: skin(
      '星河靛蓝',
      true,
      '0e122b 191f41 f2f5ff b2bddb 373d66 e0c8ff',
      '77b8ff c996ff ff87bf 42e6df e8d670 ff9869 b3ef85 7f9cff e87889'
    ),
  };
  const skinFor = { ming: 'court', amber: 'amber', jade: 'jade', night: 'dusk' };
  const types = {
    banner: '页眉',
    note: '注记',
    rule: '分隔标题',
    clock: '时钟',
    metric: '指标卡',
    stat: '统计卡',
    rank: '条形对比',
    profile: '统计摘要',
    breakdown: '分类汇总',
    table: '明细表',
    report: '报告附表',
    comparison: '变化对比',
    xy: '二维图',
    chart: '图表',
  };
  const presetNames = {
    overview: '全景总览',
    analysis: '趋势分析',
    report: '数据简报',
    board: '现有看板',
    blank: '空白页面',
  };
  const textures = { mountains: '山水', silk: '绢纹', dots: '点阵', plain: '纯色' };
  const icons = {
    ...{ auto: '如意纹', none: '无图标' },
    line: '折线',
    bar: '柱状',
    wave: '波形',
    gauge: '仪表',
    sun: '日照',
    temp: '温度',
    wind: '风速',
    drop: '水滴',
    leaf: '叶片',
    bolt: '电压',
    chip: '芯片',
    calendar: '日期',
    book: '书册',
    data: '数据',
    table: '表格',
    dashboard: '看板',
  };
  const font = { song: '宋体', hei: '黑体' };
  const frames = { plain: '卡片', fine: '描边', tint: '浅染', top: '顶线', bare: '无框' };
  const modes = { left: '左对齐', center: '居中', right: '右对齐' };
  const chartName = (t) => Visual.views[t]?.[0] || styles[t] || '图表';
  const chartKinds = () => [
    ...Object.keys(styles).filter((k) => k !== 'metric'),
    ...Object.keys(Visual.views),
  ];
  const titleFor = (q) =>
    q.title ||
    (q.kind === 'xy' ? TZSXY.title(q.axes)
      : ['metric', 'stat'].includes(q.kind)
      ? dataFor(q.dataId)?.series[q.indices[0]]?.name
      : q.kind === 'chart'
        ? chartName(q.type)
        : q.kind === 'banner'
          ? project().name
          : types[q.kind]);
  const gridName = (q) => (q.kind === 'chart' ? chartName(q.type) : types[q.kind]);
  const capped = (s, n = 120) =>
    String(s || '')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .slice(0, n)
      .replace(/[\uD800-\uDBFF]$/, '');
  const colorKeys = Object.keys(skins.court.colors);
  const look = (sheet) => ({ ...skins[sheet.skin].colors, ...sheet.colors });
  function luminance(hex) {
    const [r, g, b] = hex
      .match(/[a-f0-9]{2}/gi)
      .map((s) => parseInt(s, 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const x = luminance(a),
      y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  function readable(sheet) {
    const c = look(sheet);
    if (contrast(c.ink, c.card) < 3 || contrast(c.ink, c.paper) < 3)
      return '正文与背景太接近，请提高文字对比度。';
    const againstSurface = (value) => Math.min(contrast(value, c.card), contrast(value, c.paper));
    if (againstSurface(c.muted) < 2.1) return '辅助文字与背景颜色太接近。';
    if (againstSurface(c.accent) < 1.5) return '主题色与背景颜色太接近。';
    if (colorKeys.filter((k) => k.startsWith('color-')).some((k) => againstSurface(c[k]) < 1.4))
      return '有曲线与背景颜色太接近，请调整配色。';
    return '';
  }
  function cssText(sheet) {
    return (
      '.page {\n' +
      Object.entries(look(sheet))
        .map(([k, v]) => '  --' + k + ': ' + v + ';')
        .join('\n') +
      '\n' +
      ['gap', 'radius', 'step'].map((k) => '  --' + k + ': ' + sheet[k] + 'px;').join('\n') +
      '\n}'
    );
  }
  function parseCSS(sheet, source) {
    const m = /^\s*\.page\s*\{([^{}]*)\}\s*$/.exec(source);
    if (!m || source.length > 2500) throw Error('请仅在 .page { } 内填写颜色和间距变量。');
    const ranges = { gap: [4, 24], radius: [0, 32], step: [22, 36] };
    const next = clone(sheet);
    next.colors = {};
    const base = skins[sheet.skin].colors;
    for (const item of m[1].split(';')) {
      if (!item.trim()) continue;
      const pair = /^\s*--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6}|\d{1,2}px)\s*$/.exec(item);
      if (!pair) throw Error('只接受六位十六进制颜色或整数像素值，不能写入其他内容。');
      const [, key, val] = pair;
      if (colorKeys.includes(key) && val.startsWith('#')) {
        if (val.toLowerCase() !== base[key]) next.colors[key] = val.toLowerCase();
        else delete next.colors[key];
      } else if (Object.hasOwn(ranges, key) && val.endsWith('px')) {
        const [lo, hi] = ranges[key],
          n = parseInt(val, 10);
        if (n < lo || n > hi) throw Error('--' + key + ' 需在 ' + lo + 'px 至 ' + hi + 'px 之间。');
        next[key] = n;
      } else throw Error('不支持变量或值 ' + key);
    }
    const issue = readable(next);
    if (issue) throw Error(issue);
    return next;
  }
  function binding(d, indices) {
    if (!d) return { d: null, indices: [] };
    const options = Visual.groups(d);
    const chosen = indices?.length ? options.find((q) => q.indices.join() === indices.join()) : null;
    const group = chosen || options[Visual.preferred(d, options)];
    return {
      d,
      indices: [...(indices?.length ? indices : group.indices)],
      label: chosen?.title || (!indices?.length ? group.title : d.name),
      geo: group.geo,
    };
  }
  function chooseColumns(type, d, keys) {
    if (!d) return [];
    const cap = Visual.limit(type);
    let chosen = keys.filter((k) => d.series[k]);
    if (!Visual.is(type)) return chosen.slice(0, cap);
    if (Visual.oneUnit(type) && chosen.length)
      chosen = chosen.filter((k) => d.series[k].unit === d.series[chosen[0]].unit);
    if (chosen.length < Visual.minimum(type)) {
      const group = Visual.groups(d).find(
        (g) =>
          g.indices.includes(chosen[0]) &&
          g.indices.length >= Visual.minimum(type) &&
          (!Visual.oneUnit(type) || g.indices.every((k) => d.series[k].unit === d.series[chosen[0]].unit))
      );
      if (group) chosen = group.indices.slice();
      else if (!Visual.oneUnit(type))
        for (let k = 0; k < d.series.length && chosen.length < Visual.minimum(type); k++)
          if (!chosen.includes(k)) chosen.push(k);
    }
    return chosen.slice(0, cap);
  }
  function component(code, source, position = {}, params = {}) {
    const kind = Object.hasOwn(types, code) ? code : 'chart';
    const { d, indices } = source;
    const sizes = { banner: 32, note: 15, rule: 19, clock: 29, metric: 31, stat: 31 };
    const plain = ['rule', 'banner'].includes(kind);
    const item = {
      id: uid(),
      kind,
      ...G.fit(kind, position),
      lock: false,
      mute: false,
      title: '',
      icon: 'auto',
      frame: plain ? 'bare' : 'plain',
      align: plain ? 'center' : 'left',
      size: sizes[kind] || 17,
      color: 0,
    };
    if (['metric', 'chart', 'table', 'report', 'rank', 'stat', 'profile', 'breakdown'].includes(kind)) {
      if (!d) throw Error('当前项目还没有可用数据。');
      Object.assign(item, { dataId: d.id, range: 0 });
      if (kind !== 'report')
        item.indices =
          kind === 'chart'
            ? chooseColumns(code, d, indices)
            : indices.slice(0, ['metric', 'stat'].includes(kind) ? 1 : TZSSeries.max);
      if (kind === 'stat' || kind === 'breakdown') item.method = 'mean';
      if (kind === 'rank') item.order = 'high';
    }
    if (kind === 'xy') {
      Object.assign(item, { axes: params.axes || TZSXY.initial(d, indices), mode: 'scatter', range: 0 });
    } else if (kind === 'comparison') {
      Object.assign(item, TZSArrangement.defaults(), { size: 18 });
    } else if (kind === 'chart') {
      const type = code === 'chart' ? 'aurora' : code;
      Object.assign(item, {
        type,
        paint: 'court',
        legend:
          item.indices.length > 1 &&
          [
            'smooth',
            'line',
            'bar',
            'area',
            'step',
            'scatter',
            'aurora',
            'comet',
            'mixed',
            'stream',
            'stack',
            'ribbon3d',
            'stars3d',
            'bars3d',
          ].includes(type),
        glow: true,
        labels: false,
        motion: true,
      });
    } else if (kind === 'report') {
      const idx = params.panel ?? d.report?.panels.findIndex((p) => p.kind !== 'trend');
      if (!d.report?.panels[idx] || d.report.panels[idx].kind === 'trend')
        throw Error('当前数据没有独立附表。');
      Object.assign(item, { panel: idx, table: false, title: capped(d.report.panels[idx].title) });
    } else if (kind === 'table') {
      item.title = capped(d.name);
      item.icon = 'table';
    } else if (kind === 'banner') item.text = capped(source.label || '', 1200);
    else if (kind === 'rule') item.title = '分组标题';
    else if (kind === 'note') {
      item.title = '阅读说明';
      item.text = '双击修改注记内容';
      item.icon = 'book';
      item.frame = 'tint';
    } else if (kind === 'clock') item.align = 'center';
    for (const key of Object.keys(params))
      if (Object.hasOwn(item, key) && params[key] !== undefined) item[key] = params[key];
    return item;
  }
  function sheet(name, skin = 'court') {
    return {
      id: uid(),
      name: capped(name, 48),
      skin,
      font: 'song',
      gap: 14,
      radius: 12,
      step: 24,
      texture: 'mountains',
      colors: {},
      items: [],
    };
  }
  function makePage(template, source, stage = null) {
    const p = project(),
      d = source.d,
      keys = source.indices;
    const out = sheet(
      presetNames[template],
      template === 'overview'
        ? p.stage?.paint === 'neon'
          ? 'indigo'
          : 'dusk'
        : template === 'analysis'
          ? 'jade'
          : skinFor[p.theme] || 'court'
    );
    const items = out.items;
    if (template === 'blank') return out;
    function add(kind, x, y, w, h, props = {}, src = source) {
      const item = component(kind, src, { x, y, w, h }, props);
      items.push(item);
      return item;
    }
    add('banner', 0, 0, 12, 4, {
      text: capped(
        [d?.name, source.label !== d?.name ? source.label : ''].filter(Boolean).join('　·　'),
        1200
      ),
    });
    if (!d) return out;
    if (template === 'board') {
      const order = p.cards.slice().sort((a, b) => Number(b.type === 'metric') - Number(a.type === 'metric'));
      if (order.length >= G.maxItems) throw Error('看板超过 63 张卡片，请用多个自定义页面分组展示。');
      if (!order.length) return makePage('report', source);
      items[0].text = '数据看板';
      for (const c of order) {
        const ref = dataFor(c.dataId);
        if (!ref) continue;
        const panel = TZSReports.panel(c, ref);
        const report = panel && panel.kind !== 'trend';
        const metric = c.type === 'metric';
        const kind = report ? 'report' : c.type;
        const src = binding(ref, c.indices);
        const props = {
          title: capped(c.title),
          color: c.color ?? 0,
          icon: c.symbol || 'auto',
          range: c.range || 0,
          paint: c.paint,
          motion: c.motion,
          glow: c.glow,
          labels: c.labels,
          table: c.display === 'table',
          panel: c.panelIndex,
          ...(kind === 'xy' ? { axes: clone(c.axes), mode: c.mode } : {}),
        };
        const q = component(kind, src, { w: metric ? 4 : c.width === 1 ? 6 : 12, h: metric ? 5 : 14 }, props);
        const place = G.first(items, q);
        if (!place) throw Error('看板过长，建议分为多个页面。');
        items.push(place);
      }
      return out;
    }
    const metricCount = Math.min(4, keys.length);
    const span = 12 / metricCount;
    if (template !== 'report')
      keys
        .slice(0, metricCount)
        .forEach((k, i) => add('metric', span * i, 4, span, 5, { color: i, frame: 'tint' }, binding(d, [k])));
    const pick = (...choices) =>
      choices.find((t) => !Visual.check(t, d, chooseColumns(t, d, keys))) || choices.at(-1);
    if (template === 'overview') {
      const defaults = source.geo
        ? ['globe', 'bubble', 'histogram', 'heat', 'box']
        : [
            'aurora',
            pick('radar', 'box', 'gauge'),
            'ribbon3d',
            'radial',
            keys.length > 1 ? 'race' : 'histogram',
          ];
      const boxes = [
        [0, 9, 8, 13],
        [8, 9, 4, 13],
        [0, 22, 4, 12],
        [4, 22, 4, 12],
        [8, 22, 4, 12],
      ];
      if (stage) out.name = '全景 · ' + stage.tab;
      boxes.forEach((box, i) => {
        const option = stage?.cards[i],
          type = option?.type || defaults[i];
        const src = option ? binding(d, option.indices) : source;
        const q = add(
          type,
          ...box,
          { motion: option?.motion, glow: option?.glow, labels: option?.labels },
          src
        );
        if (i > 0) q.legend = false;
      });
    } else if (template === 'analysis') {
      add('comet', 0, 9, 12, 13);
      add('heat', 0, 22, 7, 13);
      add(pick('network', 'calendar', 'box'), 7, 22, 5, 13);
      add('table', 0, 35, 12, 12);
    } else if (template === 'report') {
      add('rule', 0, 4, 12, 2, { title: '实测趋势', align: 'left' });
      add('line', 0, 6, 8, 13, { title: capped(d.name), frame: 'top' });
      add('note', 8, 6, 4, 6, { title: '阅读说明', text: '图表只引用实测数据。缺测处留空。' });
      add('metric', 8, 12, 4, 7, { frame: 'fine' });
      add('table', 0, 19, 12, 14, { title: '原始明细' });
      let row = 33;
      (d.report?.panels || []).forEach((panel, i) => {
        if (panel.kind !== 'trend') {
          add('report', 0, row, 12, 14, { panel: i });
          row += 14;
        }
      });
    }
    if (!G.valid(items)) throw Error('页面布局有冲突。');
    return out;
  }
  function newBook(first) {
    return { active: first.id, pages: [first] };
  }
  function duplicatePage(page) {
    const copy = clone(page);
    copy.id = uid();
    copy.name = capped(page.name, 43) + ' 副本';
    copy.items.forEach((q) => (q.id = uid()));
    return copy;
  }
  return {
    clone,
    skins,
    skinFor,
    types,
    textures,
    font,
    frames,
    modes,
    presetNames,
    icons,
    chartName,
    chartKinds,
    gridName,
    titleFor,
    capped,
    look,
    readable,
    cssText,
    parseCSS,
    binding,
    chooseColumns,
    component,
    sheet,
    makePage,
    newBook,
    duplicatePage,
  };
})();
