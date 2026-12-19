'use strict';
// Derived values are read straight from a snapshot. The page document holds
// only a method/order and field references, never computed or editable cells.
const InsightCharts = (() => {
  const methods = { mean: '平均值', min: '最小值', max: '最大值', count: '有效记录', coverage: '完整率' };
  const orders = { high: '从高到低', low: '从低到高', source: '原始顺序' };
  const finite = Number.isFinite;
  const num = (v) =>
    !finite(v)
      ? '—'
      : v !== 0 && (Math.abs(v) >= 1e8 || Math.abs(v) < 0.0001)
        ? v.toExponential(4)
        : String(+v.toPrecision(7));
  const summary = (d, i) => TZSInsights.peek(d)?.stats[i] || TZSInsights.summary(d.series[i]);
  function stat(q, d, mark, raw) {
    const k = q.indices[0],
      s = d.series[k],
      a = summary(d, k),
      m = q.method;
    const coverage = m === 'coverage',
      count = m === 'count',
      n = d.x.length;
    const val = coverage ? (100 * a.count) / n : a[m];
    const unit = coverage ? '%' : count ? '行' : s.unit;
    const label = esc(PageModel.titleFor(q)),
      name = esc(seriesLabel(s));
    const at = a[m + 'At'];
    const caption = at >= 0 ? d.x[at] : count ? '共 ' + n + ' 行' : a.count + ' / ' + n + ' 行';
    const full = esc((val ?? '缺测') + ' ' + unit);
    const v = coverage ? String(+val.toFixed(2)) : num(val);
    return `<div class="pg-metric-title"><label title="${label}">${mark}<span>${label}</span></label>${raw}</div>
      <div class="pg-stat"><strong title="${full}">${v}<small>${esc(unit)}</small></strong><span class="si-method">${methods[m]}</span></div>
      <div class="pg-meta"><span title="${name}">${q.title ? name : '全部记录'}</span><span title="${esc(caption)}">${esc(caption)}</span></div>`;
  }
  function profile(q, d) {
    const cell = (v, text = num(v)) => `<td title="${esc(v ?? '缺测')}">${esc(text)}</td>`;
    return `<div class="pg-table-scroll si-summary"><table><thead><tr><th>指标</th><th>有效</th><th>缺测</th><th>最小值</th><th>平均值</th><th>最大值</th></tr></thead>
    <tbody>${q.indices
      .map((k) => {
        const a = summary(d, k),
          label = seriesLabel(d.series[k]);
        const pct = (a.count * 100) / d.x.length;
        return `<tr><td title="${esc(label)}">${esc(label)}</td><td class="si-count" style="--share:${pct}%">${a.count}</td>
        <td class="${a.missing ? 'si-missing' : ''}">${a.missing}</td>${a.identifier ? '<td colspan="3" class="si-id">标识列</td>' : cell(a.min) + cell(a.mean) + cell(a.max)}</tr>`;
      })
      .join('')}</tbody></table></div>
    <div class="si-caption">${icon('lock', 12)} 全部 ${d.x.length.toLocaleString('zh-CN')} 行 · 缺测不参与计算</div>`;
  }
  function breakdown(q, d) {
    const groups = TZSInsights.buckets(d);
    if (!groups)
      return '<div class="viz-message">首列需要有重复的分类标签，共 2 至 60 类。可改用统计摘要。</div>';
    const m = q.method;
    const rate = m === 'coverage';
    const count = m === 'count';
    const columns = q.indices.map((k, i) => {
      const identifier = summary(d, k).identifier;
      const values = groups.map((row) => {
        const cell = row.cells[k];
        return rate ? (100 * cell.count) / row.total : identifier && !count ? null : cell[m];
      });
      const name = rate || count ? d.series[k].name : seriesLabel(d.series[k]);
      const extent = rate ? 100 : Math.max(0, ...values.filter(finite).map(Math.abs)) || 1;
      const digits = Math.max(
        3,
        ...values.map((v) => (rate ? String(+v.toFixed(2)).length + 2 : num(v).length))
      );
      const scale = values.filter(finite).map((v) => v / extent);
      const lo = Math.min(0, ...scale),
        hi = Math.max(0, ...scale);
      const x = (v) => (100 * (v / extent - lo)) / (hi - lo || 1);
      return {
        k,
        values,
        name,
        x,
        identifier,
        digits,
        tone: 'var(--color-' + TZSSeries.tone(q, i) + ')',
      };
    });
    const head = columns.map((c) => `<th title="${esc(c.name)}">${esc(c.name)}</th>`).join('');
    const body = groups
      .map((row, i) => {
        const cells = columns
          .map(({ k, values, x, tone, identifier, digits }) => {
            const cell = row.cells[k],
              v = values[i];
            if (!finite(v)) return `<td class="si-id">${identifier ? '标识列' : '—'}</td>`;
            const start = Math.min(x(0), x(v)),
              width = Math.abs(x(v) - x(0));
            const label = rate ? String(+v.toFixed(2)) + '%' : num(v);
            const hint =
              methods[m] +
              ' ' +
              v +
              (rate ? '%' : count ? ' 行' : ' ' + d.series[k].unit) +
              ' · 有效 ' +
              cell.count +
              ' / ' +
              row.total;
            return `<td title="${esc(hint)}"><div class="si-cell-bar"><i style="--baseline:${x(0)}%"><b style="left:${start}%;width:${width}%;background:${v < 0 ? 'var(--accent)' : tone}"></b></i><span style="width:${digits}ch">${label}</span></div></td>`;
          })
          .join('');
        return `<tr><td title="${esc(row.caption)}">${esc(row.caption)}</td><td>${row.total}</td>${cells}</tr>`;
      })
      .join('');
    return `<div class="si-agg-info"><strong>${methods[m]}</strong>${groups.length} 类　·　${d.x.length.toLocaleString('zh-CN')} 行　·　条长在同一列内可比</div>
      <div class="pg-table-scroll si-aggregate"><table><thead><tr><th>${esc(d.xLabel)}</th><th>行数</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  // Stable top-k selection. Travel the column once. At most k entries are
  // retained, even when the file has 100,000 categories.
  const ranks = new WeakMap();
  function ranked(q, d) {
    const one = q.indices.length === 1,
      cache = Object.isFrozen(d);
    let saved = cache && ranks.get(d);
    const key = q.order + ':' + q.indices.join(',');
    if (saved?.has(key)) return saved.get(key);
    const s = d.series[q.indices[0]],
      n = one ? d.x.length : q.indices.length;
    let count = 0;
    const list = [],
      cap = 8;
    const ahead = q.order === 'high' ? (a, b) => a > b : q.order === 'low' ? (a, b) => a < b : () => false;
    for (let i = 0; i < n; i++) {
      const v = one ? s.values[i] : d.series[q.indices[i]].values.at(-1);
      if (!finite(v)) continue;
      count++;
      let pos = list.length;
      while (pos && ahead(v, list[pos - 1].value)) pos--;
      if (pos >= cap) continue;
      list.splice(pos, 0, { i, value: v, label: one ? d.x[i] : d.series[q.indices[i]].name });
      if (list.length > cap) list.pop();
    }
    const result = { list, count, one, n };
    if (cache) {
      if (!saved) ranks.set(d, (saved = new Map()));
      if (saved.size >= 128) saved.delete(saved.keys().next().value);
      saved.set(key, result);
    }
    return result;
  }
  function rank(q, d) {
    if (new Set(q.indices.map((i) => d.series[i].unit)).size > 1)
      return '<div class="viz-message">请选择相同单位的指标进行对比。</div>';
    const { list, count, n, one } = ranked(q, d),
      s = d.series[q.indices[0]];
    if (!count) return '<div class="viz-message">暂无可比较的有效读数。</div>';
    const extent = Math.max(...list.map((r) => Math.abs(r.value))) || 1;
    const norm = list.map((r) => r.value / extent);
    const min = Math.min(0, ...norm),
      max = Math.max(0, ...norm);
    const x = (v) => (100 * (v - min)) / (max - min || 1);
    const origin = x(0);
    const caption =
      (one ? seriesLabel(s) : '末行 ' + d.x.at(-1) + (s.unit ? ' · ' + s.unit : '')) +
      ' · ' +
      orders[q.order] +
      ' · 显示 ' +
      list.length +
      '/' +
      count +
      ' 项' +
      (count < n ? ' · 缺测 ' + (n - count) + ' 项' : '');
    const short =
      (one ? seriesLabel(s) : String(d.x.at(-1)) + (s.unit ? ' · ' + s.unit : '')) +
      ' · ' +
      (count > list.length
        ? (q.order === 'low' ? '最低 ' : q.order === 'high' ? '最高 ' : '前 ') + list.length + ' 项'
        : count + ' 项') +
      (count < n ? ' · 缺测 ' + (n - count) : '');
    const digits = Math.max(6, ...list.map((row) => num(row.value).length));
    return `<div class="si-rank" style="--origin:${origin}%;--digits:${digits}ch">${list
      .map(({ i, value, label }, j) => {
        const start = Math.min(origin, x(norm[j])),
          width = Math.abs(x(norm[j]) - origin);
        const tip = (one ? '第 ' + (i + 1) + ' 行 · ' : '') + label + '　' + value + ' ' + s.unit;
        return `<div class="si-rank-line" title="${esc(tip)}" aria-label="${esc(tip)}"><span>${esc(label)}</span>
        <i><b class="${value < 0 ? 'si-negative' : ''}" style="left:${start}%;width:${width}%"></b></i>
        <strong>${num(value)}</strong></div>`;
      })
      .join('')}</div><div class="si-caption" title="${esc(caption)}">${esc(short)}</div>`;
  }
  return Object.freeze({ stat, rank, ranked, profile, breakdown, orders, methods, num });
})();
