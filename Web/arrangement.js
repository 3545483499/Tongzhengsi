'use strict';
// A null selection follows this page's sources. A nonempty array pins the
// ordered references, including the order in which to read each group's cells.
// Never persist a copy of the source object, its labels, or its observations.
((root) => {
  const defaults = () => ({
    refs: null, format: 'cards', columns: 0, details: true, samples: true,
    baseline: 'day', window: 5, fit: true,
  });
  const options = q => Object.fromEntries(Object.entries(defaults()).map(([k,v]) => [k, q?.[k] ?? v]));
  const key = r => r.dataId + '/' + r.panel + '/' + r.group;
  const reference = (choice, indices = choice.group.indices) => ({
    dataId: choice.d.id, panel: choice.panelIndex, group: choice.groupIndex, indices: [...indices],
  });
  const visible = items => new Set(items.flatMap(q => q.mute ? [] :
    (q.kind === 'xy' || q.type === 'xy') ? q.axes.map(a => a.dataId) : q.dataId ? [q.dataId] : []));
  function automatic(all, items) {
    const ids = visible(items);
    return all.filter(g => g.panelIndex >= 0 && ids.has(g.d.id));
  }
  function resolve(all, items, refs) {
    if (!refs) return automatic(all, items);
    const byID = new Map(all.map(g => [g.id, g]));
    const result = [];
    for (const ref of refs) {
      const choice = byID.get(key(ref));
      if (!choice || !ref.indices.length || !ref.indices.every(i => choice.group.indices.includes(i))) continue;
      result.push({ ...choice, selected: ref.indices.slice() });
    }
    return result;
  }
  function move(list, from, to) {
    const next = list.slice();
    if (from >= 0 && from < next.length && to >= 0 && to < next.length)
      next.splice(to, 0, next.splice(from, 1)[0]);
    return next;
  }
  // Only called on the editor's copy, or while committing an explicit choice.
  // A managed page remembers a removal even after its last panel is deleted.
  function materialize(pg, p, config = null) {
    if (pg.managed) return;
    if (!config && !automatic(TZSComparison.groups(p.datasets), pg.items).length) return;
    if (pg.items.length >= PageGrid.maxItems) return;
    const banner = pg.items.find(q => !q.mute && q.kind === 'banner' && q.y === 0 && q.w === 12);
    const q = PageModel.component('comparison', {}, { y: banner?.h || 0 }, options(config));
    if (config?.mute) q.mute = true;
    const items = pg.items.map(item => item === banner ? item : { ...item, y: item.y + q.h });
    items.splice(banner ? 1 : 0, 0, q);
    if (!PageGrid.valid(items)) return;
    pg.items = items;
    pg.managed = true;
    return q;
  }
  // Keep intentional margins and grid coordinates in the file. When a whole
  // comparison band is muted, remove precisely its rows in presentation.
  function presented(pg) {
    const bands = pg.items.filter(q => q.mute && q.kind === 'comparison' && q.w === 12);
    if (!bands.length) return pg;
    return { ...pg, items: pg.items.filter(q => !bands.includes(q)).map(q => ({
      ...q, y: q.y - bands.reduce((n, b) => b.y < q.y ? n + b.h : n, 0),
    })) };
  }
  // A topic page starts with the checked columns alone. Keep series with
  // incompatible units off a shared y-axis, even inside a producer group.
  function trends(choices) {
    const plots = [];
    for (const g of choices) {
      const byUnit = new Map();
      for (const k of g.selected || g.group.indices) {
        const unit = g.d.series[k].unit;
        if (!byUnit.has(unit)) byUnit.set(unit, []);
        byUnit.get(unit).push(k);
      }
      for (const [unit, indices] of byUnit) {
        const suffix = byUnit.size === 1 ? '' : ' · ' + (unit || '无单位');
        plots.push({ title: g.label + suffix, d: g.d, indices });
      }
    }
    return plots;
  }
  function topic(page, name, config, p) {
    const M = PageModel;
    const chosen = resolve(TZSComparison.available(p.datasets), page.items, config.refs);
    if (!chosen.length || (config.refs && chosen.length !== config.refs.length))
      throw Error('请先选择可用的对比组，再生成专题页。');
    const plots = trends(chosen);
    if (plots.length + 2 > PageGrid.maxItems) throw Error('所选趋势图超过单页容量，请分成几个专题。');
    const pg = { ...M.sheet(name,page.skin), managed: true,
      font: page.font, gap: page.gap, radius: page.radius, step: page.step,
      texture: page.texture, colors: { ...page.colors } };
    const banner = M.component('banner', {}, {}, { title: name, text: M.capped(p.name) });
    const band = M.component('comparison', {}, { y: banner.h }, {
      ...options(config), refs: chosen.map(g => reference(g, g.selected)), mute: config.mute,
    });
    pg.items.push(banner,band);
    let y = banner.h + band.h;
    for (let i = 0; i < plots.length;) {
      const first = plots[i], next = plots[i+1];
      const pair = next && first.indices.length <= 5 && next.indices.length <= 5 &&
        (plots.length % 2 === 0 || i > 0);
      const h = first.indices.length > 9 ? 16 : 13;
      for (const [j, plot] of (pair ? [first,next] : [first]).entries()) {
        const { d, indices } = plot;
        const repeated = plots.some(other => other !== plot && other.title === plot.title);
        const title = M.capped(plot.title + (repeated ? ' · ' + d.name : ''));
        pg.items.push(M.component('line', { d, indices }, { x: j*6, y, w: pair ? 6 : 12, h }, { title }));
      }
      i += pair ? 2 : 1;
      y += h;
    }
    if (!PageGrid.valid(pg.items)) throw Error('当前页面没有足够空间，请减少指标组。');
    return pg;
  }
  root.TZSArrangement = Object.freeze({ defaults, options, key, reference, visible, automatic, resolve, move, materialize, presented, trends, topic });
})(globalThis);
