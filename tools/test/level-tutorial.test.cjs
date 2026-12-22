'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const [T] = H.loadTsModules(['Core/ScenarioTypes.ts']);
// Cells đã theo thứ tự game. Shelf 0 lớp ngoài [5, 0, 6], shelf 1 lớp ngoài [6, 6, 6].
const CELLS = [{ itemsLayer: [{ items: [5, 0, 6] }, { items: [6, 6, 5] }] }, { itemsLayer: [{ items: [6, 6, 6] }] }];
const OK = { tutShelfIndex: 0, indexTutGoods: 2, tutorialBoxes: [{ goods: [{ shelfIndex: 1, goodsIndex: 0 }], boxSize: 2 }] };

test('parseLevelTutorial: hợp lệ thì trả bản chuẩn hoá, thiếu trường thì null không cảnh báo', () => {
    assert.deepStrictEqual(H.plain(T.parseLevelTutorial(Object.assign({ extra: 1 }, OK), CELLS)), { tutorial: OK, warnings: [] });
    assert.deepStrictEqual(H.plain(T.parseLevelTutorial(undefined, CELLS)), { tutorial: null, warnings: [] });
    assert.deepStrictEqual(H.plain(T.parseLevelTutorial({ tutShelfIndex: 1, indexTutGoods: 0 }, CELLS)).tutorial,
        { tutShelfIndex: 1, indexTutGoods: 0, tutorialBoxes: [] });
});

test('parseLevelTutorial: giá trị sai thì null kèm một cảnh báo', () => {
    const bad = [
        'x', null,
        { tutShelfIndex: 2, indexTutGoods: 0 },                  // vượt số shelf
        { tutShelfIndex: 1.5, indexTutGoods: 0 },
        { tutShelfIndex: 0, indexTutGoods: 3 },
        { tutShelfIndex: 0, indexTutGoods: 1 },                  // ô tay chỉ trống
        { tutShelfIndex: 1, indexTutGoods: 0, tutorialBoxes: 'a' },
        { tutShelfIndex: 1, indexTutGoods: 0, tutorialBoxes: [{ goods: 'a', boxSize: 0 }] },
        { tutShelfIndex: 1, indexTutGoods: 0, tutorialBoxes: [{ goods: [{ shelfIndex: -1, goodsIndex: 0 }], boxSize: 0 }] },
        { tutShelfIndex: 1, indexTutGoods: 0, tutorialBoxes: [{ goods: [], boxSize: 4 }] },
    ];
    bad.forEach((raw) => {
        const r = T.parseLevelTutorial(raw, CELLS);
        assert.strictEqual(r.tutorial, null, JSON.stringify(raw));
        assert.strictEqual(r.warnings.length, 1, JSON.stringify(raw));
    });
});
