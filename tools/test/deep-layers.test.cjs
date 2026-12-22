'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
const scen = (file) => H.scenarios().find(([f]) => f === file)[1];

function frame(L) {
    const lanes = Array.from({ length: 6 }, (_, i) => ({ cells: 6, align: 'center', move: i % 2 ? 'left' : 'right' }));
    return H.plain(T.buildCustomFrame({
        rows: lanes, cols: [], gridRows: 6, gridCols: 6, span: 6, spacingX: 6, spacingY: 4, layers: L, cellType: 3,
    }).levelJson);
}

for (const L of [7, 8]) {
    test('Bám pha: khung 6x6 ' + L + ' lớp sinh đủ ' + L + ' lớp, luật bội số đúng, sim chơi hết', () => {
        const fr = frame(L);
        T.setViewport(T.viewportFromCounts({ cols: 4, rows: 6, spacingX: 6, spacingY: 4, scale: 0.7 }, fr));
        const fe = H.plain(T.v3Feasibility(fr, { ids: 80, minBoxes: 2, maxBoxes: 8, depth: [L], aab: [0.7, 0.5, 0.4], boxSizes: [3] }));
        assert.ok(fe.ok, fe.reason);
        const lj = H.plain(T.genV3({ ids: fe.minIds, depth: [L], minBoxes: 2, maxBoxes: 8, aab: [0.7, 0.5, 0.4], boxSizes: [3], seed: 1 }, fr).levelJson);
        assert.ok(lj.cells.every((c) => c.itemsLayer.length === L));
        const an = H.plain(T.analyzeLevel(lj));
        assert.deepStrictEqual(an.badIds, []);
        lj.maxBoxes = 4;
        const r = T.runScenario(T.levelFromJson(lj), scen('easy_win.json'), 1, { patient: true });
        assert.ok(r.outcome === 'WIN' || r.outcome === 'LOSE', r.outcome);
    });
}
