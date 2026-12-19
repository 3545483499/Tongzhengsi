'use strict';
// The 3D scene and the readout layer share an orthographic camera. The latter
// also draws the geometry in software when WebGL is not available in WebKit.
((root) => {
  const bound = (v, a, b) => Math.max(a, Math.min(b, v));
  const round = (n) => Number(n.toPrecision(4)).toString();
  const short = (s, n = 12) => {
    const str = String(s);
    return str.length > n ? str.slice(0, n - 1) + '…' : str;
  };
  let activeGPU = 0;

  // Preserve bucket extrema in the series in which they occurred. Do not
  // interpolate across a missing observation or write back sampled values.
  function collect(ctx, width, bars, stars) {
    const n = ctx.x.length;
    const seriesCount = Math.max(1, ctx.series.length);
    const limit = bars
      ? Math.min(bound(Math.round(width / 11), 12, 92), Math.floor(3400 / seriesCount))
      : Math.min(stars ? Math.floor(width / 3) : 1600, Math.floor((stars ? 5000 : 4600) / seriesCount));
    const stride = n <= limit ? 1 : Math.ceil(n / Math.max(1, Math.floor((limit - 2) / 2)));
    let min = Infinity,
      max = -Infinity;
    const layers = ctx.series.map((series, k) => {
      const points = [];
      let previous = -1;
      const take = (i) => {
        if (i <= previous || !Number.isFinite(series.values[i])) return;
        let split = previous < 0;
        if (!bars && !stars && !split) {
          for (let j = previous + 1; j < i; j++)
            if (!Number.isFinite(series.values[j])) {
              split = true;
              break;
            }
        }
        points.push({ i, k, value: series.values[i], split });
        previous = i;
      };
      take(0);
      for (let i = 0; i < n; i += stride) {
        let a = -1,
          b = -1;
        for (let j = i; j < Math.min(n, i + stride); j++) {
          const v = series.values[j];
          if (!Number.isFinite(v)) continue;
          if (a < 0 || v < series.values[a]) a = j;
          if (b < 0 || v > series.values[b]) b = j;
          min = Math.min(min, v);
          max = Math.max(max, v);
        }
        take(Math.min(a, b));
        take(Math.max(a, b));
      }
      take(n - 1);
      return { series, color: series.color || ctx.colors[k % ctx.colors.length], points };
    });
    return { layers, min, max, stride };
  }
  function axisScale(lo, hi, bars) {
    if (bars) {
      lo = Math.min(0, lo);
      hi = Math.max(0, hi);
    }
    if (lo === hi) {
      const pad = Math.abs(lo) * 0.25 || 1;
      lo -= pad;
      hi += pad;
    }
    const step0 = (hi - lo) / 4,
      pow = 10 ** Math.floor(Math.log10(step0));
    const step = ([1, 2, 2.5, 5, 10].find((x) => x * pow >= step0) || 10) * pow;
    const i = Math.floor(lo / step),
      j = Math.ceil(hi / step);
    return {
      lo: i * step,
      hi: j * step,
      ticks: Array.from({ length: Math.min(8, j - i + 1) }, (_, k) => (i + k) * step),
    };
  }

  function geometry(ctx, w, h, kind) {
    const { bars, stars } = kind;
    const { layers, min, max, stride } = collect(ctx, w, bars, stars);
    if (!Number.isFinite(min)) return null;
    const axis = axisScale(min, max, bars);
    if (!Number.isFinite(axis.hi - axis.lo) || !(axis.hi > axis.lo)) return null;
    const small = w < 490 || h < 220;
    const pitch0 = 0.395,
      sinP = Math.sin(pitch0);
    const fieldWidth = w - (small ? 84 : 124),
      fieldHeight = h - (small ? 52 : 66);
    const count = layers.length;
    const D = Math.min(
      fieldWidth * (bars ? 0.56 : 0.38),
      (fieldHeight * (count > 1 ? (bars ? 0.44 : 0.32) : 0.16)) / sinP
    );
    const yaw0 = Math.min(0.53, (fieldHeight * (bars ? 0.19 : 0.235)) / (fieldWidth * sinP));
    const W = (fieldWidth - D * Math.sin(yaw0)) / Math.cos(yaw0);
    const H = (fieldHeight - (W * Math.sin(yaw0) + D * Math.cos(yaw0)) * sinP) / Math.cos(pitch0);
    const n = ctx.x.length;
    const values = ctx.x.map((x) =>
      Number.isFinite(x)
        ? x
        : typeof x === 'string' && /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(x)
          ? Date.parse(x)
          : NaN
    );
    const proportional =
      !bars &&
      n > 1 &&
      values.every((x, i) => Number.isFinite(x) && (!i || x > values[i - 1])) &&
      Number.isFinite(values[n - 1] - values[0]);
    const xx = (i) =>
      n === 1
        ? 0
        : W *
          ((bars
            ? (i + 0.5) / n
            : proportional
              ? (values[i] - values[0]) / (values[n - 1] - values[0])
              : i / (n - 1)) -
            0.5);
    const yy = (v) => H * ((v - axis.lo) / (axis.hi - axis.lo) - 0.5);
    const bottom = -H / 2,
      base = bars ? yy(0) : bottom;
    const points = [];
    // Keep the smaller columns in front. Only the local render plan changes.
    if (bars) {
      for (const layer of layers) layer.peak = layer.points.reduce((v, p) => Math.max(v, Math.abs(p.value)), 0);
      layers.sort((a, b) => a.peak - b.peak);
    }
    for (let k = 0; k < count; k++) {
      const layer = layers[k];
      layer.z = D * (0.5 - (k + 0.5) / count);
      for (const p of layer.points) {
        p.k = k;
        p.x = xx(p.i);
        p.y = yy(p.value);
        p.z = layer.z;
        points.push(p);
      }
    }
    const stepW = stride > 1 ? Math.min(stride * 0.38, 1 + Math.floor(stride / 3)) : 1;
    const bw = bound(((W * stepW) / n) * 0.72, 0.6, Math.min((W / Math.max(2, n)) * stepW, 52));
    const depth = Math.min(34, (D / count) * 0.66, bw * 1.7);
    const radius = bound(18 / Math.pow(points.length, 0.33), 1.4, small ? 4 : 6);
    return {
      layers,
      points,
      base,
      bottom,
      D,
      W,
      H,
      xx,
      yy,
      bw,
      depth,
      radius,
      axis,
      yaw0,
      pitch0,
      fieldWidth,
      fieldHeight,
      small,
      stride,
    };
  }

  function threeLayer(w, h, dpr, g, kind, ctx) {
    if (!root.THREE || ctx.compact || activeGPU >= 3 || w < 355 || h < 180) return;
    const T = root.THREE;
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    });
    if (!gl) return;
    const { bars, stars } = kind,
      { bw, depth, base, points, layers, radius } = g;
    let renderer, scene;
    const dispose = () => {
      if (scene)
        for (const o of scene.children) {
          o.material?.dispose();
          o.geometry?.dispose();
          o.dispose?.();
        }
      renderer?.dispose();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      activeGPU--;
    };
    activeGPU++;
    try {
      renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true });
      renderer.setSize(Math.round(w * dpr), Math.round(h * dpr), false);
      renderer.setClearColor(0, 0);
      scene = new T.Scene();
      const far = 8 * (w + h);
      const camera = new T.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.01, far);
      if (bars || stars) {
        const shape = bars ? new T.BoxGeometry(1, 1, 1) : new T.SphereGeometry(radius, 12, 9);
        if (bars) {
          const coords = shape.getAttribute('position'),
            tint = [];
          for (let i = 0; i < coords.count; i++) {
            const f = coords.getY(i) > 0 ? 1.55 : 0.76;
            tint.push(f, f, f);
          }
          shape.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
        }
        const mat = new T.MeshStandardMaterial({ metalness: 0.08, roughness: 0.34, vertexColors: bars });
        const cloud = new T.InstancedMesh(shape, mat, points.length),
          matrix = new T.Matrix4();
        const colors = layers.map((l) => new T.Color(l.color));
        points.forEach((p, i) => {
          if (bars) {
            matrix.makeScale(bw, Math.max(0.45, Math.abs(p.y - base)), depth);
            matrix.setPosition(p.x, (p.y + base) / 2, p.z);
          } else matrix.makeTranslation(p.x, p.y, p.z);
          cloud.setMatrixAt(i, matrix);
          cloud.setColorAt(i, colors[p.k]);
        });
        cloud.frustumCulled = false;
        const key = new T.DirectionalLight(0xfffbf1, 3.25),
          rim = new T.DirectionalLight(0xe9fcff, 1.7);
        key.position.set(-0.68, 1, 0.45);
        rim.position.set(0.32, 0.45, -1);
        scene.add(cloud, new T.AmbientLight(0xffffff, 1.05), key, rim);
      } else {
        for (const layer of layers) {
          const rgb = new T.Color(layer.color),
            pos = [],
            rgba = [];
          function vertex(p, peak) {
            pos.push(p.x, peak ? p.y : base, p.z);
            rgba.push(rgb.r, rgb.g, rgb.b, peak ? (ctx.dark ? 0.62 : 0.48) : 0.035);
          }
          for (let i = 1; i < layer.points.length; i++) {
            const a = layer.points[i - 1],
              b = layer.points[i];
            if (b.split) continue;
            vertex(a, true);
            vertex(b, true);
            vertex(a, false);
            vertex(b, true);
            vertex(b, false);
            vertex(a, false);
          }
          if (!pos.length) continue;
          const shape = new T.BufferGeometry();
          shape.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
          shape.setAttribute('color', new T.Float32BufferAttribute(rgba, 4));
          const mat = new T.MeshBasicMaterial({
            side: T.DoubleSide,
            vertexColors: true,
            transparent: true,
            depthWrite: false,
          });
          mat.forceSinglePass = true;
          scene.add(new T.Mesh(shape, mat));
        }
      }
      return {
        dispose,
        paint(pad, view) {
          if (gl.isContextLost()) throw Error('WebGL context lost');
          const { sy, cy, sp, cp, zoom, cx, cy0 } = view;
          camera.left = -cx / zoom;
          camera.right = (w - cx) / zoom;
          camera.top = cy0 / zoom;
          camera.bottom = (cy0 - h) / zoom;
          camera.position.set(sy * cp * far * 0.5, sp * far * 0.5, cy * cp * far * 0.5);
          camera.lookAt(0, 0, 0);
          camera.updateProjectionMatrix();
          renderer.render(scene, camera);
          pad.drawImage(canvas, 0, 0, w, h);
        },
      };
    } catch {
      dispose();
    }
  }

  function render(el, ctx) {
    const w = el.clientWidth,
      h = el.clientHeight;
    const kind = { bars: ctx.type === 'bars3d', stars: ctx.type === 'stars3d' };
    const { bars, stars } = kind;
    const g = w > 130 && h > 90 ? geometry(ctx, w, h, kind) : null;
    const rootNode = document.createElement('div');
    rootNode.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;isolation:isolate;';
    el.replaceChildren(rootNode);
    if (!g) {
      rootNode.textContent = '当前范围没有可绘制的读数';
      rootNode.style.cssText += 'display:grid;place-items:center;font-size:12px;color:var(--muted)';
      return () => rootNode.remove();
    }
    const { layers, points, base, bottom, D, W, H, xx, yy, bw, depth, radius, axis, small } = g;
    const { ink, muted, card, dark } = ctx;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const canvas = document.createElement('canvas'),
      background = document.createElement('canvas');
    for (const c of [canvas, background]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    canvas.style.cssText = 'width:100%;height:100%;display:block;cursor:grab;touch-action:none';
    canvas.tabIndex = 0;
    const help = '拖动旋转 · 点击后滚轮缩放 · 双击复位';
    canvas.setAttribute('aria-label', '三维数据图，方向键旋转，加减键缩放，按 0 复位。');
    const tip = document.createElement('div');
    tip.style.cssText =
      'position:absolute;pointer-events:none;z-index:3;white-space:pre-line;overflow-wrap:anywhere;max-width:min(78%,280px);max-height:85%;overflow:hidden;border-radius:9px;padding:9px 12px;line-height:1.6;font-size:12px;box-shadow:0 4px 18px #071e252b;border:1px solid var(--thin);background:var(--card);color:var(--ink);';
    tip.hidden = true;
    rootNode.append(canvas, tip);
    const front = canvas.getContext('2d');
    front.scale(dpr, dpr);
    const pad = background.getContext('2d');
    pad.scale(dpr, dpr);
    let gpu;
    try {
      gpu = threeLayer(w, h, dpr, g, kind, ctx);
    } catch {
      gpu = null;
    }
    let yaw = g.yaw0,
      pitch = g.pitch0,
      scale = 1,
      drag = null,
      view,
      hover,
      frame = 0,
      disposed = false;
    const unitSet = [...new Set(layers.map((l) => l.series.unit || ''))];
    const footer =
      short(ctx.xLabel || '横轴', small ? 6 : 15) +
      (bars ? ' · 按行序' : '') +
      (unitSet.length > 1 ? ' · 多单位' : '') +
      (g.stride > 1 ? ' · 已抽样' : '');
    function project(x, y, z) {
      const { cx, cy0, sy, cy, sp, cp, zoom } = view;
      return [cx + (x * cy - z * sy) * zoom, cy0 + ((x * sy + z * cy) * sp - y * cp) * zoom];
    }
    function path(vertices, paint, opacity = 1, lw = 1, fill = false, brush = pad) {
      if (!vertices.length) return;
      brush.globalAlpha = opacity;
      brush.beginPath();
      for (const v of vertices) brush.lineTo(v[0], v[1]);
      if (fill) {
        brush.closePath();
        brush.fillStyle = paint;
        brush.fill();
      } else {
        brush.strokeStyle = paint;
        brush.lineWidth = lw;
        brush.stroke();
      }
      brush.globalAlpha = 1;
    }
    function dot(pt, r, paint, opacity = 1, brush = pad) {
      brush.globalAlpha = opacity;
      brush.fillStyle = paint;
      brush.beginPath();
      brush.arc(pt[0], pt[1], r, 0, Math.PI * 2);
      brush.fill();
      brush.globalAlpha = 1;
    }
    function faded(color) {
      pad.fillStyle = color;
      const hex = pad.fillStyle;
      return /^#[0-9a-f]{6}$/i.test(hex) ? hex + '00' : 'transparent';
    }
    function glow(pt, r, color, opacity, brush = pad) {
      const fill = brush.createRadialGradient(...pt, 0, ...pt, r);
      fill.addColorStop(0, color);
      fill.addColorStop(1, faded(color));
      dot(pt, r, fill, opacity, brush);
    }
    function text(str, x, y, align = 'left', color = muted, max = 95, brush = pad) {
      brush.font = (small ? '10' : '11') + 'px -apple-system, "PingFang SC", sans-serif';
      brush.textAlign = align;
      brush.textBaseline = 'middle';
      brush.fillStyle = color;
      brush.fillText(str, x, y, max);
    }
    function floor() {
      const left = -W * 0.5,
        right = W * 0.5,
        back = -D * 0.5,
        near = D * 0.5;
      const a = project(left, bottom, near),
        b = project(right, bottom, near),
        c = project(right, bottom, back),
        d = project(left, bottom, back);
      const color = layers[0].color;
      const floorInk = pad.createLinearGradient(...d, ...b);
      floorInk.addColorStop(0, layers[layers.length - 1].color);
      floorInk.addColorStop(1, color);
      path([a, b, c, d], floorInk, dark ? 0.085 : 0.045, 1, true);
      path([a, b, c, d, a], muted, 0.46);
      const yLabelX = view.sy > 0 ? near : back;
      const yLabels = axis.ticks.slice();
      const formatY =
        new Set(yLabels.map(round)).size === yLabels.length ? round : (t) => Number(t.toPrecision(15)).toString();
      let lastTick = Infinity;
      for (const t of yLabels) {
        const y = yy(t);
        const pt = project(left, y, yLabelX);
        const vert = project(left, y, back);
        pad.setLineDash([3, 4]);
        path([project(left, y, near), vert, project(right, y, back)], muted, 0.32, 0.85);
        pad.setLineDash([]);
        if (y <= bottom + 1 || t === 0) path([project(left, y, near), project(right, y, near)], muted, 0.47);
        if (lastTick - pt[1] < 13) continue;
        text(formatY(t), pt[0] - 7, pt[1], 'right', muted, small ? 33 : 50);
        lastTick = pt[1];
      }
      const axisTop = project(left, H / 2, yLabelX);
      path([axisTop, project(left, bottom, yLabelX)], muted, 0.5);
      if (unitSet.length === 1 && unitSet[0])
        text(short(unitSet[0], 10), axisTop[0] - 7, axisTop[1] - 14, 'right', ink, small ? 34 : 55);
      const n = ctx.x.length;
      const count = Math.min(n - 1, Math.max(1, Math.floor((W * view.cy * view.zoom) / (small ? 66 : 85))));
      let last = -100;
      for (let k = 0; k <= count; k++) {
        const i = Math.round(((n - 1) * k) / (count || 1)),
          x = xx(i),
          pt = project(x, bottom, near);
        if (pt[0] - last < (small ? 46 : 66)) continue;
        path([pt, project(x, bottom, back), project(x, H / 2, back)], muted, 0.18, 0.85);
        const val = ctx.x[i];
        const name = Number.isFinite(val)
          ? String(val)
          : short(String(val).replace(/^\d{4}-([0-9]{2}-[0-9]{2})$/, '$1'), 11);
        text(name, pt[0], pt[1] + 13, 'center', muted, small ? 44 : 62);
        last = pt[0];
      }
      let prior = -100;
      for (const l of layers.slice().reverse()) {
        const edge = view.sy >= 0 ? right : left;
        const p = project(edge, bottom, l.z);
        path([project(left, base, l.z), project(right, base, l.z)], l.color, dark ? 0.39 : 0.27);
        if (view.sy < 0 || p[1] - prior < 14 || Math.abs(p[1] - b[1]) < 6) continue;
        dot([p[0] + 6, p[1]], 2.2, l.color);
        text(
          short(l.series.name, small ? 4 : 7),
          p[0] + 12,
          p[1],
          'left',
          ink,
          Math.max(20, Math.min(small ? 41 : 68, w - p[0] - 13))
        );
        prior = p[1];
      }
    }
    function fallback() {
      if (stars) {
        for (const p of [...points].sort((a, b) => a.dist - b.dist)) {
          const [x, y] = p.pos,
            r = radius * view.zoom;
          const gradient = pad.createRadialGradient(x - r * 0.3, y - r * 0.35, 0, x, y, r);
          gradient.addColorStop(0, '#fff');
          gradient.addColorStop(0.44, layers[p.k].color);
          gradient.addColorStop(1, '#122436');
          dot(p.pos, r, gradient);
        }
        return;
      }
      if (bars) {
        for (const p of [...points].sort((a, b) => a.dist - b.dist)) {
          const top = Math.max(base, p.y),
            low = Math.min(base, p.y);
          const face = (x, z, y) => project(p.x + (x * bw) / 2, y, p.z + (z * depth) / 2);
          const dir = Math.sign(view.sy) || 1;
          const front = [face(-1, 1, top), face(1, 1, top), face(1, 1, low), face(-1, 1, low)];
          const side = [face(dir, 1, top), face(dir, -1, top), face(dir, -1, low), face(dir, 1, low)];
          const cap = [face(-1, 1, top), face(1, 1, top), face(1, -1, top), face(-1, -1, top)];
          const color = layers[p.k].color;
          for (const poly of [front, side, cap]) path(poly, color, 1, 1, true);
          const tint = pad.createLinearGradient(...front[0], ...front[3]);
          tint.addColorStop(0, '#ffffff21');
          tint.addColorStop(1, '#00102236');
          path(front, tint, 1, 1, true);
          path(side, '#081e2d', 0.29, 1, true);
          path(cap, 'white', 0.32, 1, true);
        }
        return;
      }
      for (const layer of layers.slice().reverse()) {
        let seq = [];
        const gradient = pad.createLinearGradient(0, 0, 0, h);
        gradient.addColorStop(0, layer.color);
        gradient.addColorStop(1, faded(layer.color));
        function finish() {
          if (seq.length > 1) {
            path([...seq.map((p) => p.pos), seq.at(-1).foot, seq[0].foot], gradient, dark ? 0.66 : 0.42, 1, true);
          }
          seq = [];
        }
        for (const p of layer.points) {
          if (p.split) finish();
          seq.push(p);
        }
        finish();
      }
    }
    function details() {
      for (const layer of layers.slice().reverse()) {
        const list = layer.points;
        if (!list.length) continue;
        const color = layer.color;
        if (stars && ctx.glow && points.length < 1600)
          for (const p of list) glow(p.pos, radius * 3.5 * view.zoom, color, 0.32);
        if (!bars && !stars) {
          pad.beginPath();
          for (const p of list)
            if (p.split) pad.moveTo(...p.pos);
            else pad.lineTo(...p.pos);
          pad.lineJoin = 'round';
          pad.lineCap = 'round';
          pad.strokeStyle = color;
          pad.lineWidth = small ? 1.8 : 2.35;
          if (ctx.glow) {
            pad.shadowColor = color;
            pad.shadowBlur = dark ? 12 : 5;
          }
          pad.stroke();
          pad.shadowBlur = 0;
          for (let i = 0; i < list.length; i++) {
            const p = list[i],
              isolated = p.split && (!list[i + 1] || list[i + 1].split);
            if (isolated || list.length < 42 || i === list.length - 1) {
              path([p.foot, p.pos], color, isolated ? 0.68 : 0.23, isolated ? 1.8 : 1);
              dot(p.pos, isolated ? 4 : 2.75, color);
              dot(p.pos, isolated ? 1.9 : 1.25, card);
            }
          }
        }
        if (ctx.showLabels && points.length <= 28) {
          for (const p of list)
            text(
              String(p.value),
              p.pos[0],
              p.pos[1] - (p.value < 0 && bars ? -13 : 12),
              'center',
              ink,
              Math.max(25, Math.min(62, bw || 50))
            );
        }
      }
      text(short(footer, small ? 23 : 38), 6, h - 8, 'left', muted, small ? w * 0.52 : w * 0.5);
      text(w < 465 ? '拖动旋转 · 双击复位' : help, w - 6, h - 8, 'right', muted, w * 0.45);
    }
    function overlay() {
      front.clearRect(0, 0, w, h);
      front.drawImage(background, 0, 0, w, h);
      if (!hover) return;
      const color = layers[hover.k].color;
      front.setLineDash([3, 3]);
      path([hover.pos, hover.foot, project(hover.x, base, D * 0.5)], color, 0.95, 1, false, front);
      front.setLineDash([]);
      glow(hover.pos, 18, color, 0.32, front);
      dot(hover.pos, 6.4, card, 1, front);
      dot(hover.pos, 4.8, color, 1, front);
      dot(hover.pos, 2.2, card, 1, front);
    }
    function paint() {
      if (disposed) return;
      const sy = Math.sin(yaw),
        cy = Math.cos(yaw),
        sp = Math.sin(pitch),
        cp = Math.cos(pitch);
      const zoom =
        scale *
        Math.min(
          g.fieldWidth / (W * cy + D * Math.abs(sy)),
          g.fieldHeight / ((W * Math.abs(sy) + D * cy) * sp + H * cp)
        );
      view = { sy, cy, sp, cp, zoom, cx: w / 2, cy0: h / 2 - 7 };
      pad.clearRect(0, 0, w, h);
      for (const p of points) {
        p.pos = project(p.x, p.y, p.z);
        p.foot = project(p.x, base, p.z);
        p.dist = (p.x * sy + p.z * cy) * cp + (bars ? base : p.y) * sp;
      }
      floor();
      if (gpu)
        try {
          gpu.paint(pad, view);
        } catch {
          gpu.dispose();
          gpu = null;
        }
      if (!gpu) fallback();
      details();
      overlay();
    }
    function clearHover() {
      hover = null;
      tip.hidden = true;
      overlay();
    }
    function hit(event) {
      const box = canvas.getBoundingClientRect();
      const x = ((event.clientX - box.left) * w) / box.width,
        y = ((event.clientY - box.top) * h) / box.height;
      let nearest = null,
        best = Infinity;
      const half = bars ? Math.max(4, ((bw * view.cy + depth * Math.abs(view.sy)) * view.zoom) / 2) : 0;
      for (const p of points) {
        const dx = Math.abs(x - p.pos[0]),
          dy = bars ? y - bound(y, Math.min(p.pos[1], p.foot[1]), Math.max(p.pos[1], p.foot[1])) : y - p.pos[1];
        const score = bars && dx <= half && dy === 0 ? -(W + D + H) - p.dist : Math.hypot(dx, dy);
        if (dx <= Math.max(half, 13) && Math.abs(dy) < 14 && score < best) {
          nearest = p;
          best = score;
        }
      }
      if (!nearest) {
        clearHover();
        return;
      }
      hover = nearest;
      const s = layers[hover.k].series;
      tip.textContent =
        (ctx.xLabel || '横轴') +
        '　' +
        ctx.x[hover.i] +
        '\n' +
        s.name +
        '　' +
        hover.value +
        ' ' +
        (s.unit || '') +
        (s.notes?.[hover.i] ? '\n' + s.notes[hover.i] : '');
      tip.style.borderLeft = '3px solid ' + layers[hover.k].color;
      tip.hidden = false;
      tip.style.left =
        bound(x + 16 + tip.offsetWidth < w ? x + 16 : x - 16 - tip.offsetWidth, 0, w - tip.offsetWidth) + 'px';
      tip.style.top = bound(y - 32, 0, h - tip.offsetHeight) + 'px';
      overlay();
    }
    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    function refresh() {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          paint();
        });
    }
    function reset() {
      stop();
      clearHover();
      yaw = g.yaw0;
      pitch = g.pitch0;
      scale = 1;
      refresh();
    }
    function adjust(az, elv, factor) {
      yaw = bound(yaw + az, -1.06, 1.06);
      pitch = bound(pitch + elv, 0.07, 1.23);
      scale = bound(scale * factor, 0.65, 3);
      refresh();
    }
    canvas.onpointerdown = (e) => {
      if (e.button !== 0) return;
      stop();
      clearHover();
      canvas.focus({ preventScroll: true });
      drag = [e.clientX, e.clientY];
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
    };
    canvas.onpointermove = (e) => {
      if (!drag) {
        hit(e);
        return;
      }
      adjust((e.clientX - drag[0]) * 0.005, (e.clientY - drag[1]) * 0.006, 1);
      drag = [e.clientX, e.clientY];
    };
    canvas.onpointerleave = clearHover;
    canvas.onpointerup =
      canvas.onpointercancel =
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
        stop();
        clearHover();
        adjust(0, 0, Math.exp(-e.deltaY * 0.002));
      },
      { passive: false }
    );
    canvas.onkeydown = (e) => {
      const move = {
        ArrowRight: [0.08, 0, 1],
        ArrowLeft: [-0.08, 0, 1],
        ArrowUp: [0, 0.08, 1],
        ArrowDown: [0, -0.08, 1],
        '+': [0, 0, 1.12],
        '=': [0, 0, 1.12],
        '-': [0, 0, 0.89],
      }[e.key];
      if (e.key === '0') reset();
      else if (move) {
        e.preventDefault();
        stop();
        clearHover();
        adjust(...move);
      }
    };
    paint();
    if (
      ctx.motion &&
      !ctx.compact &&
      points.length < 2600 &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const start = performance.now();
      function ease(t) {
        if (disposed || hover) {
          frame = 0;
          return;
        }
        const f = bound((t - start) / 760, 0, 1);
        yaw = g.yaw0 + 0.13 * (1 - f) ** 3;
        pitch = g.pitch0 + 0.065 * (1 - f) ** 3;
        paint();
        frame = f === 1 ? 0 : requestAnimationFrame(ease);
      }
      frame = requestAnimationFrame(ease);
    }
    return () => {
      if (disposed) return;
      disposed = true;
      stop();
      gpu?.dispose();
      rootNode.remove();
      background.width = background.height = canvas.width = canvas.height = 0;
    };
  }
  root.TZSSpace = Object.freeze({ render });
})(globalThis);
