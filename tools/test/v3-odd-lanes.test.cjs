'use strict';
// Bám pha trên băng chuyền số shelf lẻ / hàng đứng yên ngắn: gộp hàng đứng yên, ô trống tự chừa, lớp box 3 dự phòng.
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
const scen = (file) => H.scenarios().find(([f]) => f === file)[1];
const AAB_TRY = [[0.7, 0.5, 0.4], [0.7, 0.4, 0.4], [0.67, 0.33, 0.33], [0.5], [0]];

const row = (cells, move) => ({ cells, align: 'center', move });
const FRAMES = {
    // Khung mẫu của user: hàng 1 trôi trái 6, hàng 2 và 4 đứng yên 3, hàng 3 đứng yên 1, hàng 5 trôi phải 6.
    ex6x5: [row(6, 'left'), row(3, 'still'), row(1, 'still'), row(3, 'still'), row(6, 'right')],
    move3x5: Array.from({ length: 5 }, (_, i) => row(3, i % 2 ? 'left' : 'right')),
    still3x5: Array.from({ length: 5 }, () => row(3, 'still')),
};
function frameOf(name, layers) {
    const rows = FRAMES[name];
    const cols = Math.max.apply(null, rows.map((r) => r.cells));
    const fr = H.plain(T.buildCustomFrame({ rows, cols: [], gridRows: rows.length, gridCols: cols, span: cols, spacingX: 6, spacingY: 4, layers, cellType: 3 }).levelJson);
    T.setViewport(T.viewportFromCounts({ cols: 4, rows: 5, spacingX: 6, spacingY: 4, scale: 0.7 }, fr));
    return fr;
}
/** Sinh board như script đo: thử tỉ lệ cặp tới khi khả thi, lấy số item nhỏ nhất. */
function gen(name, layers, sizes) {
    const fr = frameOf(name, layers);
    const base = { minBoxes: 2, maxBoxes: 6, depth: [layers], boxSizes: sizes, layerBoxSizes: sizes.length > 1 ? [2, 3] : undefined };
    for (const aab of AAB_TRY) {
        const fe = T.v3Feasibility(fr, Object.assign({ ids: 30, aab }, base));
        if (fe.pairIssue || !fe.minIds) continue;
        const g = T.genV3(Object.assign({ ids: fe.minIds, aab, seed: 1 }, base), fr);
        return { fr, lj: H.plain(g.levelJson), report: H.plain(g.report) };
    }
    throw new Error('không khả thi: ' + name + ' box ' + sizes.join('+'));
}
const zerosOf = (lj) => lj.cells.reduce((a, c) => a + c.itemsLayer.reduce((b, l) => b + l.items.filter((x) => x === 0).length, 0), 0);
const countOf = (lj) => {
    const m = new Map();
    lj.cells.forEach((c) => c.itemsLayer.forEach((l) => l.items.forEach((x) => { if (x) m.set(x, (m.get(x) || 0) + 1); })));
    return m;
};

test('v3Geometry: gộp hàng đứng yên khi có hàng trôi và hàng đứng yên lẻ / ngắn; khung toàn đứng yên giữ từng hàng', () => {
    const G = T.v3Geometry(frameOf('ex6x5', 3).cells);
    assert.deepStrictEqual(H.plain(G.laneLens), [6, 7, 6]);
    assert.strictEqual(G.mergedStaticLane, 1);
    const S = T.v3Geometry(frameOf('still3x5', 3).cells);
    assert.deepStrictEqual(H.plain(S.laneLens), [3, 3, 3, 3, 3]);
    assert.strictEqual(S.mergedStaticLane, -1);
});

test('v3BlockPlan: chỉ box 2 thì băng chuyền lẻ chừa 1 ô; trộn 2+3 thì lớp box 2 thành box 3', () => {
    const G = T.v3Geometry(frameOf('move3x5', 3).cells);
    const only2 = T.v3BlockPlan(G, [2], [2]);
    assert.strictEqual(only2.boxAt(0), 2);
    assert.strictEqual(only2.autoHoles(0, 0), 1);
    const mixed = T.v3BlockPlan(G, [2, 3], [2, 3]);
    assert.strictEqual(mixed.boxAt(0), 3);
    assert.strictEqual(mixed.autoHoles(0, 0), 0);
    assert.strictEqual(T.v3BoxFitReason(1, 2, 'hàng', 'cột'), null);
    assert.match(T.v3BoxFitReason(1, 3, 'hàng', 'cột'), /dài hơn/);
});

for (const name of Object.keys(FRAMES)) {
    test('genV3 ' + name + ': box 3, box 2 (ô trống), trộn 2+3 (box 3) đều sinh được board hợp lệ', () => {
        const L = 3;
        const b3 = gen(name, L, [3]);
        assert.strictEqual(zerosOf(b3.lj), 0);
        assert.deepStrictEqual(H.plain(T.validateBoard(b3.lj)), []);

        const b2 = gen(name, L, [2]);
        const G = T.v3Geometry(b2.fr.cells);
        const oddBlocks = G.laneLens.filter((n) => n % 2 === 1).length * L;
        assert.strictEqual(zerosOf(b2.lj), oddBlocks, 'mỗi khối lẻ đúng 1 ô trống');
        countOf(b2.lj).forEach((n, id) => assert.strictEqual(n % 2, 0, 'id ' + id + ' có ' + n + ' món'));
        assert.deepStrictEqual(H.plain(T.validateBoard(b2.lj)), []);

        const mix = gen(name, L, [2, 3]);
        assert.strictEqual(zerosOf(mix.lj), 0);
        assert.deepStrictEqual(mix.report.layerBoxSizes, [3, 3, 3]);
        assert.deepStrictEqual(H.plain(T.validateBoard(mix.lj)), []);
    });
}

test('board khung mẫu có ô trống chơi được tới cuối (không kẹt)', () => {
    const b2 = gen('ex6x5', 3, [2]);
    b2.lj.boxSizes = [2];
    b2.lj.maxBoxes = 4;
    const r = T.runScenario(T.levelFromJson(b2.lj), scen('easy_win.json'), 1, { patient: true });
    assert.notStrictEqual(r.outcome, 'STALL');
});
