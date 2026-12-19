'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
require('../Web/layout-engine.js');
const G = globalThis.PageGrid;
function tile(id, x, y, w = 3, h = 5, lock = false) {
  return { kind: 'metric', id, x, y, w, h, lock };
}
test('layout is integral, bounded and nonoverlapping', () => {
  const a = tile('a', 0, 0);
  assert(G.valid([a, tile('b', 3, 0)]));
  for (const change of [{ x: -1 }, { x: 0.1 }, { x: 10 }, { w: 1 }, { y: 1800 }, { h: 65 }, { kind: 'html' }])
    assert(!G.valid([{ ...a, ...change }]));
  assert(!G.valid([a, tile('b', 2, 0)]));
  assert(!G.valid([a, tile('a', 8, 0)]));
});
test('moves swap peers and push neighbours while fixed tiles stay put', () => {
  const a = tile('a', 0, 0),
    b = tile('b', 3, 0),
    c = tile('c', 3, 5, 3, 5, true);
  const input = Object.freeze([a, b, c].map(Object.freeze));
  const swapped = G.arrange(input, [{ ...a, x: 3 }]);
  assert.equal(swapped[1].x, 0);
  assert.equal(swapped[0].x, 3);
  assert.equal(a.x, 0);
  assert.equal(G.arrange(input, [{ ...a, x: 3, y: 3 }]), null);
  assert.equal(G.arrange(input, [{ ...c, y: 1 }]), null);
  const shifted = G.arrange(input, [{ ...a, x: 2 }]);
  assert.equal(shifted[1].y, 10);
  assert.equal(shifted[2], c);
  assert.equal(G.insert(input, tile('d', 0, 0), { x: 3, y: 5 }), null);
});
test('resizing, group movement, spacing and paste preserve geometry', () => {
  const items = [tile('a', 1, 2), tile('b', 5, 5), tile('c', 9, 1)];
  const ids = items.map((t) => t.id);
  const moved = G.delta(items, ids, 32, -55);
  assert.deepEqual(
    moved.map((t) => [t.x, t.y]),
    [
      [1, 1],
      [5, 4],
      [9, 0],
    ]
  );
  assert.deepEqual(
    G.align(items, ids, 'top').map((q) => q.y),
    [1, 1, 1]
  );
  assert.equal(G.align(items, ids, 'left'), null);
  assert.deepEqual(
    G.align(items, ids, 'across').map((q) => q.x),
    [1, 5, 9]
  );
  const wide = tile('d', 0, 30, 12, 10);
  const result = G.resize(wide, 'nw', 40, 40);
  assert.deepEqual(G.rect(result), { x: 10, y: 36, w: 2, h: 4 });
  const pasted = G.paste(
    items,
    items.map((q) => ({ ...q, id: q.id + '2' }))
  );
  assert(G.valid(pasted));
  const added = pasted.slice(3);
  assert.equal(added[2].x - added[0].x, 8);
  assert.equal(added[2].y - added[0].y, -1);
  assert.deepEqual(G.paste([], items), items);
  assert.equal(G.paste(items, items), null);
});
test('random consecutive grid operations never overlap or move locked components', () => {
  let seed = 1234000;
  const rand = (hi) => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) % hi;
  let board = [tile('anchor', 4, 7, 4, 8, true)];
  for (let i = 0; i < 26; i++) board = G.insert(board, tile('t' + i, 0, 0, 2 + rand(6), 4 + rand(9)));
  for (let i = 0; i < 1250; i++) {
    const before = JSON.stringify(board),
      one = board[rand(board.length)];
    const mode = rand(6),
      x = rand(17) - 8,
      y = rand(49) - 24;
    const next =
      mode < 2
        ? G.compact(board, mode ? 'vertical' : 'dense')
        : G.arrange(
            board,
            mode < 4
              ? G.delta(board, [one.id], x, y)
              : [G.resize(one, ['se', 'sw', 'ne', 'nw'][rand(4)], x, y)]
          );
    assert.equal(JSON.stringify(board), before);
    if (!next) continue;
    assert(G.valid(next));
    assert.deepEqual(next[0], tile('anchor', 4, 7, 4, 8, true));
    board = next;
  }
});
test('style editor accepts every theme and rejects unsafe or misleading declarations', () => {
  const context = vm.createContext({ PageGrid: G, uid: () => 'test' });
  const M = vm.runInContext(
    fs.readFileSync(path.join(__dirname, '../Web/series.js'), 'utf8') +
      fs.readFileSync(path.join(__dirname, '../Web/page-model.js'), 'utf8') + '\nPageModel;',
    context
  );
  for (const key of Object.keys(M.skins)) {
    const page = M.sheet('test', key);
    assert.equal(M.readable(page), '');
    assert.equal(JSON.stringify(M.parseCSS(page, M.cssText(page))), JSON.stringify(page));
  }
  const sheet = M.sheet('test');
  assert.equal(M.parseCSS(sheet, '.page {--color-20: #345689}').colors['color-20'], '#345689');
  for (const text of [
    '.page {--color-21: #345689}',
    '.page {--color-20: #fffdf8}',
    '.pg-body {display:none}',
    '.page {--ink: #fffdf8}',
    '.page {--color-3:#fffdf8}',
    '.page {--ink:url(https://invalid.example)}',
    '.page {--step: 22em}',
    '.page {--gap:0px}',
    '.page {--values:123px}',
    '.page {--card:#ffffff} .pg-body { content:"800" }',
    '.page {--ink: #102232 !important}',
    '.page {--constructor:11px}',
    '.page {--step: 37px}',
  ])
    assert.throws(() => M.parseCSS(sheet, text));
  assert.equal(M.parseCSS(sheet, '.page {--gap: 20px}').gap, 20);
  assert.equal(sheet.gap, 14);
});
