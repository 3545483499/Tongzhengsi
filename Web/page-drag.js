'use strict';
// Use pointer events rather than HTML drops. Never read transferred files,
// URLs, markup, data values or text from the system pasteboard.
const PageDrag = (() => {
  const G = PageGrid;
  let operation = null;
  function cancel() {
    operation?.finish(false);
  }
  function marquee(event, base, onPick) {
    if (operation || event.button !== 0 || event.isPrimary === false) return;
    const desk = $('.pe-desk'),
      area = desk.getBoundingClientRect();
    const id = event.pointerId,
      startX = event.clientX,
      startY = event.clientY;
    const blocks = $$('.pg-block', desk);
    const box = document.createElement('div');
    box.className = 'pe-marquee';
    let started = false,
      chosen = base;
    function move(e) {
      if (e.pointerId !== id) return;
      const x = Math.max(area.left, Math.min(area.right, e.clientX)),
        y = Math.max(area.top, Math.min(area.bottom, e.clientY));
      if (!started) {
        if (Math.hypot(x - startX, y - startY) < 4) return;
        started = true;
        try {
          desk.setPointerCapture(id);
        } catch {}
        $('#pe-shell').append(box);
      }
      e.preventDefault();
      const left = Math.min(startX, x),
        top = Math.min(startY, y),
        right = Math.max(startX, x),
        bottom = Math.max(startY, y);
      Object.assign(box.style, {
        left: left + 'px',
        top: top + 'px',
        width: right - left + 'px',
        height: bottom - top + 'px',
      });
      const hits = new Set(base);
      for (const block of blocks) {
        const bounds = block.getBoundingClientRect();
        const hit = bounds.right > left && bounds.left < right && bounds.bottom > top && bounds.top < bottom;
        if (hit) hits.add(block.dataset.uid);
        block.classList.toggle('pe-marked', hit);
      }
      chosen = [...hits];
    }
    function up(e) {
      if (e.pointerId !== id) return;
      move(e);
      finish(true);
    }
    function finish(apply) {
      if (!operation) return;
      operation = null;
      box.remove();
      if (desk.hasPointerCapture(id)) desk.releasePointerCapture(id);
      for (const block of blocks) block.classList.remove('pe-marked');
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('blur', cancel);
      onPick(apply ? chosen : null);
    }
    operation = { finish };
    window.addEventListener('pointermove', move, { capture: true, passive: false });
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('blur', cancel);
  }
  function start(event, { mode, edge, item, items, ids, step, onCommit, onCancel }) {
    if (operation || event.button !== 0 || event.isPrimary === false) return;
    const shell = $('#pe-shell'),
      desk = $('.pe-desk'),
      surface = $('.pg-surface', desk),
      overlay = $('.pe-overlay');
    if (!shell || !desk || !surface || !overlay) return;
    const id = event.pointerId,
      sx = event.clientX,
      sy = event.clientY;
    const startRect = surface.getBoundingClientRect();
    const scale = startRect.width / surface.offsetWidth;
    const cell = startRect.width / G.columns,
      row = step * scale;
    let x = sx,
      y = sy,
      started = false,
      scrollFrame,
      needsPaint = false,
      proposed = null,
      validTarget = false;
    const moving = items.filter((t) => ids.includes(t.id));
    let message = '';
    function prepare() {
      started = true;
      shell.classList.add('pe-dragging');
      try {
        shell.setPointerCapture(id);
      } catch {}
      overlay.innerHTML = '';
      const indicator = document.createElement('div');
      indicator.className = 'pe-hud';
      shell.append(indicator);
      if (mode === 'new') {
        const label = document.createElement('div');
        label.className = 'pe-dragcard';
        label.textContent = PageModel.gridName(item);
        shell.append(label);
      }
      const plane = $('.pe-plane', desk);
      plane.style.height = plane.offsetHeight + Math.ceil(Math.max(item.h + 4, 16) * row) + 'px';
      document.body.style.cursor = mode === 'size' ? edge + '-resize' : 'grabbing';
      scrollFrame = requestAnimationFrame(scrollLoop);
    }
    function paint() {
      const area = desk.getBoundingClientRect(),
        bounds = surface.getBoundingClientRect();
      const inside = x >= area.left && x <= area.right && y >= area.top && y <= area.bottom;
      const newCard = $('.pe-dragcard', shell);
      if (newCard) {
        newCard.hidden = inside;
        newCard.style.left = x + 12 + 'px';
        newCard.style.top = y + 10 + 'px';
      }
      let requests = [];
      if (mode === 'new') {
        requests = [
          {
            ...item,
            x: G.bound((x - bounds.left) / cell - item.w / 2, 0, 12 - item.w),
            y: G.bound((y - bounds.top) / row - Math.min(item.h / 2, 3), 0, G.maxRows - item.h),
          },
        ];
      } else {
        const dx = Math.round((x - sx - (bounds.left - startRect.left)) / cell),
          dy = Math.round((y - sy - (bounds.top - startRect.top)) / row);
        requests = mode === 'size' ? [G.resize(item, edge, dx, dy)] : G.delta(items, ids, dx, dy);
      }
      const key = JSON.stringify(requests.map(G.rect));
      const changed = overlay.dataset.key !== key;
      if (changed && inside)
        proposed = mode === 'new' ? G.insert(items, item, requests[0]) : G.arrange(items, requests);
      validTarget = inside && !!proposed;
      const hud = $('.pe-hud', shell);
      hud.hidden = !inside;
      overlay.hidden = !inside;
      if (!inside) {
        message = '';
        return;
      }
      const lead = requests.find((r) => r.id === item.id) || requests[0];
      if (!lead) return;
      if (!changed) {
        hud.style.left = Math.max(5, Math.min(innerWidth - hud.offsetWidth - 6, x + 14)) + 'px';
        hud.style.top = Math.max(12, Math.min(innerHeight - 48, y + 20)) + 'px';
        return;
      }
      const shifted = (proposed || []).filter(
        (q, i) => items[i] && !ids.includes(q.id) && (q.x !== items[i].x || q.y !== items[i].y)
      );
      message = proposed
        ? `第 ${lead.x + 1} 列　${lead.y + 1} 行　·　${lead.w} × ${lead.h}${shifted.length ? '　·　让位 ' + shifted.length + ' 项' : ''}`
        : '此处有锁定组件或超出画布';
      hud.textContent = message;
      hud.classList.toggle('bad', !proposed);
      hud.style.left = Math.max(5, Math.min(innerWidth - hud.offsetWidth - 6, x + 14)) + 'px';
      hud.style.top = Math.max(12, Math.min(innerHeight - 48, y + 20)) + 'px';
      overlay.dataset.key = key;
      overlay.replaceChildren();
      function frame(q, cls) {
        const g = document.createElement('div');
        g.className = 'pe-ghost ' + cls;
        PageScene.position(g, q);
        overlay.append(g);
      }
      for (const q of shifted) frame(q, 'other');
      for (const q of requests) frame(q, proposed ? 'selected' : 'bad');
    }
    function scrollLoop() {
      if (!operation || !started) return;
      const area = desk.getBoundingClientRect();
      if (x >= area.left && x <= area.right && y >= area.top && y <= area.bottom) {
        const direction = (p, a, b) =>
          p - a < 36 ? -Math.ceil((36 - p + a) / 3) : b - p < 36 ? Math.ceil((36 - b + p) / 3) : 0;
        const dx = direction(x, area.left, area.right),
          dy = direction(y, area.top, area.bottom);
        if (dx || dy) {
          if (
            dy > 0 &&
            desk.scrollTop + desk.clientHeight >= desk.scrollHeight - 6 &&
            desk.scrollHeight < G.maxRows * row
          ) {
            const plane = $('.pe-plane', desk);
            plane.style.height = plane.offsetHeight + Math.ceil(10 * row) + 'px';
          }
          desk.scrollBy(dx, dy);
          needsPaint = true;
        }
      }
      if (needsPaint) {
        needsPaint = false;
        paint();
      }
      scrollFrame = requestAnimationFrame(scrollLoop);
    }
    function move(e) {
      if (e.pointerId !== id) return;
      x = e.clientX;
      y = e.clientY;
      if (!started && Math.hypot(x - sx, y - sy) < 5) return;
      if (!started) prepare();
      e.preventDefault();
      needsPaint = true;
    }
    function up(e) {
      if (e.pointerId !== id) return;
      if (started) {
        x = e.clientX;
        y = e.clientY;
        paint();
      }
      finish(true);
    }
    function finish(apply) {
      if (!operation) return;
      operation = null;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('blur', cancel);
      cancelAnimationFrame(scrollFrame);
      if (started) {
        const swallow = (e) => {
          e.stopImmediatePropagation();
          e.preventDefault();
        };
        document.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => document.removeEventListener('click', swallow, true), 0);
        shell.classList.remove('pe-dragging');
        if (shell.hasPointerCapture(id)) shell.releasePointerCapture(id);
        overlay.replaceChildren();
        delete overlay.dataset.key;
        overlay.hidden = true;
        $('.pe-dragcard', shell)?.remove();
        $('.pe-hud', shell)?.remove();
        document.body.style.cursor = '';
      }
      if (started && apply && validTarget) onCommit(proposed);
      else {
        if (started && apply && !proposed && message) toast(message, true);
        onCancel(started);
      }
    }
    operation = { finish };
    window.addEventListener('pointermove', move, { capture: true, passive: false });
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('blur', cancel);
  }
  return {
    start,
    marquee,
    cancel,
    get busy() {
      return !!operation;
    },
  };
})();
