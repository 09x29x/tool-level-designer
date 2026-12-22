'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
// Shelf game 0 = cell 1 (posX lớn hơn), shelf game 1 = cell 0. Item 5 có 3 món, item 6 có 6 món.
function tinyLevel(boxSizes) {
    const cell = (posX, layers) => ({ posX, posY: 0, cellType: 0, moveType: 0, speed: 0, locked: 0, itemsLayer: layers.map((items) => ({ items })) });
    return { boxSizes, numberCellLock: 0, maxUniqueColors: 2, cells: [cell(0, [[5, 5, 6], [6, 6, 5]]), cell(1, [[6, 6, 6]])] };
}
const resolve = (raw, text) => H.plain(T.resolveTutorialBoxes(raw, T.parseTutorialSpec(text)));

test('parseTutorialSpec đọc đuôi /N', () => {
    assert.deepStrictEqual(H.plain(T.parseTutorialSpec('7:0/2; 3:1,3:2/3')), [
        { refs: [{ shelf: 7, goods: 0 }], boxSize: 2 },
        { refs: [{ shelf: 3, goods: 1 }, { shelf: 3, goods: 2 }], boxSize: 3 },
    ]);
    assert.deepStrictEqual(H.plain(T.parseTutorialSpec('7:0')), [{ refs: [{ shelf: 7, goods: 0 }], boxSize: 0 }]);
    assert.deepStrictEqual(H.plain(T.parseTutorialSpec('  ')), []);
    assert.strictEqual(T.parseTutorialSpec('7-0'), null);
    assert.strictEqual(T.parseTutorialSpec('7:0/x'), null);
});

test('tự chọn kích cỡ nhỏ nhất hợp lệ', () => {
    const r = resolve(tinyLevel([2, 3]), '1:0');            // item 5: đặt sẵn 1, box 2 để lại 1 món -> box 3
    assert.deepStrictEqual(r.boxes.map((b) => [b.id, b.size, b.cells.length]), [[5, 3, 1]]);
    assert.deepStrictEqual(r.problems, []);
});

test('level có box 1: box tutorial vẫn phải lớn hơn số món đặt sẵn', () => {
    const r = resolve(tinyLevel([1, 2, 3]), '1:0');         // item 5: box 1 không còn chỗ; box 2 để lại 1 món, box 1 nhận được
    assert.deepStrictEqual(r.boxes.map((b) => [b.id, b.size]), [[5, 2]]);
    assert.deepStrictEqual(r.problems, []);
});

test('kích cỡ khai hợp lệ được giữ; khai sai thì cảnh báo và tự chọn', () => {
    const ok = resolve(tinyLevel([2, 3]), '0:0/2');         // item 6: box 2 để lại 4 món
    assert.deepStrictEqual(ok.boxes.map((b) => [b.id, b.size]), [[6, 2]]);
    assert.deepStrictEqual(ok.problems, []);
    const bad = resolve(tinyLevel([2, 3]), '1:0,1:1/2');    // 2 món đặt sẵn, box 2 không còn chỗ
    assert.deepStrictEqual(bad.boxes.map((b) => [b.id, b.size, b.cells.length]), [[5, 3, 2]]);
    assert.strictEqual(bad.problems.length, 1);
});

test('pool trừ phần các box tutorial đứng trước đã nhận', () => {
    const r = resolve(tinyLevel([2, 3]), '0:0/3; 0:1/2');   // item 6: box đầu nhận 3, còn 3 -> box 2 để lại 1 -> box 3
    assert.deepStrictEqual(r.boxes.map((b) => [b.id, b.size]), [[6, 3], [6, 3]]);
    assert.strictEqual(r.problems.length, 1);
});

test('box tutorial vượt maxBoxes bị bỏ, kèm cảnh báo', () => {
    const r = resolve(Object.assign(tinyLevel([2, 3]), { maxBoxes: 1 }), '0:0/3; 1:0');
    assert.deepStrictEqual(r.boxes.map((b) => [b.id, b.size]), [[6, 3]]);
    assert.strictEqual(r.problems.length, 1);
});

test('level đồng nhất: cắt món đặt sẵn còn N − 1', () => {
    const r = resolve(tinyLevel([3]), '0:0,0:1,0:2');
    assert.deepStrictEqual(r.boxes.map((b) => [b.id, b.size, b.cells.length]), [[6, 3, 2]]);
    assert.strictEqual(r.problems.length, 1);
});

