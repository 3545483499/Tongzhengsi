'use strict';
// A page keeps only the two references. Each preview or refresh resolves them
// against the current project's original tables, never a rendered series.
const TZSXYData = (() => {
  const finite = Number.isFinite;
  const text = v => finite(v) ? String(v) : typeof v === 'string' && v.trim() ? v : '';
  const decimal = /^[+-]?(?:(?:0|[1-9]\d*)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

  function kindOf(value) {
    if (finite(value)) return 'number';
    if (/^\d{4}-\d\d-\d\d$/.test(value) && finite(Date.parse(value)) &&
        new Date(value).toISOString().slice(0, 10) === value) return 'date';
    // Keep padded codes and large identifiers as text, including in tooltips.
    if (decimal.test(value)) {
      const n = Number(value);
      if (finite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER &&
          (n !== 0 || !/[1-9]/.test(value.split(/[eE]/)[0]))) return 'number';
    }
    return 'category';
  }

  function firstColumnKind(values) {
    let kind;
    for (const v of values) {
      if (!text(v)) continue;
      const next = kindOf(v);
      if (next === 'category' || (kind && kind !== next)) return 'category';
      kind = next;
    }
    return kind || 'category';
  }

  function resolve(datasets, ref) {
    if (typeof ref?.dataId !== 'string' || !ref.dataId || !Number.isInteger(ref.index)) return null;
    const matches = datasets.filter(d => d?.id === ref.dataId);
    const d = matches[0], k = ref.index;
    if (matches.length !== 1 || !Array.isArray(d.x) || !Array.isArray(d.series) ||
        k < -1 || k >= d.series.length) return null;
    const source = d.name || '未命名数据';
    if (k === -1) {
      const label = d.xLabel || '首列';
      const suffix = /(?:\(([^()]+)\)|（([^（）]+)）|\[([^\[\]]+)\]|【([^【】]+)】)$/.exec(label);
      const name = suffix?.index ? label.slice(0, suffix.index).trim() : label;
      const unit = suffix?.index ? suffix.slice(1).find(Boolean).trim() : '';
      return { d, values: d.x, first: true, meta: { name, unit, source, kind: firstColumnKind(d.x) } };
    }
    const s = d.series[k];
    if (!Array.isArray(s?.values) || s.values.length !== d.x.length) return null;
    return { d, values: s.values, first: false,
      meta: { name: s.name, unit: s.unit || '', source, kind: 'number' } };
  }

  function read(axis, i) {
    const v = axis.values[i];
    if (!axis.first) return finite(v) ? v : null;
    if (!text(v)) return null;
    return axis.meta.kind === 'number' ? Number(v) : String(v);
  }

  // Match by the exact key text, independent of the plotted coordinates.
  // 0 means absent, -1 ambiguous, positive values are Y row numbers plus one.
  // Check both complete tables before applying a window to X. Narrowing the
  // range must never turn a duplicated key into an apparently unique one.
  function joinRows(xs, ys) {
    const rows = new Map(), match = new Int32Array(xs.length);
    for (let i = 0; i < xs.length; i++) {
      const key = text(xs[i]);
      if (!key) continue;
      const prior = rows.get(key);
      if (prior === undefined) rows.set(key, i);
      else match[prior] = match[i] = -1;
    }
    for (let j = 0; j < ys.length; j++) {
      const i = rows.get(text(ys[j]));
      if (i !== undefined) match[i] = match[i] ? -1 : j + 1;
    }
    return match;
  }

  // The picker requests availability for every possible replacement axis.
  // Calculate it in the same pass, with the same row match and missing rules.
  function tally(d, row, counts) {
    if (text(d.x[row])) counts[0]++;
    for (let k=0;k<d.series.length;k++) {
      if (finite(d.series[k].values[row])) counts[k+1]++;
    }
  }
  function build(datasets, axes, range = 0, showCounts = false) {
    const result = {
      axes: [], points: [], total: 0, missing: 0, unmatched: 0, ambiguous: 0, cross: false, error: '',
    };
    const fail = error => ({ ...result, error });
    if (!Array.isArray(datasets) || !Array.isArray(axes) || axes.length !== 2)
      return fail('请分别选择 X 轴和 Y 轴的来源与列。');
    if (!Number.isSafeInteger(range) || range < 0) return fail('显示行数应为非负整数。');
    const a = resolve(datasets, axes[0]), b = resolve(datasets, axes[1]);
    if (!a || !b) return fail('所选数据源或列已不可用，请重新选择坐标轴。');
    const duplicate = a.d === b.d && axes[0].index === axes[1].index;
    if (duplicate && !showCounts) return fail('请选择两个不同的列。');
    if (showCounts) result.counts = [a,b].map(c => new Uint32Array(c.d.series.length+1));
    result.axes = [a.meta, b.meta];
    result.cross = a.d !== b.d;
    const n = a.d.x.length;
    result.total = range ? Math.min(n, range) : n;
    const rows = result.cross && result.total ? joinRows(a.d.x, b.d.x) : null;
    for (let i = n - result.total; i < n; i++) {
      if (rows && rows[i] <= 0) {
        if (rows[i] === 0) result.unmatched++;
        else result.ambiguous++;
        continue;
      }
      const j = rows ? rows[i] - 1 : i;
      const x = read(a, i), y = read(b, j);
      if (showCounts) {
        if (y !== null) tally(a.d,i,result.counts[0]);
        if (x !== null) tally(b.d,j,result.counts[1]);
        if (duplicate) continue;
      }
      if (x === null || y === null) result.missing++;
      else result.points.push({ x, y, i, j, label: text(a.d.x[i]) });
    }
    if (duplicate) return { ...fail('请选择两个不同的列。'), axes:[] };
    if (!result.total) return fail('X 轴来源暂时没有记录。');
    if (!result.points.length) return fail(result.missing
      ? '配对记录均有缺测，请更换列或扩大显示范围。'
      : '两份数据没有可唯一配对的首列值，请检查首列或选择同一张表。');
    return result;
  }
  return Object.freeze({ build });
})();
if (typeof module !== 'undefined' && module.exports) module.exports = TZSXYData;
