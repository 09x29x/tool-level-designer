'use strict';
// Kho id nhỏ hơn số item Bám pha cần: dùng lại id ở lớp khác, giữ luật lớp và luật số món.
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
const frame = (layers) => H.plain(T.buildCustomFrame({
    rows: Array.from({ length: 5 }, (_, i) => ({ cells: 6, align: 'center', move: i % 2 ? 'left' : 'right' })),
    cols: [], gridRows: 5, gridCols: 6, span: 6, spacingX: 6, spacingY: 4, layers, cellType: 3,
}).levelJson);
const base = { minBoxes: 2, maxBoxes: 6, depth: [5], aab: [0.7, 0.5, 0.4], boxSizes: [3] };

/** Mỗi lớp của mỗi shelf: id tối đa 2 món và 2 món cùng id phải kề nhau (luật genV3). */
function layerRuleOk(items) {
    const seen = {};
    return items.every((v, i) => {
        if (!v) return true;
        if (seen[v] === undefined) { seen[v] = i; return true; }
        if (seen[v] < 0 || i - seen[v] !== 1) return false;
        seen[v] = -1;
        return true;
    });
}

test('v3Feasibility trả số item từng lớp, cộng lại bằng số item', () => {
    const fe = T.v3Feasibility(frame(5), Object.assign({ ids: 1 }, base));
    const ok = T.v3Feasibility(frame(5), Object.assign({ ids: fe.minIds }, base));
    assert.strictEqual(ok.depthItems.length, 5);
    assert.strictEqual(ok.depthItems.reduce((a, b) => a + b, 0), fe.minIds);
    assert.strictEqual(T.v3Feasibility(frame(5), Object.assign({ ids: 1 }, base)).depthItems, null);
});

test('pickPoolIdsReuse: kho 25 id cho board cần nhiều item hơn — dùng hết kho, giữ luật lớp và số món', () => {
    const fr = frame(5);
    const n = T.v3Feasibility(fr, Object.assign({ ids: 1 }, base)).minIds;
    assert.ok(n > 25, 'khung phải cần > 25 item, đang ' + n);
    for (const seed of [1, 2, 3]) {
        const lj = H.plain(T.genV3(Object.assign({ ids: n, seed }, base), fr).levelJson);
        const rng = new (T.Registry.require('SeededRandom').SeededRandom)(seed);
        T.mapLevelIds(lj, H.plain(T.pickPoolIdsReuse(lj, { min: 1, max: 25 }, rng)));
        const used = new Set();
        lj.cells.forEach((c) => c.itemsLayer.forEach((l) => {
            l.items.forEach((x) => { if (x) used.add(x); });
            assert.ok(layerRuleOk(l.items), 'lớp sai luật: ' + l.items.join(','));
        }));
        assert.deepStrictEqual([...used].sort((a, b) => a - b), Array.from({ length: 25 }, (_, i) => i + 1));
        assert.deepStrictEqual(H.plain(T.validateBoard(lj)), []);
    }
});

test('pickPoolIdsReuse: lớp có nhiều item hơn kho thì báo lỗi tiếng Việt', () => {
    const fr = frame(5);
    const n = T.v3Feasibility(fr, Object.assign({ ids: 1 }, base)).minIds;
    const lj = H.plain(T.genV3(Object.assign({ ids: n, seed: 1 }, base), fr).levelJson);
    const rng = new (T.Registry.require('SeededRandom').SeededRandom)(1);
    assert.throws(() => T.pickPoolIdsReuse(lj, { min: 1, max: 3 }, rng), /Kho 3 id không đủ/);
});

test('generateSweepBoard: số item vượt kho thì dùng lại id và ghi chú', () => {
    const fr = frame(5);
    const n = T.v3Feasibility(fr, Object.assign({ ids: 1 }, base)).minIds;
    const g = T.generateSweepBoard({
        templateRaw: fr, paramsV3: Object.assign({ ids: n }, base), boardOptions: null, idBase: 1, levelMaxBoxes: 4,
        idPool: { min: 1, max: 25 }, idCounts: [n],
    }, { gen: 'v3', seed: 1 });
    const ids = new Set();
    g.levelJson.cells.forEach((c) => c.itemsLayer.forEach((l) => l.items.forEach((x) => { if (x) ids.add(x); })));
    assert.strictEqual(ids.size, 25);
    assert.ok(Math.max(...ids) <= 25);
    assert.ok(g.notes.some((s) => /dùng lại id ở lớp khác/.test(s)));
});
