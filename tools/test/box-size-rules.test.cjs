'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const [T] = H.loadTsModules(['Core/ScenarioTypes.ts']);

test('parseLevelBoxSizes: boxSizes -> boxSize -> [3]', () => {
    assert.deepStrictEqual(T.parseLevelBoxSizes({}), { sizes: [3], warnings: [] });
    assert.deepStrictEqual(T.parseLevelBoxSizes(null), { sizes: [3], warnings: [] });
    assert.deepStrictEqual(T.parseLevelBoxSizes({ boxSize: 2 }), { sizes: [2], warnings: [] });
    assert.deepStrictEqual(T.parseLevelBoxSizes({ boxSizes: [3, 2, 3] }), { sizes: [2, 3], warnings: [] });
    assert.deepStrictEqual(T.parseLevelBoxSizes({ boxSizes: [2], boxSize: 3 }).sizes, [2]);
    const partly = T.parseLevelBoxSizes({ boxSizes: [2, 4] });
    assert.deepStrictEqual(partly.sizes, [2]);
    assert.strictEqual(partly.warnings.length, 1);
    const empty = T.parseLevelBoxSizes({ boxSizes: [5], boxSize: 2 });
    assert.deepStrictEqual(empty.sizes, [2]);
    assert.strictEqual(empty.warnings.length, 2);
    const bad = T.parseLevelBoxSizes({ boxSize: 4 });
    assert.deepStrictEqual(bad.sizes, [3]);
    assert.strictEqual(bad.warnings.length, 1);
});

test('parseLevelBoxSizes: boxSizes không phải mảng thì cảnh báo rồi xét tiếp boxSize', () => {
    for (const bad of ['2', 2, null, {}]) {
        const r = T.parseLevelBoxSizes({ boxSizes: bad });
        assert.deepStrictEqual(r.sizes, [3], JSON.stringify(bad));
        assert.strictEqual(r.warnings.length, 1, JSON.stringify(bad));
    }
    const kept = T.parseLevelBoxSizes({ boxSizes: '2', boxSize: 2 });
    assert.deepStrictEqual(kept.sizes, [2]);
    assert.strictEqual(kept.warnings.length, 1);
});

test('isValidItemCount: chia hết cho ít nhất một kích cỡ', () => {
    assert.strictEqual(T.isValidItemCount(9, [3]), true);
    assert.strictEqual(T.isValidItemCount(8, [3]), false);
    assert.strictEqual(T.isValidItemCount(8, [2, 3]), true);
    assert.strictEqual(T.isValidItemCount(9, [2, 3]), true);
    assert.strictEqual(T.isValidItemCount(5, [2, 3]), false);
    assert.strictEqual(T.isValidItemCount(7, [2, 3]), false);
});

test('canSplit: tách được thành tổng các kích cỡ, 0 luôn tách được', () => {
    assert.strictEqual(T.canSplit(0, [3]), true);
    assert.strictEqual(T.canSplit(6, [3]), true);
    assert.strictEqual(T.canSplit(4, [3]), false);
    assert.strictEqual(T.canSplit(3, [2]), false);
    assert.strictEqual(T.canSplit(1, [2, 3]), false);
    for (const n of [0, 2, 3, 4, 5, 7, 11]) assert.strictEqual(T.canSplit(n, [2, 3]), true, String(n));
});

test('chooseTutorialBoxSize: giữ kích cỡ khai hợp lệ, sai thì tự chọn, không có thì 0', () => {
    assert.deepStrictEqual(T.chooseTutorialBoxSize(0, 1, 3, [2, 3]), { size: 3, warning: null });
    assert.deepStrictEqual(T.chooseTutorialBoxSize(0, 1, 6, [2, 3]), { size: 2, warning: null });
    assert.deepStrictEqual(T.chooseTutorialBoxSize(2, 1, 6, [2, 3]), { size: 2, warning: null });
    assert.deepStrictEqual(T.chooseTutorialBoxSize(0, 2, 9, [3]), { size: 3, warning: null });
    const notBigger = T.chooseTutorialBoxSize(2, 2, 6, [2, 3]);       // 2 không lớn hơn 2 món đặt sẵn
    assert.strictEqual(notBigger.size, 3);
    assert.ok(notBigger.warning);
    const leavesOne = T.chooseTutorialBoxSize(3, 1, 4, [2, 3]);       // 3 để lại 1 món
    assert.strictEqual(leavesOne.size, 2);
    assert.ok(leavesOne.warning);
    const notInLevel = T.chooseTutorialBoxSize(2, 1, 9, [3]);         // 2 không thuộc level
    assert.strictEqual(notInLevel.size, 3);
    assert.ok(notInLevel.warning);
    const none = T.chooseTutorialBoxSize(0, 2, 2, [2, 3]);            // không kích cỡ nào thoả
    assert.strictEqual(none.size, 0);
    assert.ok(none.warning);
});

