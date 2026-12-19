'use strict';
// Pure grid operations work on presentation rectangles only. A unit is a whole
// column or row. Keeping them integral avoids cumulative drift across resizes.
((root) => {
  const columns = 12,
    maxRows = 1800,
    maxPages = 20,
    maxItems = 64;
  const kinds = {
    banner: [3, 3, 12, 4],
    note: [2, 3, 6, 5],
    rule: [2, 2, 12, 2],
    clock: [2, 4, 3, 5],
    metric: [2, 4, 3, 5],
    stat: [2, 4, 3, 5],
    rank: [3, 7, 6, 13],
    profile: [3, 7, 6, 13],
    breakdown: [3, 7, 9, 14],
    chart: [3, 9, 6, 13],
    xy: [3, 9, 6, 15],
    table: [3, 7, 6, 13],
    report: [3, 7, 6, 13],
    comparison: [4, 7, 12, 9],
  };
  const bound = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(n)));
  const rect = ({ x, y, w, h }) => ({ x, y, w, h });
  const sort = (a, b) => a.y - b.y || a.x - b.x;
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const inside = (q) =>
    q.x >= 0 && q.w > 0 && q.x + q.w <= columns && q.y >= 0 && q.h >= 1 && q.y + q.h <= maxRows;
  function fit(kind, box) {
    const [minW, minH, w0, h0] = kinds[kind];
    const w = bound(box.w ?? w0, minW, columns),
      h = bound(box.h ?? h0, minH, 64);
    return { x: bound(box.x ?? 0, 0, columns - w), y: bound(box.y ?? 0, 0, maxRows - h), w, h };
  }
  function down(q, placed) {
    const next = { ...q };
    let prev;
    do {
      prev = next.y;
      for (const box of placed) if (overlap(box, next)) next.y = box.y + box.h;
    } while (next.y !== prev);
    return inside(next) ? next : null;
  }
  function first(items, item, lower = 0) {
    let best = null;
    for (let x = 0; x <= columns - item.w; x++) {
      const q = down({ ...item, x, y: lower }, items);
      if (q && (!best || q.y < best.y)) best = q;
    }
    return best;
  }
  function valid(items) {
    const ids = new Set();
    return items.every((q, i) => {
      if (
        ids.has(q.id) ||
        !Object.hasOwn(kinds, q.kind) ||
        !inside(q) ||
        !Object.values(rect(q)).every(Number.isInteger)
      )
        return false;
      ids.add(q.id);
      const [minW, minH] = kinds[q.kind];
      return q.w >= minW && q.h >= minH && q.h <= 64 && !items.some((p, j) => i !== j && overlap(q, p));
    });
  }
  // Simulate, then commit atomically. Locked layers and selected layers are
  // anchors. Only intersecting neighbours are pushed. Equal cells can swap.
  function arrange(items, requests, swap = true) {
    const moving = new Map(requests.map((q) => [q.id, q]));
    if (!moving.size) return items;
    const anchors = [],
      rest = [],
      byId = new Map();
    for (const q of items) {
      const next = moving.get(q.id);
      if (next && q.lock) return null;
      if (next || q.lock) {
        const box = next ? { ...q, ...rect(next) } : q;
        anchors.push(box);
        byId.set(q.id, box);
      } else rest.push(q);
    }
    if (!valid(anchors)) return null;
    if (swap && moving.size === 1) {
      const to = requests[0],
        origin = items.find((t) => t.id === to.id);
      const other = rest.find((t) => t.x === to.x && t.y === to.y && t.w === to.w && t.h === to.h);
      if (other && origin && origin.w === to.w && origin.h === to.h) {
        return items.map((t) =>
          t === origin ? { ...t, ...rect(to) } : t === other ? { ...t, ...rect(origin) } : t
        );
      }
    }
    const fixed = anchors.slice();
    for (const q of rest.sort(sort)) {
      const place = down(q, fixed);
      if (!place) return null;
      byId.set(q.id, place);
      fixed.push(place);
    }
    return items.map((q) => byId.get(q.id));
  }
  function insert(items, q, target) {
    if (items.length >= maxItems) return null;
    let v = target ? { ...q, ...fit(q.kind, { ...q, ...target }) } : first(items, q);
    if (!v) return null;
    return arrange([...items, v], [v], false);
  }
  function delta(items, ids, dx, dy) {
    const list = items.filter((q) => ids.includes(q.id));
    if (!list.length) return [];
    const x = bound(
      dx,
      -Math.min(...list.map((t) => t.x)),
      columns - Math.max(...list.map((t) => t.x + t.w))
    );
    const y = bound(
      dy,
      -Math.min(...list.map((t) => t.y)),
      maxRows - Math.max(...list.map((t) => t.y + t.h))
    );
    return list.map((q) => ({ ...q, x: q.x + x, y: q.y + y }));
  }
  // Translate an entire selection without disturbing the spacing between
  // components. Try the original position first for pastes onto another page.
  function paste(items, copies) {
    if (!copies.length || items.length + copies.length > maxItems || !valid(copies)) return null;
    const l = Math.min(...copies.map((q) => q.x)),
      r = Math.max(...copies.map((q) => q.x + q.w));
    const t = Math.min(...copies.map((q) => q.y)),
      b = Math.max(...copies.map((q) => q.y + q.h));
    const offsets = [0];
    for (let step = 1; step <= columns; step++) {
      if (r + step <= columns) offsets.push(step);
      if (l - step >= 0) offsets.push(-step);
    }
    let best = null;
    for (const dx of offsets) {
      let dy = 0;
      while (dy + b <= maxRows) {
        let next = dy;
        for (const item of copies) {
          const test = { ...item, x: item.x + dx, y: item.y + dy };
          for (const prior of items)
            if (overlap(test, prior)) next = Math.max(next, prior.y + prior.h - item.y);
        }
        if (next === dy) {
          if (!best || dy < best.dy) best = { dx, dy };
          break;
        }
        dy = next;
      }
      if (best?.dy === 0) break;
    }
    if (!best) {
      const shift = copies.map((q) => ({ ...q, y: q.y - t }));
      if (t > 0) return paste(items, shift);
      return null;
    }
    const boxes = [...items, ...copies.map((q) => ({ ...q, x: q.x + best.dx, y: q.y + best.dy }))];
    return valid(boxes) ? boxes : null;
  }
  function resize(q, edge, x, y) {
    const [minW, minH] = kinds[q.kind];
    const b = { ...q };
    if (edge.includes('e')) b.w = bound(q.w + x, minW, columns - q.x);
    if (edge.includes('s')) b.h = bound(q.h + y, minH, Math.min(64, maxRows - q.y));
    if (edge.includes('w')) {
      b.x = bound(q.x + x, 0, q.x + q.w - minW);
      b.w = q.x + q.w - b.x;
    }
    if (edge.includes('n')) {
      b.y = bound(q.y + y, Math.max(0, q.y + q.h - 64), q.y + q.h - minH);
      b.h = q.y + q.h - b.y;
    }
    return b;
  }
  function compact(items, mode = 'vertical') {
    const boxes = items.filter((q) => q.lock),
      byId = new Map();
    for (const q of items.filter((q) => !q.lock).sort(sort)) {
      const next = mode === 'vertical' ? down({ ...q, y: 0 }, boxes) : first(boxes, q);
      if (!next) return null;
      boxes.push(next);
      byId.set(q.id, next);
    }
    return items.map((q) => byId.get(q.id) || q);
  }
  function align(items, ids, op) {
    const selected = items.filter((q) => ids.includes(q.id));
    if (selected.length < 2) return items;
    const left = Math.min(...selected.map((q) => q.x)),
      top = Math.min(...selected.map((q) => q.y));
    const right = Math.max(...selected.map((q) => q.x + q.w)),
      bottom = Math.max(...selected.map((q) => q.y + q.h));
    const lead = selected.find((q) => q.id === ids[0]);
    const list = selected.map((q) => {
      let next = { ...q };
      if (op === 'top') next.y = top;
      if (op === 'left') next.x = left;
      if (op === 'right') next.x = right - q.w;
      if (op === 'bottom') next.y = bottom - q.h;
      if (op === 'width') next.w = lead.w;
      if (op === 'height') next.h = lead.h;
      return next;
    });
    if (['across', 'down'].includes(op)) {
      const horizontal = op === 'across',
        coord = horizontal ? 'x' : 'y',
        dim = horizontal ? 'w' : 'h';
      list.sort((a, b) => a[coord] - b[coord]);
      const space =
        ((horizontal ? right - left : bottom - top) - list.reduce((s, q) => s + q[dim], 0)) /
        (list.length - 1);
      if (space < 0) return null;
      let offset = horizontal ? left : top;
      for (const q of list) {
        q[coord] = Math.round(offset);
        offset += q[dim] + space;
      }
    }
    return arrange(items, list, false);
  }
  root.PageGrid = Object.freeze({
    columns,
    maxRows,
    maxPages,
    maxItems,
    kinds,
    bound,
    rect,
    sort,
    overlap,
    fit,
    valid,
    arrange,
    first,
    insert,
    delta,
    paste,
    resize,
    compact,
    align,
  });
})(globalThis);
