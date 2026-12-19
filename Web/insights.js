'use strict';
// Analyze immutable snapshots. The profile is ephemeral, never serialized into
// the dashboard, the user's page files, or an import receipt.
((root) => {
  const memo = new WeakMap(),
    pending = new WeakMap(),
    axes = new WeakMap(),
    grouped = new WeakMap(),
    seriesMemo = new WeakMap();
  const finite = Number.isFinite,
    interval = 4096;
  const labels = {
    time: '时间序列',
    period: '分期记录',
    clock: '日内时刻',
    numeric: '连续数轴',
    category: '分类记录',
    unordered: '非递增记录',
    single: '单行快照',
  };
  const labelID = (s) =>
    /(?:编号|编码|代码|代号|序号|学号|工号|邮编|车牌号|身份证号(?:码)?|证件号(?:码)?|手机号(?:码)?|电话号码|订单号|账号|卡号|合同号|批次号|序列号|单号|(?:^|[^a-z])(?:id|code|zip|uuid|index|sku)|^(?:order|user|item|product|customer|device|member|employee|student|account|site|sample)(?:id|code)|^(?:phone|telephone|barcode|postcode|zipcode|postal_code|serial_number))$/i.test(
      String(s).trim()
    );
  const longitude = (s) => /^(?:经度|lon|lng|longitude)$/i.test(s);
  const latitude = (s) => /^(?:纬度|lat|latitude)$/i.test(s);
  const magnitude = (q) => Math.max(Math.abs(q.min || 0), Math.abs(q.max || 0));
  function datePart(v) {
    if (typeof v !== 'string') return null;
    let m =
      /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})((?:[ T].*)?)$/.exec(v) ||
      /^(\d{4})年(\d{1,2})月(\d{1,2})日((?: .*)?)$/.exec(v);
    if (!m) return null;
    const y = +m[1],
      mo = +m[2],
      day = +m[3],
      t = Date.UTC(y, mo - 1, day),
      z = new Date(t);
    if (!finite(t) || z.getUTCFullYear() !== y || z.getUTCMonth() !== mo - 1 || z.getUTCDate() !== day)
      return null;
    const iso = m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    const n = m[4] ? Date.parse(iso + 'T' + m[4].slice(1)) : t;
    return finite(n) ? { n, day: t, plain: !m[4] } : null;
  }
  function periodPart(v) {
    if (typeof v !== 'string') return null;
    const m = /^(\d{4})(?:年|[-/])(\d{1,2})(?:月)?$/.exec(v);
    if (m && +m[2] > 0 && +m[2] <= 12) return { n: 12 * +m[1] + +m[2] - 1, family: 'month' };
    const q = /^(\d{4})[ /-]*Q([1-4])$/i.exec(v) || /^(\d{4})年?第?([1-4一二三四])季度?$/.exec(v);
    if (q) return { n: 4 * +q[1] + (+q[2] || '一二三四'.indexOf(q[2]) + 1) - 1, family: 'quarter' };
    const year = /^([12]\d{3})年?$/.exec(v);
    if (year) return { n: +year[1], family: 'year' };
    const clock = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d(?:\.\d+)?))?$/.exec(v);
    if (clock) return { n: +clock[1] * 3600 + +clock[2] * 60 + Number(clock[3] || 0), family: 'clock' };
    return null;
  }
  function* classify(d) {
    const n = d.x.length;
    const first = d.x[0],
      // An acquisition index can be a real horizontal axis. It must still
      // pass the strict numeric, increasing-order checks below.
      id = labelID(d.xLabel) && !(finite(first) &&
        /^(?:采样(?:点)?序号|采样索引|样本索引|sample[ _-]?index)$/i.test(d.xLabel));
    const nominal =
      id ||
      /^(?:分类|类别|组别|站点|区域|地区|省份|城市|部门|车间|设备|型号|门店|渠道|状态|品类|category|site|station|region|city|store|status|department)$/i.test(
        d.xLabel
      );
    // Eight-digit codes are dates only when the source says so.
    const compact = /日期|年月日|(?:^|[ _-])date(?:$|[ _-])/i.test(d.xLabel) && /^\d{8}$/.test(first);
    const dateOf = compact
      ? (value) => datePart(String(value).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'))
      : datePart;
    const start = nominal ? null : dateOf(first);
    if (n === 1)
      return {
        kind: 'single',
        ordered: false,
        regular: false,
        calendar: false,
        duplicate: 0,
        unique: 1,
        positions: start ? new Float64Array([start.n]) : null,
        singleDate: Boolean(start),
      };
    let kind = nominal
      ? 'category'
      : finite(first) && !compact
        ? 'numeric'
        : start
          ? 'time'
          : periodPart(first)
            ? 'period'
            : 'category';
    const family = kind === 'period' ? periodPart(first)?.family : null;
    const positions = kind === 'time' || kind === 'period' ? new Float64Array(n) : null;
    let prev,
      step,
      minStep = Infinity,
      maxStep = 0,
      ordered = true,
      plain = true,
      days = true,
      priorDay,
      duplicate = 0;
    const seen = new Set();
    for (let i = 0; i < n; i++) {
      if (i && i % interval === 0) yield;
      const raw = d.x[i],
        label = raw;
      if (seen.has(label)) duplicate++;
      else seen.add(label);
      if (kind === 'category') continue;
      let v = raw;
      if (kind === 'time') {
        const part = dateOf(raw);
        if (!part) {
          kind = 'category';
          continue;
        }
        v = part.n;
        plain &&= part.plain;
        if (priorDay != null && priorDay >= part.day) days = false;
        priorDay = part.day;
      } else if (kind === 'period') {
        const part = periodPart(raw);
        if (!part || part.family !== family) {
          kind = 'category';
          continue;
        }
        v = part.n;
      }
      if (!finite(v)) {
        kind = 'category';
        continue;
      }
      if (positions) positions[i] = v;
      if (i) {
        step = v - prev;
        ordered &&= step > 0 && finite(step);
        minStep = Math.min(minStep, step);
        maxStep = Math.max(maxStep, step);
      }
      prev = v;
    }
    if (kind !== 'category' && !ordered) kind = 'unordered';
    if (kind === 'period' && family === 'clock') kind = 'clock';
    ordered = ['time', 'period', 'numeric', 'clock'].includes(kind);
    return {
      kind,
      ordered,
      regular: ordered && maxStep <= minStep * 1.000001,
      positions: ordered ? positions : null,
      daily: kind === 'time' && minStep === 86400000 && maxStep === minStep,
      calendar:
        kind === 'time' &&
        days &&
        plain &&
        n >= 7 &&
        n <= 1462 &&
        positions[n - 1] - positions[0] <= 1461 * 86400000,
      duplicate,
      unique: seen.size,
      groupable: !id && kind === 'category' && duplicate > 0 && seen.size >= 2 && seen.size <= 60,
    };
  }
  function* axisFor(d) {
    if (axes.has(d)) return axes.get(d);
    const result = yield* classify(d);
    if (Object.isFrozen(d)) axes.set(d, result);
    return result;
  }
  // The same spacing must be used on a freshly launched saved page and in
  // the live smart reader. Reading an axis never requires computing pairs.
  function axis(d) {
    const it = axisFor(d);
    let step = it.next();
    while (!step.done) step = it.next();
    return step.value;
  }
  function nextMean(mean, value, count) {
    const delta = value - mean;
    return finite(delta) ? mean + delta / count : mean * ((count - 1) / count) + value / count;
  }
  // Exact categorical roll-ups. Keys retain their original type and order.
  // Limit cardinality so the matrix remains readable and its memory bounded.
  function* bucketScan(d, a) {
    if (!a.groupable) return null;
    if (grouped.has(d)) return grouped.get(d);
    const entries = new Map();
    for (let i = 0; i < d.x.length; i++) {
      if (i && i % interval === 0) yield;
      const key = d.x[i];
      if (!entries.has(key))
        entries.set(key, {
          label: key,
          total: 0,
          cells: d.series.map(() => ({ count: 0, mean: null, min: null, max: null })),
        });
      entries.get(key).total++;
    }
    const labels = new Map();
    for (const row of entries.values()) {
      const t = String(row.label);
      labels.set(t, (labels.get(t) || 0) + 1);
    }
    for (const row of entries.values()) {
      row.caption = String(row.label);
      if (labels.get(row.caption) > 1) row.caption += finite(row.label) ? '（数字）' : '（文本）';
    }
    for (let j = 0; j < d.series.length; j++) {
      const data = d.series[j].values;
      for (let i = 0; i < data.length; i++) {
        if (i && i % interval === 0) yield;
        const v = data[i];
        if (!finite(v)) continue;
        const c = entries.get(d.x[i]).cells[j];
        c.mean = nextMean(c.mean ?? 0, v, ++c.count);
        if (c.min == null || c.min > v) c.min = v;
        if (c.max == null || c.max < v) c.max = v;
      }
      yield;
    }
    const result = [...entries.values()];
    if (Object.isFrozen(d)) grouped.set(d, result);
    return result;
  }
  function buckets(d) {
    if (grouped.has(d)) return grouped.get(d);
    const it = bucketScan(d, axis(d));
    let step = it.next();
    while (!step.done) step = it.next();
    return step.value;
  }
  function* column(s, buffer) {
    if (!buffer && Object.isFrozen(s) && seriesMemo.has(s)) return seriesMemo.get(s);
    const a = s.values;
    let count = 0,
      missing = 0,
      min = Infinity,
      max = -Infinity,
      minAt = -1,
      maxAt = -1,
      first = -1,
      last = -1;
    let transitions = 0,
      adjacent = 0,
      mean = 0,
      prev = null;
    let nonnegative = true;
    for (let i = 0; i < a.length; i++) {
      if (i && i % interval === 0) yield;
      const v = a[i];
      if (buffer) buffer[i] = finite(v) ? v : NaN;
      if (!finite(v)) {
        missing++;
        prev = null;
        continue;
      }
      if (v < min) {
        min = v;
        minAt = i;
      }
      if (v > max) {
        max = v;
        maxAt = i;
      }
      if (v < 0) nonnegative = false;
      if (prev !== null) {
        adjacent++;
        if (prev !== v) transitions++;
      }
      if (first === -1) first = i;
      last = i;
      prev = v;
      count++;
      mean = nextMean(mean, v, count);
    }
    const share = !!(
      count === a.length &&
      count >= 2 &&
      count <= 12 &&
      nonnegative &&
      min !== max &&
      /份额|占比|比重|构成比|(?:^|[ _])share(?:$|[ _])/i.test(s.name) &&
      (Math.abs(mean * count - 100) <= 0.05 || (!s.unit && Math.abs(mean * count - 1) <= 0.0005))
    );
    const info = {
      min: count ? min : null,
      max: count ? max : null,
      mean: count ? mean : null,
      first,
      last,
      minAt,
      maxAt,
      count,
      missing,
      adjacent,
      transitions,
      nonnegative,
      share,
      constant: count > 0 && min === max,
      sparse: count < a.length * 0.55,
      identifier: labelID(s.name),
    };
    if (Object.isFrozen(s)) seriesMemo.set(s, info);
    return info;
  }
  function summary(s) {
    const it = column(s);
    let r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  }
  function* coordinates(d) {
    const x = d.series.findIndex((s) => longitude(s.name)),
      y = d.series.findIndex((s) => latitude(s.name));
    if (x < 0 || y < 0) return null;
    let valid = 0,
      invalid = 0;
    for (let i = 0; i < d.x.length; i++) {
      if (i && i % interval === 0) yield;
      const lon = d.series[x].values[i],
        lat = d.series[y].values[i];
      if (!finite(lon) || !finite(lat)) continue;
      if (Math.abs(lon) <= 180 && Math.abs(lat) <= 90) valid++;
      else invalid++;
    }
    return { x, y, valid, invalid };
  }
  function split(list, cap) {
    if (!list.length) return [];
    const count = Math.ceil(list.length / cap),
      out = [];
    for (let i = 0; i < count; i++)
      out.push(
        list.slice(Math.round((i * list.length) / count), Math.round(((i + 1) * list.length) / count))
      );
    return out;
  }
  function partition(d, stats, coord, axis) {
    const groups = [],
      assigned = new Set();
    const add = (kind, keys, title, extra = {}) => {
      if (!keys.length) return;
      const indices = Array.from(new Set(keys)),
        units = new Set(indices.map((k) => d.series[k].unit));
      const id = kind + '-' + indices.join('-');
      if (groups.some((g) => g.id === id)) return;
      groups.push({ kind, indices, title, id, sameUnit: units.size === 1, ...extra });
      indices.forEach((k) => assigned.add(k));
    };
    if (coord?.valid) {
      const weight = stats.findIndex(
        (s, k) => k !== coord.x && k !== coord.y && s.count && !s.identifier && s.nonnegative && s.max > 0
      );
      add('geo', [coord.x, coord.y, ...(weight >= 0 ? [weight] : [])], '地理分布');
      if (weight >= 0) assigned.delete(weight);
    }
    for (const [pi, panel] of (d.report?.panels || []).entries()) {
      for (const [gi, g] of (panel.groups || []).entries()) {
        add('report', g.indices, g.title, { pi, gi });
      }
    }
    const bins = new Map(),
      other = [];
    for (let i = 0; i < d.series.length; i++) {
      if (assigned.has(i)) continue;
      const stat = stats[i],
        s = d.series[i];
      if (stat.identifier || !stat.count) {
        other.push(i);
        continue;
      }
      const unit = s.unit || '';
      if (!bins.has(unit)) bins.set(unit, []);
      // Avoid hiding a small signal under a much larger signal on one scale.
      const boxes = bins.get(unit),
        v = magnitude(stat);
      let match = boxes.find((b) => v === 0 || !b.high || Math.max(v, b.high) <= Math.min(v, b.low) * 80);
      if (!match) {
        match = { keys: [], high: 0, low: Infinity };
        boxes.push(match);
      }
      match.keys.push(i);
      if (v > 0) {
        match.low = Math.min(match.low, v);
        match.high = Math.max(match.high, v);
      }
    }
    for (const [unit, boxes] of bins) {
      const chunks = boxes.flatMap((b) => axis.ordered ? TZSSeries.chunks(b.keys) : split(b.keys, 6));
      chunks.forEach((keys, i) => {
        const parts = keys.map((k) => d.series[k].name);
        let name =
          parts.length === 1
            ? parts[0]
            : unit
              ? unit + ' · ' + keys.length + ' 项'
              : parts.slice(0, 2).join('、') + (keys.length > 2 ? ' 等 ' + keys.length + ' 项' : '');
        if (chunks.length > 1) name += '  ' + (i + 1) + '/' + chunks.length;
        add('measure', keys, name);
      });
    }
    for (const [i, keys] of split(other, 9).entries())
      add('detail', keys, other.length > 9 ? '标识及空列 ' + (i + 1) : '标识及空列');
    if (!groups.length && d.series.length) add('detail', [0], '数据明细');
    return groups;
  }
  // Pearson correlation on matching observed rows only. Scale first to avoid
  // overflow, and never treat missing observations as zeros.
  function* pair(a, b, sa, sb) {
    let n = 0,
      mx = 0,
      my = 0,
      xx = 0,
      yy = 0,
      xy = 0;
    const first = magnitude(sa) || 1,
      second = magnitude(sb) || 1;
    for (let i = 0; i < a.length; i++) {
      if (i && i % interval === 0) yield;
      if (!finite(a[i]) || !finite(b[i])) continue;
      const x = a[i] / first,
        y = b[i] / second;
      const dx = x - mx,
        dy = y - my;
      n++;
      mx += dx / n;
      my += dy / n;
      xx += dx * (x - mx);
      yy += dy * (y - my);
      xy += dx * (y - my);
    }
    if (n < 5 || n < Math.min(sa.count, sb.count) * 0.5 || !(xx > 0 && yy > 0)) return null;
    const r = xy / Math.sqrt(xx * yy);
    return finite(r) ? { n, r: Math.max(-1, Math.min(1, r)) } : null;
  }
  function* bestPair(d, keys, stats, buffers, results) {
    // Bound the number of cross-series comparisons on very wide inputs.
    const candidates = keys
      .filter((k) => !stats[k].constant && stats[k].count >= 5 && !stats[k].identifier)
      .slice(0, TZSSeries.max);
    let best = null;
    for (let i = 0; i < candidates.length; i++)
      for (let j = i + 1; j < candidates.length; j++) {
        const a = candidates[i],
          b = candidates[j];
        const key = Math.min(a, b) * 256 + Math.max(a, b);
        if (!results.has(key))
          results.set(
            key,
            yield* pair(
              buffers[a] || d.series[a].values,
              buffers[b] || d.series[b].values,
              stats[a],
              stats[b]
            )
          );
        const result = results.get(key);
        if (!result) continue;
        const score = Math.abs(result.r) * Math.sqrt(result.n / d.x.length);
        if (!best || score > best.score) best = { ...result, a, b, score };
      }
    return best;
  }
  function* analyze(d) {
    const axis = yield* axisFor(d),
      stats = [],
      buffers = [],
      results = new Map();
    // Transient contiguous buffers avoid repeatedly traversing boxed frozen
    // arrays for every pair. They are discarded with this analysis pass.
    for (const s of d.series) {
      const buffer = d.x.length >= 4096 && d.series.length > 1 ? new Float64Array(d.x.length) : null;
      buffers.push(buffer);
      stats.push(yield* column(s, buffer));
      yield;
    }
    const coord = yield* coordinates(d);
    if (axis.groupable) yield* bucketScan(d, axis);
    const groups = partition(d, stats, coord, axis);
    const usable = stats.map((s, k) => k).filter((k) => stats[k].count && !stats[k].identifier);
    const available = usable.filter((k) => !coord || ![coord.x, coord.y].includes(k));
    const measures = groups.filter((g) => g.kind === 'measure');
    const firstFull = axis.ordered && measures[0]?.indices.length === TZSSeries.max &&
      new Set(available.map(k => d.series[k].unit)).size === 1;
    if (measures.length > 1 && available.length > 1 && !d.report && !firstFull) {
      const heads = groups
        .filter((g) => g.kind === 'measure')
        .slice(0, 6)
        .map((g) => g.indices[0]);
      const focus = [...new Set([...heads, ...available])].slice(0, 6).sort((a, b) => a - b);
      const intro = { kind: 'overview', indices: focus, id: 'overview', title: '综合概览', sameUnit: false };
      groups.splice(coord?.valid ? 1 : 0, 0, intro);
    }
    for (const group of groups) {
      const keys = group.indices;
      group.valid = keys.filter((k) => stats[k].count && !stats[k].identifier);
      group.missing = keys.reduce((a, k) => a + stats[k].missing, 0);
      if (group.kind !== 'geo' && group.valid.length > 1) {
        group.pair = yield* bestPair(d, group.valid, stats, buffers, results);
      }
      yield;
    }
    let initial = groups.findIndex((g) => g.valid.length > 0);
    if (initial < 0) initial = 0;
    return {
      axis,
      stats,
      coord,
      groups,
      initial,
      rows: d.x.length,
      cols: stats.length,
      valid: stats.reduce((n, s) => n + s.count, 0),
      empty: stats.filter((s) => !s.count).length,
      negative: stats.some((s) => !s.nonnegative),
      label: labels[axis.kind],
    };
  }
  function immediate(d) {
    if (memo.has(d)) return memo.get(d);
    const it = analyze(d);
    let r = it.next();
    while (!r.done) r = it.next();
    if (Object.isFrozen(d)) memo.set(d, r.value);
    return r.value;
  }
  // Cooperative slices keep even a million-cell snapshot off the critical
  // input path, with no worker URLs or access to external scripts.
  function request(d) {
    if (memo.has(d)) return Promise.resolve(memo.get(d));
    if (pending.has(d)) return pending.get(d);
    const it = analyze(d);
    let channel;
    const task = new Promise((resolve, reject) => {
      // A local message task yields to UI events without accumulating nested
      // timeout delays. No network, remote workers or user scripts.
      channel = typeof MessageChannel === 'function' ? new MessageChannel() : null;
      if (channel) channel.port1.onmessage = advance;
      const schedule = () => (channel ? channel.port2.postMessage(0) : setTimeout(advance, 0));
      function advance() {
        try {
          const start = performance.now();
          do {
            const r = it.next();
            if (r.done) {
              if (Object.isFrozen(d)) memo.set(d, r.value);
              resolve(r.value);
              return;
            }
          } while (performance.now() - start < 5);
          schedule();
        } catch (error) {
          reject(error);
        }
      }
      schedule();
    }).finally(() => {
      channel?.port1.close();
      channel?.port2.close();
      pending.delete(d);
    });
    pending.set(d, task);
    return task;
  }
  // Two passes over the visible records. Indexing cells is O(1); storage
  // and rendered geometry depend on pixel dimensions, not input length.
  function binPairs(a, b, nx, ny) {
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity,
      paired = 0,
      peak = 0;
    for (let i = 0; i < a.length; i++) {
      const x = a[i],
        y = b[i];
      if (!finite(x) || !finite(y)) continue;
      paired++;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    if (!paired) return null;
    function offset(v, lo, hi, size) {
      const diff = hi - lo;
      const t = lo === hi ? 0.5 : finite(diff) ? (v - lo) / diff : (v / 2 - lo / 2) / (hi / 2 - lo / 2);
      return Math.min(size - 1, Math.max(0, Math.floor(t * size)));
    }
    const bins = new Array(nx * ny);
    for (let i = 0; i < a.length; i++) {
      const x = a[i],
        y = b[i];
      if (!finite(x) || !finite(y)) continue;
      const col = offset(x, x0, x1, nx),
        row = ny - 1 - offset(y, y0, y1, ny),
        k = row * nx + col;
      const p = (bins[k] ??= { col, row, count: 0, first: i, xMin: x, xMax: x, yMin: y, yMax: y });
      p.xMin = Math.min(p.xMin, x);
      p.xMax = Math.max(p.xMax, x);
      p.yMin = Math.min(p.yMin, y);
      p.yMax = Math.max(p.yMax, y);
      peak = Math.max(peak, ++p.count);
    }
    return { bins, paired, peak, x0, x1, y0, y1, nx, ny };
  }
  // An older smart home may reference a six-column slice now included in a
  // larger group. Keep that exact view available alongside the new groups.
  function restoreGroup(d, profile, prior) {
    if (!prior || !['measure','overview'].includes(prior.kind) || !profile.axis.ordered) return profile;
    const keys = prior.indices;
    if (!keys?.length || keys.length > TZSSeries.max ||
        keys.some(k=>!profile.stats[k]) ||
        profile.groups.some(g=>g.kind===prior.kind && g.indices.join()===keys.join())) return profile;
    const valid = keys.filter(k=>profile.stats[k].count && !profile.stats[k].identifier);
    const group = {
      kind: prior.kind, title: '已保存 · ' + keys.length + ' 项', id: 'saved-' + keys.join('-'),
      indices: keys.slice(), valid,
      sameUnit: new Set(keys.map(k=>d.series[k].unit)).size===1,
      missing: keys.reduce((total,k)=>total+profile.stats[k].missing,0),
      pair: profile.groups.map(g=>g.pair).find(p=>p && valid.includes(p.a) && valid.includes(p.b)),
    };
    return { ...profile, groups: [...profile.groups,group] };
  }
  function focus(d, profile, k) {
    if (!Number.isInteger(k) || !profile.stats[k]) return profile;
    const info = profile.stats[k];
    const group = {
      kind: 'focus',
      title: '聚焦 · ' + d.series[k].name,
      id: 'focus-' + k,
      indices: [k],
      valid: info.count && !info.identifier ? [k] : [],
      sameUnit: true,
      missing: info.missing,
    };
    return { ...profile, groups: [...profile.groups.filter((g) => g.kind !== 'focus'), group] };
  }
  root.TZSInsights = Object.freeze({
    axis,
    buckets,
    request,
    immediate,
    summary,
    binPairs,
    restoreGroup,
    focus,
    peek: (d) => memo.get(d),
    labels,
  });
})(globalThis);
