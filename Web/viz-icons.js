'use strict';

// Self-contained glyphs. No shared SVG IDs, so several galleries can coexist.
((root) => {
  const a = 'var(--accent)',
    b = 'var(--color-2)',
    c = 'var(--color-3)';
  const sequence = (values, draw) => values.map(draw).join('');
  const fill = (d, color, opacity = 1) => `<path d="${d}" fill="${color}" opacity="${opacity}"/>`;
  const line = (d, color, width = 2, opacity = 1) =>
    `<path d="${d}" stroke="${color}" stroke-width="${width}" opacity="${opacity}"/>`;
  const dot = (x, y, r, color, opacity = 1) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="${opacity}"/>`;
  const rect = (x, y, w, h, color, opacity = 1, radius = 1.2) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${color}" opacity="${opacity}"/>`;
  const area = (d, base, color, opacity = 0.27) => fill(d + base, color, opacity) + line(d, color, 2.1);

  // Degrees clockwise from the top. Butt caps leave a crisp gap between slices.
  function arc(r, start, end, color, width, opacity = 1, cy = 16) {
    const at = (angle) => {
      const t = (angle * Math.PI) / 180;
      return (24 + r * Math.sin(t)).toFixed(2) + ' ' + (cy - r * Math.cos(t)).toFixed(2);
    };
    return `<path d="M${at(start)}A${r} ${r} 0 ${end - start > 180 ? 1 : 0} 1 ${at(end)}" stroke="${color}" stroke-width="${width}" stroke-linecap="butt" opacity="${opacity}"/>`;
  }
  function column(x, y, h, color) {
    const top = y - h;
    return (
      fill(`M${x - 4} ${top}l4 -2 4 2 -4 2z`, color, 0.54) +
      fill(`M${x - 4} ${top}l4 2v${h}l-4 -2z`, color, 0.78) +
      fill(`M${x + 4} ${top}l-4 2v${h}l4 -2z`, color)
    );
  }
  const glyphs = {
    globe:
      arc(13, 0, 359.98, b, 1.6) +
      line('M11 16h26M14 8q10 5 20 0M14 24q10-5 20 0M24 3q-14 13 0 26M24 3q14 13 0 26', b, 1.1, 0.8) +
      dot(18, 10, 3.5, a) +
      dot(30, 21, 2.8, c) +
      dot(36, 14, 2.4, a),

    sankey:
      fill('M9 5C24 5 23 4 39 4V13C23 13 24 14 9 14Z', a, 0.65) +
      fill('M9 14C24 14 23 23 39 23V28C23 28 24 19 9 19Z', c, 0.85) +
      fill('M9 22C25 22 24 16 39 16V21C24 21 25 27 9 27Z', b, 0.82) +
      rect(5, 5, 4, 14, a) +
      rect(5, 22, 4, 5, b) +
      rect(39, 4, 4, 9, a) +
      rect(39, 16, 4, 5, b) +
      rect(39, 23, 4, 5, c),
    chord:
      arc(13, 4, 113, b, 3) +
      arc(13, 120, 201, a, 3) +
      arc(13, 208, 356, c, 3) +
      fill('M14 12Q25 21 28 6Q32 7 34 12Q23 14 21 26L15 22Q23 18 14 12', a, 0.66) +
      fill('M17 8Q24 17 34 17L31 24Q19 14 17 8', b, 0.8),
    density: sequence([0, 1, 2, 3, 4], (_, y) =>
      sequence([0, 1, 2, 3, 4, 5, 6, 7], (_, x) => {
        const offset = Math.abs(4 - y - 0.55 * x);
        return rect(
          4 + x * 5,
          4 + y * 5,
          4,
          4,
          offset < 0.65 ? a : b,
          Math.max(0.09, 1 - offset * 0.45),
          0.8
        );
      })
    ),
    network:
      line('M7 16L19 5 38 9 32 26 16 24 7 16M19 5L32 26M7 16L38 9M16 24L38 9', b, 1.45, 0.82) +
      dot(7, 16, 3.4, b) +
      dot(19, 5, 3.2, c) +
      dot(38, 9, 4.2, a) +
      dot(32, 26, 3, b) +
      dot(16, 24, 3.8, a),

    aurora:
      area('M4 19C10 18 11 7 17 8S26 22 32 17S38 7 44 5', 'V28H4Z', b) +
      area('M4 25C10 24 12 15 19 18S25 23 31 14S40 13 44 15', 'V28H4Z', a, 0.37),
    comet:
      line('M4 18L14 23 25 14 33 18 44 11', b, 1.7, 0.72) +
      line('M4 26L14 13 23 17 32 8 40 6', a, 2.3) +
      dot(14, 13, 2.2, a) +
      dot(23, 17, 2.2, a) +
      dot(40, 6, 5.4, a, 0.18) +
      dot(40, 6, 2.8, a),
    stream:
      fill('M3 14C11 12 12 2 20 5S29 14 37 9L45 6V11C33 15 35 20 22 13S12 16 3 17Z', a, 0.9) +
      fill('M3 18C12 17 10 8 22 14S33 17 45 12V18C32 19 33 25 20 19S9 21 3 20Z', c) +
      fill('M3 21C10 22 10 15 20 20S33 21 45 19V22C35 22 35 30 24 27S15 22 3 24Z', b),
    ridgeline:
      area('M5 14Q11 3 16 8T27 7T43 12', 'V15H5Z', c) +
      area('M5 21Q14 19 17 14T27 15T37 14L43 10', 'V22H5Z', b) +
      area('M5 28Q9 26 13 20T22 21T35 22T43 25', 'V29H5Z', a, 0.42),
    mixed:
      sequence([11, 19, 8, 14, 21], (v, i) => rect(5 + i * 8, 28 - v, 6, v, b, 0.65)) +
      line('M4 16L16 7 25 13 34 11 44 4', a, 2.4) +
      dot(16, 7, 2.4, a) +
      dot(25, 13, 2.4, a) +
      dot(44, 4, 2.4, a),
    stack: sequence(
      [
        [7, 6, 4],
        [12, 7, 5],
        [8, 4, 3],
        [5, 9, 7],
        [8, 7, 3],
      ],
      ([u, v, w], i) => {
        const x = 5 + i * 8;
        return rect(x, 28 - u, 6, u, b) + rect(x, 27 - u - v, 6, v, c) + rect(x, 26 - u - v - w, 6, w, a);
      }
    ),
    radar:
      line('M24 2L39 13 33 29H15L9 13ZM24 2V17M39 13L24 17L33 29M15 29L24 17L9 13', b, 1.25, 0.58) +
      fill('M24 11L38 13 28 23 16 27 13 14Z', b, 0.37) +
      line('M24 11L38 13 28 23 16 27 13 14Z', b, 1.65) +
      area('M24 5L32 15 32 27 19 23 10 13Z', '', a),
    race:
      sequence(
        [33, 26, 18, 11],
        (v, i) =>
          rect(7, 3 + i * 7, v, 4.8, [a, b, c, b][i], 1, 2.4) +
          dot(10 + v, 5.4 + i * 7, 1.15, [a, b, c, b][i])
      ) + line('M4 3V29', b, 1.4, 0.5),
    gauge:
      arc(14, -111, -39, b, 4.5, 1, 20) +
      arc(14, -33, 32, c, 4.5, 1, 20) +
      arc(14, 38, 111, a, 4.5, 1, 20) +
      fill('M22 19L33 12 25 22Z', a) +
      dot(24, 20, 3.25, a) +
      line('M18 27H30', b, 2, 0.58),
    polar: sequence([10, 13, 8, 11, 7, 12, 9, 14, 8, 11, 6, 12, 14, 9], (h, i) =>
      arc((h + 2) / 2, (i * 360) / 14 + 3, ((i + 1) * 360) / 14 - 3, [a, a, c, b, b][i % 5], h - 2)
    ),
    bubble:
      dot(11, 20, 5, b, 0.88) +
      dot(18, 8, 3, c) +
      dot(28, 15, 7.5, a, 0.85) +
      dot(40, 7, 3.5, b) +
      dot(22, 26, 2, a, 0.61) +
      dot(38, 24, 4, c, 0.9) +
      dot(6, 9, 1.6, a, 0.55),
    parallel:
      sequence([6, 18, 30, 42], (x) => line(`M${x} 4V28`, b, 1.7, 0.49)) +
      line('M6 21L18 8 30 20 42 13', a, 2.2) +
      line('M6 7L18 18 30 10 42 25', b) +
      line('M6 14L18 24 30 15 42 6', c, 1.8),
    donut: arc(10.6, 3, 148, a, 6.4) + arc(10.6, 155, 234, c, 6.4) + arc(10.6, 241, 356, b, 6.4),
    rose: sequence([14, 10, 12, 6, 10, 13, 8], (r, i) =>
      arc((r + 1.5) / 2, (i * 360) / 7 + 3, ((i + 1) * 360) / 7 - 3, [a, c, b, a, c, b, a][i], r - 1.5)
    ),
    funnel:
      fill('M4 4H44L39 10H9Z', a) +
      fill('M10 12H38L34 17H14Z', b) +
      fill('M15 19H33L29 23H19Z', c) +
      fill('M20 25H28L25 29H23Z', a, 0.72),
    treemap:
      rect(5, 4, 16, 24, a, 0.93) +
      rect(22.5, 4, 20.5, 10, b) +
      rect(22.5, 15.5, 10, 12.5, c) +
      rect(34, 15.5, 9, 5.5, b, 0.61) +
      rect(34, 22.5, 9, 5.5, a, 0.55),
    sunburst: sequence(
      [
        [0, 142, a],
        [142, 229, c],
        [229, 360, b],
      ],
      ([start, end, tone]) =>
        arc(6, start + 4, end - 4, tone, 4.5) +
        sequence([0, 1, 2], (i) => {
          const step = (end - start) / 3;
          return arc(11.9, start + step * i + 2, start + step * (i + 1) - 2, tone, 4.2, [0.58, 1, 0.78][i]);
        })
    ),
    pack:
      dot(17, 15, 8.3, a, 0.95) +
      dot(31.5, 10.5, 6, b) +
      dot(30, 22.5, 5, c) +
      dot(19, 26.5, 2.5, b, 0.73) +
      dot(38, 19.5, 2.6, a, 0.68) +
      dot(24.5, 5, 2, c) +
      dot(9, 24, 2.4, c, 0.82),
    heat: sequence([1, 2, 4, 3, 1, 2, 2, 3, 2, 4, 3, 1, 4, 2, 1, 2, 4, 3, 3, 1, 2, 3, 2, 4], (v, i) =>
      rect(
        5 + (i % 6) * 6.6,
        4 + Math.floor(i / 6) * 6.4,
        5.35,
        5.1,
        [b, b, c, a][v - 1],
        v === 1 ? 0.28 : 0.93,
        1
      )
    ),
    radial: sequence([4.1, 8.3, 12.5], (r, j) =>
      sequence([2, 1, 3, 4, 1, 2, 3, 2, 4, 3], (v, i) =>
        arc(r, i * 36 + 3, i * 36 + 33, [b, c, a][j], 3.25, (((v + j) % 4) + 1) * 0.25)
      )
    ),
    calendar:
      line('M6 8Q6 6 8 6H40Q42 6 42 8V26Q42 28 40 28H8Q6 28 6 26ZM6 11H42M14 3V8M34 3V8', b, 1.9) +
      sequence([0, 2, 1, 2, 3, 1, 2, 3, 1, 1, 2, 1, 3, 1, 2, 3, 0, 0], (v, i) =>
        v
          ? rect(
              9 + (i % 6) * 5.2,
              13 + Math.floor(i / 6) * 4.5,
              4,
              3.5,
              [b, c, a][v - 1],
              v === 1 ? 0.42 : 1,
              0.7
            )
          : ''
      ),
    box: sequence(
      [
        [10, 4, 9, 18, 25, a],
        [24, 8, 15, 23, 29, b],
        [38, 3, 7, 16, 22, c],
      ],
      ([x, t, u, v, z, tone]) =>
        line(`M${x - 3} ${t}h6m-3 0V${u}M${x - 3} ${z}h6m-3 0V${v}`, tone, 1.65) +
        rect(x - 4, u, 8, v - u, tone, 0.32, 0.6) +
        line(`M${x - 4} ${u}h8V${v}h-8ZM${x - 4} ${(u + v) / 2}h8`, tone, 1.75)
    ),
    histogram: sequence([5, 9, 16, 24, 20, 15, 10, 6], (v, i) =>
      rect(5 + i * 4.9, 28 - v, 4, v, i === 3 ? a : b, 0.4 + v / 40, 0.65)
    ),
    ribbon3d:
      area('M14 15L21 5 27 10 36 4 44 11', 'V19L14 22Z', c, 0.48) +
      area('M9 20L16 14 24 17 34 8 40 17', 'V23L9 26Z', b, 0.55) +
      area('M4 24L11 15 19 23 27 16 35 22', 'V26L4 29Z', a, 0.68),
    bars3d:
      column(24, 12, 8, c) +
      column(34, 17, 12, b) +
      column(14, 17, 6, a) +
      column(24, 22, 14, c) +
      column(34, 27, 6, a) +
      column(14, 27, 10, b),
    stars3d:
      line('M5 17L24 9 43 17 24 26ZM24 9V3M5 17V11M43 17V11M24 26V30', b, 1.2, 0.37) +
      line('M8 12L18 19 24 7 31 15 40 9M18 19L30 24 38 20', b, 1.1, 0.66) +
      dot(8, 12, 2, b) +
      dot(18, 19, 3.2, a) +
      dot(24, 7, 2.5, c) +
      dot(31, 15, 3.7, b) +
      dot(40, 9, 1.9, a) +
      dot(30, 24, 2.4, c) +
      dot(38, 20, 1.6, b) +
      dot(12, 23, 1.6, c) +
      dot(16, 6, 1.5, a),
  };
  root.vizIcon = (type) =>
    `<svg class="v-mini" width="48" height="32" viewBox="0 0 48 32" fill="none" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">${Object.hasOwn(glyphs, type) ? glyphs[type] : glyphs.aurora}</svg>`;
})(globalThis);
