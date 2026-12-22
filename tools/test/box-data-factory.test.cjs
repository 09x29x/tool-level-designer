'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const [F, R] = H.loadTsModules(['BoxDataFactory.ts', 'Modules/Random.ts']);
const factory = F.default;

function countItems(raw) {
    const m = new Map();
    raw.cells.forEach((c) => c.itemsLayer.forEach((l) => l.items.forEach((id) => { if (id) m.set(id, (m.get(id) || 0) + 1); })));
    return m;
}
// BoxDataFactory làm rỗng itemsLayer của data truyền vào, nên luôn đưa bản sao.
function drain(raw, sizes) {
    factory.initialize(H.plain(raw), sizes);
    const boxes = [];
    for (let box; (box = factory.getRandomBoxData([]));) boxes.push(Object.assign({ left: factory.countOf(box.id) }, box));
    return boxes;
}

test('level trộn: mỗi box 2 hoặc 3 món, không bao giờ để item còn đúng 1 món', () => {
    for (const [name, raw] of Object.entries(H.mixedLevels())) {
        for (let rep = 0; rep < 20; rep++) {
            for (const b of drain(raw, [2, 3])) {
                assert.ok(b.total === 2 || b.total === 3, name);
                assert.notStrictEqual(b.left, 1, name + ' item ' + b.id);
            }
        }
    }
});

test('level có box 1: kích cỡ thuộc [1, 2, 3] và mỗi box trừ đúng số món của nó', () => {
    for (const [name, raw] of Object.entries(H.mixedLevels())) {
        for (let rep = 0; rep < 20; rep++) {
            const left = countItems(raw);
            for (const b of drain(raw, [1, 2, 3])) {
                assert.ok([1, 2, 3].includes(b.total), name);
                left.set(b.id, left.get(b.id) - b.total);
                assert.strictEqual(b.left, left.get(b.id), name + ' item ' + b.id);
            }
        }
    }
});

test('level đồng nhất: mỗi box đúng N món, mỗi box chỉ gọi random một lần', () => {
    const orig = R.Random.getRandomInt;
    let calls = 0;
    R.Random.getRandomInt = (min, max) => { calls++; return orig.call(R.Random, min, max); };
    try {
        for (const [name, raw] of Object.entries(H.uniformLevels())) {
            const n = raw.boxSize || 3;
            calls = 0;
            const boxes = drain(raw, [n]);
            assert.ok(boxes.length > 0 && boxes.every((b) => b.total === n), name);
            assert.strictEqual(calls, boxes.length, name);
        }
    } finally {
        R.Random.getRandomInt = orig;
    }
});

test('countOf, getItemCounts và createBoxData(id, size)', () => {
    const raw = H.mixedLevels().OCD1;
    factory.initialize(H.plain(raw), [2, 3]);
    assert.deepStrictEqual(factory.getItemCounts(), countItems(raw));
    const [id, total] = countItems(raw).entries().next().value;
    assert.strictEqual(factory.countOf(id), total);
    assert.deepStrictEqual(factory.createBoxData(id, 2), { id, total: 2 });
    assert.strictEqual(factory.countOf(id), total - 2);
});
