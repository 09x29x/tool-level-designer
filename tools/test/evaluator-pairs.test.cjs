'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const [{ CostRiskEvaluator }] = H.loadTsModules(['Core/CostRiskEvaluator.ts']);

// Shelf giả: mỗi shelf là mảng lớp (lớp ngoài trước), mỗi lớp là mảng id. Có getGoods cho evaluator gốc.
function shelves(layout) {
    return layout.map((layers) => ({
        getRemainingLayers: () => layers.map((ids) => {
            const goods = () => ids.map((id) => ({ getId: () => id }));
            return { getGoods: goods, getAllGoods: goods };
        }),
    }));
}
const pairs = (res) => res.colors.map((ev) => ev.id + 'x' + ev.size);
// item 7: 5 món, item 8: 4 món, item 9: 3 món, item 10: 2 món
const MIXED = [[[7, 7, 8], [8, 9, 9]], [[7, 7, 7]], [[8, 8, 9]], [[10, 10]]];

test('level trộn: đủ các cặp thoả luật phần còn lại, theo thứ tự item rồi kích cỡ', () => {
    const res = CostRiskEvaluator.evaluate(shelves(MIXED), [], [], [2, 3]);
    assert.deepStrictEqual(pairs(res), ['7x2', '7x3', '8x2', '9x3', '10x2']);
});

test('món trong slot chờ tính vào pool và vào drain', () => {
    const res = CostRiskEvaluator.evaluate(shelves(MIXED), [9], [], [2, 3]);
    assert.deepStrictEqual(res.colors.filter((ev) => ev.id === 9).map((ev) => [ev.size, ev.drain]), [[2, 1]]);
});

test('level có box 1: mọi kích cỡ không vượt pool đều là ứng viên', () => {
    const res = CostRiskEvaluator.evaluate(shelves(MIXED), [], [], [1, 2, 3]);
    assert.deepStrictEqual(pairs(res), ['7x1', '7x2', '7x3', '8x1', '8x2', '8x3', '9x1', '9x2', '9x3', '10x1', '10x2']);
});

test('cặp nhỏ của cùng item không tốn hơn cặp lớn', () => {
    const [two, three] = CostRiskEvaluator.evaluate(shelves(MIXED), [], [], [2, 3]).colors.filter((ev) => ev.id === 7);
    assert.ok(two.cost <= three.cost && two.risk <= three.risk);
});

test('level đồng nhất: tham số 3 và [3] cho đúng kết quả của evaluator gốc', () => {
    // 7, 8, 9: mỗi item 3 món (một món 8 nằm trong slot); box 10 đang mở, còn thiếu 1 món.
    const UNIFORM = [[[7, 7, 8], [8, 9, 9]], [[7, 9, 10]]];
    const active = [{ id: 10, remaining: 1 }];
    const old = H.loadEngine({ ref: H.BASELINE_REF }).Registry.require('CostRiskEvaluator').CostRiskEvaluator;
    const oldRes = old.evaluate(shelves(UNIFORM), [8], active, 3);
    const want = { colors: H.plain(Array.from(oldRes.colors.values())), activeBoxRisks: H.plain(oldRes.activeBoxRisks) };
    for (const arg of [3, [3]]) {
        const got = H.plain(CostRiskEvaluator.evaluate(shelves(UNIFORM), [8], active, arg));
        assert.ok(got.colors.every((ev) => ev.size === 3));
        got.colors.forEach((ev) => { delete ev.size; });
        assert.deepStrictEqual(got, want);
    }
});
