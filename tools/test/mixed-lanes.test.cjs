'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
const scen = (file) => H.scenarios().find(([f]) => f === file)[1];

/** Khung ngang 6 hàng: hàng giữa (3, 4 từ dưới lên) đứng yên và ngắn hơn, còn lại trôi 6 shelf. */
function mixedFrame(layers, staticCells) {
    const rows = Array.from({ length: 6 }, (_, i) => (i === 2 || i === 3)
        ? { cells: staticCells, move: 'still', align: 'center' }
        : { cells: 6, move: i % 2 ? 'left' : 'right', align: 'center' });
    return H.plain(T.buildCustomFrame({
        rows, cols: [], gridRows: 6, gridCols: 6, span: 6, spacingX: 6, spacingY: 4, layers, cellType: 3,
    }).levelJson);
}
const params = (ids, depth, extra) => Object.assign({ ids, depth: [depth], minBoxes: 2, maxBoxes: 6, aab: [0.7, 0.5, 0.4], boxSizes: [3], seed: 1 }, extra);

function checkBoard(fr, lj, depth) {
    assert.strictEqual(lj.cells.length, fr.cells.length);
    assert.ok(lj.cells.every((c) => c.itemsLayer.length === depth));
    lj.cells.forEach((c, i) => {
        assert.strictEqual(c.posX, fr.cells[i].posX);
        assert.strictEqual(c.moveType, fr.cells[i].moveType);
        c.itemsLayer.forEach((l) => assert.ok(l.items.length === 3 && l.items.every((x) => x > 0)));
    });
    assert.deepStrictEqual(H.plain(T.analyzeLevel(lj)).badIds, []);
}

test('v3Feasibility: khung hỗn hợp (hàng đứng yên ngắn hơn) được nhận, đếm bộ theo từng băng chuyền', () => {
    const fr = mixedFrame(3, 4);
    T.setViewport(T.viewportFromCounts({ cols: 6, rows: 6, spacingX: 6, spacingY: 4, scale: 0.7 }, fr));
    const fe = H.plain(T.v3Feasibility(fr, { ids: 30, minBoxes: 2, maxBoxes: 6, depth: [3], aab: [0.7, 0.5, 0.4], boxSizes: [3] }));
    assert.strictEqual(fe.notV3, undefined, fe.reason);
    assert.deepStrictEqual(fe.laneLens, [6, 6, 4, 4, 6, 6]);
    assert.strictEqual(fe.laneLen, null);
    assert.strictEqual(fe.totalGroups, 3 * (6 * 4 + 4 * 2));
    assert.ok(fe.minIds !== null, fe.reason);
});

for (const [label, staticCells, depth] of [['4 shelf đứng yên, 3 lớp', 4, 3], ['5 shelf đứng yên, 4 lớp', 5, 4]]) {
    test('genV3 khung hỗn hợp (' + label + '): board đúng hình học, luật bội số, sim chơi được', () => {
        const fr = mixedFrame(depth, staticCells);
        T.setViewport(T.viewportFromCounts({ cols: 6, rows: 6, spacingX: 6, spacingY: 4, scale: 0.7 }, fr));
        const fe = H.plain(T.v3Feasibility(fr, { ids: 40, minBoxes: 2, maxBoxes: 6, depth: [depth], aab: [0.7, 0.5, 0.4], boxSizes: [3] }));
        assert.ok(fe.minIds !== null, fe.reason);
        const g = T.genV3(params(fe.minIds, depth, { starters: 3, freeStarters: 3 }), fr);
        const lj = H.plain(g.levelJson);
        checkBoard(fr, lj, depth);
        assert.ok(H.plain(g.report.freeStarters).every((s) => s.okAtT0));
        lj.maxBoxes = 4;
        const r = T.runScenario(T.levelFromJson(lj), scen('hard_win.json'), 1, { patient: true });
        assert.notStrictEqual(r.outcome, 'STALL');
    });
}

