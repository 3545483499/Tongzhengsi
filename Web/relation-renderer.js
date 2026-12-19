'use strict';
((root) => {
  let serial = 0;
  const finite = Number.isFinite;
  const fmt = (v) => String(+v.toPrecision(6));
  const shorten = (s, n) => {
    s = String(s).replace(/^\d{4}-(\d\d)-(\d\d)$/, '$1/$2');
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  };

  // Pairwise complete observations only. Rescale before Welford updates to
  // avoid squaring large readings. Each pair has its own sample size.
  function pearson(x, y) {
    let sx = 0,
      sy = 0;
    for (let i = 0; i < x.length; i++)
      if (finite(x[i]) && finite(y[i])) {
        sx = Math.max(sx, Math.abs(x[i]));
        sy = Math.max(sy, Math.abs(y[i]));
      }
    let n = 0,
      mx = 0,
      my = 0,
      xx = 0,
      yy = 0,
      xy = 0;
    for (let i = 0; i < x.length; i++) {
      if (!finite(x[i]) || !finite(y[i])) continue;
      const a = x[i] / (sx || 1),
        b = y[i] / (sy || 1);
      const dx = a - mx,
        dy = b - my;
      n++;
      mx += dx / n;
      my += dy / n;
      xx += dx * (a - mx);
      yy += dy * (b - my);
      xy += dx * (b - my);
    }
    if (n < 3 || !(xx > 0 && yy > 0)) return { n };
    const r = xy / Math.sqrt(xx) / Math.sqrt(yy);
    return { n, r: Math.max(-1, Math.min(1, r)) };
  }

  function render(el, ctx) {
    const { x, series, colors, type, ink, muted, card, grid } = ctx;
    const d3 = root.d3;
    const W = el.clientWidth,
      H = el.clientHeight - 21;
    const compact = ctx.compact || W < 490 || H < 196;
    const font = compact ? 10 : 12;
    const net = type === 'network',
      sankey = type === 'sankey';
    const note = [];
    const unit = series[0]?.unit || '';
    function unavailable(text) {
      const p = document.createElement('div');
      p.style.cssText =
        'display:grid;place-items:center;text-align:center;height:100%;font-size:13px;padding:10px';
      p.style.color = muted;
      p.textContent = text;
      el.replaceChildren(p);
      return () => p.remove();
    }
    if (!d3) return unavailable('未加载离线绘图组件。');
    if (!series.length || !x.length) return unavailable('当前范围没有数据。');
    const left = series.map((s, i) => ({ index: i, name: s.name, color: s.color || colors[i], sum: 0 }));
    const right = [],
      links = [];
    if (net) {
      if (series.length < 2) return unavailable('请选择至少两个指标。');
      let few = 0,
        flat = 0;
      for (const [i, s] of series.entries())
        for (let j = i + 1; j < series.length; j++) {
          const { n, r } = pearson(s.values, series[j].values);
          if (!finite(r)) {
            if (n < 3) few++;
            else flat++;
            continue;
          }
          const a = left[i],
            b = left[j];
          const desc =
            a.name + ' × ' + b.name + '\nPearson r = ' + r.toFixed(4) + '　成对样本 ' + n + ' 条\n相关不代表因果';
          links.push({ a, b, r, desc, color: r < 0 ? colors[1] : r > 0 ? colors[0] : muted });
        }
      if (!links.length) return unavailable('无法计算相关系数。每对指标至少需要 3 条完整记录，且两列均有变化。');
      note.push('实线正相关 · 虚线负相关 · 相关不代表因果');
      if (few || flat)
        note.push(
          '略去 ' + (few + flat) + ' 对' + (few ? ' 样本不足 ' + few : '') + (flat ? ' 常数列 ' + flat : '')
        );
      left.forEach((a) => {
        const related = links.filter((l) => l.a === a || l.b === a);
        a.desc =
          a.name +
          '\n' +
          (related.length
            ? related.map((l) => (l.a === a ? l.b : l.a).name + '　r ' + l.r.toFixed(3) + '　n ' + l.n).join('\n')
            : '样本不足或数值恒定');
      });
    } else {
      if (series.some((s) => s.unit !== unit || s.values.some((v) => finite(v) && v < 0)))
        return unavailable('需同单位、非负且可以相加的权重。');
      const indices = x.map((_, i) => i).filter((i) => series.some((s) => s.values[i] > 0));
      if (!indices.length) return unavailable('当前范围没有可展示的正权重。');
      const cap = Math.max(4, Math.min(24, Math.floor(H / (font + 6))));
      const keys = indices.slice(-cap);
      note.push(
        (keys.length < indices.length ? '末 ' + keys.length + ' / ' + indices.length + ' 个' : '') +
          '正权重行 · 缺测不计' +
          (unit ? ' · ' + unit : '')
      );
      for (const [j, i] of keys.entries()) {
        const b = { name: String(x[i]), index: left.length + j, sum: 0, color: colors[(j + 1) % colors.length] };
        right.push(b);
        for (const a of left) {
          const field = series[a.index],
            v = field.values[i];
          if (!finite(v) || v <= 0) continue;
          a.sum += v;
          b.sum += v;
          const extra = field.notes?.[i];
          links.push({
            a,
            b,
            v,
            desc: a.name + ' → ' + b.name + '\n' + v + ' ' + unit + (extra ? '\n' + extra : ''),
          });
        }
      }
      const total = d3.sum(left, (d) => d.sum);
      if (!finite(total) || !finite(1000 / total) || !finite(2 * total))
        return unavailable('权重之和超出了图表的数值范围。');
      for (const a of [...left, ...right])
        a.desc =
          a.name + '\n展示权重 ' + fmt(a.sum) + ' ' + unit + '　' + ((100 * a.sum) / total).toFixed(1) + '%';
    }

    const host = document.createElement('div');
    host.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden';
    el.replaceChildren(host);
    const wrap = d3.select(host);
    const svg = wrap
      .append('svg')
      .attr('width', '100%')
      .attr('height', H)
      .attr('viewBox', [0, 0, W, H].join(' '))
      .style('display', 'block')
      .style('font-size', font + 'px');
    const defs = svg.append('defs'),
      scene = svg.append('g');
    const bands = scene.append('g'),
      dots = scene.append('g'),
      labels = scene.append('g').attr('pointer-events', 'none');
    const prefix = 'tzs-rel-' + ++serial + '-';
    const tip = document.createElement('div');
    tip.style.cssText =
      'position:absolute;pointer-events:none;white-space:pre-wrap;overflow-wrap:anywhere;overflow:hidden;font-size:12px;line-height:1.6;border:1px solid;border-radius:9px;padding:7px 10px;box-shadow:0 6px 22px #0002;z-index:2;max-width:95%;max-height:97%;display:none';
    Object.assign(tip.style, { background: card, color: ink, borderColor: grid });
    const caption = document.createElement('div');
    caption.style.cssText =
      'text-align:center;font-size:11px;line-height:20px;text-overflow:ellipsis;white-space:nowrap;overflow:hidden';
    caption.textContent = caption.title = note.join(' · ');
    caption.style.color = muted;
    host.append(caption, tip);
    const nodes = left.concat(right).filter((d) => net || d.sum > 0);
    function gradient(d, i) {
      const g = defs.append('linearGradient').attr('id', prefix + i);
      g.append('stop').attr('stop-color', sankey ? d.a.color : d.b.color);
      g.append('stop')
        .attr('offset', '1')
        .attr('stop-color', sankey ? d.b.color : d.a.color);
      return 'url(#' + prefix + i + ')';
    }
    function label(d, x, y, align, max) {
      const amount = ctx.showLabels && !net ? fmt(d.sum) : '';
      const room = max - Math.ceil(amount.length * 0.59 + 0.7);
      const text = amount && room >= 3 ? shorten(d.name, room) + ' ' + amount : shorten(d.name, max);
      labels
        .append('text')
        .attr('x', x)
        .attr('y', y)
        .attr('dy', '.35em')
        .attr('fill', ink)
        .attr('text-anchor', align)
        .text(text);
    }
    function path(d, shape, opacity) {
      d.opacity = opacity;
      return bands.append('path').datum(d).attr('d', shape).attr('opacity', opacity);
    }
    function node(d, kind) {
      return dots.append(kind).datum(d).attr('fill', d.color);
    }
    function flow() {
      const pad = Math.min(6, (H * 0.24) / Math.max(left.length, right.length));
      const start = Math.min(100, W * 0.21),
        end = W - start,
        bar = compact ? 6 : 9;
      const total = d3.sum(left, (d) => d.sum);
      const k = (H - 10 - pad * (Math.max(left.length, right.length) - 1)) / total;
      for (const side of [left, right]) {
        const first = side === left,
          ax = first ? start - bar : end;
        const active = side.filter((d) => d.sum > 0);
        let y = (H - k * total - pad * (active.length - 1)) / 2;
        active.forEach((d) => {
          d.y = y;
          d.h = k * d.sum;
          d.cursor = y;
          y += d.h + pad;
          node(d, 'rect')
            .attr('x', ax)
            .attr('y', d.y)
            .attr('width', bar)
            .attr('height', Math.max(0.6, d.h))
            .attr('rx', 2);
        });
        sideLabels(
          active,
          first ? ax - 5 : ax + bar + 5,
          first,
          Math.floor((start - bar - 4) / font),
          (d) => d.y + d.h / 2
        );
      }
      const mid = (start + end) / 2;
      links.forEach((d, i) => {
        const u = d.a.cursor,
          v = d.b.cursor,
          t = d.v * k;
        d.a.cursor += t;
        d.b.cursor += t;
        path(
          d,
          `M${start} ${u}C${mid} ${u} ${mid} ${v} ${end} ${v}v${t}C${mid} ${v + t} ${mid} ${u + t} ${start} ${u + t}Z`,
          0.58
        )
          .attr('fill', gradient(d, i))
          .attr('stroke', card)
          .attr('stroke-width', Math.min(0.72, t * 0.15));
      });
    }
    function sideLabels(items, px, first, limit, getY) {
      const spacing = Math.min(font + 4, (H - 6) / items.length);
      let y = spacing / 2;
      items.forEach((d, i) => {
        const py = Math.max(y, Math.min(getY(d), H - spacing * (items.length - i - 0.5)));
        label(d, px, py, first ? 'end' : 'start', limit);
        y = py + spacing;
      });
    }
    function chord() {
      const n = left.length + right.length;
      const matrix = Array.from({ length: n }, () => Array(n).fill(0));
      links.forEach((d) => (matrix[d.a.index][d.b.index] = d.v));
      const radius = Math.min(H * 0.46, W * 0.29),
        cx = W / 2,
        cy = H / 2;
      const layout = d3.chordDirected().padAngle(Math.min(0.044, 1.6 / n))(matrix);
      const arc = d3
        .arc()
        .innerRadius(radius * 0.865)
        .outerRadius(radius)
        .cornerRadius(2);
      const ribbon = d3
        .ribbon()
        .radius(radius * 0.84)
        .padAngle(0.008);
      [dots, bands].forEach((layer) => layer.attr('transform', `translate(${cx} ${cy})`));
      for (const d of nodes) {
        const group = layout.groups[d.index],
          mid = (group.startAngle + group.endAngle) / 2;
        node(d, 'path').attr('d', arc(group));
        d.x = cx + Math.sin(mid) * radius;
        d.y = cy - Math.cos(mid) * radius;
      }
      layout.forEach((ch, i) => {
        const d = links.find((l) => l.a.index === ch.source.index && l.b.index === ch.target.index);
        path(d, ribbon(ch), 0.56).attr('fill', gradient(d, i));
      });
      for (const first of [true, false]) {
        const px = cx + (first ? -1 : 1) * (radius + 12);
        const items = nodes.filter((d) => d.x < cx === first).sort((a, b) => a.y - b.y);
        let y = font / 2;
        items.forEach((d, i) => {
          const gap = Math.min(font + 4, (H - 4) / items.length);
          const py = Math.max(y, Math.min(d.y, H - gap * (items.length - i - 0.5)));
          y = py + gap;
          labels
            .append('path')
            .attr('d', `M${d.x} ${d.y}L${px} ${py}`)
            .attr('stroke', d.color)
            .attr('opacity', 0.6);
          label(d, px + (first ? -4 : 4), py, first ? 'end' : 'start', Math.floor((cx - radius - 16) / font));
        });
      }
    }
    function network() {
      const R = compact ? 6 : 9;
      const rx = W * 0.26,
        ry = (H - 2 * R - 12) * 0.5;
      nodes.forEach((d, i) => {
        const a = ((i + 0.5) * Math.PI * 2) / nodes.length;
        d.x = W / 2 + rx * Math.sin(a);
        d.y = H / 2 - ry * Math.cos(a);
        const first = d.x < W / 2;
        label(
          d,
          d.x + (first ? -1 : 1) * (R + 7),
          d.y,
          first ? 'end' : 'start',
          Math.floor((W * 0.24 - R - 9) / font)
        );
        if (ctx.glow)
          dots
            .append('circle')
            .attr('cx', d.x)
            .attr('cy', d.y)
            .attr('r', R + 4)
            .attr('fill', d.color)
            .attr('opacity', 0.18);
        node(d, 'circle')
          .attr('cx', d.x)
          .attr('cy', d.y)
          .attr('r', R)
          .attr('stroke', card)
          .attr('stroke-width', 1.5);
      });
      links
        .sort((d, e) => Math.abs(e.r) - Math.abs(d.r))
        .forEach((d) => {
          const { a, b, r } = d,
            m = Math.abs(r);
          const shape = `M${a.x} ${a.y}Q${(a.x + b.x) * 0.4 + W * 0.1} ${(a.y + b.y) * 0.4 + H * 0.1} ${b.x} ${b.y}`;
          const p = path(d, shape, 0.28 + m * 0.58)
            .attr('fill', 'none')
            .attr('stroke', d.color)
            .attr('stroke-linecap', 'round')
            .attr('stroke-width', 0.8 + m * (compact ? 3 : 5))
            .attr('stroke-dasharray', r < 0 ? '5 5' : r === 0 ? '1 4' : null);
          bands
            .append('path')
            .datum(d)
            .attr('d', shape)
            .attr('fill', 'none')
            .attr('stroke', 'transparent')
            .attr('stroke-width', 9);
          if (ctx.showLabels && nodes.length <= 4) {
            const pt = p.node().getPointAtLength(p.node().getTotalLength() * 0.4);
            labels
              .append('text')
              .attr('x', pt.x)
              .attr('y', pt.y)
              .attr('fill', ink)
              .attr('text-anchor', 'middle')
              .attr('paint-order', 'stroke')
              .attr('stroke', card)
              .attr('stroke-width', 3)
              .text(r.toFixed(2));
          }
        });
    }
    if (net) network();
    else if (sankey) flow();
    else chord();
    const glyphs = dots.selectAll('*').filter((d) => !!d);
    const edges = bands.selectAll('path');
    function highlight(d) {
      const matches = (l) => l === d || l.a === d || l.b === d;
      edges.attr('opacity', (l) => (!d ? l.opacity : matches(l) ? 0.95 : 0.065));
      glyphs.attr('opacity', (n) =>
        !d || d === n || d.a === n || d.b === n || links.some((l) => matches(l) && (l.a === n || l.b === n))
          ? 1
          : 0.22
      );
    }
    function show(e, d) {
      const box = host.getBoundingClientRect();
      const focus = e.currentTarget.getBoundingClientRect();
      const px = (e.clientX ?? focus.left + focus.width / 2) - box.left,
        py = (e.clientY ?? focus.top + focus.height / 2) - box.top;
      tip.textContent = d.desc;
      tip.style.display = 'block';
      tip.style.left =
        Math.min(
          W - tip.offsetWidth,
          Math.max(0, px + 13 + tip.offsetWidth < W ? px + 13 : px - tip.offsetWidth - 13)
        ) + 'px';
      tip.style.top = Math.max(0, Math.min(H + 19 - tip.offsetHeight, py + 10)) + 'px';
    }
    function clear() {
      highlight(null);
      tip.style.display = 'none';
    }
    for (const group of [edges, glyphs]) {
      group
        .attr('tabindex', function () {
          return this.getAttribute('stroke') === 'transparent' ? null : 0;
        })
        .attr('aria-label', (d) => d.desc)
        .style('cursor', 'crosshair')
        .on('pointerenter focus', (e, d) => {
          highlight(d);
          show(e, d);
        })
        .on('pointermove', show)
        .on('pointerleave blur', clear)
        .on('keydown', (e) => {
          if (e.key === 'Escape') clear();
        });
    }
    const anim =
      ctx.motion &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches &&
      scene.node().animate?.(
        [
          { opacity: 0, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 440, easing: 'ease-out' }
      );
    return () => {
      anim?.cancel?.();
      host.remove();
    };
  }
  root.TZSRelation = Object.freeze({ render });
})(globalThis);
