'use strict';
// All output is ordinary PageModel geometry and source references. Explanations
// and the profile exist only in the transient reader, never in a saved page.
const SmartLayout = (() => {
  const M = PageModel;
  const rowBox = (i, n, y, h) => [
    Math.round((i * 12) / n),
    y,
    Math.round(((i + 1) * 12) / n) - Math.round((i * 12) / n),
    h,
  ];
  function build(d, profile, index = profile.initial, skin = 'court') {
    const { axis, stats, rows } = profile;
    const g = profile.groups[index] || profile.groups[profile.initial];
    const all = g.indices;
    const useful = g.valid;
    const keys = useful
      .slice()
      .sort(
        (a, b) =>
          Number(stats[a].constant) - Number(stats[b].constant) ||
          Number(stats[a].sparse) - Number(stats[b].sparse) ||
          stats[b].count - stats[a].count
      );
    const key = keys[0],
      main = stats[key];
    const names = (k) => d.series[k].name;
    const pages = [],
      reasons = [];
    const separate = !g.sameUnit || g.kind === 'overview';
    const ordered = axis.ordered,
      geo = g.kind === 'geo';
    const big = rows * all.length > 12000;
    // Exotic IEEE-754 boundaries are representable in the source table but
    // unsafe for interpolating pixel scales in downstream chart libraries.
    const extreme = keys.some((k) => {
      const { min, max } = stats[k];
      return [min, max, max - min].some((v) => v !== 0 && (Math.abs(v) > 1e280 || Math.abs(v) < 1e-280));
    });
    const page = (name, subtitle) => {
      const p = M.sheet(name, skin);
      p.gap = 12;
      pages.push(p);
      add('banner', all, [0, 0, 12, 4], {
        title: M.capped(d.name),
        text: M.capped(
          [profile.groups.length > 1 ? g.title : '', subtitle].filter(Boolean).join('　·　'),
          1200
        ),
        size: 29,
      });
      return p;
    };
    function add(code, indices, [x, y, w, h], props = {}) {
      const q = M.component(code, { d, indices }, { x, y, w, h }, props);
      q.color %= 9;
      if (q.kind === 'chart') {
        q.glow = !big && M.skins[skin].dark;
        // Show complete geometry on first paint, including an occluded
        // WebView. Motion remains opt-in on a copy in the editor.
        q.motion = false;
        if (Visual.is(q.type)) {
          const error = Visual.check(q.type, d, q.indices);
          if (error) throw new Error(error);
        }
      }
      pages.at(-1).items.push(q);
      return q;
    }
    function chart(type, keys, box, title, color = 0, extra = {}) {
      return add(type, keys, box, { title: M.capped(title), color, ...extra });
    }
    const raw = (box, indices = all) => add('table', indices, box, { title: '原始明细', icon: 'table' });
    const summary = (box, indices = all) => add('profile', indices, box, { title: '统计摘要', color: 1 });
    const rank = (box, k, order = 'high', color = 0, title = '') =>
      add('rank', Array.isArray(k) ? k : [k], box, { title: M.capped(title || names(k)), order, color });
    const distribution = (box, k = key, color = 1) =>
      chart('histogram', [k], box, '读数分布', color, { labels: true });
    function trend(box, cols, color = 0, title = '') {
      const dots = cols.every((k) => stats[k].sparse || !stats[k].adjacent);
      const time = axis.kind === 'time';
      const type = dots
        ? 'scatter'
        : !big && axis.regular && rows <= 240 && cols.every((k) => !stats[k].missing)
          ? cols.length === 1 && stats[cols[0]].nonnegative
            ? 'aurora'
            : 'comet'
          : 'line';
      return chart(type, cols, box, title || (dots ? '实测点位' : time ? '变化趋势' : '序列变化'), color);
    }
    function indicators() {
      const cards = [];
      if (keys.length === 1) {
        if (ordered && main.last === rows - 1) cards.push([key, 'metric']);
        if (!main.constant && main.count >= 3) cards.push([key, 'mean']);
        if (!main.constant) cards.push([key, 'min'], [key, 'max']);
        if (cards.length < 4) cards.push([key, 'count']);
        if (cards.length < 3) cards.push([key, 'coverage']);
      } else {
        for (const k of keys.slice(0, 4)) {
          cards.push([k, ordered && stats[k].last === rows - 1 ? 'metric' : 'mean']);
        }
      }
      cards.forEach(([k, m], i) => {
        const isMetric = m === 'metric';
        add(isMetric ? 'metric' : 'stat', [k], rowBox(i, cards.length, 4, 5), {
          color: keys.length === 1 ? i : Math.max(0, useful.indexOf(k)) % 9,
          frame: 'tint',
          method: m,
          size: 29,
          icon: isMetric ? 'auto' : m === 'count' || m === 'coverage' ? 'data' : 'auto',
        });
      });
    }
    const explain = (title, body) => reasons.push({ title, body });
    const histogramOK = main && !main.constant && main.count >= 5 && !extreme;
    const shares = axis.kind === 'category' && !axis.duplicate && keys.length === 1 && main.share;
    const pair = g.pair;
    let details = true;
    if (!keys.length || extreme) {
      page('记录', !keys.length ? '标识与空列' : '读数与范围');
      raw([0, 4, 12, 19]);
      summary([0, 23, 12, 10]);
      details = false;
      explain(
        '保留原始记录',
        extreme
          ? '数值接近浮点边界，图形刻度容易失真，优先展示原值。'
          : '这组只有标识或空列，按导入顺序展示，标识不计算平均值。'
      );
    } else if (geo) {
      page('地理分布', '地理坐标');
      const size = all[2];
      const split = size != null && rows > 1;
      chart('globe', all, [0, 4, split ? 8 : 12, 18], '观测位置', 1);
      if (split) rank([8, 4, 4, 18], size);
      raw([0, 22, 12, 11]);
      explain(
        '以经纬度定位',
        '已识别 ' +
          profile.coord.valid +
          ' 对有效坐标。' +
          (profile.coord.invalid ? '超出范围的 ' + profile.coord.invalid + ' 对坐标仅在明细中保留。' : '') +
          (size != null ? '圆点大小对应「' + names(size) + '」。' : '拖动地球可查看不同地区。')
      );
      details = false;
    } else if (rows === 1) {
      page('快照', '单行读数');
      const perRow = keys.length <= 4 ? keys.length : Math.ceil(keys.length / Math.ceil(keys.length / 4));
      let y = 4;
      for (let i = 0; i < keys.length; i += perRow) {
        const subset = keys.slice(i, i + perRow);
        const h = keys.length === 1 ? 12 : keys.length <= 4 ? 8 : 6;
        subset.forEach((k, j) =>
          add('metric', [k], rowBox(j, subset.length, y, h), {
            frame: 'tint',
            color: i + j,
            size: keys.length === 1 ? 48 : 34,
            align: keys.length === 1 ? 'center' : 'left',
          })
        );
        y += h;
      }
      if (!separate && keys.length > 1) {
        rank([0, y, 7, Math.max(10, 30 - y)], useful, 'high', 1, '同单位对比');
        raw([7, y, 5, Math.max(10, 30 - y)]);
      } else raw([0, y, 12, Math.max(8, 21 - y)]);
      explain(
        '一行一张快照',
        '记录不足以判断走势，直接呈现本次读数。' +
          (separate ? '不同单位各自展示。' : '只在同单位指标之间比较大小。')
      );
      details = false;
    } else {
      const categorized = !ordered;
      const tooMany = rows > 16 || rows * keys.length > 64 || axis.duplicate > 0;
      if (axis.groupable) {
        page('分类汇总', '按「' + d.xLabel + '」分组　·　仅统计实测值');
        const height = Math.max(12, Math.min(20, 7 + 2 * axis.unique));
        add('breakdown', useful, [0, 4, 12, height], { title: M.capped(d.xLabel + ' · 分组统计'), color: 1 });
        raw([0, 4 + height, 12, 29 - height]);
        explain(
          '按重复标签分组',
          '横轴有 ' +
            axis.unique +
            ' 个类别，按首次出现的顺序展示。各列分别计算组内实测均值，行数包含缺测。单条对比与明细保留每条原始记录。'
        );
      }
      page(
        ordered ? '趋势总览' : axis.groupable ? '单条对比' : separate ? '综合概览' : '分类对比',
        ordered ? profile.label : axis.kind === 'unordered' ? '按原始行对比' : profile.label
      );
      indicators();
      if (separate) {
        // Each view gets its own scale. A common axis here would obscure
        // small signals or imply a comparison between incompatible units.
        const bins = [];
        for (const k of keys) {
          const family = profile.groups.find(
            (other) => other.kind === 'measure' && other.indices.includes(k)
          );
          const found = ordered && family && bins.find((b) => b.family === family);
          if (found) found.indices.push(k);
          else bins.push({ family, indices: [k] });
        }
        bins.slice(0, 2).forEach(({ indices }, i) => {
          const k = indices[0],
            box = rowBox(i, Math.min(2, bins.length), 9, 13);
          if (ordered)
            trend(box, indices, useful.indexOf(k), indices.length === 1 ? names(k) : '同单位趋势对比');
          else rank(box, k, tooMany ? 'high' : 'source', useful.indexOf(k));
        });
        summary([0, 22, 7, 11]);
        raw([7, 22, 5, 11]);
        explain(
          '分开坐标轴',
          '本组包含不同单位或数量级。选取有效记录较多的代表列，各自使用独立刻度。其他列可从指标分组进入。'
        );
      } else if (ordered && useful.length > 9) {
        trend([0, 9, 12, 16], useful);
        summary([0, 25, 6, 10]);
        raw([6, 25, 6, 10]);
        explain('同轴对照', '将 ' + useful.length + ' 列同单位读数铺满整行。点击图例显隐，按住 Shift 点击可单看一列，再次操作恢复全部。');
      } else if (ordered) {
        const sparse = keys.every((k) => stats[k].sparse || !stats[k].adjacent);
        const calendar = axis.calendar && rows <= 366 && !Visual.check('calendar', d, [key]);
        const smallGrid = keys.length > 1 && rows <= 90 && rows * keys.length <= 540;
        const compare = keys.length > 1 && keys.some((k) => stats[k].last === rows - 1);
        const box = keys.length > 1 && rows >= 5 && !big && keys.some((k) => stats[k].count >= 4);
        const side = compare || histogramOK || calendar;
        trend([0, 9, side ? 8 : 12, 13], useful);
        if (compare) rank([8, 9, 4, 13], useful, 'high', 1, '末行对比');
        else if (histogramOK) distribution([8, 9, 4, 13]);
        else if (calendar) chart('calendar', [key], [8, 9, 4, 13], '日历分布', 1);
        const useCalendar = calendar && (compare || histogramOK) && !smallGrid;
        if (smallGrid) chart('heat', useful, [0, 22, 7, 11], '指标热力', 1);
        else if (useCalendar) chart('calendar', [key], [0, 22, 7, 11], '日历分布', 1);
        else if (box) chart('box', useful, [0, 22, 7, 11], '分布范围', 1);
        else if (keys.length > 1) summary([0, 22, 7, 11]);
        if (smallGrid || useCalendar || box || keys.length > 1) raw([7, 22, 5, 11]);
        else raw([0, 22, 12, 11]);
        explain(
          sparse ? '只画实测点' : '沿横轴读趋势',
          sparse
            ? '相邻实测记录很少，使用散点保留间隔。'
            : '「' +
                d.xLabel +
                '」严格递增。' +
                (!axis.regular ? '采样间隔不均匀。' : '') +
                '缺测处断开，不插值。'
        );
        if (compare) explain('比较最后一行', '只对比末行同单位的有效项，缺测不会用上一行替代。');
      } else {
        const bar = !tooMany;
        if (bar) {
          chart('bar', useful, [0, 9, 8, 13], '分类读数', 0);
          if (shares) {
            chart('donut', [key], [8, 9, 4, 13], '构成占比', 1);
            explain(
              '按份额展示',
              '字段名表明它是份额，各项完整且非负，合计接近 100% 或 1。环形图按各项相对大小分配角度。'
            );
          } else if (histogramOK) distribution([8, 9, 4, 13]);
          else rank([8, 9, 4, 13], key, 'high', 1);
        } else {
          rank([0, 9, 6, 13], key, 'high', 0);
          if (keys.length > 1) rank([6, 9, 6, 13], keys[1], 'high', 1);
          else if (histogramOK) distribution([6, 9, 6, 13]);
          else rank([6, 9, 6, 13], key, 'low', 1);
        }
        if (keys.length > 1 && !big && rows >= 5 && keys.some((k) => stats[k].count >= 4))
          chart('box', useful, [0, 22, 7, 11], '分布范围', 2);
        else summary([0, 22, 7, 11]);
        raw([7, 22, 5, 11]);
        explain(
          '按类别比较',
          axis.kind === 'unordered'
            ? '横轴重复或未递增，保留原行，不连成趋势。'
            : '分类之间没有连续时间关系，采用零基线对比大小。'
        );
        if (tooMany)
          explain(
            '按单条记录排序',
            '单条对比的条形图最多列出 8 项，相同值按原行顺序显示。重复类别按行分别比较。'
          );
      }
      if (categorized && keys.length > 2 && tooMany) {
        for (let j = 2; j < keys.length; j += 4) {
          const part = keys.slice(j, j + 4);
          page('更多对比' + (keys.length > 6 ? ' ' + (1 + (j - 2) / 4) : ''), '各列独立排名');
          for (let i = 0; i < part.length; i++) {
            const total = part.length > 2 ? 2 : part.length;
            const box = rowBox(
              i % 2,
              part.length === 3 && i === 2 ? 1 : total,
              4 + Math.floor(i / 2) * 14,
              part.length > 2 ? 14 : 23
            );
            rank(box, part[i], 'high', useful.indexOf(part[i]));
          }
        }
      }
      if (pair) {
        page('关联分析', '仅比较同一行的有效记录');
        const pairKeys = [pair.a, pair.b];
        const network = keys.length >= 3 && !big && !Visual.check('network', d, keys);
        const dense = pair.n > 900 || rows > 12000;
        chart(
          dense ? 'density' : 'bubble',
          pairKeys,
          [0, 4, network ? 7 : 12, 17],
          names(pair.a) + ' × ' + names(pair.b),
          1
        );
        if (dense)
          explain(
            '合并重叠点',
            '按横纵坐标划分网格，统计每格的全部成对实测记录，以对数色阶同时展示稀疏区和高密度区。'
          );
        if (network) chart('network', useful, [7, 4, 5, 17], '相关网络');
        if (!big && keys.length > 2 && !Visual.check('parallel', d, useful)) {
          chart('parallel', useful, [0, 21, 7, 12], '各列独立刻度');
          raw([7, 21, 5, 12], pairKeys);
        } else {
          summary([0, 21, 7, 12], pairKeys);
          raw([7, 21, 5, 12], pairKeys);
        }
        explain(
          '配对观察',
          '「' +
            names(pair.a) +
            '」与「' +
            names(pair.b) +
            '」有 ' +
            pair.n +
            ' 条共同记录，Pearson r = ' +
            pair.r.toFixed(3) +
            '。按相关强度和样本覆盖率选取，相关不代表因果。'
        );
      }
    }
    if (g.missing)
      explain(
        '按实测值统计',
        '本组有 ' +
          g.missing.toLocaleString('zh-CN') +
          ' 个缺测单元格。均值、极值和关联仅使用实测值，完整率为有效条数占全部行的比例。'
      );
    if (g.sameUnit && keys.length > 1 && !d.series[key].unit && g.kind !== 'geo')
      explain('核对量纲', '这些列未提供单位。同轴只作数值对照，指标量纲不同时可按 ⌘F 单独查看。');
    if (big && ordered && keys.length)
      explain(
        '大表绘制',
        '按图宽保留区间首尾、最高和最低实测点，缺测处不补线。拖动选区可放大，完整原值保留在明细里。'
      );
    if (g.kind === 'report')
      explain('沿用报告分组', '使用来源提供的指标组。未把报告中的试算点纳入实测统计。');
    const panels = (d.report?.panels || [])
      .map((p, i) => (p.kind !== 'trend' ? i : null))
      .filter((i) => i !== null);
    for (let i = 0; i < panels.length; i += 2) {
      page('报告附表' + (panels.length > 2 ? ' ' + (1 + i / 2) : ''), '来源报告');
      const part = panels.slice(i, i + 2);
      part.forEach((panel, j) =>
        add('report', all, [0, 4 + j * 15, 12, part.length === 1 ? 26 : 15], { panel })
      );
    }
    if (details) {
      page('数据明细', '统计与原始记录');
      const h = Math.min(16, Math.max(8, 5 + all.length * 1.5)) | 0;
      summary([0, 4, 12, h]);
      raw([0, 4 + h, 12, 29 - h]);
    }
    if (pages.length > PageGrid.maxPages || pages.some((p) => !PageGrid.valid(p.items)))
      throw Error('自动排版出现冲突，请改用数据明细。');
    return { book: { pages, active: pages[0].id }, reasons };
  }
  return Object.freeze({ build });
})();
