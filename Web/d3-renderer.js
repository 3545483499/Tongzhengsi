'use strict';

// All intermediate bins, hierarchies and layout coordinates are private to
// the renderer. Never hand a row from the immutable snapshot to a D3 layout.
((root) => {
  let nextId = 0;
  const histograms = new WeakMap();
  const finite = Number.isFinite;
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
  const fmt = (v) => {
    if (!finite(v)) return '—';
    if (v && (Math.abs(v) >= 1e7 || Math.abs(v) < 0.0001)) return v.toExponential(2);
    return (+v.toPrecision(6)).toLocaleString('en-US', { maximumFractionDigits: 9 });
  };
  const value = (v, u, raw = false) =>
    !finite(v) ? '未测' : (raw ? String(v) : fmt(v)) + (u ? ' ' + u : '');
  function fit(input, length, size = 11) {
    const str = String(input);
    let n = 0,
      out = '';
    for (const char of str) {
      n += (char.charCodeAt(0) > 255 ? 1 : 0.59) * size;
      if (n > length - 1) return out.slice(0, -1) + '…';
      out += char;
    }
    return str;
  }
  function dayString(input) {
    const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[T ])/.exec(String(input));
    return match ? match[1] + '-' + match[2].padStart(2, '0') + '-' + match[3].padStart(2, '0') : null;
  }
  function foreground(color) {
    const { r, g, b } = d3.rgb(color);
    const f = (n) => (n <= 10 ? n / 3294.6 : Math.pow((n / 255 + 0.055) / 1.055, 2.4));
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) > 0.205 ? '#112628' : '#ffffff';
  }

  function render(el, ctx) {
    const { type, x, ink, muted, grid, card, dark, colors, glow } = ctx;
    const single = ['calendar', 'histogram', 'pack'].includes(type);
    const series = ctx.series.slice(0, single ? 1 : TZSSeries.max);
    const hint = ctx.series.length > series.length ? (single ? '仅首列 · ' : '仅前 ' + TZSSeries.max + ' 列 · ') : '';
    const width = el.clientWidth,
      height = el.clientHeight;
    if (!width || !height) return () => {};
    const zoom = ctx.compact ? 1 : clamp(Math.min(width / 760, height / 370), 1, 1.3);
    const w = width / zoom,
      h = height / zoom;
    // D3 computes areas and inverses internally. Refuse unrepresentable
    // coordinates instead of drawing invalid SVG or changing the source.
    const areaPixels = w * h;
    const representable = (v) => v === 0 || (finite(v * areaPixels) && finite(areaPixels / v));
    const labels = ctx.showLabels !== false,
      s = series[0],
      unit = s?.unit || '';
    const dates = type === 'box' || type === 'histogram' || type === 'density' ? [] : x.map(dayString);
    const shortDates = dates.length > 0 && dates.every(Boolean) && new Set(dates).size === dates.length;
    const sameYear = shortDates && dates.every((d) => d.slice(0, 4) === dates[0].slice(0, 4));
    const name = (i) => (sameYear ? dates[i].slice(5).replace('-', '/') : String(x[i]));
    const note = (s, i) => s.notes?.[i] || '';
    const datum = (s, i) => [
      (ctx.xLabel ? fit(ctx.xLabel, 162, 12) + '　' : '') + String(x[i]),
      fit(s.name, Math.min(260, w * 0.58), 12) + '　' + value(s.values[i], s.unit, true),
      note(s, i),
    ];
    const mix = (a, b, p) => d3.interpolateRgb(a, b)(p);
    const base = d3.select(el);
    const svg = base
      .append('svg')
      .attr('width', width)
      .attr('height', height)
      .attr('viewBox', '0 0 ' + w + ' ' + h)
      .attr('role', 'img')
      .attr('aria-label', series.map((k) => k.name).join('、') + ' · ' + x.length + ' 行')
      .style('display', 'block')
      .style('font-family', '-apple-system, PingFang SC, sans-serif')
      .style('cursor', 'default');
    const defs = svg.append('defs');
    const scene = svg.append('g');
    const tip = base
      .append('div')
      .style('position', 'absolute')
      .style('pointer-events', 'none')
      .style('display', 'none')
      .style('z-index', 12)
      .style('max-width', Math.min(320, w - 8) + 'px')
      .style('border', '1px solid ' + grid)
      .style('background', card)
      .style('color', ink)
      .style('border-radius', '9px')
      .style('padding', '9px 13px')
      .style('line-height', '1.65')
      .style('overflow-wrap', 'anywhere')
      .style('white-space', 'normal')
      .style('box-shadow', '0 5px 18px #00171920')
      .style('font-size', '12px');
    const hide = () => tip.style('display', 'none');
    const show = (e, lines) => {
      const entries = lines.filter((a) => a != null && a !== '');
      tip
        .style('display', 'block')
        .selectAll('div')
        .data(entries)
        .join('div')
        .style('color', (_, i) => (i > 0 ? ink : muted))
        .style('font-weight', (_, i) => (i === 1 ? 600 : 400))
        .text((v) => fit(v, Math.min(850, w * 1.8), 12));
      const [mx, my] = d3.pointer(e, el);
      const tw = tip.node().offsetWidth,
        th = tip.node().offsetHeight;
      tip
        .style('left', clamp(mx + tw + 15 < width ? mx + 13 : mx - tw - 13, 1, width - tw - 1) + 'px')
        .style('top', clamp(my - th * 0.4, 1, height - th - 1) + 'px');
    };
    function hover(selection, reader) {
      selection
        .style('cursor', 'crosshair')
        .on('pointermove.viz', function (event, d) {
          show(event, reader(d, event, this));
        })
        .on('pointerenter.viz', function (event, d) {
          d3.select(this).style(
            'filter',
            glow ? 'brightness(1.10) drop-shadow(0 1px 3px ' + mix(card, ink, 0.35) + ')' : 'brightness(1.14)'
          );
          show(event, reader(d, event, this));
        })
        .on('pointerleave.viz', function () {
          d3.select(this).style('filter', null);
          hide();
        });
      return selection;
    }
    function text(px, py, str, anchor = 'start', color = muted, size = 11, weight = 400, parent = scene) {
      return parent
        .append('text')
        .attr('x', px)
        .attr('y', py)
        .attr('text-anchor', anchor)
        .style('fill', color)
        .style('font-size', size + 'px')
        .style('font-weight', weight)
        .style('pointer-events', 'none')
        .text(str);
    }
    function path(x1, y1, x2, y2, color, dash = '', width = 1) {
      return scene
        .append('line')
        .attr('x1', x1)
        .attr('x2', x2)
        .attr('y1', y1)
        .attr('y2', y2)
        .attr('stroke', color)
        .attr('stroke-width', width)
        .attr('stroke-dasharray', dash)
        .attr('pointer-events', 'none');
    }
    function gradient(a, b, horizontal = false, topAlpha = 1, endAlpha = 1) {
      const id = 'tzsd3g' + ++nextId;
      const grad = defs
        .append('linearGradient')
        .attr('id', id)
        .attr('x2', horizontal ? 1 : 0)
        .attr('y2', horizontal ? 0 : 1);
      grad.append('stop').attr('offset', '0%').attr('stop-color', a).attr('stop-opacity', topAlpha);
      grad.append('stop').attr('offset', '100%').attr('stop-color', b).attr('stop-opacity', endAlpha);
      return 'url(#' + id + ')';
    }
    const shade = (node, color) => {
      if (glow) node.style('filter', 'drop-shadow(0 2px 4px ' + mix(card, color, 0.35) + ')');
    };
    function footer(left, right = '') {
      const r = fit(right, Math.floor(w * 0.53), 10.5);
      text(3, h - 4, fit(hint + left, right ? w * 0.45 : w - 7, 10.5), 'start', muted, 10.5, 500);
      if (r) text(w - 3, h - 4, r, 'end', muted, 10.5);
    }
    function message(label) {
      scene.selectAll('*').remove();
      text(w / 2, h / 2 + 4, fit(label, w - 12, 12), 'middle', muted, 12);
    }
    function globalExtent() {
      return [d3.min(series, (k) => d3.min(k.values)), d3.max(series, (k) => d3.max(k.values))];
    }
    // Labels shared by both heatmap projections use the same visible endpoints.
    function intensity(extent, color) {
      const [lo, hi] = extent;
      const low = mix(card, color, dark ? 0.18 : 0.09);
      const high = mix(color, dark ? '#ffffff' : '#001419', dark ? 0.07 : 0.19);
      const scale = d3.scaleLinear().domain([lo, hi]).range([low, high]).clamp(true);
      return (v) => (finite(v) ? scale(v) : mix(card, grid, 0.52));
    }
    function scaleKey(cx, cy, width, range, color) {
      const mapping = intensity(range, color);
      scene
        .append('rect')
        .attr('x', cx)
        .attr('y', cy)
        .attr('rx', 3)
        .attr('width', width)
        .attr('height', 6)
        .attr('fill', gradient(mapping(range[0]), mapping(range[1]), true));
      text(cx, cy + 20, fmt(range[0]), 'start', muted, 10);
      text(cx + width, cy + 20, fmt(range[1]), 'end', muted, 10);
    }

    // A circular graphic gets a key on the right, adapting from a narrow card
    // to a full-width view without stretching its geometry.
    function roundLayout() {
      const diameter = Math.min(w * 0.62, h - 30);
      const spare = w - diameter;
      const gap = clamp(spare * 0.14, 12, 66);
      const sideWidth = Math.min(spare - gap - 8, Math.max(128, w * 0.34));
      const start = (w - (diameter + gap + sideWidth)) / 2;
      return {
        cx: start + diameter / 2,
        cy: (h - 20) / 2,
        r: diameter / 2,
        l: start + diameter + gap,
        width: sideWidth,
      };
    }
    function sideKey(layout, title, entries, highlight) {
      const { l, width } = layout;
      const space = h - 42;
      const count = Math.max(1, Math.min(entries.length, Math.floor(space / 15)));
      const step = clamp(space / count, 15, 28);
      const offset = (space - count * step) / 2;
      text(l, offset + 11, fit(title, width, 11), 'start', muted, 11, 500);
      entries.slice(0, count).forEach((row, j) => {
        const y = offset + 20 + (j + 0.5) * step;
        const g = scene.append('g');
        g.append('rect')
          .attr('x', l)
          .attr('y', y - step / 2)
          .attr('width', width)
          .attr('height', step)
          .attr('fill', 'transparent');
        g.append('circle')
          .attr('cx', l + 4)
          .attr('cy', y)
          .attr('r', 3.6)
          .attr('fill', row.color);
        const num = row.num ?? '';
        const len = Math.min(width * 0.55, num.length * 6.7);
        text(l + 14, y + 4, fit(row.label, width - len - 18, 11), 'start', ink, 11, 450, g);
        if (num) text(l + width, y + 4, fit(num, len + 5, 11), 'end', ink, 11, 600, g);
        hover(g, () => row.lines);
        g.on('pointerenter.mark', () => highlight(j)).on('pointerleave.mark', () => highlight(null));
      });
    }

    // On dense charts keep the full sum. Adjacent positive readings form
    // buckets of comparable size, each with its own range and sample count.
    function areaData() {
      const active = type === 'pack' ? [s] : series;
      const capacity =
        type === 'treemap'
          ? clamp((w * h) / 640, 60, 460)
          : type === 'pack'
            ? clamp(h / 3, 60, 190)
            : clamp(h * 1.1, 100, 420);
      const budget = Math.max(6, Math.floor(capacity / active.length));
      let grouped = false,
        zero = 0;
      const children = [];
      for (const k of active) {
        const rows = [];
        for (let i = 0; i < x.length; i++) {
          const v = k.values[i];
          if (!finite(v)) continue;
          if (v < 0) return { error: '面积图形需要非负数值，请改用分布图' };
          if (v === 0) {
            zero++;
            continue;
          }
          rows.push(i);
        }
        const count = Math.min(rows.length, budget);
        if (!count) continue;
        const items = d3.range(count).map((j) => {
          const begin = Math.floor((j * rows.length) / count),
            end = Math.floor(((j + 1) * rows.length) / count);
          const i = rows[begin],
            last = rows[end - 1];
          if (end - begin === 1) return { k, value: k.values[i], label: name(i), lines: datum(k, i) };
          grouped = true;
          const sum = d3.fsum(rows.slice(begin, end), (i) => k.values[i]);
          const lines = [
            String(x[i]) + ' — ' + x[last],
            k.name + '　' + value(sum, unit),
            end - begin + ' 个正值合计',
          ];
          return { k, value: sum, label: name(i) + ' – ' + name(last), lines };
        });
        if (type !== 'sunburst') items.sort((a, b) => b.value - a.value);
        items.forEach((q, j) => (q.color = type === 'pack' ? colors[j % colors.length] : k.color));
        children.push({ k, label: k.name, children: items, peak: d3.max(items, (d) => d.value) });
      }
      const total = d3.fsum(children, (g) => d3.fsum(g.children, (row) => row.value));
      if (!total || !finite(total)) return { error: '所选数值中没有可按面积展示的有限正数' };
      return {
        children,
        total,
        remark: [grouped ? '相邻正值分组合计' : '', zero ? zero + ' 个零值未占面积' : '']
          .filter(Boolean)
          .join(' · '),
      };
    }
    function hierarchy(data) {
      return d3.hierarchy(data).eachAfter((g) => {
        g.value = g.children ? d3.fsum(g.children, (c) => c.value) : g.data.value;
      });
    }
    function packed(data) {
      const layout = roundLayout(),
        { r, cx, cy } = layout;
      const root = hierarchy(data.children[0]);
      const circles = d3
        .pack()
        .size([r * 2, r * 2])
        .padding(2.5)(root)
        .leaves();
      const layer = scene.append('g').attr('transform', 'translate(' + (cx - r) + ',' + (cy - r) + ')');
      const nodes = layer
        .selectAll('g')
        .data(circles)
        .join('g')
        .attr('transform', (a) => 'translate(' + a.x + ',' + a.y + ')');
      nodes.each(function ({ data: leaf, r }) {
        const color = leaf.color,
          g = d3.select(this);
        const top = mix(color, '#ffffff', 0.13),
          bottom = mix(color, '#00131e', 0.12);
        g.append('circle')
          .attr('r', r)
          .attr('fill', gradient(top, bottom))
          .attr('stroke', color)
          .attr('stroke-width', 0.5);
        if (glow && r > 18)
          g.append('path')
            .attr(
              'd',
              d3.arc()({ innerRadius: r - 3, outerRadius: r - 2, startAngle: -1.08, endAngle: 0.55 })
            )
            .attr('fill', '#ffffff')
            .attr('opacity', 0.36)
            .attr('pointer-events', 'none');
        const c = foreground(color);
        if (labels && r > 11) {
          if (r >= 22) text(0, -4, fit(leaf.label, r * 1.68, 10), 'middle', c, 10, 450, g);
          const size = clamp(r * 0.45, 9, 20);
          if (fmt(leaf.value).length * size * 0.6 < r * 1.85)
            text(0, r >= 22 ? size * 0.8 : size * 0.3, fmt(leaf.value), 'middle', c, size, 600, g);
        }
      });
      hover(nodes, (q) => q.data.lines);
      sideKey(
        layout,
        s.name + (unit ? ' · ' + unit : ''),
        circles.map((q) => ({ ...q.data, num: fmt(q.data.value) })),
        (index) => nodes.attr('opacity', (_, j) => (index === null || index === j ? 1 : 0.21))
      );
      footer('圆面积按读数缩放', data.remark || '合计 ' + value(data.total, unit));
    }
    function partition(data) {
      const layout = roundLayout(),
        { cx, cy, r } = layout;
      const node = hierarchy(data);
      const root = d3.partition().size([Math.PI * 2, 1])(node);
      const ring = scene.append('g').attr('transform', 'translate(' + cx + ',' + cy + ')');
      const arc = d3
        .arc()
        .startAngle((g) => g.x0)
        .endAngle((g) => g.x1)
        .innerRadius((g) => r * (g.depth === 1 ? 0.405 : 0.655))
        .outerRadius((g) => r * (g.depth === 1 ? 0.635 : 1))
        .padAngle((g) => Math.min(0.016, (g.x1 - g.x0) * 0.16))
        .padRadius(r * 0.78)
        .cornerRadius(1.9);
      const totals = root.children.map((g) => ({
        color: g.data.k.color,
        label: g.data.label,
        num: fmt(g.value),
        lines: [g.data.label, '合计　' + value(g.value, unit)],
      }));
      const paths = ring
        .selectAll('path')
        .data(root.descendants().slice(1))
        .join('path')
        .attr('d', arc)
        .attr('fill', (g) =>
          g.depth === 1
            ? g.data.k.color
            : mix(g.data.color, card, 0.09 + 0.49 * (1 - g.value / g.parent.data.peak))
        );
      hover(paths, (g) => (g.depth === 1 ? [g.data.label, '合计　' + value(g.value, unit)] : g.data.lines));
      if (labels)
        for (const g of root.leaves()) {
          if ((g.x1 - g.x0) * r * 0.81 < 42) continue;
          const [px, py] = arc.centroid(g),
            angle = ((g.x0 + g.x1) * 90) / Math.PI;
          text(
            px,
            py + 3,
            fit(g.data.label, Math.min(r * 0.56, (g.x1 - g.x0) * r * 0.7), 10),
            'middle',
            foreground(mix(g.data.color, card, 0.09 + 0.49 * (1 - g.value / g.parent.data.peak))),
            10,
            500,
            ring
          ).attr(
            'transform',
            'rotate(' + (angle > 90 && angle < 270 ? angle + 180 : angle) + ' ' + px + ' ' + py + ')'
          );
        }
      text(cx, cy - 6, '合计', 'middle', muted, 10);
      const amount = fmt(data.total);
      text(cx, cy + 12, amount, 'middle', ink, clamp((r * 1.05) / amount.length, 9, 19), 650);
      sideKey(layout, '各列合计' + (unit ? ' · ' + unit : ''), totals, (index) =>
        paths.attr('opacity', (g) => (index === null || g.data.k === root.children[index].data.k ? 1 : 0.18))
      );
      footer('内圈为数值列，外圈为各横轴项', data.remark);
    }
    function tree(data) {
      const node = hierarchy(data);
      const bounds = d3
        .treemap()
        .size([w, h - 23])
        .paddingInner(3)
        .round(true)
        .paddingTop((g) =>
          g.depth === 1 && data.children.length > 1 && g.y1 - g.y0 > 57 && g.x1 - g.x0 > 65 ? 19 : 0
        )(node);
      const rects = scene
        .selectAll('rect')
        .data(bounds.leaves())
        .join('rect')
        .attr('x', (g) => g.x0)
        .attr('y', (g) => g.y0)
        .attr('width', (g) => Math.max(0, g.x1 - g.x0))
        .attr('height', (g) => Math.max(0, g.y1 - g.y0))
        .attr('rx', 4)
        .attr('fill', (g) => mix(g.data.color, card, 0.5 * (1 - g.value / g.parent.data.peak)));
      hover(rects, (q) => q.data.lines);
      if (labels)
        for (const g of bounds.leaves()) {
          const rw = g.x1 - g.x0,
            rh = g.y1 - g.y0;
          if (rw < 30 || rh < 18) continue;
          const color = foreground(mix(g.data.color, card, 0.5 * (1 - g.value / g.parent.data.peak)));
          const size = clamp(rh * 0.33, 10, 17);
          const two = rh >= 37 && rw > 44;
          if (two) text(g.x0 + 7, g.y0 + 14, fit(g.data.label, rw - 12, 10), 'start', color, 10, 450);
          if (fmt(g.value).length * 0.62 * size < rw - 9)
            text(
              g.x0 + (two ? 7 : rw / 2),
              two ? g.y0 + 16 + size : g.y0 + rh / 2 + size * 0.35,
              fmt(g.value),
              two ? 'start' : 'middle',
              color,
              size,
              600
            );
        }
      if (data.children.length > 1)
        for (const g of bounds.children) {
          const rw = g.x1 - g.x0;
          if (g.y1 - g.y0 > 57 && rw > 65) {
            text(
              g.x0,
              g.y0 + 12,
              fit(g.data.label + ' · ' + fmt(g.value), rw - 7, 11),
              'start',
              ink,
              11,
              550
            );
          }
        }
      footer('合计 ' + value(data.total, unit), data.remark || '矩形面积表示读数');
    }
    function spiral() {
      const layout = roundLayout(),
        { cx, cy, r, l, width } = layout;
      const max = Math.max(36, Math.floor(r * 1.3));
      const start = Math.max(0, x.length - max),
        n = x.length - start;
      const range = globalExtent(),
        tone = s.color;
      const scale = intensity(range, tone);
      const layer = scene.append('g').attr('transform', 'translate(' + cx + ',' + cy + ')');
      const arc = d3
        .arc()
        .startAngle((g) => g.start)
        .endAngle((g) => g.end)
        .innerRadius((g) => g.r0)
        .outerRadius((g) => g.r1)
        .cornerRadius(1.9)
        .padAngle(Math.min(0.035, 0.8 / r))
        .padRadius(r);
      const span = (2 * Math.PI) / n;
      const step = (r * 0.63) / series.length;
      const pieces = [];
      // Each series is a ring, in the same order as the legend, from the center out.
      series.forEach((k, j) => {
        for (let i = start; i < x.length; i++)
          pieces.push({
            i,
            j,
            k,
            start: (i - start) * span,
            end: (i - start + 1) * span,
            r0: r * 0.37 + step * j,
            r1: r * 0.37 + step * (j + 1) - Math.min(1.7, step * 0.25),
          });
      });
      const shapes = layer
        .selectAll('path')
        .data(pieces)
        .join('path')
        .attr('d', arc)
        .attr('fill', (g) => scale(g.k.values[g.i]));
      shapes.filter((g) => !finite(g.k.values[g.i])).attr('opacity', 0.4);
      hover(shapes, (g) => datum(g.k, g.i));
      const center = text(cx, cy - 3, fit(name(start), r * 0.65, 11), 'middle', ink, 11, 600);
      const sub = text(cx, cy + 12, '顺时针', 'middle', muted, 10);
      shapes
        .on('pointerenter.mark', (e, g) => {
          center.text(fit(name(g.i), r * 0.65, 11));
          sub.text(fit(value(g.k.values[g.i], unit), r * 0.66, 10));
        })
        .on('pointerleave.mark', () => {
          center.text(fit(name(start), r * 0.65, 11));
          sub.text('顺时针');
        });
      path(cx, cy - r - 4, cx, cy - r + 3, ink, '', 2);
      text(l, 14, fit('内 → 外' + (unit ? '　' + unit : ''), width, 11), 'start', muted, 11, 550);
      const room = h - 72,
        dy = clamp(room / series.length, 12, 26);
      const rows = Math.min(Math.floor(room / dy), series.length);
      const fs = dy < 15 ? 10 : 11;
      series.slice(0, rows).forEach((k, j) => {
        const pos = 22 + dy * (j + 0.5);
        text(l, pos + fs * 0.33, String(j + 1).padStart(2, '0'), 'start', tone, fs, 600);
        text(l + 21, pos + fs * 0.33, fit(k.name, width - 24, fs), 'start', ink, fs, 450);
      });
      scaleKey(l, h - 45, width, range, tone);
      footer(name(start) + ' — ' + name(x.length - 1), start ? '仅绘末尾 ' + n + ' 项' : '从十二点方向起读');
    }
    function calendar() {
      const input = dates.map((q) => q && Date.parse(q + 'T00:00:00Z'));
      if (
        !shortDates ||
        input.some((ms, i) => !finite(ms) || new Date(ms).toISOString().slice(0, 10) !== dates[i])
      )
        return message('请选用日期横轴，每天至多一行');
      const map = new Map(input.map((ms, i) => [ms, i]));
      const days = 86400000;
      const monday = (ms) => ms - ((new Date(ms).getUTCDay() + 6) % 7) * days;
      const end = monday(d3.max(input)),
        first = monday(d3.min(input));
      const cap = clamp(Math.floor((w - 44) / 7), 12, 54);
      const start = Math.max(first, end - (cap - 1) * 7 * days);
      const weeks = Math.round((end - start) / (7 * days)) + 1;
      const wide = weeks > 7;
      const extent = d3.extent(s.values),
        scale = intensity(extent, s.color);
      const pad = wide ? 25 : 51,
        top = 20,
        lower = h - 31;
      const cw = (w - pad - 2) / (wide ? weeks : 7),
        ch = (lower - top) / (wide ? 7 : weeks);
      const daysCN = ['一', '二', '三', '四', '五', '六', '日'];
      daysCN.forEach((label, i) => {
        if (wide) text(pad - 7, top + ch * (i + 0.5) + 4, label, 'end', muted, 10);
        else text(pad + cw * (i + 0.5), 13, '周' + label, 'middle', muted, 11, 500);
      });
      const entries = [];
      let prior = -100;
      for (let j = 0; j < weeks; j++) {
        const ms = start + j * 7 * days,
          mon = new Date(ms),
          label = mon.toISOString().slice(5, 10).replace('-', '/');
        if (!wide) text(39, top + ch * (j + 0.5) + 4, label, 'end', muted, 10);
        else if ((!j || mon.getUTCDate() <= 7) && pad + cw * j - prior > 34 && pad + cw * j < w - 24) {
          prior = pad + cw * j;
          text(prior, 13, mon.getUTCMonth() + 1 + '月', 'start', muted, 10.5);
        }
        for (let i = 0; i < 7; i++) {
          const day = ms + i * days,
            iso = new Date(day).toISOString().slice(0, 10);
          const row = map.get(day);
          entries.push({
            row,
            iso,
            px: pad + (wide ? j : i) * cw,
            py: top + (wide ? i : j) * ch,
            v: s.values[row],
          });
        }
      }
      const inset = clamp(Math.min(ch, cw) / 14, 0.6, 2.5);
      const boxes = scene
        .selectAll('rect')
        .data(entries)
        .join('rect')
        .attr('x', (d) => d.px + inset)
        .attr('y', (d) => d.py + inset)
        .attr('width', cw - inset * 2)
        .attr('height', ch - inset * 2)
        .attr('fill', (d) => scale(d.v))
        .attr('opacity', (d) => (finite(d.v) ? 1 : 0.32))
        .attr('rx', Math.min(5, cw * 0.17, ch * 0.15));
      hover(boxes, (d) => (d.row == null ? [d.iso, '无记录'] : datum(s, d.row)));
      if (labels && Math.min(cw, ch) >= 18)
        for (const { px, py, v, iso } of entries) {
          const c = finite(v) ? foreground(scale(v)) : muted;
          const stacked = ch > 37 && cw >= 42 && finite(v);
          if (stacked) text(px + cw * 0.5, py + ch * 0.39, iso.slice(8), 'middle', c, 10, 450);
          const main = stacked ? fmt(v) : iso.slice(8),
            fs = stacked ? clamp(ch * 0.24, 11, 15) : 10;
          text(
            px + cw * 0.5,
            py + ch * (stacked ? 0.66 : 0.5) + fs * 0.32,
            fit(main, cw - 6, fs),
            'middle',
            c,
            fs,
            stacked ? 650 : 450
          );
        }
      text(
        1,
        h - 5,
        fit(
          hint + (first < start ? '末 ' + weeks + ' 周 · ' : '') + s.name + (unit ? ' · ' + unit : ''),
          w * 0.48,
          11
        ),
        'start',
        muted,
        11
      );
      const lw = Math.min(100, w * 0.18);
      const padR = Math.max(31, fmt(extent[1]).length * 6.8);
      const x0 = w - lw - padR - 6;
      text(x0 - 6, h - 5, fmt(extent[0]), 'end', muted, 10.5);
      text(x0 + lw + 5, h - 5, fmt(extent[1]), 'start', muted, 10.5);
      scene
        .append('rect')
        .attr('x', x0)
        .attr('y', h - 12)
        .attr('width', lw)
        .attr('height', 6)
        .attr('rx', 3)
        .attr('fill', gradient(scale(extent[0]), scale(extent[1]), true));
    }
    function histogram() {
      const values = s.values;
      const maxBins = Math.min(40, Math.max(5, Math.floor(w / 34)));
      let saved = histograms.get(values);
      if (!saved || saved.maxBins !== maxBins) {
        // Keep only the first four references for each tooltip. The sorted
        // buffer is independent of the immutable series and never retained.
        const scratch = new Float64Array(values.length);
        let total = 0;
        for (let i = 0; i < values.length; i++) if (finite(values[i])) scratch[total++] = values[i];
        const numbers = scratch.subarray(0, total).sort();
        const lo = numbers[0],
          hi = numbers[total - 1];
        const middle = Math.floor(total / 2);
        const median = total % 2 ? numbers[middle] : (numbers[middle - 1] + numbers[middle]) / 2;
        const number = Math.min(maxBins, Math.ceil(Math.log2(total)) + 1);
        const pad = lo === hi ? Math.max(1, Math.abs(lo) * 0.1) : 0;
        const scale = d3
          .scaleLinear()
          .domain([lo - pad, hi + pad])
          .nice(number);
        const domain = scale.domain();
        const cuts = pad > 0 ? [] : scale.ticks(number).filter((v) => v > domain[0] && v < domain[1]);
        const boundaries = [domain[0], ...cuts, domain[1]];
        const bins = boundaries.slice(1).map((x1, i) => ({ x0: boundaries[i], x1, length: 0, first: [] }));
        for (let i = 0; i < values.length; i++) {
          const v = values[i];
          if (!finite(v)) continue;
          const bin = bins[d3.bisectRight(cuts, v)];
          if (++bin.length <= 4) bin.first.push(i);
        }
        saved = { total, median, domain, bins, maxBins };
        if (Object.isFrozen(values)) histograms.set(values, saved);
      }
      const { total, median, domain, bins } = saved;
      const model = d3.scaleLinear().domain(domain);
      svg.attr('data-observed', total);
      const max = d3.max(bins, (g) => g.length);
      const end = h - 40;
      const x0 = clamp(String(max).length * 6 + 17, 29, 57);
      const xx = model.range([x0, w - 24]);
      const yy = d3.scaleLinear().domain([0, max]).nice(4).range([end, 25]);
      for (const n of yy.ticks(4)) {
        if (!Number.isInteger(n)) continue;
        path(x0, yy(n), w - 24, yy(n), grid, n ? '3 4' : '');
        text(x0 - 7, yy(n) + 4, n, 'end', muted, 10.5);
      }
      const color = s.color;
      const fills = gradient(color, mix(card, color, 0.55));
      const gap = Math.min(5, ((w - 32) / bins.length) * 0.11);
      const rects = scene
        .selectAll('rect')
        .data(bins)
        .join('rect')
        .attr('data-frequency', (g) => g.length)
        .attr('x', (g) => xx(g.x0) + gap * 0.5)
        .attr('y', (g) => yy(g.length))
        .attr('width', (g) => Math.max(0.5, xx(g.x1) - xx(g.x0) - gap))
        .attr('height', (g) => end - yy(g.length))
        .attr('rx', Math.min(gap, 4))
        .attr('fill', fills);
      hover(rects, (g) => [
        '[' + g.x0 + ', ' + g.x1 + (g === bins.at(-1) ? ']' : ')') + ' ' + unit,
        '频数　' + g.length + ' / ' + total,
        ...g.first.map((i) => String(x[i]) + '　' + value(values[i], unit, true)),
        g.length > 4 ? '另 ' + (g.length - 4) + ' 个读数' : '',
      ]);
      if (labels)
        for (const g of bins) {
          if (g.length && xx(g.x1) - xx(g.x0) > String(g.length).length * 7 + 4)
            text((xx(g.x0) + xx(g.x1)) / 2, yy(g.length) - 6, g.length, 'middle', ink, 11, 550);
        }
      for (const n of xx.ticks(Math.max(3, Math.floor(w / 83))))
        text(clamp(xx(n), 25, w - 24), end + 15, fmt(n), 'middle', muted, 10.5);
      footer(s.name + (unit ? ' · ' + unit : ''), '有效 ' + total + ' · 中位数 ' + fmt(median));
    }
    function box() {
      const stats = series.map((k) => {
        const v = k.values.filter(finite).sort(d3.ascending);
        if (!v.length) return { k, n: 0 };
        const [q1, m, q3] = [0.25, 0.5, 0.75].map((p) => d3.quantileSorted(v, p));
        const distance = (q3 - q1) * 1.5;
        const left = v[d3.bisectLeft(v, q1 - distance)],
          right = v[d3.bisectRight(v, q3 + distance) - 1];
        const visible = [];
        const step = Math.max(1, Math.ceil(v.length / Math.max(48, Math.floor(w / 3))));
        let n = 0,
          hasMin = false,
          hasMax = false;
        k.values.forEach((num, i) => {
          if (!finite(num)) return;
          const min = num === v[0],
            max = num === v.at(-1);
          if (n++ % step === 0 || (min && !hasMin) || (max && !hasMax)) visible.push({ num, i });
          if (min) hasMin = true;
          if (max) hasMax = true;
        });
        return { k, n: v.length, left, right, q1, m, q3, visible, limited: visible.length < v.length };
      });
      const caption = clamp(w * 0.21, 63, 147),
        yy = h - 38;
      const xx = d3
        .scaleLinear()
        .domain(globalExtent())
        .nice()
        .range([caption + 5, w - 23]);
      const row = (yy - 3) / stats.length;
      for (const n of xx.ticks(Math.max(3, Math.floor(w / 94)))) {
        path(xx(n), 4, xx(n), yy, grid, '3 4');
        text(xx(n), yy + 13, fmt(n), 'middle', muted, 10.5);
      }
      for (const [j, a] of stats.entries()) {
        const y = 3 + (j + 0.5) * row;
        const { k, left, right, q1, m, q3, n, visible } = a;
        const fs = row < 18 ? 10 : 11;
        text(1, y + fs * 0.37, fit(k.name, caption - 9, fs), 'start', ink, fs, 550);
        if (!n) {
          text(caption + 7, y + 3, '无有效读数');
          continue;
        }
        const dy = Math.min(row * 0.24, 15);
        const g = scene.append('g');
        g.append('rect')
          .attr('x', caption)
          .attr('width', w - caption)
          .attr('height', row)
          .attr('y', y - row / 2)
          .attr('fill', 'transparent');
        path(xx(left), y, xx(right), y, k.color);
        for (const point of [left, right]) path(xx(point), y - dy * 0.69, xx(point), y + dy * 0.69, k.color);
        g.append('rect')
          .attr('x', xx(q1) - 0.25)
          .attr('y', y - dy)
          .attr('width', 0.5 + xx(q3) - xx(q1))
          .attr('height', dy * 2)
          .attr('fill', mix(card, k.color, 0.26))
          .attr('stroke', k.color)
          .attr('stroke-width', 1.4)
          .attr('rx', Math.min(4, dy * 0.5));
        path(xx(m), y - dy, xx(m), y + dy, k.color, '', 2.6);
        hover(g, () => [
          k.name + ' · ' + n + ' 个读数',
          '中位数　' + value(m, unit),
          '四分位　' + fmt(q1) + ' — ' + fmt(q3),
          '须端　' + fmt(left) + ' — ' + fmt(right),
        ]);
        if (labels && row > 42)
          text(clamp(xx(m), caption + 24, w - 24), y - dy - 6, fmt(m), 'middle', k.color, 11, 650);
        const points = scene
          .append('g')
          .selectAll('circle')
          .data(visible)
          .join('circle')
          .attr('cx', (p) => xx(p.num))
          .attr('cy', (p) => y + Math.sin(p.i * 137.159) * dy * 0.68)
          .attr('r', (p) => (p.num < left || p.num > right ? 2.8 : 1.7))
          .attr('fill', k.color)
          .attr('opacity', (p) => (p.num < left || p.num > right ? 0.92 : 0.48));
        hover(points, (p) => [...datum(k, p.i), '中位数　' + value(m, unit)]);
      }
      footer(
        '箱体 Q1 – Q3' + (unit ? ' · ' + unit : ''),
        stats.some((a) => a.limited) ? '点已抽样 · 统计含全部有效值' : '须端按 1.5 × IQR 确定'
      );
    }
    function ridgeline() {
      const [low, high] = globalExtent();
      const caption = clamp(w * 0.19, 58, 140),
        end = w - 22;
      const cell = (h - 36) / series.length,
        base = 12;
      // Preserve unequal distances on numeric and strictly ordered time axes.
      // Otherwise the axis follows the ordinal positions of the source rows.
      let axis = x.every(finite)
        ? x
        : dates.every(Boolean)
          ? dates.map((d) => Date.parse(d + 'T00:00:00Z'))
          : null;
      if (axis && !axis.every((v, i) => representable(v) && (!i || v > axis[i - 1]))) axis = null;
      const pos = (i) => (axis ? axis[i] : i);
      const scale = d3
        .scaleLinear()
        .domain([pos(0), pos(x.length - 1)])
        .range([caption, end]);
      const xx = (i) => scale(pos(i));
      const nearest = (pixel) =>
        axis
          ? d3.bisectCenter(axis, scale.invert(pixel))
          : clamp(Math.round(scale.invert(pixel)), 0, x.length - 1);
      const span = d3
        .scaleLinear()
        .domain([low, high])
        .range([0, cell * 0.85]);
      const budget = Math.max(170, Math.floor(end - caption));
      const step = Math.ceil(x.length / budget);
      const retained = (values) => {
        const points = [];
        // Keep the envelope of each bucket; a gap breaks the path.
        for (let i = 0; i < values.length; i += step) {
          let lo = -1,
            hi = -1,
            gap = false;
          for (let j = i; j < Math.min(i + step, values.length); j++) {
            if (!finite(values[j])) {
              gap = true;
              continue;
            }
            if (lo < 0 || values[j] < values[lo]) lo = j;
            if (hi < 0 || values[j] > values[hi]) hi = j;
          }
          if (gap) points.push(null);
          if (lo >= 0) {
            points.push(Math.min(lo, hi));
            if (lo !== hi) {
              if (gap) points.push(null);
              points.push(Math.max(lo, hi));
            }
            if (gap) points.push(null);
          }
        }
        return points;
      };
      const ticks = Math.min(Math.max(1, x.length - 1), Math.max(1, Math.floor((end - caption) / 90)));
      const drawLabels = [0];
      for (let j = 1; j < ticks; j++) {
        const candidate = nearest(caption + (j * (end - caption)) / ticks);
        if (xx(candidate) - xx(drawLabels.at(-1)) > 72 && end - xx(candidate) > 87)
          drawLabels.push(candidate);
      }
      if (x.length > 1) drawLabels.push(x.length - 1);
      for (const i of drawLabels) {
        path(xx(i), base, xx(i), base + cell * series.length, grid, '3 4');
        text(Math.min(xx(i), w - 39), h - 8, fit(name(i), 71, 10.5), 'middle', muted, 10.5);
      }
      text(
        caption,
        9,
        fit(
          hint + '共同范围  ' + fmt(low) + ' — ' + value(high, unit),
          step > 1 ? (end - caption) * 0.68 : end - caption,
          10.5
        ),
        'start',
        muted,
        10.5
      );
      if (step > 1) text(end, 9, '保留区间极值', 'end', muted, 10.5);
      for (const [j, k] of series.entries()) {
        const y = base + (j + 1) * cell,
          fs = cell < 19 ? 10 : 11;
        text(1, y - cell * 0.44 + 4, fit(k.name, caption - 10, fs), 'start', ink, fs, 550);
        path(caption, y, end, y, grid);
        const points = retained(k.values);
        if (!points.some((i) => i != null)) {
          text(caption + 3, y - cell * 0.4 + 3, '未测', 'start', muted, 10);
          continue;
        }
        const yy = (i) => y - span(k.values[i]);
        const color = k.color;
        const curve = d3.curveMonotoneX;
        const area = d3
          .area()
          .defined((i) => i != null)
          .x(xx)
          .y0(y)
          .y1(yy)
          .curve(curve);
        const line = d3
          .line()
          .defined((i) => i != null)
          .x(xx)
          .y(yy)
          .curve(curve);
        scene
          .append('path')
          .attr('d', area(points))
          .attr('fill', gradient(color, color, false, 0.64, 0.06));
        const stroke = scene
          .append('path')
          .attr('d', line(points))
          .attr('stroke', color)
          .attr('fill', 'none')
          .attr('stroke-width', cell > 22 ? 2 : 1.4)
          .attr('stroke-linejoin', 'round')
          .attr('stroke-linecap', 'round');
        shade(stroke, color);
        {
          for (const [j, i] of points.entries()) {
            if (i == null || (x.length > 42 && (points[j - 1] != null || points[j + 1] != null))) continue;
            scene
              .append('circle')
              .attr('cx', xx(i))
              .attr('cy', yy(i))
              .attr('r', cell > 25 ? 2.5 : 1.8)
              .attr('fill', color)
              .attr('stroke', card)
              .attr('stroke-width', 0.8);
          }
        }
        const tracer = scene
          .append('circle')
          .attr('r', 4)
          .attr('fill', color)
          .attr('stroke', card)
          .attr('stroke-width', 1.35)
          .attr('opacity', 0);
        const hot = scene
          .append('rect')
          .attr('x', caption - 3)
          .attr('y', y - cell)
          .attr('width', end - caption + 6)
          .attr('height', cell)
          .attr('fill', 'transparent');
        hover(hot, (_, e) => {
          const i = nearest(d3.pointer(e, svg.node())[0]);
          tracer
            .attr('cx', xx(i))
            .attr('cy', finite(k.values[i]) ? yy(i) : y)
            .attr('opacity', finite(k.values[i]) ? 1 : 0);
          return datum(k, i);
        }).on('pointerleave.trace', () => tracer.attr('opacity', 0));
      }
    }

    function density() {
      const other = series[1];
      if (!other) return message('请选择两列读数');
      const left = w < 400 ? 48 : 61,
        right = w - 15,
        top = 23,
        bottom = h - 42;
      if (right - left < 75 || bottom - top < 30) return message('请放大查看二维密度');
      const pw = right - left,
        ph = bottom - top;
      const target = labels ? 25 : Math.max(6, Math.min(16, Math.sqrt((pw * ph) / (x.length * 0.74))));
      const nx = clamp(Math.floor(pw / target), 5, 95),
        ny = clamp(Math.floor(ph / target), 3, 50);
      const model = TZSInsights.binPairs(s.values, other.values, nx, ny);
      if (!model) return message('没有共同的完整样本');
      const { x0, x1, y0, y1, paired, peak, bins } = model,
        cw = pw / nx,
        ch = ph / ny;
      const xx = d3.scaleLinear().domain([x0, x1]).range([left, right]);
      const yy = d3.scaleLinear().domain([y0, y1]).range([bottom, top]);
      const count = Math.ceil(Math.min(32, peak)),
        fills = Array.from({ length: count }, (_, i) => {
          const t = count === 1 ? 1 : i / (count - 1);
          return t < 0.72
            ? mix(mix(card, s.color, 0.28), s.color, t / 0.72)
            : mix(s.color, colors[2], (t - 0.72) / 0.28);
        });
      const paths = Array(count).fill('');
      const short = (v) => (fmt(v).length > 8 ? Number(v).toExponential(2) : fmt(v));
      const box = (x, y, W, H) =>
        'M' +
        x.toFixed(1) +
        ',' +
        y.toFixed(1) +
        'h' +
        W.toFixed(1) +
        'v' +
        H.toFixed(1) +
        'h-' +
        W.toFixed(1) +
        'Z';
      for (const n of xx.ticks(Math.max(2, Math.floor(pw / 92)))) {
        path(xx(n), top, xx(n), bottom, grid, '2 4');
        text(clamp(xx(n), left, w - 25), bottom + 14, short(n), 'middle', muted, 10);
      }
      for (const n of yy.ticks(Math.max(2, Math.floor(ph / 39)))) {
        path(left, yy(n), right, yy(n), grid, '2 4');
        text(left - 7, yy(n) + 3, short(n), 'end', muted, 10);
      }
      const labelSeries = (k) => k.name + (k.unit ? ' (' + k.unit + ')' : '');
      text(2, 13, fit('纵 · ' + labelSeries(other), w * 0.5), 'start', ink, 11, 500);
      text(w - 3, 13, fit('横 · ' + labelSeries(s), w * 0.48), 'end', ink, 11, 500);
      const tone = (k) => (peak === 1 ? 0 : Math.round((Math.log(k) / Math.log(peak)) * (count - 1)));
      bins.forEach((d) => {
        paths[tone(d.count)] += box(left + cw * d.col + 0.35, top + ch * d.row + 0.35, cw - 0.7, ch - 0.7);
      });
      const base = scene.append('g').attr('data-paired', paired);
      paths.forEach((d, i) => {
        if (d) base.append('path').attr('fill', fills[i]).attr('d', d);
      });
      if (labels)
        bins.forEach((d) => {
          const title = String(d.count);
          if (title.length * 6 + 3 <= cw && ch >= 14)
            text(
              left + cw * (d.col + 0.5),
              top + ch * (d.row + 0.5) + 3,
              title,
              'middle',
              foreground(fills[tone(d.count)]),
              10,
              500
            );
        });
      const cursor = scene
        .append('rect')
        .attr('width', cw)
        .attr('height', ch)
        .attr('fill', 'none')
        .attr('stroke', ink)
        .attr('stroke-width', 1.3)
        .attr('pointer-events', 'none')
        .attr('opacity', 0);
      const suffix = (k, min, max) =>
        k.name + '　' + min + (min === max ? '' : ' 至 ' + max) + (k.unit ? ' ' + k.unit : '');
      scene
        .append('rect')
        .attr('x', left)
        .attr('y', top)
        .attr('width', pw)
        .attr('height', ph)
        .attr('fill', 'transparent')
        .style('cursor', 'crosshair')
        .on('pointermove.viz', (e) => {
          const [px, py] = d3.pointer(e, svg.node());
          const col = clamp(Math.floor((px - left) / cw), 0, nx - 1),
            row = clamp(Math.floor((py - top) / ch), 0, ny - 1);
          const cell = bins[row * nx + col];
          cursor
            .attr('x', left + col * cw)
            .attr('y', top + row * ch)
            .attr('opacity', cell ? 1 : 0);
          if (!cell) return hide();
          show(e, [
            '本格实测范围',
            '频数　' + cell.count + ' / ' + paired,
            suffix(s, cell.xMin, cell.xMax),
            suffix(other, cell.yMin, cell.yMax),
            '首条记录　' + x[cell.first],
          ]);
        })
        .on('pointerleave.viz', () => {
          cursor.attr('opacity', 0);
          hide();
        });
      const swatch = Math.min(95, w * 0.18);
      text(2, h - 5, '1', 'start', muted, 10);
      fills.forEach((fill, i) =>
        scene
          .append('rect')
          .attr('x', 15 + (i * swatch) / count)
          .attr('y', h - 12)
          .attr('width', swatch / count + 0.15)
          .attr('height', 7)
          .attr('fill', fill)
      );
      text(22 + swatch, h - 5, peak + ' 次' + (w > 410 ? ' · 对数色阶' : ''), 'start', muted, 10);
      text(w - 3, h - 5, '有效配对 ' + paired + ' / ' + x.length, 'end', muted, 10.5);
    }

    const registry = { density, ridgeline, histogram, box, calendar, radial: spiral };
    const area = ['treemap', 'sunburst', 'pack'].includes(type);
    try {
      if (!s || !x.length || !series.some((k) => k.values.some(finite))) message('当前范围没有有效读数');
      else if (type !== 'density' && !single && series.some((k) => (k.unit || '') !== unit))
        message('请选用相同单位的数值列');
      else if (series.some((k) => k.values.some((v) => finite(v) && !representable(v))))
        message('数值超出当前图形可显示的精度范围');
      else if (area) {
        const data = areaData();
        if (data.error) message(data.error);
        else ({ treemap: tree, sunburst: partition, pack: packed })[type](data);
      } else if (Object.hasOwn(registry, type)) registry[type]();
      else message('未找到对应的绘图方式');
    } catch (err) {
      svg.remove();
      tip.remove();
      throw err;
    }
    const animation =
      ctx.motion &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches &&
      scene.node().animate?.(
        [
          { opacity: 0.26, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 420, easing: 'cubic-bezier(.1,.55,.2,1)' }
      );
    return () => {
      animation?.cancel?.();
      svg.selectAll('*').on('.viz', null).on('.trace', null).on('.mark', null);
      svg.remove();
      tip.remove();
    };
  }
  root.TZSD3 = Object.freeze({ render });
})(globalThis);
