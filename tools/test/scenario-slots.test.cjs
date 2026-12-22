'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const [S] = H.loadTsModules(['Core/ScenarioTypes.ts']);
const lose30 = () => H.scenarios().find(([f]) => f === 'two_waves_lose30.json')[1];

test('parseScenarioConfig: slots mặc định 5, chỉ nhận số nguyên >= 1', () => {
    assert.strictEqual(S.parseScenarioConfig(lose30()).slots, 5);
    assert.strictEqual(S.parseScenarioConfig(Object.assign(lose30(), { slots: 7 })).slots, 7);
    for (const bad of [0, -1, 2.5, 'x', null]) {
        assert.strictEqual(S.parseScenarioConfig(Object.assign(lose30(), { slots: bad })).slots, 5, JSON.stringify(bad));
    }
});

test('scaleSlotValue: làm tròn theo tỉ lệ, kẹp trong [0, totalSlots], cùng số slot thì giữ nguyên', () => {
    assert.strictEqual(S.scaleSlotValue(4, 7, 5), 6);
    assert.strictEqual(S.scaleSlotValue(5, 7, 5), 7);
    assert.strictEqual(S.scaleSlotValue(3, 7, 5), 4);
    assert.strictEqual(S.scaleSlotValue(1, 4, 5), 1);
    assert.strictEqual(S.scaleSlotValue(5, 4, 5), 4);
    assert.strictEqual(S.scaleSlotValue(0, 7, 5), 0);
    assert.strictEqual(S.scaleSlotValue(4, 5, 5), 4);
});

test('scaleScenarioToSlots: cùng số slot trả nguyên object; khác thì quy band và rescueTriggerAt, không đụng bản gốc', () => {
    const cfg = S.parseScenarioConfig(lose30());
    assert.strictEqual(S.scaleScenarioToSlots(cfg, 5), cfg);
    assert.strictEqual(S.scaleScenarioToSlots(cfg, 0), cfg);
    const seven = S.scaleScenarioToSlots(cfg, 7);
    assert.deepStrictEqual(seven.phases.map((p) => p.slotBand), [[0, 1], [4, 6], [1, 1], [7, 7]]);
    assert.strictEqual(seven.rescueTriggerAt, 6);
    assert.strictEqual(seven.slots, 7);
    assert.deepStrictEqual(cfg.phases.map((p) => p.slotBand), [[0, 1], [3, 4], [1, 1], [5, 5]]);
    assert.strictEqual(cfg.rescueTriggerAt, 4);
});

test('tool: kế hoạch pha theo số free slot giữ nguyên loại pha (êm / sóng / thua)', () => {
    const T = H.loadEngine();
    const kinds = () => H.plain(T.scenarioPhasePlan(lose30()).windows.map((w) => w.kind));
    const five = kinds();
    T.setTotalSlots(7);
    try {
        assert.deepStrictEqual(kinds(), five);
        assert.deepStrictEqual(H.plain(T.scenarioPhasePlan(lose30()).windows.map((w) => w.band)), [[0, 1], [4, 6], [1, 1], [7, 7]]);
    } finally {
        T.setTotalSlots(5);
    }
    assert.deepStrictEqual(five, ['calm', 'wave', 'calm', 'lose']);
});

test('tool: mô phỏng với 7 free slot thua đúng lúc đầy 7 slot', () => {
    const T = H.loadEngine();
    const level = T.levelFromJson(H.templates()['level-6x6.json']);
    T.setTotalSlots(7);
    let runs;
    try {
        runs = H.SEEDS.map((s) => T.runScenario(level, lose30(), s, { patient: true }));
    } finally {
        T.setTotalSlots(5);
    }
    assert.ok(runs.every((r) => r.maxOcc <= 7));
    assert.ok(runs.filter((r) => r.outcome === 'LOSE').every((r) => r.maxOcc === 7));
    assert.ok(runs.some((r) => r.maxOcc >= 6), 'không lượt nào vượt 5 slot: TOTAL_SLOTS không có tác dụng');
});