test('kích cỡ 1: đọc được, mọi số món hợp lệ, phần còn lại luôn tách được', () => {
    assert.deepStrictEqual(T.parseLevelBoxSizes({ boxSizes: [3, 1, 1] }), { sizes: [1, 3], warnings: [] });
    assert.deepStrictEqual(T.parseLevelBoxSizes({ boxSize: 1 }), { sizes: [1], warnings: [] });
    for (const n of [1, 5, 7]) assert.strictEqual(T.isValidItemCount(n, [1, 3]), true, String(n));
    for (const n of [0, 1, 4, 5]) assert.strictEqual(T.canSplit(n, [1, 2, 3]), true, String(n));
    assert.deepStrictEqual(T.chooseTutorialBoxSize(0, 1, 3, [1, 2, 3]), { size: 2, warning: null });
    assert.deepStrictEqual(T.chooseTutorialBoxSize(1, 0, 3, [1, 2, 3]), { size: 1, warning: null });
    const notBigger = T.chooseTutorialBoxSize(1, 1, 3, [1, 2, 3]);    // box 1 không còn chỗ cho món đặt sẵn
    assert.strictEqual(notBigger.size, 2);
    assert.ok(notBigger.warning);
});

test('parseLevelMaxBoxes: số nguyên >= 1 thì giữ, thiếu thì null, sai thì null kèm cảnh báo', () => {
    assert.deepStrictEqual(T.parseLevelMaxBoxes({}), { maxBoxes: null, warnings: [] });
    assert.deepStrictEqual(T.parseLevelMaxBoxes(null), { maxBoxes: null, warnings: [] });
    assert.deepStrictEqual(T.parseLevelMaxBoxes({ maxBoxes: 4 }), { maxBoxes: 4, warnings: [] });
    assert.deepStrictEqual(T.parseLevelMaxBoxes({ maxBoxes: 1 }), { maxBoxes: 1, warnings: [] });
    for (const bad of [0, -1, 2.5, '4']) {
        const r = T.parseLevelMaxBoxes({ maxBoxes: bad });
        assert.strictEqual(r.maxBoxes, null, String(bad));
        assert.strictEqual(r.warnings.length, 1, String(bad));
    }
});

test('parseScenarioConfig: phase.boxSizes chỉ giữ 1, 2 và 3, rỗng thì không có trường', () => {
    const cfg = T.parseScenarioConfig({
        enabled: true, name: 't', seed: 1, rescueTriggerAt: 4, rescueBudget: 2, allowLose: false,
        phases: [
            { until: 0.3, slotBand: [0, 1], rescue: 'off', boxSizes: [3, 2, 4, 1] },
            { until: 0.6, slotBand: [0, 2], rescue: 'off', boxSizes: [5] },
            { until: 1, slotBand: [0, 2], rescue: 'auto' },
        ],
    });
    assert.deepStrictEqual(cfg.phases.map((p) => p.boxSizes), [[1, 2, 3], undefined, undefined]);
    assert.ok(!('boxSizes' in cfg.phases[1]) && !('boxSizes' in cfg.phases[2]));
});

test('parseLevelWarmupBoxes: chỉ nhận khi level trộn box 2, sai thì 0 kèm cảnh báo', () => {
    assert.deepStrictEqual(T.parseLevelWarmupBoxes({}, [2, 3]), { warmupBoxes: 0, warnings: [] });
    assert.deepStrictEqual(T.parseLevelWarmupBoxes({ warmupBoxes: 0 }, [3]), { warmupBoxes: 0, warnings: [] });
    assert.deepStrictEqual(T.parseLevelWarmupBoxes({ warmupBoxes: 4 }, [2, 3]), { warmupBoxes: 4, warnings: [] });
    assert.deepStrictEqual(T.parseLevelWarmupBoxes({ warmupBoxes: 2 }, [1, 2]), { warmupBoxes: 2, warnings: [] });
    for (const [raw, sizes] of [[{ warmupBoxes: -1 }, [2, 3]], [{ warmupBoxes: 1.5 }, [2, 3]], [{ warmupBoxes: '3' }, [2, 3]], [{ warmupBoxes: 3 }, [3]], [{ warmupBoxes: 3 }, [2]], [{ warmupBoxes: 3 }, [1, 3]]]) {
        const r = T.parseLevelWarmupBoxes(raw, sizes);
        assert.strictEqual(r.warmupBoxes, 0, JSON.stringify([raw, sizes]));
        assert.strictEqual(r.warnings.length, 1, JSON.stringify([raw, sizes]));
    }
});
