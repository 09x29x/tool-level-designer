'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const [S] = H.loadTsModules(['Core/ScenarioTypes.ts']);
const scen = (file) => H.scenarios().find(([f]) => f === file)[1];

test('parseLevelOpeningBoxes: thiếu = [], sai thì bỏ phần tử kèm cảnh báo, giữ thứ tự', () => {
    assert.deepStrictEqual(S.parseLevelOpeningBoxes({}, [3]), { boxes: [], warnings: [] });
    const notArray = S.parseLevelOpeningBoxes({ openingBoxes: { id: 1, size: 3 } }, [3]);
    assert.deepStrictEqual(notArray.boxes, []);
    assert.strictEqual(notArray.warnings.length, 1);
    const r = S.parseLevelOpeningBoxes({ openingBoxes: [{ id: 4, size: 2 }, { id: 0, size: 3 }, { id: 5, size: 3 }, { id: 6, size: 1 }, null, { id: 7.5, size: 3 }] }, [2, 3]);
    assert.deepStrictEqual(r.boxes, [{ id: 4, size: 2 }, { id: 5, size: 3 }]);
    assert.strictEqual(r.warnings.length, 4);
});

test('takeOpeningBox: bỏ item đang có box mở và cặp (id, size) không có trong ứng viên, rút queue', () => {
    const queue = [{ id: 1, size: 3 }, { id: 2, size: 3 }, { id: 3, size: 2 }, { id: 4, size: 3 }];
    const colors = [{ id: 1, size: 3 }, { id: 3, size: 3 }, { id: 4, size: 3 }];
    const r = S.takeOpeningBox(queue, [1], colors);
    assert.deepStrictEqual(r.box, { id: 4, size: 3 });
    assert.deepStrictEqual(r.skipped.map((b) => b.id), [1, 2, 3]);
    assert.deepStrictEqual(queue, []);
    assert.deepStrictEqual(S.takeOpeningBox([], [], colors), { box: null, skipped: [] });
});

test('sim: box định sẵn sinh trước director, đúng thứ tự; box không dùng được bị bỏ', () => {
    const T = H.loadEngine();
    const raw = H.templates()['level-6x6.json'];
    const opening = H.plain(T.suggestOpeningBoxes(raw, 3));
    assert.strictEqual(opening.length, 3);
    const level = T.levelFromJson(Object.assign({}, raw, { openingBoxes: [{ id: 999, size: 3 }].concat(opening) }));
    const r = T.runScenario(level, scen('two_waves_win.json'), 1, { patient: true });
    assert.deepStrictEqual(H.plain(H.spawnIds(r.log).slice(0, 3)), opening.map((b) => b.id));
    assert.ok(r.log.slice(0, 4).every((line) => /opening/.test(line)), r.log.slice(0, 4).join('\n'));
    assert.strictEqual(r.openingSpawned, 3);
    assert.strictEqual(r.openingSkipped, 1);
});

test('suggestOpeningBoxes: item lộ đủ món ở lớp mặt lúc t=0, không trùng nhau, kích cỡ thuộc level', () => {
    const T = H.loadEngine();
    const raw = H.templates()['level-6x6.json'];
    const boxes = H.plain(T.suggestOpeningBoxes(raw, 4));
    assert.strictEqual(new Set(boxes.map((b) => b.id)).size, boxes.length);
    const level = T.levelFromJson(raw);
    boxes.forEach((b) => {
        assert.ok(level.boxSizes.includes(b.size));
        const front = level.items.reduce((n, layers) => n + (layers[0] || []).filter((id) => id === b.id).length, 0);
        assert.ok(front >= b.size, 'id ' + b.id + ' chỉ có ' + front + ' món ở lớp mặt');
    });
});

test('applyBoardOptions: opening > 0 ghi openingBoxes, 0 thì không đụng level', () => {
    const T = H.loadEngine();
    const raw = H.plain(H.templates()['level-6x6.json']);
    assert.strictEqual(T.applyBoardOptions(raw, { opening: 0 }, 1).levelJson.openingBoxes, undefined);
    const on = T.applyBoardOptions(H.plain(raw), { opening: 2 }, 1);
    assert.strictEqual(on.levelJson.openingBoxes.length, 2);
});