test('sim: box tutorial còn size − số món đặt sẵn và được ghi vào spawnSizes', () => {
    const raw = tinyLevel([2, 3]);
    const level = T.levelFromJson(raw);
    level.tutorialBoxes = T.resolveTutorialBoxes(raw, T.parseTutorialSpec('0:0/2')).boxes;
    const sc = H.scenarios().find(([f]) => f === 'easy_win.json')[1];
    const r = H.plain(T.runScenario(level, sc, 1, {}));
    assert.deepStrictEqual(r.spawnSizes[0], { p: 0, size: 2, fallback: false, tutorial: true, open: 1 });
    assert.strictEqual(r.outcome, 'WIN');
    assert.strictEqual(r.spawnSizes.reduce((a, s) => a + s.size, 0), r.picks);
});

const withTut = (boxes) => Object.assign(tinyLevel([2, 3]), { tutorial: { tutShelfIndex: 1, indexTutGoods: 2, tutorialBoxes: boxes } });

test('formatTutorialSpec là chiều ngược của parseTutorialSpec', () => {
    assert.strictEqual(T.formatTutorialSpec(T.parseTutorialSpec('7:0/2; 3:1,3:2')), '7:0/2; 3:1,3:2');
    assert.strictEqual(T.formatTutorialSpec([]), '');
    // Box không có món đặt sẵn luôn ghi /N (kể cả /0 = tự chọn), nếu không chuỗi rỗng đọc lại thành "không có box".
    assert.strictEqual(T.formatTutorialSpec([{ refs: [], boxSize: 0 }]), '/0');
    assert.deepStrictEqual(H.plain(T.parseTutorialSpec('/0')), [{ refs: [], boxSize: 0 }]);
});

test('levelTutorialSpec đọc trường tutorial theo thứ tự game', () => {
    assert.deepStrictEqual(H.plain(T.levelTutorialSpec(tinyLevel([2, 3]))), { spec: null, tutorialId: 0, warnings: [] });
    assert.deepStrictEqual(H.plain(T.levelTutorialSpec(withTut([{ goods: [{ shelfIndex: 0, goodsIndex: 1 }], boxSize: 3 }]))),
        { spec: [{ refs: [{ shelf: 0, goods: 1 }], boxSize: 3 }], tutorialId: 6, warnings: [] });   // ô 2 của cell 0 là item 6
});

test('box tutorial không có món đặt sẵn mang id tutorial khi biết món tay chỉ', () => {
    const raw = withTut([{ goods: [], boxSize: 0 }]);
    const withId = H.plain(T.resolveTutorialBoxes(raw, [{ refs: [], boxSize: 0 }], 6));
    assert.deepStrictEqual(withId.boxes.map((b) => [b.id, b.size, b.cells.length]), [[6, 2, 0]]);
    assert.deepStrictEqual(withId.problems, []);
    const old = H.plain(T.resolveTutorialBoxes(raw, [{ refs: [], boxSize: 0 }]));
    assert.deepStrictEqual([old.boxes.length, old.problems.length], [0, 1]);
    assert.deepStrictEqual(H.plain(T.tutorialBoxesOf(raw)), withId.boxes);
});

test('tutorialProtectedKeys: lớp ngoài shelf tutorial và món đặt sẵn', () => {
    assert.deepStrictEqual(H.plain(T.tutorialProtectedKeys(tinyLevel([2, 3]))), []);
    assert.deepStrictEqual(H.plain(T.tutorialProtectedKeys(withTut([{ goods: [{ shelfIndex: 0, goodsIndex: 1 }], boxSize: 3 }]))),
        ['0:0:0', '0:0:1', '0:0:2', '1:0:1']);
});

test('sim chạy box tutorial đọc từ file', () => {
    const raw = withTut([{ goods: [], boxSize: 0 }]);
    const level = T.levelFromJson(raw);
    level.tutorialBoxes = T.tutorialBoxesOf(raw);
    const sc = H.scenarios().find(([f]) => f === 'easy_win.json')[1];
    const r = H.plain(T.runScenario(level, sc, 1, {}));
    assert.deepStrictEqual(r.spawnSizes[0], { p: 0, size: 2, fallback: false, tutorial: true, open: 1 });
    assert.strictEqual(r.outcome, 'WIN');
});
