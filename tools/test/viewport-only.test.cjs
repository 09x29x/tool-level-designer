'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const BASE = H.loadEngine({ ref: H.BASELINE_REF });
const T = H.loadEngine();
T.setShelfSpeed(50, 4); // engine gốc tăng tốc shelf tới hệ số 4; tool nay mặc định 5 theo game
T.setCarefulWaitDig(false); // engine gốc: Cẩn thận chỉ đào ở shelf đang thấy
const core = (r) => H.plain({ outcome: r.outcome, picks: r.picks, avgBuckets: r.avgBuckets, maxBuckets: r.maxBuckets, ids: H.spawnIds(r.log) });

test('runScenario luôn nhìn qua màn hình: bỏ trống hoặc viewport: false đều ra đúng bản viewport của engine gốc', () => {
    for (const name of ['tpl-6x6', 'DropFood']) {
        const raw = H.uniformLevels()[name];
        for (const [file, sc] of H.parityScenarios()) {
            const want = core(BASE.runScenario(BASE.levelFromJson(raw), sc, 1, { viewport: true }));
            for (const opts of [{}, { viewport: false }]) {
                assert.deepStrictEqual(core(T.runScenario(T.levelFromJson(raw), sc, 1, opts)), want,
                    name + ' / ' + file + ' / ' + JSON.stringify(opts));
            }
        }
    }
});

test('smokeTest chạy được và ra kết cục hợp lệ', () => {
    assert.ok(['WIN', 'LOSE', 'STALL'].includes(T.smokeTest()));
});
