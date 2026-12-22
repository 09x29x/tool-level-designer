'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const BASE = H.loadEngine({ ref: H.BASELINE_REF });
// Engine gốc tăng tốc shelf tới hệ số 4; tool nay mặc định 5 theo game, nên chạy engine mới với 4 để so.
// Engine gốc: người chơi Cẩn thận chỉ xét shelf đang thấy khi đào (chưa chờ shelf dễ đào trôi vào).
const asBaseline = (T) => { T.setShelfSpeed(50, 4); T.setCarefulWaitDig(false); return T; };
const battery = (T, raw) => H.batteryDigest(T.runBattery(T.levelFromJson(raw), H.scenarioEntries(true), H.BATTERY_OPTIONS));
const expected = new Map(Object.entries(H.uniformLevels()).map(([name, raw]) => [name, battery(BASE, raw)]));

test('level đồng nhất: sim + module .ts đang sửa (nạp đè) khớp engine gốc', () => {
    const T = asBaseline(H.loadEngine({ overrides: H.transpileModules('worktree') }));
    for (const [name, raw] of Object.entries(H.uniformLevels())) {
        assert.deepStrictEqual(battery(T, raw), expected.get(name), name);
    }
});

test('level đồng nhất: sim với module nhúng khớp engine gốc', () => {
    const T = asBaseline(H.loadEngine());
    for (const [name, raw] of Object.entries(H.uniformLevels())) {
        assert.deepStrictEqual(battery(T, raw), expected.get(name), name);
    }
});
