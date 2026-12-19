'use strict';
// Only bundled renderers run here. Imported snapshots have no renderer options or code.
const Visual = (() => {
  const views = {
    aurora: ['流光面积', '趋势', '随横轴绘制各列，缺测处留空。'],
    comet: ['星轨折线', '趋势', '突出每列最后一个有效读数。'],
    stream: ['主题河流', '趋势', '按行堆叠至少两列非负值，需要相邻的完整记录。'],
    ridgeline: ['山脊叠图', '趋势', '分层展示各列的起伏和缺口。'],
    mixed: ['柱线组合', '趋势', '首列作柱，其他列作线，最多两种单位。'],
    stack: ['堆叠柱图', '趋势', '按行叠加同单位数据，适用于可相加的各部分。'],
    radar: ['雷达对照', '比较', '对比首末完整行，选择至少三个量纲和尺度相近的指标。'],
    race: ['逐帧排名', '比较', '按原始行依次播放，同单位读数按大小降序，缺测不参与排名。'],
    gauge: ['仪表盘', '比较', '展示所选列末次有效值，表盘范围随数据自适应。'],
    polar: ['极坐标柱', '比较', '一圈按行序绘制，每根柱表示一个非负读数。'],
    bubble: ['气泡散点', '比较', '前两列对应横纵坐标，可用第三列数值的大小控制气泡。'],
    parallel: ['平行坐标', '比较', '每个维度独立刻度，每条线对应一个完整样本。'],
    donut: ['环形占比', '构成', '以各行非负值为权重，适用于可以相加的分类数据。'],
    rose: ['南丁格尔玫瑰', '构成', '用扇区对比各行非负读数。'],
    funnel: ['漏斗图', '构成', '用横条宽度比较各行的非负读数。'],
    treemap: ['矩形树图', '构成', '按列与行分层，面积代表非负权重之和。'],
    sunburst: ['旭日图', '构成', '内层按列、外层按行，角度代表非负权重之和。'],
    pack: ['气泡簇', '构成', '每个气泡的面积代表一行非负权重。'],
    heat: ['热力矩阵', '分布', '横轴为样本，纵轴为指标，颜色表示大小。'],
    radial: ['环形热力', '分布', '沿圆周依行序排列，每圈一个指标。'],
    calendar: ['日历热力', '分布', '按公历日期排布，横轴需要日期且每天最多一个样本。'],
    box: ['箱线图', '分布', '按列比较中位数、四分位数和分布范围。'],
    histogram: ['频数直方', '分布', '将有效读数分区，统计落在各区间的个数。'],
    sankey: ['桑基图', '关系', '指标列流向横轴分类，适用于可相加的同单位非负权重。'],
    chord: ['权重弦图', '关系', '弦宽表示列与分类之间的非负权重，适用于可加数据。'],
    network: ['相关网络', '关系', '各列两两计算 Pearson 相关系数。每对至少三条完整记录，相关不代表因果。'],
    density: [
      '二维密度',
      '关系',
      '前两列分别作为横纵轴。格内颜色表示成对读数的频数，对数色阶，悬停可查看实测范围。',
    ],
    globe: ['地球散点', '三维', '前两列为经度和纬度（度），可选第三列绝对值控制点大小。拖动旋转。'],
    ribbon3d: ['立体山峦', '三维', '按列分层显示起伏。拖动旋转，滚动缩放，双击复位。'],
    bars3d: ['三维柱阵', '三维', '按原始行序等距排列。拖动旋转，滚动缩放，双击复位。'],
    stars3d: ['立体星云', '三维', '每颗星对应一次观测。拖动旋转，滚动缩放，双击复位。'],
  };
  const paints = {
    court: ['宫廷', '同项目'],
    cyan: [
      '琉璃',
      '#11747a',
      '#dc7437',
      '#60974c',
      '#995698',
      '#4568bf',
      '#a65d54',
      '#798232',
      '#ac3c5b',
      '#525688',
    ],
    azure: [
      '霁蓝',
      '#3964af',
      '#24a597',
      '#9373cd',
      '#d99932',
      '#5e989e',
      '#a55389',
      '#a87a4d',
      '#885cba',
      '#bf6246',
    ],
    bright: [
      '流萤',
      '#4de4cf',
      '#f5bf6f',
      '#6aa6ff',
      '#ff8070',
      '#c49afb',
      '#92d887',
      '#ec88b3',
      '#49c5ef',
      '#dbcd8a',
    ],
    neon: [
      '霓虹',
      '#76b8ff',
      '#c996ff',
      '#ff87bf',
      '#42e6df',
      '#e8d670',
      '#ff9869',
      '#b3ef85',
      '#7f9cff',
      '#e87889',
    ],
  };
  for (const key of ['cyan', 'azure', 'bright', 'neon']) {
    const dark = key === 'bright' || key === 'neon';
    paints[key].push(...TZSSeries.tones[dark ? 'dark' : 'light'].split(' ').map(hex => '#' + hex));
  }
  const is = (t) => Object.hasOwn(views, t);
  const single = (t) =>
    ['gauge', 'polar', 'donut', 'rose', 'funnel', 'pack', 'calendar', 'histogram'].includes(t);
  const limit = (t) => (single(t) ? 1 : t === 'density' ? 2 : ['bubble', 'globe'].includes(t) ? 3 : TZSSeries.max);
  const minimum = (t) =>
    t === 'radar'
      ? 3
      : ['stream', 'bubble', 'mixed', 'parallel', 'network', 'globe', 'density'].includes(t)
        ? 2
        : 1;
  const mixed = (t) =>
    [
      'aurora',
      'comet',
      'mixed',
      'bubble',
      'parallel',
      'globe',
      'network',
      'density',
      'ribbon3d',
      'stars3d',
      'bars3d',
    ].includes(t);
  const oneUnit = (t) => !mixed(t) && !single(t);
  const d3Types = [
    'ridgeline',
    'histogram',
    'box',
    'radial',
    'calendar',
    'sunburst',
    'pack',
    'treemap',
    'density',
  ];
  const palette = (c, css) =>
    Array.from({ length: TZSSeries.max }, (_, i) => {
      const key = c.paint || 'court';
      const j = TZSSeries.tone(c, i);
      return key !== 'court' && Object.hasOwn(paints, key)
        ? paints[key][j]
        : css
          ? css.getPropertyValue('--color-' + j).trim()
          : `var(--color-${j})`;
    });
  const groupCache = new WeakMap(),
    checkCache = new WeakMap();
  function groups(d, legacy = false) {
    if (!legacy && groupCache.has(d)) return groupCache.get(d);
    const list = [];
    for (const [pi, p] of (d.report?.panels || []).entries())
      for (const [gi, g] of (p.groups || []).entries()) {
        list.push({ title: g.title, indices: g.indices.slice(), panelIndex: pi, groupIndex: gi });
      }
    const units = new Map();
    d.series.forEach((s, i) => {
      if (!units.has(s.unit)) units.set(s.unit, []);
      units.get(s.unit).push(i);
    });
    const size = legacy ? 9 : TZSSeries.max;
    for (const [unit, all] of units)
      for (const [i, indices] of TZSSeries.chunks(all, size).entries()) {
        if (list.some((g) => indices.join() === g.indices.join())) continue;
        list.push({
          title:
            (indices.length === 1 ? d.series[indices[0]].name : unit || '无单位') +
            ' · ' +
            indices.length +
            ' 项' +
            (all.length > size ? ' / ' + (i + 1) : ''),
          indices,
        });
      }
    const coords = d.series.slice(0, 2);
    if (coords.length === 2 && coordinates(coords)) {
      list.unshift({ title: '地理坐标', indices: d.series.slice(0, 3).map((_, i) => i), geo: true });
    }
    if (!legacy && Object.isFrozen(d)) groupCache.set(d, list);
    return list;
  }
  function coordinates(ss) {
    return /^(?:经度|lon|lng|longitude)$/i.test(ss[0].name) && /^(?:纬度|lat|latitude)$/i.test(ss[1].name);
  }
  function preferred(d, a = groups(d)) {
    if (a[0]?.geo) return 0;
    const card = project().cards.find((c) => c.dataId === d.id && TZSReports.group(c, d));
    const group =
      card && a.findIndex((g) => g.panelIndex === card.panelIndex && g.groupIndex === card.groupIndex);
    if (group >= 0) return group;
    let best = -1,
      index = 0;
    a.forEach((g, i) => {
      const count = g.indices.filter((k) => d.series[k].values.some(Number.isFinite)).length;
      if (count > best) {
        index = i;
        best = count;
      }
    });
    return index;
  }
  function check(type, d, keys, range = 0) {
    if (!Object.isFrozen(d)) return validate(type, d, keys, range);
    let cache = checkCache.get(d);
    if (!cache) checkCache.set(d, (cache = new Map()));
    const key = type + '|' + range + '|' + keys.join(',');
    if (cache.has(key)) return cache.get(key);
    const result = validate(type, d, keys, range);
    if (cache.size >= 192) cache.clear();
    cache.set(key, result);
    return result;
  }
  function validate(type, d, keys, range = 0) {
    if (!keys.length) return '请至少选择一列读数。';
    if (type === 'density' && keys.length !== 2) return '二维密度需要两列读数。';
    if (keys.length > limit(type) || keys.length < minimum(type))
      return (
        (views[type]?.[0] || '图表') +
        '需要' +
        (single(type) ? '一列' : minimum(type) + ' 至 ' + limit(type) + ' 列') +
        '读数。'
      );
    const ss = keys.map((k) => d.series[k]),
      units = new Set(ss.map((s) => s.unit));
    if (oneUnit(type) && units.size > 1) return '此图需要同单位的数据，请调整所选列。';
    if (type === 'mixed' && units.size > 2) return '柱线组合最多支持两种单位。';
    const from = range ? Math.max(0, d.x.length - range) : 0;
    const nonnegative = [
      'sankey',
      'chord',
      'pack',
      'sunburst',
      'treemap',
      'polar',
      'donut',
      'rose',
      'funnel',
      'stream',
    ].includes(type);
    if (nonnegative && ss.some((s) => s.values.some((v, i) => i >= from && v < 0)))
      return '所选范围含负数，可切换至折线、箱线或热力图。';
    if (!ss.some((s) => s.values.some((v, i) => i >= from && Number.isFinite(v))))
      return '所选范围暂无有效读数。';
    if (nonnegative && type !== 'stream' && !ss.some((s) => s.values.some((v, i) => i >= from && v > 0)))
      return '所选范围没有正值，无法显示权重。';
    if (['radar', 'parallel', 'bubble', 'stream', 'density'].includes(type)) {
      let prev = false;
      const ok = d.x.some((x, i) => {
        const full = i >= from && ss.every((s) => Number.isFinite(s.values[i]));
        const valid = full && (type !== 'stream' || prev);
        prev = full;
        return valid;
      });
      if (!ok)
        return type === 'stream' ? '请选择有相邻完整行的数值列。' : '这些列没有共同的完整行，请调整所选列。';
    }
    if (type === 'globe') {
      if (!coordinates(ss)) return '请依次选择名为「经度」「纬度」的两列，可选第三列作为大小。';
      if (
        !d.x.some(
          (_, i) =>
            i >= from &&
            ss
              .slice(0, 2)
              .every((s, j) => Number.isFinite(s.values[i]) && Math.abs(s.values[i]) <= (j ? 90 : 180))
        )
      )
        return '所选范围没有有效的经纬度坐标。';
    }
    if (type === 'network') {
      const usable = ss.some((a, j) =>
        ss.slice(j + 1).some((b) => {
          let n = 0,
            firstA,
            firstB,
            varyA = false,
            varyB = false;
          for (let i = from; i < d.x.length; i++) {
            const u = a.values[i],
              v = b.values[i];
            if (!Number.isFinite(u) || !Number.isFinite(v)) continue;
            if (!n) {
              firstA = u;
              firstB = v;
            }
            varyA ||= firstA !== u;
            varyB ||= firstB !== v;
            if (++n >= 3 && varyA && varyB) return true;
          }
          return false;
        })
      );
      if (!usable) return '相关网络需要至少两列有变化的读数，且有三条以上配对样本。';
    }
    if (type === 'calendar') {
      const days = new Set();
      for (let i = from; i < d.x.length; i++) {
        const match = String(d.x[i]).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ]|$)/);
        if (!match) return '日历需要 YYYY-MM-DD 格式的日期横轴。';
        const day = match
          .slice(1)
          .map((s) => s.padStart(2, '0'))
          .join('-');
        const ms = Date.parse(day + 'T00:00:00Z');
        if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== day)
          return '横轴含无效日期。';
        if (days.has(day)) return '一天有多条记录，可切换至热力矩阵。';
        days.add(day);
      }
    }
    return '';
  }
  function legend(c, d, hidden, interactive = true) {
    const colors = palette(c);
    return c.indices
      .map((k, i) => {
        const name = seriesLabel(d.series[k]);
        return `<button class="legend ${hidden.has(k) ? 'off' : ''}" ${interactive ? 'data-act="legend"' : 'tabindex="-1"'} aria-pressed="${!hidden.has(k)}" data-index="${k}" title="${esc(name)}${interactive && minimum(c.type) === 1 ? '　·　Shift 点击单看或恢复全部' : ''}"><b style="--tone:${colors[i]}"></b><span>${esc(name)}</span></button>`;
      })
      .join('');
  }
  function context(el, c, d, keys) {
    const css = getComputedStyle(el),
      token = (name) => css.getPropertyValue('--' + name).trim();
    const from = c.range ? Math.max(0, d.x.length - c.range) : 0;
    const colors = palette(c, css);
    const statistical = c.type === 'density' || c.type === 'histogram';
    const reportGroups = d.report ? groups(d).filter((g) => g.panelIndex != null) : [];
    const series = keys.map((k) => {
      const s = d.series[k],
        group = reportGroups.find((g) => g.indices.includes(k));
      const values = statistical && !from ? s.values : s.values.slice(from);
      return {
        key: k,
        name: s.name,
        unit: s.unit,
        values,
        color: colors[c.indices.indexOf(k)],
        notes:
          group && !statistical
            ? values.map((_, i) => TZSReports.cell(group, d, i + from, k)?.note || '')
            : [],
      };
    });
    const dark = el.closest('.pg-surface')
      ? el.closest('.pg-surface').dataset.dark === 'true'
      : !!el.closest('.ink-stage') || document.body.dataset.theme === 'night';
    return {
      type: c.type,
      x: statistical && !from ? d.x : d.x.slice(from),
      xLabel: d.xLabel,
      series,
      colors,
      dark,
      ink: token('ink'),
      muted: token('muted'),
      accent: token('accent'),
      grid: token('grid'),
      card: token('card'),
      motion: c.motion !== false && !matchMedia('(prefers-reduced-motion: reduce)').matches,
      compact: el.clientWidth < 480 || el.clientHeight < 200,
      showLabels: !!c.labels,
      glow: c.glow !== false,
    };
  }
  const mounted = new Map();
  function drop(el) {
    const entry = mounted.get(el);
    if (entry) {
      mounted.delete(el);
      entry.dispose?.();
    }
  }
  function sweep() {
    for (const el of mounted.keys())
      if (!el.isConnected) {
        observer.unobserve(el);
        bindings.delete(el);
        drop(el);
      }
  }
  new MutationObserver(sweep).observe(document.body, { childList: true, subtree: true });
  function message(el, str) {
    const p = document.createElement('div');
    p.className = 'viz-message';
    p.textContent = str;
    el.replaceChildren(p);
  }
  function draw(el, c, d, hidden = new Set(), force = false) {
    if (!el.isConnected || !el.clientWidth || !el.clientHeight) return;
    const size = el.clientWidth + 'x' + el.clientHeight;
    if (!force && mounted.get(el)?.size === size) return;
    sweep();
    drop(el);
    el.replaceChildren();
    const keys = c.indices.filter((k) => !hidden.has(k));
    const issue = !keys.length ? '点击上方图例恢复显示。' : check(c.type, d, keys, c.range);
    if (issue) {
      message(el, issue);
      mounted.set(el, { size });
      return issue;
    }
    try {
      const ctx = context(el, c, d, keys);
      const render =
        c.type === 'race'
          ? race
          : c.type === 'globe'
            ? TZSGeo.render
            : ['network', 'sankey', 'chord'].includes(c.type)
              ? TZSRelation.render
              : c.type.endsWith('3d')
                ? TZSSpace.render
                : d3Types.includes(c.type)
                  ? TZSD3.render
                  : TZSECharts.render;
      const dispose = render(el, ctx);
      mounted.set(el, { size, dispose });
    } catch (e) {
      console.error(e);
      const error = '图表暂时无法绘制，请更换图形或选择其他列。';
      message(el, error);
      mounted.set(el, { size });
      return error;
    }
  }
  // Non-dashboard hosts have a short life (new preview, modal close, stage change).
  const bindings = new WeakMap(),
    observer = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const args = bindings.get(target);
        if (args) draw(target, ...args);
      }
    });
  function mount(el, c, d, hidden = new Set()) {
    bindings.set(el, [c, d, hidden]);
    observer.observe(el);
    return draw(el, c, d, hidden, true);
  }
  function race(el, ctx) {
    let frame = ctx.x.length - 1,
      timer;
    const ss = ctx.series,
      stop = () => {
        clearInterval(timer);
        timer = 0;
      };
    const max = Math.max(...ss.map((s) => s.values.reduce((v, n) => Math.max(v, Math.abs(n || 0)), 0))) || 1;
    const neg = ss.some((s) => s.values.some((n) => n < 0));
    el.innerHTML = `<div class="v-rank"><div class="v-track">${ss.map((s, i) => `<div style="--tone:${s.color}" class="v-runner"><label title="${esc(s.name)}">${esc(s.name)}</label><span><i></i></span><b></b></div>`).join('')}</div><div class="v-play"><button aria-label="播放或暂停逐帧排名">▶</button><input aria-label="选择横轴位置" type="range" min="0" max="${frame}" value="${frame}"><span></span></div></div>`;
    const track = $('.v-track', el),
      slider = $('input', el),
      control = $('button', el),
      rows = $$('.v-runner', el);
    const height = Math.max(18, Math.min(46, track.clientHeight / rows.length));
    track.style.height = height * rows.length + 'px';
    function update(i) {
      frame = i;
      slider.value = i;
      $('.v-play span', el).textContent = String(ctx.x[i]) + (ss[0].unit ? ' · ' + ss[0].unit : '');
      const rank = ss
        .map((s, j) => j)
        .sort((j, k) => (ss[k].values[i] ?? -Infinity) - (ss[j].values[i] ?? -Infinity));
      rows.forEach((row, j) => {
        const v = ss[j].values[i],
          amount = (v / max) * (neg ? 50 : 100);
        const bar = $('i', row);
        row.style.height = height + 'px';
        row.style.transform = `translateY(${rank.indexOf(j) * height}px)`;
        row.style.transition = bar.style.transition = ctx.motion ? 'all .42s ease' : 'none';
        bar.style.left = (neg ? 50 + Math.min(0, amount) : 0) + '%';
        bar.style.width = Math.abs(amount) + '%';
        $('b', row).textContent = Number.isFinite(v) ? String(+v.toPrecision(5)) : '—';
        row.title =
          ss[j].name + ' · ' + (Number.isFinite(v) ? v + ss[j].unit : '缺测') + ' ' + (ss[j].notes[i] || '');
      });
    }
    const pause = () => {
      stop();
      control.textContent = '▶';
    };
    slider.oninput = () => {
      pause();
      update(+slider.value);
    };
    control.disabled = ctx.x.length < 2;
    control.onclick = () => {
      if (timer) return pause();
      control.textContent = 'Ⅱ';
      if (frame === ctx.x.length - 1) update(0);
      timer = setInterval(() => {
        if (!document.hidden && !document.body.classList.contains('taking'))
          update((frame + 1) % ctx.x.length);
      }, 1400);
    };
    update(frame);
    return stop;
  }
  return {
    is,
    views,
    paints,
    groups,
    preferred,
    limit,
    minimum,
    oneUnit,
    check,
    draw,
    mount,
    legend,
    palette,
  };
})();
