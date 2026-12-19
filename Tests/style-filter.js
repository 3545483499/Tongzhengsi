// Body for the debug app's --smoke-test option.
const style = window.safeDashboardCSS;
const valid = [
  '.widgets { --color-10: #123456; --color-20: #789abc; } .legend { color: var(--color-20); }',
  '.widgets { --color-1: #ba4531; --color-2: #167e75; --radius: 6px; --gap: 22px }',
  '.chart { border-top: 3px solid var(--color-2); } .metric-value { font-size: 32px; }',
  '.chart-head h2 { font-family: "Songti SC", serif; font-weight: 700; }',
  '.sheet { box-shadow: 0 2px 8px rgba(20, 0, 25, 0.15); border-radius: 14px; }',
  '.plot { height: 340px } .plot path { stroke-width: 2.5 }',
  '.plot text, .metric-value { color: var(--ink); }',
  '.card-symbol { color: #166; } .legend { padding: 2px 5px; }',
];
for (const rule of valid) {
  if (!style(rule).startsWith('.widgets')) throw Error('样式超出范围 ' + rule);
}
for (const rule of [
  '.widgets { --color-21: #123456; }',
  '.legend { color: var(--color-99); }',
  'body { color: red }',
  '.chart::before { content: "12" }',
  '.metric-value { color: transparent }',
  '.metric-value { font-size: 0px }',
  '.metric-value { color: rgb(0,0,0,0) }',
  '.chart { position: fixed; }',
  '.plot path { d: path("M1,1 L4,4") }',
  '.plot path { stroke-width: 0 }',
  '.chart { pointer-events: none }',
  '.widgets { --color-1: url(file:///tmp/resource) }',
  '.sheet { background: u/**/rl(https://invalid.example) }',
  '.plot { transform: scaleY(-1) }',
  '.metric-label { display: none; }',
  '.spark { opacity: 0; }',
  '.widgets { --unrelated: 1; }',
]) {
  let rejected = false;
  try {
    style(rule);
  } catch {
    rejected = true;
  }
  if (!rejected) throw Error('应拒绝 ' + rule);
}
return '外观样式和选择器限制通过';
