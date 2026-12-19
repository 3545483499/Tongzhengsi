'use strict';
// Rendering and presentation references share this ceiling. Intake keeps every column.
globalThis.TZSSeries = (() => {
  const max = 20;
  const chunks = (keys, n = max) =>
    Array.from({ length: Math.ceil(keys.length / n) }, (_, i) => keys.slice(i * n, (i + 1) * n));
  const tones = {
    light: '08799b da6433 7656ba 338955 bc4773 806e31 345f85 9a4841 598693 87507e 506733',
    dark: '63cf89 f4a052 a5a2ff 5accdc ff96a4 c9d266 86c4ff ed8eed d5b189 64eab5 f5d958',
  };
  // Keep the original color rotation on saved small charts.
  function tone(c, i, basic = false) {
    const start = c.color || 0;
    const extended = (!basic && !c.indices) || c.indices?.length > 9 || start > 8 || c.colorKeys?.some(k => k > 8);
    const size = extended ? max : basic && start < 8 && (c.indices?.length || 0) <= 8 ? 8 : 9;
    return 1 + ((start + (c.colorKeys?.[i] ?? i)) % size);
  }
  function toggle(keys, hidden, key, solo) {
    if (solo) {
      const restore = hidden.size === keys.length - 1 && !hidden.has(key);
      hidden.clear();
      if (!restore) for (const k of keys) if (k !== key) hidden.add(k);
    } else if (hidden.has(key)) hidden.delete(key);
    else hidden.add(key);
  }
  return Object.freeze({ max, chunks, tone, tones: Object.freeze(tones), toggle });
})();
