'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
const steering = T.Registry.require('ScenarioSteering');
const parseCfg = T.Registry.require('ScenarioTypes').parseScenarioConfig;
const SEEDS10 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const sizeSum = (r) => r.spawnSizes.reduce((a, s) => a + s.size, 0);
// Mỗi level trộn của helpers chạy hai lần: [2, 3] và [1, 2, 3].
const VARIANTS = Object.entries(H.mixedLevels()).flatMap(([name, raw]) => [
    [name + ' [2,3]', raw],
    [name + ' [1,2,3]', Object.assign(H.plain(raw), { boxSizes: [1, 2, 3] })],
]);

test('level trộn: không kẹt, kích cỡ thuộc level, thắng thì tổng kích cỡ box bằng tổng món', () => {
    for (const [name, raw] of VARIANTS) {
        const level = T.levelFromJson(raw);
        for (const [file, sc] of H.scenarios()) for (const seed of SEEDS10) {
            const r = H.plain(T.runScenario(level, sc, seed, {}));
            const where = name + ' / ' + file + ' / seed ' + seed;
            assert.notStrictEqual(r.outcome, 'STALL', where);
            assert.ok(r.spawnSizes.every((s) => raw.boxSizes.includes(s.size)), where);
            if (r.outcome === 'WIN') assert.strictEqual(sizeSum(r), r.picks, where);
        }
    }
});

test('phase.boxSizes: box ngoài giới hạn chỉ có khi dự phòng, và được đếm đủ', () => {
    const sc = H.plain(H.scenarios().find(([f]) => f === 'two_waves_win.json')[1]);
    sc.phases.forEach((p, i) => { p.boxSizes = i % 2 === 0 ? [2] : [3]; });
    const cfg = parseCfg(sc);
    for (const [name, raw] of VARIANTS) for (const seed of H.SEEDS) {
        const r = H.plain(T.runScenario(T.levelFromJson(raw), sc, seed, {}));
        const where = name + ' / seed ' + seed;
        assert.notStrictEqual(r.outcome, 'STALL', where);
        r.spawnSizes.forEach((s) => {
            const allowed = steering.resolvePhase(cfg, s.p).boxSizes;
            assert.ok(s.fallback || allowed.includes(s.size), where + ' p=' + s.p.toFixed(3) + ' box ' + s.size);
        });
        assert.strictEqual(r.sizeFallbacks, r.spawnSizes.filter((s) => s.fallback).length, where);
    }
});

test('maxBoxes: số box mở cùng lúc chạm đúng K và không vượt K; file không ghi thì K = 4', () => {
    const raw = H.mixedLevels()['tpl-6x6'];
    const sc = H.scenarios().find(([f]) => f === 'two_waves_win.json')[1];
    for (const K of [undefined, 1, 2, 5]) {
        const lv = K === undefined ? raw : Object.assign(H.plain(raw), { maxBoxes: K });
        for (const seed of H.SEEDS) {
            const open = H.plain(T.runScenario(T.levelFromJson(lv), sc, seed, {})).spawnSizes.map((s) => s.open);
            assert.strictEqual(Math.max(...open), K === undefined ? 4 : K, 'K=' + K + ' seed ' + seed);
        }
    }
});

test('levelFromJson và analyzeLevel đọc maxBoxes: thiếu thì null, sai thì null kèm cảnh báo', () => {
    const raw = H.mixedLevels().OCD1;
    for (const [value, want, warns] of [[undefined, null, 0], [3, 3, 0], [0, null, 1], ['4', null, 1]]) {
        const lv = value === undefined ? raw : Object.assign(H.plain(raw), { maxBoxes: value });
        const an = H.plain(T.analyzeLevel(lv));
        assert.strictEqual(an.maxBoxes, want, String(value));
        assert.strictEqual(an.maxBoxWarnings.length, warns, String(value));
        assert.strictEqual(T.levelFromJson(lv).maxBoxes, want, String(value));
    }
});

test('warmupBoxes: N box đầu là box 2 trừ khi dự phòng, warmupHit đếm đúng', () => {
    for (const [name, raw] of VARIANTS) {
        const lj = Object.assign(H.plain(raw), { warmupBoxes: 4 });
        const level = T.levelFromJson(lj);
        for (const [file, sc] of H.scenarios()) for (const seed of SEEDS10) {
            const r = H.plain(T.runScenario(level, sc, seed, {}));
            const where = name + ' / ' + file + ' / seed ' + seed;
            const first = r.spawnSizes.slice(0, 4);
            assert.notStrictEqual(r.outcome, 'STALL', where);
            first.forEach((s, i) => assert.ok(s.size === 2 || s.fallback || s.tutorial, where + ' box ' + i + ' = ' + s.size));
            assert.strictEqual(r.warmupTotal, first.length, where);
            assert.strictEqual(r.warmupHit, first.filter((s) => s.size === 2).length, where);
        }
    }
});
