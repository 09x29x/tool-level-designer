'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const [S] = H.loadTsModules(['Core/ScenarioSteering.ts']);
const ev = (id, size) => ({ id, size, onShelves: 0, inSlots: 0, cost: 0, risk: 0, drain: 0, delta: 0 });
const keys = (r) => r.candidates.map((e) => e.id + 'x' + e.size);
const phase = (boxSizes) => ({ until: 1, slotBand: [0, 2], boxSizes });
const COLORS = [ev(1, 2), ev(1, 3), ev(2, 3), ev(3, 2)];

test('loại item đang có box mở', () => {
    const r = S.pickCandidates(COLORS, [1], null, [2, 3]);
    assert.deepStrictEqual(keys(r), ['2x3', '3x2']);
    assert.strictEqual(r.sizeFallback, false);
});

test('phase giới hạn kích cỡ', () => {
    const r = S.pickCandidates(COLORS, [], phase([2]), [2, 3]);
    assert.deepStrictEqual(keys(r), ['1x2', '3x2']);
    assert.strictEqual(r.sizeFallback, false);
});

test('giới hạn làm hết ứng viên thì dùng lại toàn bộ và báo dự phòng', () => {
    const r = S.pickCandidates(COLORS, [1, 3], phase([2]), [2, 3]);
    assert.deepStrictEqual(keys(r), ['2x3']);
    assert.strictEqual(r.sizeFallback, true);
});

test('level đồng nhất bỏ qua giới hạn của phase', () => {
    const r = S.pickCandidates([ev(1, 3), ev(2, 3)], [], phase([2]), [3]);
    assert.deepStrictEqual(keys(r), ['1x3', '2x3']);
    assert.strictEqual(r.sizeFallback, false);
});

test('box 1: phase [1] chỉ giữ box 1; phase khai đủ kích cỡ thì không giới hạn', () => {
    const colors = [ev(1, 1), ev(1, 2), ev(2, 1), ev(2, 3)];
    assert.deepStrictEqual(keys(S.pickCandidates(colors, [], phase([1]), [1, 2, 3])), ['1x1', '2x1']);
    assert.deepStrictEqual(keys(S.pickCandidates(colors, [], phase([1, 2, 3]), [1, 2, 3])), ['1x1', '1x2', '2x1', '2x3']);
});

test('không còn ứng viên nào thì không tính là dự phòng', () => {
    assert.deepStrictEqual(S.pickCandidates([ev(1, 2)], [1], phase([3]), [2, 3]), { candidates: [], sizeFallback: false });
});

test('warmup chỉ cho box 2, đè lên phase.boxSizes; hết box 2 thì dự phòng', () => {
    const r = S.pickCandidates(COLORS, [], phase([3]), [2, 3], true);
    assert.deepStrictEqual(keys(r), ['1x2', '3x2']);
    assert.strictEqual(r.sizeFallback, false);
    assert.deepStrictEqual(S.pickCandidates([ev(1, 3)], [], null, [2, 3], true), { candidates: [ev(1, 3)], sizeFallback: true });
});
