'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const BASE = H.loadEngine({ ref: H.BASELINE_REF });
const T = H.loadEngine();
const TPL = H.templates()['level-6x6.json'];
const V1 = [
    { shelves: 36, layers: 3, ids: 27, copies: 12, aab: [0.7, 0.55, 0.55], seed: 424242 },
    { shelves: 36, layers: 3, ids: 26, copies: 12, aab: [0.7, 0.55, 0.55], seed: 424242, allowImbalance: true },
];
const V3 = { 3: { ids: 30, seed: 1 }, 2: { ids: 30, seed: 1, aab: [0.67, 0.67, 0.33] } };
// File cũ ghi "boxSize":N, file mới ghi "boxSizes":[N]; ngoài trường này phải giống từng byte.
const renamed = (json, n) => JSON.stringify(json).replace('"boxSize":' + n, '"boxSizes":[' + n + ']');

for (const n of [3, 2]) {
    V1.forEach((p, i) => test('v1 đồng nhất box ' + n + ' (bộ tham số ' + (i + 1) + '): file giống bản cũ', () => {
        const old = BASE.applyBoardToTemplate(TPL, BASE.genV1(Object.assign({ boxSize: n }, p)).board, p.ids, p.layers, n);
        const cur = T.applyBoardToTemplate(TPL, T.genV1(Object.assign({ boxSizes: [n] }, p)).board, p.ids, p.layers, [n]);
        assert.strictEqual(JSON.stringify(cur), renamed(old, n));
    }));
    test('v3 đồng nhất box ' + n + ': file và seed giống bản cũ', () => {
        const old = BASE.genV3(Object.assign({ boxSize: n }, V3[n]), TPL);
        const cur = T.genV3(Object.assign({ boxSizes: [n] }, V3[n]), TPL);
        assert.strictEqual(cur.seedUsed, old.seedUsed);
        assert.strictEqual(JSON.stringify(cur.levelJson), renamed(old.levelJson, n));
    });
}
