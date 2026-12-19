'use strict';
// All ECharts options are built locally. Data sources can supply text and
// measurements, never option objects, executable formatters, or html.
((root) => {
  const snapshots = new WeakMap();
  const finite = Number.isFinite;
  const font = '-apple-system, "PingFang SC", sans-serif';
  const escape = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  const short = (s, n = 10) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));
  const num = (n) =>
    !finite(n)
      ? '—'
      : Math.abs(n) >= 1e6 || (n && Math.abs(n) < 0.001)
        ? n.toExponential(2)
        : String(+n.toPrecision(5));
  const date = (x) => (/^\d{4}[-/]\d\d[-/]\d\d$/.test(x) ? String(x).slice(5).replace('-', '/') : short(x));
  const name = (s) => s.name + (s.unit ? ' (' + s.unit + ')' : '');
  const extent = (values) => {
    let lo = Infinity,
      hi = -Infinity;
    for (const n of values)
      if (finite(n)) {
        lo = Math.min(lo, n);
        hi = Math.max(hi, n);
      }
    return [lo, hi];
  };
  const empty = (el, ctx, reason) => {
    const text = document.createElement('div');
    text.style.cssText =
      'height:100%;display:grid;place-items:center;text-align:center;font-size:13px;line-height:1.7;padding:12px';
    text.style.color = ctx.muted;
    text.textContent = reason;
    el.replaceChildren(text);
    return () => text.remove();
  };

  function render(el, ctx) {
    const E = root.echarts;
    const { type, x, ink, muted, grid, card, dark, colors } = ctx;
    const glow = ctx.glow !== false;
    const motion = ctx.motion !== false && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const w = el.clientWidth,
      h = el.clientHeight;
    const compact = ctx.compact || w < 520 || h < 210;
    const xCount = x.length;
    const firstOnly = ['donut', 'rose', 'funnel', 'gauge', 'polar'].includes(type);
    const ss = ctx.series.slice(0, firstOnly ? 1 : type === 'bubble' ? 3 : TZSSeries.max);
    const s0 = ss[0];
    const n = ss.length;
    const labelSize = compact ? 10 : 12;
    const palette = (i) => colors[i % colors.length];
    const color = (s) => s.color || palette(ss.indexOf(s));
    const alpha = (c, a) => E.color.modifyAlpha(c, a) || c;
    const gradient = (c, top, bottom) =>
      new E.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: alpha(c, top) },
        { offset: 1, color: alpha(c, bottom) },
      ]);
    const shade = (c, blur = 10) =>
      glow ? { shadowBlur: blur, shadowColor: alpha(c, dark ? 0.45 : 0.24) } : {};
    const refuse = (reason) => empty(el, ctx, reason);
    const hints = [];
    const hint = (s) => hints.push(s);
    if (!E) return refuse('未加载离线图表组件。');
    if (!n || !xCount || !ss.some((s) => s.values.some(finite))) return refuse('当前范围没有可显示的读数。');
    const units = [...new Set(ss.map((s) => s.unit))];
    if (['stack', 'stream', 'heat', 'radar'].includes(type) && units.length > 1)
      return refuse('请选择单位相同的数值列。');
    if (type === 'mixed' && units.length > 2) return refuse('柱线组合最多使用两种单位。');
    if (['stream', 'mixed', 'bubble', 'parallel'].includes(type) && n < 2)
      return refuse('请至少选择两列读数。');
    if (type === 'radar' && n < 3) return refuse('雷达图需要至少三个同单位的维度。');
    if (
      ['stream', 'donut', 'rose', 'funnel', 'polar'].includes(type) &&
      ss.some((s) => s.values.some((v) => finite(v) && v < 0))
    )
      return refuse('所选数据含负值，请选择非负数据或改用折线图。');
    if (firstOnly && type !== 'gauge' && ctx.series.length > 1) hint('仅显示 ' + short(name(s0), 18));
    if (type === 'bubble' && ctx.series.length > 3) hint('前三列');

    // Preserve source indices even after limiting a dense view or skipping a gap.
    function tail(list, max) {
      if (list.length <= max) return list;
      hint('末 ' + max + ' / ' + list.length + ' 项');
      return list.slice(-max);
    }
    if (!firstOnly && type !== 'bubble' && n < ctx.series.length) hint('仅显示前 ' + n + ' 列');
    const indices = Array.from({ length: xCount }, (_, i) => i);
    const complete = ['stream', 'radar', 'parallel', 'bubble'].includes(type)
      ? indices.filter((i) => ss.every((s) => finite(s.values[i])))
      : [];
    function details(i, fields = ss) {
      if (!Number.isInteger(i) || i < 0 || i >= xCount) return '';
      const two = fields.length > 9 && w >= 410;
      return (
        '<div style="font-weight:600;margin-bottom:5px">' +
        escape(ctx.xLabel) +
        '　' +
        escape(x[i]) +
        '</div>' + (two ? '<div class="many-advanced">' : '') +
        fields
          .map((s) => {
            const v = s.values[i],
              note = s.notes?.[i];
            return (
              '<div><div style="display:flex;align-items:baseline;gap:7px;margin-top:3px">' +
              '<span style="width:7px;height:7px;flex:none;border-radius:50%;background:' +
              escape(E.color.stringify(E.color.parse(color(s)) || [110, 110, 110, 1], 'rgba')) +
              '"></span>' +
              '<span style="flex:1;white-space:normal;overflow-wrap:anywhere">' +
              escape(s.name) +
              '</span>' +
              '<strong style="font-weight:550">' +
              (finite(v) ? escape(v) + ' ' + escape(s.unit) : '缺失') +
              '</strong></div>' +
              (note
                ? '<div style="white-space:normal;opacity:.75;font-size:11px;line-height:1.4;margin-left:14px">' +
                  escape(note) +
                  '</div>'
                : '') + '</div>'
            );
          })
          .join('') + (two ? '</div>' : '')
      );
    }
    const label = { color: muted, fontSize: labelSize, hideOverlap: true, margin: 9 };
    const valueLabel = {
      show: !!ctx.showLabels,
      position: 'top',
      color: ink,
      fontSize: labelSize,
      textBorderColor: alpha(card, 0.78),
      textBorderWidth: 2,
      formatter: (p) => num(Array.isArray(p.value) ? p.value[1] : p.value),
    };
    function pointLabels(length, inside = false) {
      const stride = Math.max(1, Math.ceil((length * (compact ? 48 : 60)) / w));
      return {
        ...valueLabel,
        position: inside ? 'inside' : 'top',
        formatter: (p) => ((length - p.dataIndex - 1) % stride === 0 ? valueLabel.formatter(p) : ''),
      };
    }
    const splitLine = { show: true, lineStyle: { color: grid, type: [3, 5], width: 1 } };
    const axisLine = { show: false };
    const axisTick = { show: false };
    const titleStyle = { color: muted, fontSize: labelSize, fontFamily: font };
    const option = {
      animation: motion,
      animationDuration: motion ? 720 : 0,
      animationEasing: 'cubicOut',
      animationThreshold: 2500,
      color: ss.map(color),
      textStyle: { color: ink, fontFamily: font },
      tooltip: {
        trigger: 'item',
        renderMode: 'html',
        transitionDuration: 0,
        confine: true,
        appendToBody: false,
        borderColor: grid,
        borderWidth: 1,
        backgroundColor: card,
        padding: [8, 12],
        textStyle: { color: ink, fontFamily: font, fontSize: 12, lineHeight: 17 },
        extraCssText:
          'border-radius:10px;box-shadow:0 6px 24px #0002;max-width:' +
          Math.max(120, Math.min(n > 9 ? 570 : 340, w - 10)) +
          'px;max-height:' +
          Math.max(72, h - 22) +
          'px;overflow:auto;pointer-events:auto',
        enterable: true,
        formatter: (p) => details(p.dataIndex),
      },
      series: [],
    };
    const valueAxis = (unit, scale = false) => ({
      type: 'value',
      scale,
      splitNumber: compact ? 3 : 5,
      axisLine,
      axisTick,
      splitLine,
      axisLabel: { ...label, formatter: (v) => num(v) + (unit ? ' ' + short(unit, 6) : '') },
    });
    const category = (keys, boundaryGap = true) => ({
      type: 'category',
      data: keys.map(String),
      boundaryGap,
      axisLabel: { ...label, formatter: (v) => date(x[Number(v)]) },
      axisLine: { show: true, onZero: false, lineStyle: { color: grid } },
      axisTick,
      splitLine: { show: false },
    });
    function dataZoom(count, extra = {}) {
      if (count < 14) return;
      option.dataZoom = [
        {
          type: 'inside',
          xAxisIndex: 0,
          filterMode: 'filter',
          zoomOnMouseWheel: 'ctrl',
          moveOnMouseMove: true,
          moveOnMouseWheel: false,
          minValueSpan: 2,
          ...extra,
        },
      ];
    }
    function cartesian() {
      const area = type === 'aurora',
        comet = type === 'comet',
        stacked = type === 'stack',
        mixed = type === 'mixed';
      const lineOnly = area || comet;
      const keys = tail(
        indices,
        lineOnly ? Math.min(9000, Math.floor(24000 / n)) : Math.max(100, Math.round(w / 2))
      );
      if (!keys.some((i) => ss.some((s) => finite(s.values[i]))))
        return '末段选区没有有效读数，请调整数据范围。';
      const xs = lineOnly ? keys.map((i) => x[i]) : [];
      const times =
        lineOnly && xs.every((t) => typeof t === 'string' && /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(t))
          ? xs.map((t) =>
              Date.parse(
                t.replace(
                  /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/,
                  (_, year, month, day) => year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0')
                )
              )
            )
          : null;
      const dateOnly = times && xs.every((t) => /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(t));
      if (dateOnly) option.useUTC = true;
      const scale = times || xs;
      const spaced =
        lineOnly &&
        keys.length > 1 &&
        scale.every((value, k) => finite(value) && (!k || value > scale[k - 1]));
      const dense = n > 9 || keys.length > Math.max(30, w / 10);
      const dual = mixed && units.length === 2;
      option.grid = {
        left: 8,
        right: dual ? 7 : 14,
        top: ctx.showLabels ? 21 : 12,
        bottom: 8,
        containLabel: true,
      };
      option.xAxis = spaced
        ? {
            type: times ? 'time' : 'value',
            axisLine: { show: true, onZero: false, lineStyle: { color: grid } },
            axisTick,
            splitLine: { show: false },
            min: 'dataMin',
            max: 'dataMax',
            splitNumber: Math.max(3, Math.floor(w / 106)),
            minInterval: dateOnly ? 86400000 : undefined,
            axisLabel: {
              ...label,
              formatter: dateOnly
                ? (v) =>
                    E.time.format(
                      v,
                      scale.at(-1) - scale[0] > 31536000000 ? '{yyyy}/{MM}' : '{MM}/{dd}',
                      true
                    )
                : times
                  ? undefined
                  : num,
            },
          }
        : category(keys, !lineOnly || keys.length === 1);
      option.yAxis = [valueAxis(units.length === 1 || dual ? units[0] : '', lineOnly)];
      if (dual) {
        option.yAxis.push({
          ...valueAxis(units[1], true),
          alignTicks: true,
          splitLine: { show: false },
          position: 'right',
        });
        hint('左轴 ' + (units[0] || '无单位') + ' · 右轴 ' + (units[1] || '无单位'));
      } else if (units.length > 1) hint('不同单位共用纵轴');
      option.tooltip.trigger = 'axis';
      option.tooltip.axisPointer = {
        type: lineOnly ? 'line' : 'shadow',
        lineStyle: { color: muted, type: 'dashed' },
        shadowStyle: { color: alpha(ink, 0.04) },
      };
      option.tooltip.formatter = (ps) => details(keys[ps[0]?.dataIndex]);
      if (spaced && keys.length >= 14)
        option.dataZoom = [
          { type: 'inside', zoomOnMouseWheel: 'ctrl', moveOnMouseMove: true, filterMode: 'none' },
        ];
      else dataZoom(keys.length);
      for (const [k, s] of ss.entries()) {
        const tone = color(s),
          isBar = stacked || (mixed && k === 0);
        const raw = keys.map((i) => s.values[i]);
        const data = spaced ? scale.map((v, j) => [v, raw[j]]) : raw;
        const common = {
          id: 'curve-' + (s.key ?? k),
          name: s.name,
          data,
          yAxisIndex: dual ? units.indexOf(s.unit) : 0,
          label: pointLabels(keys.length, stacked),
          labelLayout: { hideOverlap: true },
          emphasis: { focus: 'series' },
        };
        if (isBar) {
          option.series.push({
            ...common,
            type: 'bar',
            stack: stacked ? 'total' : undefined,
            barMaxWidth: compact ? 28 : 52,
            itemStyle: {
              color: gradient(tone, 0.97, 0.58),
              borderRadius: stacked ? [2, 2, 2, 2] : [5, 5, 1, 1],
            },
            z: 2,
          });
          continue;
        }
        const marker = n > 9 ? 4 : compact ? 5.5 : 7;
        const highlights = [];
        const dots = raw.map((v, i) => {
          if (!finite(v)) return data[i];
          const isolated = !finite(raw[i - 1]) && !finite(raw[i + 1]);
          const edge = i === raw.length - 1 || isolated;
          if (!edge) return data[i];
          const point = {
            symbolSize: marker + (isolated ? 1 : 2),
            itemStyle: { color: tone, borderColor: card, borderWidth: 1.5, ...shade(tone) },
          };
          if (!dense) return { ...point, value: data[i] };
          highlights.push({ ...point, coord: [spaced ? scale[i] : String(keys[i]), v] });
          return data[i];
        });
        const edge = raw.findLastIndex(finite);
        option.series.push({
          ...common,
          type: 'line',
          data: dots,
          smooth: area ? 0.36 : comet ? 0.14 : 0.2,
          smoothMonotone: 'x',
          connectNulls: false,
          showSymbol: !dense || !!ctx.showLabels,
          showAllSymbol: true,
          symbol: 'circle',
          markPoint: highlights.length
            ? { symbol: 'circle', silent: true, label: { show: false }, data: highlights }
            : undefined,
          symbolSize: dense ? 0 : marker - 1,
          itemStyle: { color: card, borderWidth: 1.7, borderColor: tone },
          lineStyle: {
            color: tone,
            width: n > 9 ? 1.65 : compact ? 2.1 : 2.65,
            cap: 'round',
            join: 'round',
            ...shade(tone, n > 9 ? 2 : comet ? 12 : 6),
          },
          areaStyle: area
            ? {
                origin: 'auto',
                color: new E.graphic.LinearGradient(0, 0, 0, 1, [
                  { offset: 0, color: alpha(tone, n > 9 ? 0.1 : dark ? 0.51 : 0.35) },
                  { offset: 0.47, color: alpha(tone, n > 9 ? 0.04 : dark ? 0.21 : 0.14) },
                  { offset: 1, color: alpha(tone, 0.012) },
                ]),
              }
            : undefined,
          z: 4 + k,
          emphasis: { focus: 'series', scale: 1.55, lineStyle: { width: 3.8 } },
        });
        if (comet && edge >= 0) {
          const i = keys[edge];
          option.series.push({
            type: motion ? 'effectScatter' : 'scatter',
            silent: true,
            data: [[spaced ? scale[edge] : String(i), raw[edge]]],
            symbolSize: marker + 1,
            z: 20,
            itemStyle: { color: tone, borderColor: card, borderWidth: 1.3, ...shade(tone, 12) },
            rippleEffect: { scale: 2.8, number: 2, period: 3.6 },
            tooltip: { show: false },
          });
        }
      }
      return true;
    }

    // Vertical thickness encodes a component. A gap in any component breaks
    // the entire stream, rather than interpreting an absent reading as zero.
    function river() {
      const keys = tail(indices, 3000);
      const valid = new Set(complete);
      if (!keys.some((i, j) => j && valid.has(i - 1) && valid.has(i))) return '需至少两条相邻的完整记录。';
      const totals = keys.map((i) => (valid.has(i) ? ss.reduce((sum, s) => sum + s.values[i], 0) : null));
      if (!totals.some((t, j) => t > 0 && (finite(totals[j - 1]) || finite(totals[j + 1]))))
        return '相邻完整记录需含正值，才能形成河流。';
      if (totals.includes(null)) hint('缺列处断开');
      option.grid = { left: 10, right: 12, top: 10, bottom: 6, containLabel: true };
      option.xAxis = category(keys, false);
      option.yAxis = { type: 'value', show: false, scale: true };
      dataZoom(keys.length);
      option.tooltip.trigger = 'axis';
      option.tooltip.formatter = (ps) => details(keys[ps[0]?.dataIndex]);
      const stacked = {
        type: 'line',
        stack: 'flow',
        stackStrategy: 'all',
        showSymbol: false,
        smooth: 0.28,
        smoothMonotone: 'x',
        connectNulls: false,
      };
      option.series.push({
        ...stacked,
        silent: true,
        data: totals.map((t) => (t === null ? null : -t / 2)),
        lineStyle: { width: 0, opacity: 0 },
        areaStyle: { opacity: 0 },
        emphasis: { disabled: true },
      });
      for (const s of ss)
        option.series.push({
          ...stacked,
          name: s.name,
          data: keys.map((i) => (valid.has(i) ? s.values[i] : null)),
          label: { ...pointLabels(keys.length), position: 'bottom', distance: 2 },
          labelLayout: { hideOverlap: true },
          showSymbol: !!ctx.showLabels,
          symbolSize: 0,
          areaStyle: { color: gradient(color(s), 0.98, 0.64), opacity: 1 },
          lineStyle: { color: alpha(card, 0.62), width: 1 },
          emphasis: { focus: 'series', areaStyle: { opacity: 1 } },
        });
      return true;
    }

    function radar() {
      if (!complete.length) return '所选维度没有共同的完整记录，请减少维度。';
      const selected = [...new Set([complete[0], complete.at(-1)])];
      const [a, b] = extent(selected.flatMap((i) => ss.map((s) => s.values[i])));
      const lo = Math.min(0, a),
        hi = a === 0 && b === 0 ? 1 : Math.max(0, b);
      hint(
        selected
          .map((i, j) => (selected.length === 1 ? '唯一完整行 ' : j ? '最近完整行 ' : '首次完整行 ') + x[i])
          .join('　·　')
      );
      const rad = Math.max(20, Math.min((h - 62) / 2, w * 0.28));
      const mark = selected.length === 1 ? [palette(0)] : [palette(1), palette(0)];
      option.radar = {
        center: ['50%', '50%'],
        radius: rad,
        splitNumber: 4,
        shape: 'polygon',
        axisNameGap: compact ? 6 : 11,
        axisName: {
          ...titleStyle,
          color: ink,
          formatter: (t) => short(t, Math.max(4, Math.min(15, Math.floor((w / 2 - rad - 11) / labelSize)))),
        },
        indicator: ss.map((s) => ({ name: s.name, min: lo, max: hi })),
        axisLine: { lineStyle: { color: grid } },
        splitArea: { areaStyle: { color: [alpha(mark[0], 0.07), alpha(mark[0], 0.02)] } },
        splitLine: { lineStyle: { color: grid } },
      };
      option.series = [
        {
          type: 'radar',
          symbol: 'circle',
          emphasis: { focus: 'self' },
          data: selected.map((i, j) => ({
            name: String(x[i]),
            value: ss.map((s) => s.values[i]),
            itemStyle: { color: mark[j], borderColor: card, borderWidth: 1.1 },
            lineStyle: {
              width: 2.3,
              color: mark[j],
              type: j === 0 && selected.length === 2 ? 'dashed' : 'solid',
              ...shade(mark[j], 5),
            },
            areaStyle: { color: gradient(mark[j], 0.52, 0.1) },
            symbolSize: compact ? 5 : 7,
            label: {
              show: !!ctx.showLabels && j === selected.length - 1,
              fontSize: labelSize,
              color: ink,
              formatter: (p) => num(p.value),
            },
          })),
        },
      ];
      option.tooltip.formatter = (p) => details(selected[p.dataIndex]);
      if (selected.length === 2 && !compact) hint('虚线为首次');
      return true;
    }

    function slices() {
      const funnel = type === 'funnel',
        polar = type === 'polar',
        rose = type === 'rose';
      const keys = tail(
        indices.filter((i) => finite(s0.values[i])),
        polar ? 72 : funnel ? (compact ? 8 : 15) : 36
      );
      if (!keys.some((i) => s0.values[i] > 0)) return '当前范围没有正值，无法显示比例。';
      if (keys.length < xCount && !hints.some((s) => s.startsWith('末 '))) hint('仅显示有效读数');
      const data = keys.map((i, j) => ({
        name: String(x[i]),
        value: s0.values[i],
        sourceIndex: i,
        itemStyle: { color: palette(j), borderColor: card, borderWidth: polar ? 0.4 : 1.4 },
      }));
      option.tooltip.formatter = (p) => details(p.data.sourceIndex);
      if (polar) {
        option.polar = {
          center: ['50%', '50%'],
          radius: Math.min((h - (hints.length ? 18 : 0)) * 0.378, w * 0.35),
        };
        option.angleAxis = {
          type: 'category',
          data: keys.map(String),
          axisLabel: {
            ...label,
            formatter: (t) => date(x[+t]),
            interval: Math.max(0, Math.ceil(keys.length / (compact ? 5 : 10)) - 1),
          },
          axisLine,
          axisTick,
        };
        option.radiusAxis = {
          type: 'value',
          axisLine,
          axisTick,
          axisLabel: { show: false },
          splitLine,
          splitNumber: 4,
        };
        const [min, max] = extent(data.map((d) => d.value));
        for (const d of data)
          d.itemStyle.color = E.color.lerp((d.value - min) / (max - min || 1), [
            palette(1),
            palette(2),
            color(s0),
          ]);
        option.series = [
          {
            type: 'bar',
            coordinateSystem: 'polar',
            barWidth: '80%',
            data,
            emphasis: { focus: 'self' },
            label: { ...valueLabel, position: 'middle', show: !!ctx.showLabels && keys.length <= 12 },
          },
        ];
      } else if (funnel) {
        option.series = [
          {
            type: 'funnel',
            sort: 'descending',
            left: '6%',
            width: '88%',
            top: 4,
            bottom: 2,
            gap: 2,
            maxSize: '95%',
            minSize: '0%',
            max: extent(data.map((o) => o.value))[1],
            data,
            emphasis: { focus: 'self' },
            label: {
              show: true,
              position: 'inside',
              color: '#fff',
              textBorderColor: 'rgba(0,0,0,.28)',
              textBorderWidth: 2,
              formatter: (p) => date(p.name) + (ctx.showLabels ? '　' + num(p.value) : ''),
              fontSize: labelSize,
            },
            labelLayout: { hideOverlap: true },
            itemStyle: { borderRadius: 4 },
          },
        ];
      } else {
        const bodyH = h - (hints.length ? 18 : 0);
        const radius = Math.min(w * 0.282, bodyH * 0.441);
        const central = type === 'donut';
        const few = keys.length <= (compact ? 8 : 13);
        option.series = [
          {
            type: 'pie',
            data,
            center: ['50%', '50%'],
            radius: [radius * (rose ? 0.16 : 0.67), radius],
            roseType: rose ? 'radius' : false,
            avoidLabelOverlap: true,
            percentPrecision: 1,
            animationType: 'scale',
            label: {
              show: few || !!ctx.showLabels,
              color: muted,
              fontSize: labelSize,
              alignTo: 'labelLine',
              overflow: 'truncate',
              formatter: (p) => date(p.name) + (ctx.showLabels ? '  ' + num(p.value) : ''),
            },
            labelLine: { show: true, length: 9, length2: 8, smooth: 0.21 },
            labelLayout: { hideOverlap: true },
            itemStyle: { borderRadius: keys.length < 26 ? 4 : 2 },
            emphasis: { scaleSize: 5, focus: 'self', itemStyle: { ...shade(palette(0), 12) } },
          },
        ];
        if (central) {
          option.title = {
            text: keys.length + ' 项',
            subtext: short(name(s0), Math.max(3, Math.floor(radius * 0.112))),
            left: 'center',
            top: 'middle',
            itemGap: 2,
            textStyle: { color: ink, fontSize: compact ? 15 : 20, fontWeight: 600 },
            subtextStyle: { ...titleStyle, fontSize: compact ? 10 : 11 },
          };
        }
      }
      return true;
    }
    function gauge() {
      const i = s0.values.findLastIndex(finite),
        v = s0.values[i];
      if (i < 0) return '当前范围没有有效读数。';
      const [a, b] = extent(s0.values);
      const low = Math.min(a, 0),
        high = Math.max(b, 0);
      function rounded(v) {
        if (!v) return 0;
        const step = 10 ** Math.floor(Math.log10(v)) / 2;
        const edge = Math.ceil(v / step) * step;
        return finite(edge) ? edge : v;
      }
      const min = -rounded(-low),
        max = s0.unit === '%' && high <= 100 && low === 0 ? 100 : low === high ? 1 : rounded(high);
      const size = Math.min(w, h - 15),
        thick = Math.max(8, Math.min(20, size * 0.069));
      const tone = color(s0);
      const readout = String(v).length > 10 ? num(v) : String(v);
      hint('最新有效值 · ' + x[i]);
      if (compact) hint('范围 ' + num(min) + ' 至 ' + num(max));
      option.series = [
        {
          type: 'gauge',
          radius: '92%',
          center: ['50%', '53%'],
          startAngle: 216,
          endAngle: -36,
          min,
          max,
          splitNumber: 5,
          axisLine: { roundCap: true, lineStyle: { width: thick, color: [[1, alpha(tone, 0.14)]] } },
          progress: {
            show: true,
            width: thick,
            roundCap: true,
            itemStyle: {
              color: new E.graphic.LinearGradient(0, 0, 1, 0, [
                { offset: 0, color: palette(1) },
                { offset: 1, color: tone },
              ]),
              ...shade(tone, 8),
            },
          },
          axisLabel: {
            show: !compact,
            distance: thick + 8,
            color: muted,
            fontSize: labelSize,
            formatter: (x) => (x === min || x === max ? num(x) : ''),
          },
          splitLine: { distance: 3, length: 6, lineStyle: { color: muted, width: 1 } },
          axisTick: { distance: 3, length: 3, lineStyle: { color: alpha(muted, 0.58), width: 1 } },
          pointer: { show: false },
          title: { color: muted, fontSize: labelSize, offsetCenter: [0, '27%'] },
          detail: {
            color: ink,
            fontSize: Math.max(13, Math.min(size * 0.132, 40, (size * 0.91) / readout.length)),
            fontWeight: 550,
            offsetCenter: [0, '-6%'],
            valueAnimation: false,
            formatter: () => readout,
          },
          data: [{ name: short(name(s0), compact ? 10 : 16), value: v }],
        },
      ];
      option.tooltip.formatter = () => details(i);
      return true;
    }
    function heat() {
      const keys = tail(indices, Math.max(20, Math.floor(w / 8)));
      const cells = [];
      ss.forEach((s, j) =>
        keys.forEach((i, k) => {
          if (finite(s.values[i])) cells.push([k, j, s.values[i]]);
        })
      );
      if (!cells.length) return '末段选区没有有效读数，请调整数据范围。';
      const [min, max] = extent(cells.map((d) => d[2]));
      const scale = [alpha(palette(1), 0.13), alpha(palette(1), 0.63), palette(1), palette(2), palette(0)];
      option.grid = { left: 4, right: 10, top: 8, bottom: 7, containLabel: true };
      option.xAxis = category(keys);
      dataZoom(keys.length);
      option.yAxis = {
        type: 'category',
        data: ss.map((s) => s.name),
        inverse: true,
        axisLine,
        axisTick,
        axisLabel: { ...label, interval: 0, formatter: (t) => short(t, compact ? 7 : 15), hideOverlap: true },
      };
      option.visualMap = {
        min,
        max: max === min ? max + 1 : max,
        show: false,
        inRange: { color: scale },
        dimension: 2,
      };
      option.series = [
        {
          type: 'heatmap',
          data: cells,
          itemStyle: { borderColor: card, borderWidth: keys.length < 40 ? 3 : 1, borderRadius: 5 },
          label: {
            show: !!ctx.showLabels && keys.length < Math.floor(w / 36) && n < h / 20,
            fontSize: labelSize,
            color: ink,
            formatter: (p) => num(p.value[2]),
            textBorderColor: alpha(card, 0.78),
            textBorderWidth: 2,
          },
          emphasis: { itemStyle: { borderColor: ink, borderWidth: 1 } },
        },
      ];
      option.tooltip.formatter = (p) => details(keys[p.value[0]], [ss[p.value[1]]]);
      hint('色阶 ' + num(min) + ' 至 ' + num(max) + (s0.unit ? ' ' + s0.unit : '') + ' · 留白为缺失');
      return true;
    }
    function relationship() {
      if (!complete.length) return '请选择在同一行有有效读数的数值列。';
      const bubbles = type === 'bubble';
      const keys = tail(complete, bubbles ? 3200 : 650);
      if (complete.length < xCount) hint('仅显示完整记录');
      option.tooltip.formatter = (p) => details(keys[p.dataIndex]);
      if (bubbles) {
        const values = keys.map((i) => ss.map((s) => s.values[i]));
        const max = n === 3 ? extent(values.map((a) => Math.abs(a[2])))[1] : 0;
        const symbolSize = (arr) =>
          max
            ? 5 + Math.sqrt(Math.abs(arr[2]) / max) * Math.min(compact ? 22 : 38, h * 0.17)
            : compact
              ? 9
              : 13;
        const tone = color(s0);
        hints.unshift(
          '横 ' +
            short(name(s0), compact ? 7 : 13) +
            ' · 纵 ' +
            short(name(ss[1]), compact ? 7 : 13) +
            (n === 3 ? ' · 大小 |' + short(name(ss[2]), compact ? 7 : 12) + '|' : '')
        );
        option.grid = { left: 7, right: 21, top: 17, bottom: 7, containLabel: true };
        if (keys.length >= 14)
          option.dataZoom = [
            {
              type: 'inside',
              xAxisIndex: 0,
              yAxisIndex: 0,
              filterMode: 'none',
              zoomOnMouseWheel: 'ctrl',
              moveOnMouseMove: true,
            },
          ];
        option.xAxis = { ...valueAxis('', true), boundaryGap: ['8%', '8%'] };
        option.yAxis = { ...valueAxis('', true), boundaryGap: ['10%', '10%'] };
        option.series = [
          {
            type: 'scatter',
            data: values,
            encode: { x: 0, y: 1 },
            symbolSize,
            itemStyle: {
              color: new E.graphic.RadialGradient(0.38, 0.32, 0.75, [
                { offset: 0, color: alpha(tone, 0.36) },
                { offset: 1, color: alpha(tone, 0.94) },
              ]),
              borderWidth: 1,
              borderColor: tone,
              ...shade(tone, 6),
            },
            label: { ...valueLabel, formatter: (p) => date(x[keys[p.dataIndex]]) },
            labelLayout: { hideOverlap: true },
            emphasis: { focus: 'self' },
          },
        ];
      } else {
        const limit = Math.max(4, Math.floor(w / (n * 12)));
        const lineOpacity = Math.max(0.11, Math.min(0.78, 11 / keys.length));
        option.parallel = {
          left: compact ? 44 : 65,
          right: compact ? 44 : 65,
          top: 32,
          bottom: 16,
          parallelAxisDefault: {
            type: 'value',
            scale: true,
            splitNumber: compact ? 3 : 5,
            nameLocation: 'end',
            nameGap: 14,
            nameTextStyle: { ...titleStyle, color: ink },
            axisTick,
            axisLine: { lineStyle: { color: muted } },
            axisLabel: { ...label, formatter: num, margin: 4 },
          },
        };
        option.parallelAxis = ss.map((s, i) => ({ dim: i, name: short(name(s), limit), type: 'value' }));
        option.series = [
          {
            type: 'parallel',
            data: keys.map((k, i) => ({
              name: String(x[k]),
              value: ss.map((s) => s.values[k]),
              lineStyle: {
                color: E.color.lerp(i / Math.max(keys.length - 1, 1), [palette(1), palette(2), palette(0)]),
              },
            })),
            smooth: 0.21,
            lineStyle: { width: compact ? 1.5 : 2, opacity: lineOpacity },
            activeOpacity: 0.94,
            inactiveOpacity: 0.05,
            emphasis: { lineStyle: { width: 3, opacity: 1 } },
          },
        ];
        hint('拖动坐标轴选区筛选');
      }
      return true;
    }

    const methods = {
      aurora: cartesian,
      comet: cartesian,
      mixed: cartesian,
      stack: cartesian,
      stream: river,
      radar,
      donut: slices,
      rose: slices,
      funnel: slices,
      gauge,
      heat,
      bubble: relationship,
      parallel: relationship,
      polar: slices,
    };
    if (!Object.hasOwn(methods, type)) return refuse('未识别的展示方式。');
    const result = methods[type]();
    if (result !== true) return refuse(result);

    const body = document.createElement('div');
    body.style.cssText =
      'width:100%;position:relative;cursor:default;height:' + (hints.length ? 'calc(100% - 17px)' : '100%');
    let footer;
    el.replaceChildren(body);
    if (hints.length) {
      footer = document.createElement('div');
      footer.style.cssText =
        'font:11px/17px ' +
        font +
        ';text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
      footer.style.color = muted;
      footer.textContent = hints.join('　·　');
      footer.title = footer.textContent;
      el.append(footer);
    }
    const chart = E.init(body, null, {
      renderer: 'canvas',
      devicePixelRatio: Math.min(devicePixelRatio || 1, 2),
    });
    try {
      chart.setOption(option);
    } catch (e) {
      chart.dispose();
      throw e;
    }
    let width = body.clientWidth,
      height = body.clientHeight;
    const observer = new ResizeObserver(() => {
      if (
        !body.isConnected ||
        !body.clientWidth ||
        !body.clientHeight ||
        (body.clientWidth === width && body.clientHeight === height)
      )
        return;
      width = body.clientWidth;
      height = body.clientHeight;
      chart.resize({ width, height, animation: { duration: 0 } });
    });
    observer.observe(body);
    // Background WebViews can throttle animation frames. Draw the full series
    // immediately so an export never captures an unfinished line reveal.
    if (motion) snapshots.set(el, () => {
      chart.clear();
      chart.setOption({ ...option, animation: false, animationDuration: 0, animationDurationUpdate: 0 });
    });
    return () => {
      snapshots.delete(el);
      observer.disconnect();
      chart.dispose();
      body.remove();
      footer?.remove();
    };
  }
  function prepareImage(scope) {
    scope.querySelectorAll('.viz-host').forEach((el) => snapshots.get(el)?.());
    for (const anim of scope.getAnimations?.({ subtree: true }) || []) {
      if (anim.effect?.getTiming?.().iterations !== Infinity) anim.finish();
    }
  }
  root.TZSECharts = Object.freeze({ render, prepareImage });
})(globalThis);
