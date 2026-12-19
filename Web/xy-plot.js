'use strict';
// Both axes are independent. Plot coordinates are temporary, and all details
// come directly from the matching record, never by inverting a rendered pixel.
const TZSXYPlot = (() => {
  const font = '-apple-system, "PingFang SC", sans-serif';
  const withUnit = (text, axis) => text + (axis.unit ? ' (' + axis.unit + ')' : '');
  const day = 86400000;
  const short = (s, limit) => String(s).length > limit ? Array.from(String(s)).slice(0, limit - 1).join('') + '…' : String(s);
  const tick = (n) => {
    if (!Number.isFinite(n)) return '';
    if (!n) return '0';
    return String(+n.toPrecision(7));
  };

  function coordinate(axis, points, key) {
    if (axis.kind === 'category') {
      // Keep the first-occurrence order. Repeated names share a coordinate.
      const labels = new Map();
      for (const p of points) if (!labels.has(p[key])) labels.set(p[key], labels.size);
      return { encode: (v) => labels.get(v), list: Array.from(labels.keys()) };
    }
    const date = axis.kind === 'date';
    const value = date ? (v) => Date.parse(v) : (v) => v;
    let min = Infinity, max = -Infinity;
    for (const p of points) {
      const v = value(p[key]);
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    if (date) {
      // Calendar-level ticks may omit the day before a month/year boundary.
      // For short spans expose each midnight, still spaced by elapsed days.
      const daily = max - min <= 7 * day;
      const pad = daily ? day : Math.max(day * 0.55, (max - min) * 0.045);
      const shortDate = new Date(min).getUTCFullYear() === new Date(max).getUTCFullYear();
      return {
        encode: value,
        config: {
          ...(daily ? { type: 'value', interval: day } : { type: 'time', minInterval: day }),
          min: min - pad, max: max + pad,
        },
        label: (v) => new Date(v).toISOString().slice(shortDate ? 5 : 0, 10),
      };
    }
    // Put very small/large values on a stable numeric scale before feeding
    // them to the chart engine. This also prevents max - min from overflowing.
    const peak = Math.max(Math.abs(min), Math.abs(max)) || 1;
    const scale = peak < 1e-4 || peak > 1e9 ? peak : 1;
    const spread = max / scale - min / scale;
    const tight = max > min && spread < Math.abs(min / scale) * 1e-5;
    const encode = tight ? (v) => (v - min) / (max - min) : (v) => v / scale;
    const decode = tight ? (t) => min + t * (max - min) : (t) => t * scale;
    // A pad in encoded units gives solitary or identical observations room.
    const lo = encode(min), hi = encode(max);
    const pad = lo === hi ? Math.abs(lo * 0.08) || 1 : (hi - lo) * 0.06;
    return {
      encode, lo, hi,
      config: { type: 'value', scale: true, min: lo - pad, max: hi + pad, ...(lo === hi ? {interval: pad} : {}) },
      label: (t) => tight ? String(decode(t)) : tick(decode(t)),
    };
  }

  // Each non-empty cell keeps its count and the exact observed ranges. No
  // synthetic point is exposed as the original pair or sent to onPoint.
  function aggregate(points, x, y, width, height) {
    const side = Math.max(8, Math.min(28, Math.sqrt(width * height / points.length)));
    const steps = (length, a) => a.lo === a.hi ? 1 : Math.max(2, Math.min(100, Math.floor(length / side)));
    const nx = steps(width, x), ny = steps(height, y);
    const index = (value, a, n) =>
      n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.floor((value - a.lo) / (a.hi - a.lo) * n)));
    const bins = new Map();
    let peak = 0;
    for (const p of points) {
      const col = index(x.encode(p.x), x, nx), row = index(y.encode(p.y), y, ny);
      const id = row * nx + col;
      let bin = bins.get(id);
      if (!bin) {
        bin = { col, row, count: 0, xmin: p.x, xmax: p.x, ymin: p.y, ymax: p.y };
        bins.set(id, bin);
      }
      bin.xmin = Math.min(bin.xmin, p.x);
      bin.xmax = Math.max(bin.xmax, p.x);
      bin.ymin = Math.min(bin.ymin, p.y);
      bin.ymax = Math.max(bin.ymax, p.y);
      peak = Math.max(peak, ++bin.count);
    }
    const cells = Array.from(bins.values());
    const dx = (x.hi - x.lo) / nx, dy = (y.hi - y.lo) / ny;
    const data = cells.map((b) => [x.lo + b.col * dx, y.lo + b.row * dy]);
    return {
      peak, cells,
      series: {
        type: 'custom', id: 'xy-cells', data, progressive: 0, cursor: 'crosshair',
        renderItem({ dataIndex }, api) {
          const [left, bottom] = api.coord([api.value(0), api.value(1)]);
          const [right, top] = api.coord([api.value(0) + dx, api.value(1) + dy]);
          const intensity = peak === 1 ? 1 : Math.log(cells[dataIndex].count) / Math.log(peak);
          return {
            type: 'rect',
            shape: {
              x: dx ? left + 0.4 : left - 6, y: dy ? top + 0.4 : top - 6,
              width: dx ? Math.max(1, right - left - 0.8) : 12,
              height: dy ? Math.max(1, bottom - top - 0.8) : 12, r: 1,
            },
            style: { fill: api.visual('color'), opacity: 0.25 + intensity * 0.75 },
            emphasis: { style: { stroke: api.visual('color'), lineWidth: 2, opacity: 1 } },
          };
        },
      },
    };
  }

  function render(el, result, options) {
    const { points, axes } = result;
    const { mode, color, card, accent, ink, muted, grid, interactive, onPoint } = options;
    const tone = color || accent;
    const density = mode === 'density';
    if (!points.length || result.error || (density && axes.some((a) => a.kind !== 'number'))) {
      const message = document.createElement('div');
      message.className = 'viz-message';
      message.textContent = result.error || (!points.length ? '没有有效配对。' : '二维密度需要两个数值轴。');
      el.replaceChildren(message);
      return () => message.remove();
    }

    function node(parent, className, css, text = '') {
      const element = document.createElement('div');
      element.className = className;
      element.style.cssText = css;
      element.textContent = text;
      if (parent) parent.append(element);
      return element;
    }
    const wrap = node(null, 'xy-plot', 'display:flex;flex-flow:column;width:100%;height:100%;min-width:0');
    wrap.dataset.mode = mode;
    wrap.dataset.count = String(points.length);
    wrap.style.font = '12px/18px ' + font;
    wrap.style.color = ink;
    const head = node(wrap, '', 'display:flex;align-items:center;gap:8px');
    const body = node(wrap, 'xy-plot-canvas', 'position:relative;flex:1;min-height:0;min-width:0');
    const foot = node(wrap, '', 'display:flex;justify-content:flex-end;align-items:center;gap:8px');
    const caption = (parent, letter, axis) => {
      const row = node(parent, 'xy-axis-caption', 'display:flex;align-items:baseline;gap:6px;min-width:0');
      const tag = node(row, '', 'font-size:11px;font-weight:650;width:18px;text-align:center;flex:none;' +
        'border-radius:5px;background:color-mix(in srgb,currentColor 10%,transparent)', letter);
      tag.style.color = 'var(--color-' + (letter === 'X' ? 2 : 1) + ',' + tone + ')';
      node(row, '', 'overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:500', withUnit(axis.name, axis));
      row.title = axis.source + ' · ' + withUnit(axis.name, axis);
    };
    caption(head, 'Y', axes[1]);
    const legend = density ? node(head, 'xy-frequency', 'margin-left:auto;flex:none;font-size:11px') : null;
    const xCaption = node(foot, '', 'min-width:0');
    caption(xCaption, 'X', axes[0]);
    el.replaceChildren(wrap);
    const x = coordinate(axes[0], points, 'x'), y = coordinate(axes[1], points, 'y');
    // Avoid allocating a nested JS array and chart item for every observation
    // on large numeric plots. The scatter index still matches the original pair.
    const packed = points.length > 2200 && !x.list && !y.list;
    const encoding = packed ? { dimensions:['x','y'], encode:{ x:0, y:1 } } : {};
    function coordinates(breaks) {
      const gap = k => breaks && k > 0 && points[k].i !== points[k-1].i + 1;
      let n = points.length;
      if (breaks) for (let k=1; k<points.length; k++) if (gap(k)) n++;
      const list = packed ? new Float64Array(n*2) : [];
      let at = 0;
      function add(a,b) {
        if (packed) { list[at++]=a; list[at++]=b; }
        else list.push([a,b]);
      }
      for (let k=0; k<points.length; k++) {
        if (gap(k)) add(packed ? NaN : null, packed ? NaN : null);
        add(x.encode(points[k].x), y.encode(points[k].y));
      }
      return list;
    }
    const values = density ? null : coordinates(false);
    const path = mode === 'path' ? coordinates(true) : null;

    // Use DOM textContent for all user-controlled names, keys, values and units.
    function tooltip(index, b) {
      const p = points[index];
      const detail = node(null, 'xy-tip', 'white-space:normal;overflow-wrap:anywhere;line-height:1.5');
      const title = b ? '本格实测范围 · ' + b.count + ' / ' + points.length + ' 对' : p.label;
      node(detail, '', 'font-weight:600', title);
      axes.forEach((axis, k) => {
        const key = k ? 'y' : 'x';
        const src = axis.source + (b ? '' : ' · 第 ' + ((k ? p.j : p.i) + 1) + ' 行');
        const a = b ? b[key + 'min'] : p[key], z = b ? b[key + 'max'] : a;
        const label = key.toUpperCase() + '　' + axis.name + '　' + (a === z ? a : a + ' 至 ' + z);
        node(detail, '', 'font-size:11px;opacity:.8;margin-top:4px', src);
        node(detail, '', 'font-weight:500', label + (axis.unit ? ' ' + axis.unit : ''));
      });
      return detail;
    }

    let chart, width, height;
    function resize() {
      const compact = wrap.clientHeight < 200 || wrap.clientWidth < 420;
      const tiny = wrap.clientHeight < 135;
      if (tiny && xCaption.parentNode !== head) head.append(xCaption);
      if (!tiny && xCaption.parentNode !== foot) foot.append(xCaption);
      xCaption.style.marginLeft = 'auto';
      wrap.style.fontSize = compact ? '11px' : '12px';
      const w = body.clientWidth, h = body.clientHeight;
      if (!w || !h || (w === width && h === height)) return;
      width = w; height = h;
      const bins = density ? aggregate(points, x, y, Math.max(w - 70, 40), Math.max(h - 34, 24)) : null;
      if (legend) {
        legend.style.color = muted;
        legend.textContent = bins.peak === 1 ? '1 对 / 格' : '1–' + bins.peak + ' 对 / 格 · 对数色阶';
        if (bins.peak > 1 && w >= 350) {
          const scale = node(null, '', 'display:inline-block;width:50px;height:7px;margin-right:6px;border-radius:4px');
          scale.style.background = 'linear-gradient(to right,color-mix(in srgb,' + tone + ' 25%,transparent),' + tone + ')';
          legend.prepend(scale);
        }
        legend.hidden = tiny || w < 245;
      }

      function axis(a, horizontal) {
        const segments = Math.max(3, Math.min(8, Math.floor(horizontal ? w / 92 : h / 44)));
        const size = compact ? 10 : 11;
        const limit = horizontal ? Math.min(85, w / 3) : Math.min(96, w / 3);
        return {
          ...(a.list ? { type: 'category', data: a.list, boundaryGap: true } : a.config),
          splitNumber: segments,
          axisTick: { show: false },
          axisLine: { show: true, onZero: false, lineStyle: { color: grid } },
          splitLine: { show: !a.list, lineStyle: { color: grid, type: [3, 4] } },
          axisLabel: {
            color: muted, hideOverlap: true, margin: 6, fontSize: size, width: limit, overflow: 'truncate',
            // The padded boundaries are for symbol clearance, not useful ticks.
            ...(a.config?.type === 'value' ? { showMaxLabel: false, showMinLabel: false } : {}),
            ...(a.list ? { interval: Math.ceil(a.list.length / segments) - 1, formatter: (v) => short(v, 12) }
              : { formatter: a.label }),
          },
        };
      }
      const series = [];
      if (density) series.push(bins.series);
      else {
        if (path) series.push({
          id: 'xy-path', type: 'line', data: path, ...encoding, silent: true, showSymbol: false, connectNulls: false,
          lineStyle: { color: tone, width: compact ? 1.45 : 1.9, opacity: 0.72 }, z: 1,
        });
        const n = points.length;
        series.push({
          id: 'xy-points', type: 'scatter', data: values, ...encoding, symbol: 'circle',
          symbolSize: n > 8000 ? 2.8 : n > 1200 ? 4 : n > 180 ? 5 : compact ? 7 : 9,
          itemStyle: { color: tone, opacity: n > 8000 ? 0.54 : 0.83,
            borderWidth: n < 1200 ? 0.9 : 0, borderColor: card },
          cursor: onPoint ? 'pointer' : 'crosshair', silent: !interactive,
          large: n > 2200, largeThreshold: 2200, progressive: 0,
          emphasis: { scale: 1.45, itemStyle: { opacity: 1, borderColor: ink, borderWidth: 1 } },
        });
      }
      if (!chart) {
        chart = echarts.init(body, null, { renderer: 'canvas', devicePixelRatio: Math.min(devicePixelRatio || 1, 2) });
        if (interactive && !density && onPoint) chart.on('click', (e) => {
          if (e.seriesId === 'xy-points' && points[e.dataIndex]) onPoint(points[e.dataIndex]);
        });
      } else chart.resize({ width: w, height: h, silent: true });
      chart.setOption({
        animation: false, useUTC: true, color: [tone],
        textStyle: { color: ink, fontFamily: font },
        grid: { left: 4, right: 12, top: 10, bottom: 4, containLabel: true },
        xAxis: axis(x, true), yAxis: axis(y, false), series,
        tooltip: {
          show: !!interactive, trigger: 'item', renderMode: 'html', className: 'xy-hover', transitionDuration: 0, confine: true,
          backgroundColor: card, borderColor: grid, borderWidth: 1, padding: [7, 11], enterable: true,
          textStyle: { color: ink, fontFamily: font, fontSize: 12 },
          extraCssText: 'border-radius:9px;box-shadow:0 5px 24px #0002;overflow:auto;max-width:' +
            Math.min(340, w - 6) + 'px;max-height:' + (h - 4) + 'px',
          formatter: (e) => tooltip(e.dataIndex, bins?.cells[e.dataIndex]),
        },
      }, { notMerge: true });
    }
    const observer = new ResizeObserver(resize);
    function dispose() {
      observer.disconnect();
      chart?.dispose();
      wrap.remove();
    }
    try {
      resize();
      observer.observe(wrap);
    } catch (error) {
      dispose();
      throw error;
    }
    return dispose;
  }
  return Object.freeze({ render });
})();
