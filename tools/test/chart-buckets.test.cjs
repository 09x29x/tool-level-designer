'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
const LEVELS = Object.entries(H.uniformLevels()).concat(Object.entries(H.mixedLevels()).map(([n, r]) => ['trộn ' + n, r]));

test('50 đoạn: đỉnh của 5 đoạn liền nhau đúng bằng đỉnh của đoạn 10% tương ứng', () => {
    for (const [name, raw] of LEVELS) {
        const level = T.levelFromJson(raw);
        for (const [file, sc] of H.scenarios()) {
            const r = H.plain(T.runScenario(level, sc, 1, {}));
            assert.strictEqual(r.avgFine.length, 50);
            assert.strictEqual(r.maxFine.length, 50);
            for (let b = 0; b < 10; b++) {
                const five = r.maxFine.slice(5 * b, 5 * b + 5).filter((v) => v !== null);
                assert.strictEqual(five.length ? Math.max(...five) : null, r.maxBuckets[b], name + ' / ' + file + ' / đoạn ' + b);
                assert.strictEqual(five.length === 0, r.avgBuckets[b] === null, name + ' / ' + file + ' / đoạn ' + b);
            }
        }
    }
});

test('sizeHist của battery đếm đủ box 1/2/3 sinh ra ở seed gốc và các seed', () => {
    const level = T.levelFromJson(Object.assign(H.plain(H.mixedLevels()['tpl-6x6']), { boxSizes: [1, 2, 3] }));
    const entry = H.scenarioEntries().find((e) => e.name === 'two_waves_win.json');
    const opts = { patient: true, easyBoxes: 3 };
    const m = H.plain(T.runBattery(level, [entry], Object.assign({ seeds: H.SEEDS, modes: ['viewport'] }, opts))).scenarios[0].modes.viewport;
    const runs = [undefined].concat(H.SEEDS).map((seed) => H.plain(T.runScenario(level, entry.raw, seed, opts)));
    for (const size of [1, 2, 3]) {
        const want = new Array(50).fill(0);
        runs.forEach((r) => r.spawnSizes.filter((s) => s.size === size).forEach((s) => { want[T.fineBucketOf(s.p)]++; }));
        assert.deepStrictEqual(m.sizeHist[size], want, 'box ' + size);
    }
    assert.strictEqual(m.sizeFallbacks, runs.reduce((a, r) => a + r.sizeFallbacks, 0));
});

test('biểu đồ battery: fineAvg/finePeak là trung bình qua các seed, bỏ đoạn sau khi lượt đã thua', () => {
    const level = T.levelFromJson(H.uniformLevels()['tpl-6x6']);
    const opts = { patient: true, easyBoxes: 3 };
    for (const name of ['two_waves_win.json', 'two_waves_lose.json']) {
        const entry = H.scenarioEntries().find((e) => e.name === name);
        const m = H.plain(T.runBattery(level, [entry], Object.assign({ seeds: H.SEEDS, modes: ['viewport'] }, opts))).scenarios[0].modes.viewport;
        const runs = H.SEEDS.map((seed) => H.plain(T.runScenario(level, entry.raw, seed, opts)));
        for (let i = 0; i < 50; i++) {
            const seen = runs.filter((r) => r.avgFine[i] !== null);
            const mean = (key) => (seen.length ? seen.reduce((a, r) => a + r[key][i], 0) / seen.length : null);
            assert.strictEqual(m.fineAvg[i], mean('avgFine'), name + ' / đoạn ' + i);
            assert.strictEqual(m.finePeak[i], mean('maxFine'), name + ' / đoạn ' + i);
        }
    }
});

test('level đồng nhất box 3: sizeHist không có box 1 và box 2', () => {
    const level = T.levelFromJson(H.uniformLevels()['tpl-6x6']);
    const battery = H.plain(T.runBattery(level, H.scenarioEntries(), H.BATTERY_OPTIONS));
    for (const e of battery.scenarios) for (const m of Object.values(e.modes)) {
        assert.ok(m.sizeHist[1].every((n) => n === 0) && m.sizeHist[2].every((n) => n === 0), e.name);
        assert.ok(m.sizeHist[3].some((n) => n > 0), e.name);
    }
});
