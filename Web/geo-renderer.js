'use strict';
((root) => {
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const rad = Math.PI / 180;
  const lerp = (a, b, t) => d3.interpolateRgb(a, b)(t);
  const fade = (c, k) => {
    const rgb = d3.rgb(c);
    rgb.opacity = k;
    return String(rgb);
  };
  const fmt = (n) => String(+n.toFixed(4)) + '°';

  function render(el, ctx) {
    const w = el.clientWidth,
      h = el.clientHeight;
    const { x, series, dark, muted, ink, glow, colors } = ctx;
    const [longitude, latitude, size] = series;
    const points = [];
    let max = 0;
    if (longitude && latitude)
      for (let i = 0; i < x.length; i++) {
        const lon = longitude.values[i],
          lat = latitude.values[i],
          v = size?.values[i];
        if (!Number.isFinite(lon) || Math.abs(lon) > 180 || !Number.isFinite(lat) || Math.abs(lat) > 90) continue;
        if (Number.isFinite(v)) max = Math.max(max, Math.abs(v));
        points.push({ i, coords: [lon, lat], v });
      }
    if (!points.length) {
      const msg = document.createElement('div');
      msg.className = 'viz-message';
      msg.textContent =
        '地球散点需要有效坐标。第一列为经度（−180° 至 180°），第二列为纬度（−90° 至 90°），第三列可选。';
      el.replaceChildren(msg);
      return () => msg.remove();
    }
    const small = ctx.compact || w < 490 || h < 230;
    const dx = small ? 10 : 12;
    const split = Math.round(clamp(w * 0.61, w - Math.max(170, h * 0.96), w - (small ? 138 : 196)));
    const left = split + (small ? 4 : 11),
      space = w - left - 8;
    const cx = split / 2,
      cy = (h - 18) / 2;
    const base = Math.max(12, Math.min(cx - 15, cy - 12));
    const canvas = document.createElement('canvas'),
      dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.tabIndex = 0;
    canvas.style.cssText = 'width:100%;height:100%;display:block;cursor:grab;touch-action:none';
    canvas.setAttribute('aria-label', '地球散点，方向键旋转，加减键缩放，方括号切换地点，按 0 复位。');
    const tip = document.createElement('div');
    tip.style.cssText =
      'position:absolute;pointer-events:none;z-index:4;white-space:pre-line;overflow-wrap:anywhere;max-width:70%;max-height:94%;overflow:hidden;border-radius:8px;padding:8px 10px;line-height:1.5;font-size:12px;box-shadow:0 4px 18px #03172033;background:var(--card);color:var(--ink)';
    tip.hidden = true;
    el.replaceChildren(canvas, tip);
    const c = canvas.getContext('2d');
    c.scale(dpr, dpr);
    const projection = d3.geoOrthographic().translate([cx, cy]).precision(0.35);
    const path = d3.geoPath(projection, c),
      grid = d3.geoGraticule().step([20, 20])();
    const accent = size?.color || longitude.color || colors[0];
    const land = lerp(dark ? '#357d74' : '#87afa1', latitude.color || colors[1], 0.28);
    const coast = dark ? '#96e4c9' : '#e2f3df';
    const gold = dark ? '#ecc582' : '#a57a39';
    let current = 0,
      lon = points[0].coords[0],
      lat = points[0].coords[1],
      zoom = 1;
    let visible = [],
      drag,
      hover,
      raf = 0,
      disposed = false;
    const panelY = Math.max(10, (h - 18 - (size ? 6 : 5) * (small ? 18 : 24)) / 2);
    const line = small ? 18 : 24;
    function text(str, px, py, color = muted, sz = dx, align = 'left', limit = space, bold = false) {
      c.font = (bold ? '600 ' : '400 ') + sz + 'px -apple-system,"PingFang SC",sans-serif';
      c.textAlign = align;
      c.textBaseline = 'middle';
      c.fillStyle = color;
      str = String(str);
      if (str.length > 55) str = str.slice(0, 54) + '…';
      if (c.measureText(str).width > limit) {
        while (str.length > 1 && c.measureText(str + '…').width > limit) str = str.slice(0, -1);
        str += '…';
      }
      c.fillText(str, px, py, Math.max(1, limit));
    }
    function circle(x, y, r, fill, stroke, lw = 1) {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      if (fill) {
        c.fillStyle = fill;
        c.fill();
      }
      if (stroke) {
        c.strokeStyle = stroke;
        c.lineWidth = lw;
        c.stroke();
      }
    }
    function panel() {
      const p = hover || points[current],
        i = hover ? hover.order : current;
      c.clearRect(split, 0, w - split, h - 18);
      const top = panelY;
      text('地点  ' + (i + 1) + ' / ' + points.length, left, top, gold);
      text('‹   ›', w - 9, top, ink, small ? 15 : 18, 'right', 40, true);
      text(x[p.i], left, top + line * 1.2, ink, small ? 15 : 20, 'left', space, true);
      c.fillStyle = fade(muted, 0.28);
      c.fillRect(left, top + line * 1.93, space, 1);
      for (const [j, s] of [longitude, latitude].entries()) {
        const y = top + line * (2.65 + j);
        text(j ? '纬' : '经', left, y, muted);
        text(s.name, left + dx * 1.4, y, muted, dx, 'left', space * 0.43 - dx * 1.4);
        text(fmt(p.coords[j]), w - 9, y, ink, dx, 'right', space * 0.56, true);
      }
      if (size) {
        const y = top + 4.7 * line;
        text('按绝对值 · ' + size.name, left, y, muted);
        text(
          Number.isFinite(p.v) ? p.v + ' ' + (size.unit || '') : '未测',
          left,
          y + line,
          accent,
          dx + 2,
          'left',
          space,
          true
        );
      }
      const n = x.length - points.length;
      text(n ? '已跳过 ' + n + ' 个无效坐标' : '第 1 列经度 · 第 2 列纬度', left, h - 8, muted, dx);
    }
    function paint() {
      if (disposed) return;
      const r = base * zoom;
      c.clearRect(0, 0, w, h);
      c.save();
      c.beginPath();
      c.rect(0, 0, split, h - 18);
      c.clip();
      projection.scale(r).rotate([-lon, -lat]);
      // An engraved rim surrounds the orthographic disc; the graticule rotates with the land.
      if (glow) {
        c.shadowColor = fade(land, 0.6);
        c.shadowBlur = 15;
      }
      const ocean = c.createRadialGradient(cx - r * 0.42, cy - r * 0.52, r * 0.05, cx, cy, r);
      ocean.addColorStop(0, dark ? '#244c60' : '#507c8b');
      ocean.addColorStop(0.72, dark ? '#122c44' : '#214359');
      ocean.addColorStop(1, dark ? '#081c2d' : '#102e40');
      circle(cx, cy, r, ocean);
      c.shadowBlur = 0;
      if (root.TZSGeoLand) {
        const earth = c.createLinearGradient(cx - r * 0.4, cy - r, cx + r * 0.38, cy + r);
        earth.addColorStop(0, lerp(land, coast, 0.47));
        earth.addColorStop(0.62, land);
        earth.addColorStop(1, lerp(land, '#133245', 0.48));
        c.beginPath();
        path(root.TZSGeoLand);
        c.fillStyle = earth;
        c.fill();
        c.lineWidth = 0.56;
        c.strokeStyle = fade(coast, 0.8);
        c.stroke();
      }
      c.beginPath();
      path(grid);
      c.strokeStyle = 'rgba(220,255,251,.25)';
      c.lineWidth = 0.55;
      c.stroke();
      const shade = c.createRadialGradient(cx - r * 0.26, cy - r * 0.21, r * 0.15, cx, cy, r);
      shade.addColorStop(0, '#dcffff11');
      shade.addColorStop(0.74, '#04172100');
      shade.addColorStop(1, '#000f2477');
      circle(cx, cy, r, shade, coast, 0.9);
      circle(cx, cy, r + 5, null, fade(gold, 0.5), 0.7);
      for (let i = 0; i < 72; i++) {
        const a = (i * Math.PI) / 36;
        circle(cx + Math.sin(a) * (r + 5), cy + Math.cos(a) * (r + 5), i % 6 ? 0.65 : 1.6, gold);
      }
      const cl = Math.cos(lat * rad),
        sl = Math.sin(lat * rad);
      visible = [];
      const dense = points.length > 1700;
      for (let i = points.length - 1; i >= 0; i--) {
        const p = points[i],
          phi = p.coords[1] * rad;
        if (sl * Math.sin(phi) + cl * Math.cos(phi) * Math.cos((p.coords[0] - lon) * rad) < -1e-10) continue;
        const [a, b] = projection(p.coords);
        if (a < 0 || a > split || b < 0 || b > h - 18) continue;
        p.a = a;
        p.b = b;
        p.order = i;
        const has = Number.isFinite(p.v);
        p.radius =
          (dense ? 1.3 : small ? 2.8 : 3.6) +
          (has && max ? Math.sqrt(Math.abs(p.v) / max) * (dense ? 1 : small ? 3 : 6) : 0);
        visible.push(p);
        if (glow && !dense) {
          c.shadowColor = accent;
          c.shadowBlur = 7;
        }
        circle(a, b, p.radius, size && !has ? '#0a253a' : accent, dense ? null : '#ffefc9', 1.05);
        c.shadowBlur = 0;
      }
      const focus = hover || points[current];
      if (visible.includes(focus)) {
        const { a, b, radius: s } = focus;
        circle(a, b, s + 3, null, '#fff4ca', 1.25);
        if (ctx.showLabels) {
          const right = a < cx,
            align = right ? 'left' : 'right',
            px = a + (s + 6) * (right ? 1 : -1);
          c.shadowColor = '#092235';
          c.shadowBlur = 4;
          text(x[focus.i], px, b, 'white', dx + 1, align, split * 0.4, true);
          c.shadowBlur = 0;
        }
      }
      c.restore();
      text(
        small ? '拖动旋转 · 点击后缩放 · 双击复位' : '拖动旋转 · 点击后滚轮缩放 · 双击复位',
        cx,
        h - 8,
        muted,
        dx,
        'center',
        split - 4
      );
      panel();
    }
    function schedule() {
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0;
          paint();
        });
    }
    function hide() {
      if (hover) {
        hover = null;
        tip.hidden = true;
        schedule();
      }
    }
    function focus(i) {
      hide();
      current = (i + points.length) % points.length;
      [lon, lat] = points[current].coords;
      schedule();
    }
    function reset() {
      zoom = 1;
      focus(0);
    }
    function move(a, b, z) {
      hide();
      lon = ((((lon + a + 540) % 360) + 360) % 360) - 180;
      lat = clamp(lat + b, -90, 90);
      zoom = clamp(zoom * z, 0.7, 8);
      schedule();
    }
    function mouse(e) {
      const box = canvas.getBoundingClientRect();
      return [((e.clientX - box.left) * w) / box.width, ((e.clientY - box.top) * h) / box.height];
    }
    canvas.onpointerdown = (e) => {
      if (e.button !== 0) return;
      canvas.focus({ preventScroll: true });
      const [a, b] = mouse(e);
      if (a >= split) {
        focus(current + (a >= w - 24 || a < w - 48 ? 1 : -1));
        return;
      }
      drag = [a, b];
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
    };
    canvas.onpointermove = (e) => {
      const [a, b] = mouse(e);
      if (drag) {
        const f = 57.2958 / (base * zoom);
        move((drag[0] - a) * f, (b - drag[1]) * f, 1);
        drag = [a, b];
        return;
      }
      canvas.style.cursor = a >= split ? 'pointer' : 'grab';
      let hit = null,
        distance = Infinity;
      if (a < split)
        for (const p of visible) {
          const d = (a - p.a) ** 2 + (b - p.b) ** 2;
          if (d <= distance && d <= (p.radius + 5) ** 2) {
            distance = d;
            hit = p;
          }
        }
      if (!hit) {
        hide();
        return;
      }
      if (hover !== hit) {
        hover = hit;
        tip.textContent =
          String(x[hit.i]) +
          '\n经度 ' +
          hit.coords[0] +
          '°\n纬度 ' +
          hit.coords[1] +
          '°' +
          (size
            ? '\n' + size.name + '  ' + (Number.isFinite(hit.v) ? hit.v + ' ' + (size.unit || '') : '未测')
            : '');
        tip.hidden = false;
        schedule();
      }
      tip.style.left = clamp(a + 12, 0, w - tip.offsetWidth) + 'px';
      tip.style.top = clamp(b - 24, 0, h - tip.offsetHeight) + 'px';
    };
    canvas.onpointerleave = hide;
    canvas.onpointercancel =
      canvas.onpointerup =
      canvas.onlostpointercapture =
        () => {
          drag = null;
          canvas.style.cursor = 'grab';
        };
    canvas.ondblclick = reset;
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (document.activeElement !== canvas && !e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        move(0, 0, Math.exp(-e.deltaY * 0.002));
      },
      { passive: false }
    );
    canvas.onkeydown = (e) => {
      const shift = {
        ArrowLeft: [-8, 0, 1],
        ArrowRight: [8, 0, 1],
        ArrowUp: [0, 8, 1],
        ArrowDown: [0, -8, 1],
        '+': [0, 0, 1.2],
        '=': [0, 0, 1.2],
        '-': [0, 0, 0.84],
      }[e.key];
      if (shift) move(...shift);
      else if (e.key === '0') reset();
      else if (e.key === '[' || e.key === ']') focus(current + (e.key === '[' ? -1 : 1));
      else return;
      e.preventDefault();
    };
    paint();
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      canvas.remove();
      tip.remove();
      canvas.width = canvas.height = 0;
    };
  }
  root.TZSGeo = Object.freeze({ render });
})(globalThis);
