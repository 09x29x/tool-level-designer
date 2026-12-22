'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
const TPL = H.templates()['level-6x6.json'];
const P = { shelves: 36, layers: 3, copies: 12, aab: [0.7, 0.55, 0.55], seed: 424242 };

function counts(levelJson) {
    const m = new Map();
    levelJson.cells.forEach((c) => c.itemsLayer.forEach((l) => l.items.forEach((id) => { if (id) m.set(id, (m.get(id) || 0) + 1); })));
    return m;
}
const v1Level = (p) => H.plain(T.applyBoardToTemplate(TPL, T.genV1(p).board, p.ids, p.layers, p.boxSizes));

test('v1 trộn, không lệch số món: mọi item đúng copies, file ghi boxSizes', () => {
    for (const sizes of [[2, 3], [1, 2, 3]]) {
        const lv = v1Level(Object.assign({ ids: 27, boxSizes: sizes }, P));
        assert.deepStrictEqual(lv.boxSizes, sizes);
        assert.ok(!('boxSize' in lv));
        assert.ok([...counts(lv).values()].every((n) => n === 12), String(sizes));
    }
});

test('v1 trộn, lệch số món: số món đúng luật, tổng đúng số ô', () => {
    for (const sizes of [[2, 3], [1, 2, 3]]) {
        const lv = v1Level(Object.assign({ ids: 26, boxSizes: sizes, allowImbalance: true }, P));
        const c = [...counts(lv).values()];
        assert.strictEqual(c.reduce((a, b) => a + b, 0), 324, String(sizes));
        assert.ok(c.every((n) => n >= 12 && n <= 24), String(sizes));
        assert.ok(c.some((n) => n !== 12), String(sizes));
        assert.deepStrictEqual(H.plain(T.analyzeLevel(lv).badIds), [], String(sizes));
    }
});

test('v1 trộn: copies không chia hết cho kích cỡ nào thì báo lỗi', () => {
    assert.throws(() => T.genV1(Object.assign({ ids: 27, boxSizes: [2, 3] }, P, { copies: 13 })), /bội của 2 hoặc 3/);
});

test('v3: chỉ box 1 thì báo lỗi; thêm box 1 vào box 3 không đổi board', () => {
    assert.throws(() => T.genV3({ ids: 30, seed: 1, boxSizes: [1] }, TPL), /Rải theo dải hàng/);
    const three = H.plain(T.genV3({ ids: 30, seed: 1, boxSizes: [3] }, TPL).levelJson);
    const withOne = H.plain(T.genV3({ ids: 30, seed: 1, boxSizes: [1, 3] }, TPL).levelJson);
    assert.deepStrictEqual(withOne.cells, three.cells);
    assert.deepStrictEqual(withOne.boxSizes, [1, 3]);
});

test('v3 trộn theo lớp: mỗi item nằm trong một lớp, số món là bội của kích cỡ lớp đó; thêm box 1 không đổi board', () => {
    const gen = (sizes) => T.genV3({ ids: 30, seed: 1, boxSizes: sizes, layerBoxSizes: [3, 2, 2], aab: [0.7, 0.67, 0.33] }, TPL);
    const r = gen([2, 3]);
    const lv = H.plain(r.levelJson);
    assert.deepStrictEqual(lv.boxSizes, [2, 3]);
    assert.ok(!('boxSize' in lv));
    assert.deepStrictEqual(H.plain(r.report.layerBoxSizes), [3, 2, 2]);
    const depthsOf = new Map();
    lv.cells.forEach((c) => c.itemsLayer.forEach((l, d) => l.items.forEach((id) => {
        if (!id) return;
        if (!depthsOf.has(id)) depthsOf.set(id, new Set());
        depthsOf.get(id).add(d);
    })));
    for (const [id, n] of counts(lv)) {
        const ds = [...depthsOf.get(id)];
        assert.strictEqual(ds.length, 1, 'item ' + id + ' nằm ở nhiều lớp');
        assert.strictEqual(n % [3, 2, 2][ds[0]], 0, 'item ' + id + ' có ' + n + ' món');
    }
    assert.deepStrictEqual(H.plain(T.analyzeLevel(lv).badIds), []);
    const withOne = H.plain(gen([1, 2, 3]).levelJson);
    assert.deepStrictEqual(withOne.cells, lv.cells);
    assert.deepStrictEqual(withOne.boxSizes, [1, 2, 3]);
});

test('v3 trộn: thiếu hoặc sai Box theo lớp, hoặc dùng chung item giữa các lớp khác kích cỡ, thì báo lỗi', () => {
    assert.throws(() => T.genV3({ ids: 30, seed: 1, boxSizes: [2, 3] }, TPL), /Box theo lớp/);
    assert.throws(() => T.genV3({ ids: 30, seed: 1, boxSizes: [1, 2, 3], layerBoxSizes: [3, 1] }, TPL), /mỗi số là 2 hoặc 3/);
    // shareLayers chỉ có tác dụng khi có lanePalettes; lỗi kích cỡ được kiểm trước mọi kiểm tra khác của lanePalettes.
    assert.throws(() => T.genV3({ ids: 30, seed: 1, boxSizes: [2, 3], layerBoxSizes: [3, 2], shareLayers: true,
        lanePalettes: [{ from: 1, to: 30 }] }, TPL), /cùng kích cỡ box/);
});
