'use strict';

// Accept only flat, local, decorative rules. Rebuild the CSS from individual
// validated declarations so user text cannot introduce selectors, generated
// content, geometry changes to chart paths, or resource references.
(() => {
  const selectors = new Set([
    '.widgets',
    '.sheet',
    '.metric',
    '.metric-label',
    '.metric-value',
    '.spark',
    '.chart',
    '.chart-head',
    '.chart-head h2',
    '.legend',
    '.plot',
    '.plot text',
    '.plot path',
    '.ornament',
    '.card-symbol',
  ]);
  const palette = /^--(?:color-(?:[1-9]|1[0-9]|20)|paper|card|ink|muted|thin|grid|hover|accent|dark)$/;

  function color(value, allowReference = true) {
    const ref = /^var\(\s*(--[a-z0-9-]+)\s*\)$/.exec(value);
    if (ref) return allowReference && palette.test(ref[1]);
    // Restrict alpha-bearing syntax to decorative shadows.
    return (
      (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value) ||
        /^(?:rgb|hsl)\([\d.%, +\-deg]+\)$/i.test(value) ||
        (/^[a-z]+$/i.test(value) && !/^(?:transparent|inherit|initial|unset|revert)$/i.test(value))) &&
      !/^(?:rgb|hsl)\((?:[^,]*,){3}/i.test(value) &&
      CSS.supports('color', value)
    );
  }

  function length(value, min, max) {
    return /^(?:0|(?:\d+\.?\d*|\.\d+)px)$/.test(value) && parseFloat(value) >= min && parseFloat(value) <= max;
  }

  function lengths(value, max) {
    const tokens = value.split(/\s+/);
    return tokens.length <= 4 && tokens.every((token) => length(token, 0, max));
  }

  function shadow(value) {
    if (value === 'none') return true;
    const match = /^((?:(?:0|[+-]?[\d.]+px)\s+){2,4})(.+)$/.exec(value);
    if (!match) return false;
    const offsets = match[1].trim().split(/\s+/).map(parseFloat);
    const shade = match[2];
    return (
      offsets.every((n, i) => Math.abs(n) <= [16, 16, 48, 4][i]) &&
      (color(shade) || /^#[\da-f]{4}(?:[\da-f]{4})?$/i.test(shade) || /^rgba?\([\d.%, /]+\)$/i.test(shade))
    );
  }

  function allowed(selector, key, value) {
    if (palette.test(key)) return color(value, false);
    if (key === '--radius') return length(value, 0, 48);
    if (key === '--gap') return length(value, 0, 64);
    if (key === 'height') return selector === '.plot' && length(value, 160, 800);
    if (key === 'stroke-width')
      return selector === '.plot path' && length(value.replace(/^(\d*\.?\d+)$/, '$1px'), 0.5, 6);
    if (key === 'fill') return selector === '.plot text' && color(value);
    if (key === 'color' || key === 'background' || key === 'background-color') return color(value);
    if (key === 'font-family')
      return /^[\p{L}\p{N} '"_,\-]+$/u.test(value) || /^var\(--(?:font|serif)\)$/.test(value);
    if (key === 'font-size') return length(value, 10, selector === '.plot text' ? 18 : 48);
    if (key === 'font-weight') return /^(?:[1-9]00|normal|bold|bolder|lighter)$/.test(value);
    if (key === 'font-style') return /^(?:normal|italic|oblique)$/.test(value);
    if (key === 'letter-spacing') return value === 'normal' || length(value, 0, 5);
    if (key === 'line-height') return Number(value) >= 1 && Number(value) <= 1.8;
    if (key === 'border-radius') return lengths(value, 48) || value === 'var(--radius)';
    if (key === '--shadow' || key === 'box-shadow') return shadow(value);
    if (/^(?:row-|column-)?gap$/.test(key)) return lengths(value, 48) || value === 'var(--gap)';
    if (/^(?:padding|margin)(?:-(?:top|bottom|left|right))?$/.test(key))
      return ['.chart', '.chart-head', '.chart-head h2', '.legend'].includes(selector) && lengths(value, 40);
    if (/^border(?:-(?:top|bottom|left|right))?-color$/.test(key)) return color(value);
    if (/^border(?:-(?:top|bottom|left|right))?$/.test(key)) {
      const edge = /^(\S+)\s+(?:solid|dashed|dotted|double)\s+(.+)$/.exec(value);
      return value === 'none' || value === '0' || (edge && length(edge[1], 0, 8) && color(edge[2]));
    }
    return false;
  }

  globalThis.safeDashboardCSS = function safeDashboardCSS(input) {
    const source = input.replace(/\/\*[\s\S]*?\*\//g, '');
    if (source.length > 15000 || /[@!<>\\]/.test(source))
      throw new Error('仅支持不超过 15000 字符的局部样式，不能使用 @ 规则、转义或 !important。');
    let output = '';
    const rest = source.replace(/([^{}]+)\{([^{}]*)\}/g, (_, header, declarations) => {
      const names = header.split(',').map((s) => s.trim().replace(/\s+/g, ' '));
      if (names.some((s) => !selectors.has(s))) throw new Error('可用选择器为 ' + [...selectors].join('、'));
      const props = [];
      for (const entry of declarations.split(';')) {
        if (!entry.trim()) continue;
        const pos = entry.indexOf(':');
        if (pos < 1) throw new Error('请检查 CSS 属性名和冒号。');
        const key = entry.slice(0, pos).trim();
        const value = entry.slice(pos + 1).trim();
        if (!names.every((name) => allowed(name, key, value)) || !CSS.supports(key, value))
          throw new Error(
            '不支持「' + key.slice(0, 48) + '」的写法或取值。请使用颜色、字体、边框和间距等外观属性。'
          );
        props.push(key + ':' + value + ';');
      }
      output +=
        names.map((s) => (s === '.widgets' ? s : '.widgets ' + s)).join(',') + '{' + props.join('') + '}\n';
      return '';
    });
    if (rest.trim()) throw new Error('请检查 CSS 选择器和大括号。');
    return output;
  };
})();
