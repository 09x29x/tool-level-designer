'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
const TPL = H.plain(H.templates()['level-6x6.json']);
const SR = T.Registry.require('SeededRandom').SeededRandom;
const msgOf = (extra) => Object.assign({
    templateRaw: TPL, paramsV3: { ids: 30, boxSizes: [3] }, boardOptions: null, idBase: 1, levelMaxBoxes: 4,
}, extra);
const idsOf = (lj) => [...new Set(lj.cells.flatMap((c) => c.itemsLayer.flatMap((l) => l.items)).filter((x) => x))].sort((a, b) => a - b);

test('pickPoolIds: n id không trùng trong kho, tăng dần, tất định; n >= cỡ kho thì lấy cả kho', () => {
    const a = H.plain(T.pickPoolIds({ min: 5, max: 40 }, 12, new SR(7)));
    assert.strictEqual(a.length, 12);
    assert.strictEqual(new Set(a).size, 12);
    assert.ok(a.every((x, i) => x >= 5 && x <= 40 && (i === 0 || x > a[i - 1])));
    assert.deepStrictEqual(H.plain(T.pickPoolIds({ min: 5, max: 40 }, 12, new SR(7))), a);
    assert.deepStrictEqual(H.plain(T.pickPoolIds({ min: 3, max: 6 }, 9, new SR(1))), [3, 4, 5, 6]);
});

test('kho id đủ cả kho (idCounts = [cỡ kho]) cho board giống hệt cách dời id cũ', () => {
    const old = H.plain(T.generateSweepBoard(msgOf({ idBase: 11 }), { gen: 'v3', seed: 3 }).levelJson);
    const now = H.plain(T.generateSweepBoard(msgOf({ idBase: 11, idPool: { min: 11, max: 40 }, idCounts: [30] }), { gen: 'v3', seed: 3 }).levelJson);
    assert.deepStrictEqual(now, old);
});

test('số item tự chọn: mỗi board bốc N trong danh sách, id trong kho, luật bội số đúng, tất định theo seed', () => {
    const counts = [20, 21, 22, 23, 24, 25, 26];
    const msg = msgOf({ idPool: { min: 5, max: 60 }, idCounts: counts });
    const seen = new Set();
    for (const seed of [1, 2, 3, 4, 5, 6]) {
        const lj = H.plain(T.generateSweepBoard(msg, { gen: 'v3', seed }).levelJson);
        const ids = idsOf(lj);
        assert.ok(counts.includes(ids.length), 'seed ' + seed + ': ' + ids.length + ' item');
        assert.ok(ids.every((x) => x >= 5 && x <= 60));
        assert.deepStrictEqual(H.plain(T.analyzeLevel(lj)).badIds, []);
        assert.deepStrictEqual(idsOf(H.plain(T.generateSweepBoard(msg, { gen: 'v3', seed }).levelJson)), ids);
        seen.add(ids.length);
    }
    assert.ok(seen.size > 1, 'mọi seed bốc cùng một số item');
});