test('genV3 khung đứng yên hoàn toàn (moveType 0) với box 2+3 theo lớp', () => {
    const rows = Array.from({ length: 4 }, () => ({ cells: 4, move: 'still', align: 'center' }));
    const fr = H.plain(T.buildCustomFrame({ rows, cols: [], gridRows: 4, gridCols: 4, span: 4, spacingX: 6, spacingY: 4, layers: 3, cellType: 3 }).levelJson);
    T.setViewport(T.viewportFromCounts({ cols: 4, rows: 4, spacingX: 6, spacingY: 4, scale: 0.7 }, fr));
    const opts = { minBoxes: 1, maxBoxes: 6, depth: [3], aab: [0.5, 0.5, 0.5], boxSizes: [2, 3], layerBoxSizes: [2, 3, 3] };
    const fe = H.plain(T.v3Feasibility(fr, Object.assign({ ids: 40 }, opts)));
    assert.ok(fe.minIds !== null, fe.reason);
    const lj = H.plain(T.genV3(Object.assign({ ids: fe.minIds, seed: 2 }, opts), fr).levelJson);
    checkBoard(fr, lj, 3);
});

test('khung hỗn hợp box 2: mọi số item v3Feasibility nhận thì genV3 sinh được (mỗi item <= 1 hộp mỗi băng chuyền)', () => {
    const fr = mixedFrame(4, 4);
    T.setViewport(T.viewportFromCounts({ cols: 6, rows: 6, spacingX: 6, spacingY: 4, scale: 0.7 }, fr));
    const opts = { minBoxes: 2, maxBoxes: 6, depth: [4], aab: [0], boxSizes: [2] };
    const fe = H.plain(T.v3Feasibility(fr, Object.assign({ ids: 80 }, opts)));
    assert.ok(fe.minIds !== null, fe.reason);
    // 38 item chia 10,10,10,8 cho 4 lớp, mà băng chuyền dài nhất có 9 hộp mỗi lớp: phải bị loại dù nằm trong minIds..maxIds.
    assert.match(H.plain(T.v3Feasibility(fr, Object.assign({ ids: 38 }, opts))).reason || '', /băng chuyền dài nhất/);
    for (let n = fe.minIds; n <= Math.min(fe.maxIds, fe.minIds + 6); n++) {
        if (!T.v3Feasibility(fr, Object.assign({ ids: n }, opts)).ok) continue;
        const lj = H.plain(T.genV3(Object.assign({ ids: n, seed: 1 }, opts), fr).levelJson);
        checkBoard(fr, lj, 4);
    }
});

test('khung hỗn hợp: shelf đứng yên ngoài màn hình thì báo lỗi rõ', () => {
    const fr = mixedFrame(3, 4);
    T.setViewport(T.viewportFromCounts({ cols: 2, rows: 6, spacingX: 6, spacingY: 4, scale: 0.7 }, fr));
    const fe = H.plain(T.v3Feasibility(fr, { ids: 30, minBoxes: 2, maxBoxes: 6, depth: [3], aab: [0.7, 0.5, 0.4], boxSizes: [3] }));
    assert.ok(fe.notV3 && /ngoài màn hình/.test(fe.reason), fe.reason);
    T.setViewport(null);
});

test('khoá dải id trên khung có băng chuyền dài khác nhau thì báo lỗi rõ', () => {
    const fr = mixedFrame(3, 4);
    T.setViewport(T.viewportFromCounts({ cols: 6, rows: 6, spacingX: 6, spacingY: 4, scale: 0.7 }, fr));
    const why = T.v3LaneCheck(fr, { lanePalettes: Array.from({ length: 6 }, (_, i) => ({ from: i * 5 + 1, to: i * 5 + 5 })),
        ids: 30, depth: [3], minBoxes: 2, maxBoxes: 6, boxSizes: [3] });
    assert.match(why, /dài khác nhau/);
});
