'use strict';
const strokes = {
  lock: '<rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14v3"/>',
  wave: 'M2 12h4l3-9 5 18 3-9h5',
  bolt: 'M13 2 4 14h7l-1 8 10-13h-8z',
  chip: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx=".5"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  gauge: 'M3.5 18a9.6 9.6 0 1 1 17 0zM12 14l5-5M6 12h1M9 8l1 1m2-3v1',
  leaf: 'M5 17C2 9 10 5 20 3c2 10-3 19-13 16M3 21l12-12',

  dashboard:
    '<rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/>',
  data: '<ellipse cx="12" cy="6" rx="8.3" ry="3.4"/><path d="M3.7 6v12c0 4.6 16.6 4.6 16.6 0V6M3.7 12c0 4.6 16.6 4.6 16.6 0"/>',
  palette:
    'M12 3a9.1 9.1 0 1 0 0 18c2 0 2.8-1.6 1.9-3.3-1.1-2 .1-3 2-3H18c2 0 3.5-1.1 3.3-3.5C21 6.6 17.6 3 12 3ZM7 12a.6.6 0 1 1-1.2 0 .6.6 0 0 1 1.2 0M10 8a.6.6 0 1 1-1.2 0 .6.6 0 0 1 1.2 0M15 7.5a.6.6 0 1 1-1.2 0 .6.6 0 0 1 1.2 0M18.5 11a.6.6 0 1 1-1.2 0 .6.6 0 0 1 1.2 0',
  book: 'M12 6C8 3 4 4 2.5 4v15C5 18 9 18 12 20c3-2 7-2 9.5-1V4C19 4 16 3 12 6Zm0 0v14',
  folder: 'M3 6q0-2 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2ZM3 10h18',
  panel: '<rect x="2.5" y="4" width="19" height="16" rx="2"/><path d="M9 4v16"/>',
  check: 'M4.5 12.5 10 18 20 6',
  saved: 'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9Zm-13 0 2.8 3L16 9',
  upload: 'M12 16V3M7 8l5-5 5 5M3 14v4q0 3 3 3h12q3 0 3-3v-4',
  download: 'M12 3v13l-5-5m5 5 5-5M3 14v4q0 3 3 3h12q3 0 3-3v-4',
  plus: 'M5 12h14M12 5v14',
  xy: '<path d="M3 3v18h18"/><g fill="currentColor" stroke="none"><circle cx="8" cy="15" r="1.7"/><circle cx="11" cy="9" r="1.7"/><circle cx="16" cy="12" r="1.7"/><circle cx="19" cy="5" r="1.7"/></g>',
  exchange: 'M3 7h17l-4-4m5 14H4l4 4',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/>',
  edit: 'M16.5 4.5a2.12 2.12 0 0 1 3 3l-12 12L3 21l1.5-4.5Zm-2 2 3 3',
  x: 'M6 6l12 12M6 18 18 6',
  expand: 'M9 4H4v5m11-5h5v5M9 20H4v-5m11 5h5v-5',
  more: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.65"/><circle cx="12" cy="12" r="1.65"/><circle cx="19" cy="12" r="1.65"/></g>',
  temp: 'M14.6 13.4a4.7 4.7 0 1 1-5.2 0V5.2a2.6 2.6 0 1 1 5.2 0Zm-2.6-4v8.2m6-12h2m-2 4h2',
  drop: 'M19.2 14c0 10-14.4 10-14.4 0 0-4.1 4.5-8 7.2-12 2.7 4 7.2 7.9 7.2 12Zm-10.8.5a3.5 3.5 0 0 0 3.1 3.1',
  wind: 'M3 8h10a2.8 2.8 0 1 0-3-3M2 12h17a2.7 2.7 0 1 0-2.7-3M4 16h10a2.6 2.6 0 1 1-2.6 2.6',
  up: 'M12 20V4l-6 6m6-6 6 6',
  down: 'M12 4v16l6-6m-6 6-6-6',
  line: 'M2 18 8 9l6 6 8-11',
  smooth: 'M2 18c4 0 4-11 8-10s2 7 6 6 3-10 6-10',
  step: 'M3 18h6V9h6v5h6V4',
  area: 'M2 20V15l6-8 6 6 8-10v17ZM6 17v-2M10 17v-4M14 17v-1M18 17v-6',
  scatter: '<g stroke-width="3"><path d="M4 17h.1M8 10h.1M13 15h.1M16 5h.1M21 9h.1M11 5h.1"/></g>',
  bar: 'M3 20v-8h4v8ZM10 20V4h4v16ZM17 20V9h4v11Z',
  metric: 'M3 17l5-7 6 4 7-10m-6 0h6v6',
  delete: 'M3 6h18M9 6V3h6v3M5 6l1 14q0 1 1 1h10q1 0 1-1l1-14M10 10v7M14 10v7',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M10 9v11"/>',
  reset: 'M4 5v6h6M4 11a8 8 0 1 1 2 7',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V3H4v13h1"/>',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  grip: '<path stroke-width="3" d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01"/>',
  settings: 'M3 7h5m4 0h9M3 17h10m4 0h4M8 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0m5 10a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
};
function icon(key, size = 18) {
  const shape = strokes[key] || strokes.metric;
  return (
    '<svg width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">' +
    (shape.startsWith('<') ? shape : '<path d="' + shape + '"/>') +
    '</svg>'
  );
}
