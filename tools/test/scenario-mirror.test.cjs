'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const H = require('./helpers.cjs');

test('kịch bản của tool trùng assets/Datas/Scenarios', () => {
    const dir = path.join(H.PROJECT, 'assets/Datas/Scenarios');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    assert.deepStrictEqual(H.scenarios().map(([f]) => f), files);
    for (const [f, raw] of H.scenarios()) {
        assert.deepStrictEqual(raw, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), f);
    }
});

test('assets/Datas/Scenarios giống từng byte bản chuẩn tools/src/scenarios (chạy build hoặc sync-scenarios để chép)', () => {
    const { syncScenarios } = require('../scripts/sync-scenarios.cjs');
    assert.deepStrictEqual(syncScenarios(true).changed, []);
});
