'use strict';
// Trường simulation và tốc độ shelf của level: tool ghi, game so với scene bằng checkLevelSimulation.
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
const types = T.Registry.require('ScenarioTypes');

const GAME = { freeSlots: 5, shelfSpeed: 50, maxSpeedMultiplier: 5, tutorial: false, director: true };
const check = (level, game) => H.plain(types.checkLevelSimulation(level, Object.assign({}, GAME, game)));

test('simulationRecord chỉ ghi free slot và tutorial (biên quay vòng do scene quyết định)', () => {
    assert.deepStrictEqual(H.plain(T.simulationRecord({ cells: [] }, 7)), { freeSlots: 7, tutorial: false });
    assert.strictEqual(T.simulationRecord({ tutorial: {} }, 5).tutorial, true);
    assert.strictEqual(T.simulationRecord({}, 5, true).tutorial, true);
});

test('parseLevelShelfSpeed: thiếu thì null, sai thì null kèm cảnh báo', () => {
    assert.deepStrictEqual(H.plain(types.parseLevelShelfSpeed({})), { speed: null, maxMultiplier: null, warnings: [] });
    assert.deepStrictEqual(H.plain(types.parseLevelShelfSpeed({ shelfSpeed: 60, maxSpeedMultiplier: 1 })), { speed: 60, maxMultiplier: 1, warnings: [] });
    const bad = H.plain(types.parseLevelShelfSpeed({ shelfSpeed: 0, maxSpeedMultiplier: 0.5 }));
    assert.strictEqual(bad.speed, null);
    assert.strictEqual(bad.maxMultiplier, null);
    assert.strictEqual(bad.warnings.length, 2);
});

test('checkLevelSimulation: khớp thì rỗng; level cũ không có các trường thì không so', () => {
    const level = { shelfSpeed: 50, maxSpeedMultiplier: 5, simulation: H.plain(T.simulationRecord({}, 5)) };
    assert.deepStrictEqual(check(level, {}), []);
    assert.deepStrictEqual(check({}, { freeSlots: 7, shelfSpeed: 80, maxSpeedMultiplier: 2, tutorial: true }), []);
});

test('checkLevelSimulation: mỗi chỗ khác nhau là một lỗi kèm cách sửa', () => {
    const level = { shelfSpeed: 50, maxSpeedMultiplier: 5, simulation: H.plain(T.simulationRecord({}, 5)) };
    const msgs = check(level, { freeSlots: 7, shelfSpeed: 60, maxSpeedMultiplier: 4, tutorial: true });
    assert.strictEqual(msgs.length, 4);
    ['Tốc độ shelf', 'Hệ số tăng tốc', 'Số free slot', 'Tutorial'].forEach((label, i) => {
        assert.match(msgs[i], new RegExp('^' + label));
        assert.match(msgs[i], /Sửa: /);
    });
    assert.match(msgs[0], /useDataShelfSpeed/);
    assert.match(msgs[2], /tool mô phỏng với 5, game đang là 7/);
});

test('checkLevelSimulation: không có shelf trôi thì bỏ so tốc độ; báo kịch bản khi director tắt; sai kiểu thì báo', () => {
    assert.deepStrictEqual(check({ shelfSpeed: 80, maxSpeedMultiplier: 2 }, { shelfSpeed: null }), []);
    const off = check({ scenario: { enabled: true } }, { director: false });
    assert.strictEqual(off.length, 1);
    assert.match(off[0], /enableScenarioDirector/);
    assert.match(check({ simulation: { freeSlots: '5' } }, {})[0], /sai kiểu/);
    assert.match(check({ simulation: 3 }, {})[0], /không phải object/);
});

test('sim chạy theo tốc độ ghi trong level: đổi tốc độ thì kết quả đổi', () => {
    const raw = H.plain(H.uniformLevels()['tpl-6x6']);
    const run = (extra) => {
        const level = T.levelFromJson(Object.assign({}, raw, extra));
        return T.runBattery(level, H.scenarioEntries().slice(0, 1), Object.assign({}, H.BATTERY_OPTIONS, { seeds: [1] }));
    };
    const fast = H.batteryDigest(run({ shelfSpeed: 50, maxSpeedMultiplier: 5 }));
    const slow = H.batteryDigest(run({ shelfSpeed: 10, maxSpeedMultiplier: 1 }));
    assert.notDeepStrictEqual(fast, slow);
});
