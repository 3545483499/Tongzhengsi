'use strict';
const Chart = (() => {
  const scales = new WeakMap();
  const sampled = new WeakMap();
  const number = (n) =>
    !Number.isFinite(n)
      ? '—'
      : n !== 0 && (Math.abs(n) < 0.001 || Math.abs(n) >= 1e7)
        ? +n.toPrecision(5) + ''
        : +n.toFixed(5) + '';
  const tick = (n) => (Number.isFinite(n) ? String(+n.toPrecision(14)) : '—');
  const shorten = (s, k = 16) => (String(s).length > k ? String(s).slice(0, k - 1) + '…' : String(s));
  const col = (c, k = 0) => 'var(--color-' + TZSSeries.tone(c, k, true) + ')';
  function scale(d) {
    if (scales.has(d)) return scales.get(d);
    const a = TZSInsights.axis(d);
    const axis = {
      ordered: a.ordered || !!a.singleDate,
      values: a.positions || d.x,
      daily: Boolean(a.daily),
      date: a.kind === 'time' || !!a.singleDate,
    };
    scales.set(d, axis);
    return axis;
  }

  // A gap does not start a new pixel bucket. Track gaps between the retained
  // readings separately so sparse input is bounded too, with no false joins.
  function reduceSamples(values, a, b, budget) {
    const result = [],
      step = Math.max(1, Math.ceil((b - a + 1) / budget));
    const reusable = step > 1 && Object.isFrozen(values);
    const previousSample = reusable && sampled.get(values);
    if (previousSample && previousSample.a === a && previousSample.b === b && previousSample.step === step)
      return previousSample.result;
    let previous = -1;
    function retain(i) {
      if (i === previous) return;
      if (previous >= 0) {
        for (let j = previous + 1; j < i; j++)
          if (!Number.isFinite(values[j])) {
            result.push(null);
            break;
          }
      }
      result.push(i);
      previous = i;
    }
    for (let start = a; start <= b; start += step) {
      let first = -1,
        lo = -1,
        hi = -1,
        last = -1;
      const stop = Math.min(b + 1, start + step);
      for (let i = start; i < stop; i++) {
        const v = values[i];
        if (!Number.isFinite(v)) continue;
        if (first < 0) first = lo = hi = i;
        if (v < values[lo]) lo = i;
        if (v > values[hi]) hi = i;
        last = i;
      }
      if (first < 0) continue;
      retain(first);
      retain(Math.min(lo, hi));
      retain(Math.max(lo, hi));
      retain(last);
    }
    if (reusable) sampled.set(values, { a, b, step, result });
    return result;
  }
  const f = (v) => Math.round(v * 100) / 100;
  function path(points, type) {
    let str = '';
    for (let i = 0; i < points.length; i++) {
      const [x, y] = points[i];
      if (!i) {
        str = 'M' + x + ',' + y;
        continue;
      }
      const [px, py] = points[i - 1];
      if (type === 'step') str += 'H' + x + 'V' + y;
      else if (type === 'smooth' || type === 'area') {
        // Piecewise monotone cubic interpolation, bounded by each pair of samples.
        const slope = (j) => {
          const a = points[j],
            b = points[j + 1];
          return (b[1] - a[1]) / (b[0] - a[0] || 1);
        };
        const tangent = (j) => {
          if (j === 0 || j === points.length - 1) return slope(i - 1);
          const m = slope(j - 1),
            n = slope(j);
          return m * n > 0 ? (2 * m * n) / (m + n) : 0;
        };
        const h = (x - px) / 3;
        str +=
          'C' +
          f(px + h) +
          ',' +
          f(py + h * tangent(i - 1)) +
          ' ' +
          f(x - h) +
          ',' +
          f(y - h * tangent(i)) +
          ' ' +
          x +
          ',' +
          y;
      } else str += 'L' + x + ',' + y;
    }
    return str;
  }
  let serial = 0;
  function drawSeries(values, a, b, xx, yy, type, color, floor, w, slot = 0, offset = 0, connect = false, many = false) {
    const items = reduceSamples(values, a, b, Math.max(50, w * (type === 'scatter' ? 1.25 : 0.75)));
    // Thousands of independent SVG nodes can block the web process. One
    // compound path preserves subpath breaks, individual dots and extrema.
    const dense = b - a > (many ? 240 : Math.max(500, w * 2));
    if (dense && ['line', 'step', 'scatter'].includes(type)) {
      let strokes = '',
        dots = '',
        start = true;
      for (let j = 0; j < items.length; j++) {
        const i = items[j];
        if (i === null) {
          if (!connect) start = true;
          continue;
        }
        const x = f(xx(i)),
          y = f(yy(values[i]));
        if (type === 'scatter' || (!connect && start && items[j + 1] == null)) dots += 'M' + x + ',' + y + 'h.001';
        else if (start) strokes += 'M' + x + ',' + y;
        else if (type === 'step') strokes += 'H' + x + 'V' + y;
        else strokes += 'L' + x + ',' + y;
        if (connect) dots += 'M' + x + ',' + y + 'h.001';
        start = false;
      }
      return `<g fill="none" stroke="${color}" stroke-linejoin="round" stroke-linecap="round"><path d="${strokes}" stroke-width="1.55"/><path d="${dots}" stroke-width="3"/></g>`;
    }
    const grad = 'fill' + ++serial;
    const packed = dense && (type === 'area' || type === 'smooth');
    let fills = '', strokes = '', dots = '';
    let svg = '',
      points = [];
    function finish() {
      if (!points.length) return;
      if (packed) {
        if (points.length === 1) dots += 'M' + points[0].join(',') + 'h.001';
        else {
          const line = path(points,type);
          strokes += line;
          fills += line + 'V' + floor + 'H' + points[0][0] + 'Z';
        }
        points = [];
        return;
      }
      if (type === 'bar') {
        svg += points
          .map(
            ([x, y]) =>
              '<rect x="' +
              f(x + offset - slot * 0.42) +
              '" y="' +
              Math.min(y, floor) +
              '" width="' +
              Math.max(0.65, f(slot * 0.84)) +
              '" height="' +
              f(Math.abs(y - floor)) +
              '" rx="' +
              Math.min(3, slot * 0.22, Math.abs(y - floor) / 3) +
              '" fill="' +
              color +
              '" opacity=".86"/>'
          )
          .join('');
      } else if (connect && points.length === 1) {
        const [x, y] = points[0];
        svg += `<circle cx="${x}" cy="${y}" r="5" fill="none" stroke="${color}" stroke-width="2"/>`;
      } else if (type === 'scatter' || points.length === 1) {
        svg += points
          .map(
            ([x, y]) =>
              '<circle cx="' +
              x +
              '" cy="' +
              y +
              '" r="' +
              (items.length > 400 ? 1.45 : 3) +
              '" fill="' +
              color +
              '"/>'
          )
          .join('');
      } else {
        const line = path(points, type);
        if (type === 'area' || type === 'smooth') {
          svg += '<path d="' + line + 'V' + floor + 'H' + points[0][0] + 'Z" fill="url(#' + grad + ')"/>';
        }
        svg +=
          '<path d="' +
          line +
          '" fill="none" stroke="' +
          color +
          '" stroke-width="' +
          (items.length > w || many ? 1.55 : 2.35) +
          '" stroke-linejoin="round" stroke-linecap="round"/>';
        if (connect) {
          for (const [x, y] of points) {
            svg += `<circle cx="${x}" cy="${y}" r="${many ? 2.2 : 3.4}" fill="${color}" stroke="var(--card)" stroke-width="${many ? .65 : 1.1}"/>`;
          }
        }
      }
      points = [];
    }
    for (const i of items) {
      if (i === null) {
        if (!connect) finish();
      } else points.push([f(xx(i)), f(yy(values[i]))]);
    }
    finish();
    if (packed) {
      svg = `<path d="${fills}" fill="url(#${grad})"/><g fill="none" stroke="${color}" stroke-linejoin="round" stroke-linecap="round"><path d="${strokes}" stroke-width="1.55"/><path d="${dots}" stroke-width="3"/></g>`;
    }
    return (
      '<defs><linearGradient id="' +
      grad +
      '" x1="0" y1="0" x2="0" y2="1"><stop stop-color="' +
      color +
      '" stop-opacity="' +
      (many ? (type === 'area' ? .09 : .04) : type === 'area' ? 0.26 : 0.14) +
      '"/><stop offset="1" stop-color="' +
      color +
      '" stop-opacity=".008"/></linearGradient></defs>' +
      svg
    );
  }
  function metric(c, d) {
    const s = d.series[c.indices[0]],
      v = s.values,
      n = v.length;
    const last = v[n - 1],
      prev = v[n - 2],
      delta = Number.isFinite(last) && Number.isFinite(prev) ? +(last - prev).toPrecision(10) : null;
    const kind = /温|temperature/i.test(s.name)
      ? 'temp'
      : /湿度|水|雨量/.test(s.name)
        ? 'drop'
        : /风速/.test(s.name)
          ? 'wind'
          : 'line';
    const a = Math.max(0, n - 30),
      nums = v.slice(a).filter(Number.isFinite);
    const l = Math.min(...nums),
      h = Math.max(...nums);
    const spark = drawSeries(
      v,
      a,
      n - 1,
      (i) => 3 + ((i - a) * 144) / (n - a - 1 || 1),
      (y) => (h === l ? 31 : 50 - ((y - l) * 43) / (h - l)),
      'area',
      col(c),
      60,
      150
    );
    return (
      '<div class="metric-inner" style="--tone:' +
      col(c) +
      '"><div class="metric-label"><b>' +
      icon(c.symbol && c.symbol !== 'auto' ? c.symbol : kind, 17) +
      '</b><span>' +
      esc(c.title) +
      '</span></div><div class="metric-value">' +
      esc(number(last)) +
      ' <small>' +
      esc(s.unit) +
      '</small></div><div class="delta">' +
      (delta === null
        ? '最新记录'
        : (scale(d).daily ? '较昨日' : '较上次') +
          ' <strong class="' +
          (delta > 0 ? 'rise' : delta < 0 ? 'fall' : '') +
          '">' +
          (delta
            ? icon(delta > 0 ? 'up' : 'down', 14) + number(Math.abs(delta)) + ' ' + esc(s.unit)
            : '持平') +
          '</strong>') +
      '</div><svg class="spark" preserveAspectRatio="none" viewBox="0 0 150 60">' +
      spark +
      '</svg></div>'
    );
  }
  function ranges(c, d) {
    if (d.x.length <= 7) return '';
    const unit = scale(d).daily ? '日' : '点';
    const sizes = d.x.length > 120 && !scale(d).daily ? [50, 100] : [7, 30];
    if (c.range && !sizes.includes(c.range)) sizes.splice(0, 1, c.range);
    return (
      '<div class="segments">' +
      [...sizes.filter((n) => n < d.x.length), 0]
        .map(
          (n) =>
            '<button data-act="range" data-index="' +
            n +
            '" class="' +
            (c.range === n ? 'active' : '') +
            '">' +
            (n ? '近 ' + n + ' ' + unit : '全部') +
            '</button>'
        )
        .join('') +
      '</div>'
    );
  }
  function legend(c, d, hidden) {
    const mixed = new Set(c.indices.map((i) => d.series[i].unit)).size > 1;
    const label = (i) => d.series[i].name + (mixed && d.series[i].unit ? ' (' + d.series[i].unit + ')' : '');
    return c.indices
      .map(
        (i, j) =>
          '<button data-act="legend" data-index="' +
          i +
          '" aria-pressed="' + !hidden.has(i) + '" title="' +
          esc(label(i)) +
          (c.indices.length > 1 ? '　·　Shift 点击单看或恢复全部' : '') +
          '" class="legend ' +
          (hidden.has(i) ? 'off' : '') +
          '"><b style="--tone:' +
          col(c, j) +
          '"></b><span>' +
          esc(label(i)) +
          '</span></button>'
      )
      .join('');
  }
  function nice(lo, hi, count) {
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1, 1];
    if (lo === hi) {
      const pad = Math.abs(lo) * 0.15 || 1;
      lo -= pad;
      hi += pad;
    }
    const rough = (hi - lo) / count;
    if (!Number.isFinite(rough) || !rough) return [0, 1, 1];
    const power = Math.pow(10, Math.floor(Math.log10(rough)));
    const step = ([1, 2, 2.5, 5, 10].find((s) => s * power >= rough) || 10) * power;
    const start = Math.floor(lo / step) * step;
    return [start, step, Math.min(12, Math.ceil(hi / step) - Math.floor(lo / step))];
  }
  const DAY = 86400000;
  function calendarTicks(axis, a, b, xx, bottom, step, actual) {
    const samples = actual || new Set(axis.values.slice(a, b + 1));
    let svg = '';
    for (let t = axis.values[a]; t <= axis.values[b]; t += DAY) {
      const x = f(xx(a) + ((t - axis.values[a]) / DAY) * step);
      const date = new Date(t).toISOString().slice(0, 10);
      const active = samples.has(actual ? date : t);
      const strong = active ? 'font-weight:700;fill:var(--ink)' : '';
      const size = Math.min(12, Math.max(10, Math.floor(step * 0.82)));
      if (date.endsWith('-01'))
        svg += `<path d="M${x} 10V${bottom}" stroke="var(--grid)" stroke-dasharray="3 3"/>`;
      svg +=
        `<path d="M${x} ${bottom}v5" stroke="var(--${active ? 'muted' : 'grid'})"/>` +
        `<text data-axis-date="${date}" transform="translate(${x + size * 0.34} ${bottom + 10}) rotate(-90)" ` +
        `text-anchor="end" style="font-size:${size}px;${strong}">${date.slice(5).replace('-', '/')}</text>`;
    }
    return svg;
  }
  // Measure the labels in their real SVG context. Character counts clip wide
  // symbols (notably %) and cannot account for a custom board font size.
  function scaleWidth(el, labels) {
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    probe.style.cssText = 'position:absolute;visibility:hidden;width:1px;height:1px;pointer-events:none';
    probe.innerHTML = labels.map(label => `<text text-anchor="end">${esc(label)}</text>`).join('');
    el.append(probe);
    const width = probe.getBBox().width;
    probe.remove();
    return Math.ceil(width);
  }
  function plot(el, c, d, hidden, zoom) {
    if (d.report) d = TZSReports.projectDates(c, d);
    const viewport = el.clientWidth,
      h = el.clientHeight;
    if (!viewport || !h) return;
    const b = zoom ? Math.min(zoom[1], d.x.length - 1) : d.x.length - 1;
    const a = zoom ? Math.min(zoom[0], b) : c.range ? Math.max(0, b + 1 - c.range) : 0;
    const axis = scale(d),
      bar = c.type === 'bar',
      numeric = axis.ordered && !bar;
    const visible = c.indices.filter((i) => !hidden.has(i));
    const stats = !zoom && !c.range && !d.estimateRows && globalThis.TZSInsights?.peek(d)?.stats;
    const group = d.report && TZSReports.group(c, d);
    const estimates = (i, key) => d.estimateRows?.[i]?.[group.indices.indexOf(key)]?.value;
    let lo = bar ? 0 : Infinity,
      hi = bar ? 0 : -Infinity,
      hasData = false;
    for (const key of visible) {
      if (stats) {
        const q = stats[key];
        if (q.count) {
          hasData = true;
          lo = Math.min(lo, q.min);
          hi = Math.max(hi, q.max);
        }
        continue;
      }
      const v = d.series[key].values;
      for (let i = a; i <= b; i++) {
        const value = v[i] ?? estimates(i, key);
        if (Number.isFinite(value)) {
          lo = Math.min(lo, value);
          hi = Math.max(hi, value);
          hasData = true;
        }
      }
    }
    const panel = group && TZSReports.panel(c, d);
    const connect = c.type === 'line' && panel?.connectNulls === true;
    const days = axis.date ? (axis.values[b] - axis.values[a]) / DAY : 0;
    // Generate ticks only. Gaps never create rows or change the query indices.
    const calendar =
      panel?.dailyTicks &&
      numeric &&
      axis.date &&
      days <= 3660 &&
      d.x.slice(a, b + 1).every((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));
    const [min, step, count] = nice(lo, hi, h > 380 ? 8 : 5);
    const units = [...new Set(visible.map((i) => d.series[i].unit))];
    const unit = units.length === 1 ? units[0] : '';
    const labels = Array.from(
      { length: count + 1 },
      (_, i) =>
        tick(Math.abs(min + step * i) < step * 1e-10 ? 0 : min + step * i) +
        (unit ? ' ' + shorten(unit, 7) : '')
    );
    const left = Math.min(Math.max(18, viewport - 60),
      (group?.showNotes ? 22 : 18) + Math.max(17, scaleWidth(el,labels)));
    const stepWidth = group?.showNotes ? 11.5 : 12.5;
    const w = calendar ? Math.max(viewport, Math.ceil(left + 22 + days * stepWidth)) : viewport;
    const scroll = w > viewport;
    const priorLeft = el.scrollLeft,
      atEnd = priorLeft + viewport >= el.scrollWidth - 2;
    el.style.overflowX = scroll ? 'auto' : '';
    el.style.overflowY = scroll ? 'hidden' : '';
    const right = w - 22,
      top = 12,
      bottom = h - (calendar ? 55 : 34) - (scroll ? 12 : 0),
      span = right - left;
    const dayStep = span / Math.max(1, days);
    const yy = (y) => f(bottom - ((y - min) / (step * count)) * (bottom - top));
    const dx = bar ? span / (b - a + 1) : 0;
    const delta = numeric ? axis.values[b] - axis.values[a] : 0;
    const unitX = (v) =>
      Number.isFinite(delta)
        ? (v - axis.values[a]) / delta
        : (v / 2 - axis.values[a] / 2) / (axis.values[b] / 2 - axis.values[a] / 2);
    const xx = (i) =>
      a === b
        ? (left + right) / 2
        : numeric
          ? left + span * unitX(axis.values[i])
          : left + dx / 2 + ((span - dx) * (i - a)) / (b - a);
    const nearest = (x) => {
      let l = a,
        r = b;
      while (l < r) {
        const m = (l + r) >> 1;
        if (xx(m) < x) l = m + 1;
        else r = m;
      }
      return l > a && Math.abs(x - xx(l - 1)) < Math.abs(x - xx(l)) ? l - 1 : l;
    };
    let svg = '', scaleLabels = '';
    const pinScale = scroll && group?.showNotes && hasData;
    for (let i = 0; i <= count && (hasData || !group); i++) {
      const y = yy(min + step * i);
      svg +=
        '<path d="M' +
        left +
        ' ' +
        y +
        'H' +
        right +
        '" stroke="var(--grid)" ' +
        (i ? 'stroke-dasharray="4 5"' : '') +
        '/>';
      scaleLabels += '<text x="' +
        (left - 13) +
        '" y="' +
        (y + 4) +
        '" text-anchor="end">' +
        esc(labels[i]) +
        '</text>';
    }
    if (!pinScale) svg += scaleLabels;
    if (calendar) svg += calendarTicks(axis, a, b, xx, bottom, dayStep, d.actual);
    else {
      const unitMatch = String(d.xLabel).match(/[（(【\[]([^（）()【】\[\]]{1,10})[）)】\]]$/);
      const xUnit = unitMatch ? ' ' + unitMatch[1] : '';
      function xlabel(i) {
        const v = d.x[i];
        if (axis.date) {
          if (!/^\d{4}[-/]\d{2}[-/]\d{2}/.test(String(v))) return shorten(v, 13);
          if (axis.values[b] - axis.values[a] <= 86400000 && String(v).length > 10)
            return String(v).slice(11, 19);
          if (axis.values[b] - axis.values[a] < 31536000000) return String(v).slice(5, 10).replace('-', '/');
        }
        return Number.isFinite(v) ? tick(v) + xUnit : shorten(v, 11);
      }
      const labelLength = Math.max(
        ...[a, b, (a + b) >> 1].map((i) => xlabel(i).replace(/[^\x00-\xff]/g, 'xx').length)
      );
      const n = Math.min(b - a, Math.max(1, Math.floor(span / Math.max(78, labelLength * 8 + 18))));
      let prior = -Infinity;
      for (let k = 0; k <= n; k++) {
        const i = nearest(xx(a) + ((xx(b) - xx(a)) * k) / (n || 1)),
          x = xx(i);
        const gap = Math.max(58, labelLength * 7.4 + 6);
        if (k < n && (x - prior < gap || xx(b) - x < gap)) continue;
        const width = labelLength * 3.7;
        svg +=
          '<text x="' +
          f(Math.min(w - width - 1, Math.max(width + 1, x))) +
          '" y="' +
          (h - 7) +
          '" text-anchor="middle">' +
          esc(xlabel(i)) +
          '</text>';
        prior = x;
      }
    }
    if (d.estimateRows)
      for (const key of visible) {
        const tone = col(c, c.indices.indexOf(key));
        let segments = '',
          dots = '',
          previous = null;
        for (let i = a; i <= b; i++) {
          const measured = d.series[key].values[i],
            estimate = estimates(i, key);
          const value = measured ?? estimate;
          if (!Number.isFinite(value)) {
            previous = null;
            continue;
          }
          const xy = f(xx(i)) + ',' + yy(value);
          if (estimate !== undefined) {
            segments += previous ? 'L' + xy : 'M' + xy;
            dots += `<circle cx="${f(xx(i))}" cy="${yy(value)}" r="1.2"/>`;
          } else segments += 'M' + xy;
          previous = xy;
        }
        if (dots)
          svg += `<g data-estimate="${key}" fill="${tone}" opacity=".84"><path d="${segments}" fill="none" stroke="${tone}" stroke-width="1.65" stroke-dasharray="5 3"/>${dots}</g>`;
      }
    visible.forEach((i, j) => {
      const slot = Math.min(36, (dx * 0.77) / visible.length);
      svg += '<g data-curve="' + i + '">' + drawSeries(
        d.series[i].values,
        a,
        b,
        xx,
        yy,
        c.type,
        col(c, c.indices.indexOf(i)),
        bar ? yy(0) : bottom,
        span,
        slot,
        (j - (visible.length - 1) / 2) * slot,
        connect,
        visible.length > 9
      ) + '</g>';
    });
    if (!hasData)
      svg +=
        '<text x="' +
        w / 2 +
        '" y="' +
        h / 2 +
        '" text-anchor="middle">' +
        (visible.length ? '所选范围无有效数值' : '点击图例显示曲线') +
        '</text>';
    // A long calendar opens at the latest date. Keep the scale legible
    // while scrolling, without changing the data coordinates or date index.
    if (pinScale) svg += `<g class="fixed-scale" pointer-events="none"><rect width="${left - 5}" height="${h}" fill="var(--card)"/>${scaleLabels}</g>`;
    el.innerHTML =
      '<svg width="' +
      (scroll ? w : '100%') +
      '" height="100%" style="display:block">' +
      svg +
      '<g class="crosshair"></g></svg><div class="tooltip" hidden></div>';
    if (scroll) el.scrollLeft = atEnd ? w : priorLeft;
    const tip = el.querySelector('.tooltip'),
      cross = el.querySelector('.crosshair');
    const scaleLayer = pinScale && el.querySelector('.fixed-scale');
    const onScale = e => scaleLayer && e.clientX - el.getBoundingClientRect().left < left - 5;
    let from = null;
    function clear() {
      cross.innerHTML = '';
      tip.hidden = true;
    }
    function locate(e) {
      return Math.min(right, Math.max(left, e.clientX - el.getBoundingClientRect().left + el.scrollLeft));
    }
    function showTip(px, text, lines, many = false) {
      cross.innerHTML = lines;
      tip.className = 'tooltip' + (many ? ' many-readings' : '');
      tip.style.maxHeight = Math.max(54, h - (scroll ? 24 : 12)) + 'px';
      tip.style.width = many ? Math.min(520, viewport - 10) + 'px' : '';
      tip.style.setProperty('--read-cols', viewport < 350 ? '1' : '2');
      tip.innerHTML = text;
      tip.hidden = false;
      tip.classList.toggle('scroll-readings', tip.scrollHeight > tip.clientHeight + 1);
      const offset =
        px + tip.offsetWidth + 16 > el.scrollLeft + viewport ? px - tip.offsetWidth - 14 : px + 14;
      tip.style.left = Math.min(el.scrollLeft + viewport - tip.offsetWidth, Math.max(el.scrollLeft, offset)) + 'px';
    }
    el.onscroll = () => {
      clear();
      if (scaleLayer) scaleLayer.setAttribute('transform', `translate(${el.scrollLeft} 0)`);
    };
    if (scaleLayer) el.onscroll();
    el.onpointermove = (e) => {
      if (tip.contains(e.target)) return;
      if (from === null && onScale(e)) return clear();
      const x = locate(e),
        i = nearest(x),
        px = xx(i);
      if (from !== null) {
        tip.hidden = true;
        cross.innerHTML =
          '<rect x="' +
          Math.min(x, from) +
          '" y="' +
          top +
          '" width="' +
          Math.abs(x - from) +
          '" height="' +
          (bottom - top) +
          '" fill="var(--accent)" opacity=".12"/>';
        return;
      }
      if (calendar && days && Math.abs(x - px) > dayStep / 2) {
        const k = Math.round((x - left) / dayStep),
          tickX = f(left + k * dayStep);
        const date = new Date(axis.values[a] + k * DAY).toISOString().slice(0, 10);
        showTip(
          tickX,
          '<b>' + date + '</b>无观测记录',
          `<path d="M${tickX} ${top}V${bottom}" stroke="var(--muted)" stroke-dasharray="4 4"/>`
        );
        return;
      }
      let lines =
        '<path d="M' + px + ' ' + top + 'V' + bottom + '" stroke="var(--muted)" stroke-dasharray="4 4"/>';
      const xTitle = d.actual && !d.actual.has(d.x[i]) ? '试算日期' : d.xLabel;
      const many = visible.length > 9;
      let text = '<b>' + esc(xTitle) + '　' + esc(d.x[i]) +
        (many && group ? '<small>点击图表查看备注</small>' : '') + '</b>';
      for (const key of visible) {
        const read = group && TZSReports.reading(c, d, i, key);
        const s = d.series[key],
          v = s.values[i] ?? read?.estimate?.value ?? null,
          color = col(c, c.indices.indexOf(key));
        if (Number.isFinite(v) && !bar)
          lines +=
            '<circle cx="' +
            px +
            '" cy="' +
            yy(v) +
            '" r="4" fill="' +
            color +
            '" stroke="var(--card)" stroke-width="2"/>';
        text +=
          '<div><i style="background:' +
          color +
          '"></i>' +
          '<span title="' + esc(s.name) + '">' + esc(s.name) + '</span>' +
          '<strong>' +
          (read?.estimate ? '试算 ' : '') +
          (v === null ? (group ? '未评估' : '—') : esc(v) + ' ' + esc(s.unit)) +
          (!many && group && !read.estimate ? ' ' + esc(read.note) : '') +
          '</strong></div>';
      }
      showTip(px, text, lines, many);
    };
    el.onpointerleave = () => {
      if (from === null) clear();
    };
    el.onpointerdown = (e) => {
      if (e.button === 0 && !tip.contains(e.target) && !onScale(e)) {
        from = locate(e);
        el.setPointerCapture(e.pointerId);
      }
    };
    el.onpointerup = (e) => {
      if (from === null) return;
      let start = from,
        end = locate(e);
      from = null;
      clear();
      if (Math.abs(end - start) < 8) {
        if (group && (!calendar || !days || Math.abs(end - xx(nearest(end))) <= dayStep / 2)) {
          const control = el.closest('article').querySelector('[data-query]');
          if (control) control.value = String(nearest(end));
        }
        return;
      }
      const l = nearest(Math.min(start, end)),
        r = nearest(Math.max(start, end));
      if (r > l)
        el.dispatchEvent(new CustomEvent('zoom-chart', { bubbles: true, composed: true, detail: [l, r] }));
    };
    el.onpointercancel = () => {
      from = null;
      clear();
    };
    el.ondblclick = () =>
      el.dispatchEvent(new CustomEvent('zoom-chart', { bubbles: true, composed: true, detail: null }));
  }
  return { metric, ranges, legend, plot, scale, col };
})();
