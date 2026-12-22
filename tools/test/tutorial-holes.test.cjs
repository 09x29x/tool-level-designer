'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
// Khung 3 cột × 5 hàng đứng yên, 3 lớp: 135 ô (ca của người dùng).
const FRAME = { numberCellLock: 0, maxUniqueColors: 0, cells: [] };
for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) {
    FRAME.cells.push({ posX: x * 6, posY: y * 6, cellType: 3, moveType: 0, speed: 1.5, locked: 0, itemsLayer: [0, 1, 2].map(() => ({ items: [0, 0, 0] })) });
}
const V1 = (extra) => Object.assign({ shelves: 15, layers: 3, ids: 10, copies: 12, boxSizes: [2], allowImbalance: true, seed: 1 }, extra);
const zeros = (board) => board.reduce((n, row) => n + row.reduce((m, items) => m + items.filter((v) => v === 0).length, 0), 0);
const counts = (board) => { const c = new Map(); board.forEach((row) => row.forEach((items) => items.forEach((v) => { if (v) c.set(v, (c.get(v) || 0) + 1); }))); return c; };

test('tutorialHoles: các ô tắt của mẫu ở lớp ngoài', () => {
    assert.deepStrictEqual(H.plain(T.tutorialHoles({ cell: 4, on: [true, true, false] })), [{ cell: 4, depth: 0, slot: 2 }]);
    assert.deepStrictEqual(H.plain(T.tutorialHoles({ cell: 4, on: [false, true, false] })), [{ cell: 4, depth: 0, slot: 0 }, { cell: 4, depth: 0, slot: 2 }]);
});

test('genV1 chừa lỗ: 135 ô − 1 lỗ = 134 món, box 2 sinh được', () => {
    assert.throws(() => T.genV1(V1()), /không chia hết/);
    const holes = [{ cell: 4, depth: 0, slot: 2 }];
    const r = T.genV1(V1({ holes }));
    assert.strictEqual(r.board[4][0][2], 0);
    assert.strictEqual(zeros(r.board), 1);
    counts(r.board).forEach((n, id) => assert.strictEqual(n % 2, 0, 'item ' + id));
    assert.strictEqual(Array.from(counts(r.board).values()).reduce((a, b) => a + b, 0), 134);
});

test('genV1: lớp có lỗ không làm lớp cặp, mẫu một món vẫn sinh được', () => {
    for (const on of [[false, true, false], [true, false, false]]) {
        const holes = T.tutorialHoles({ cell: 7, on });
        const r = T.genV1(V1({ boxSizes: [1, 3], copies: 9, ids: 11, holes }));   // 135 − 2 = 133 món, box 1+3 nhận mọi số
        holes.forEach((h) => assert.strictEqual(r.board[h.cell][0][h.slot], 0));
        assert.strictEqual(r.board[7][0].filter((v) => v !== 0).length, 1);
        assert.strictEqual(zeros(r.board), 2);
    }
});

test('genV1 không lệch số món: câu lỗi dùng sức chứa sau khi trừ lỗ', () => {
    const p = V1({ allowImbalance: false, ids: 67, copies: 2, holes: [{ cell: 0, depth: 0, slot: 0 }] });   // 67 × 2 = 134
    const r = T.genV1(p);
    assert.strictEqual(zeros(r.board), 1);
    assert.throws(() => T.genV1(Object.assign({}, p, { ids: 66 })), /134/);
});

const TPL = H.templates()['level-6x6.json'];
const V3_2 = { boxSizes: [2], ids: 30, seed: 1, aab: [0.67, 0.67, 0.33] };   // như generator-parity
const hole2 = [{ cell: 7, depth: 0, slot: 0 }, { cell: 7, depth: 0, slot: 2 }];

test('v3HolesFit: box 2 với 1 hoặc 2 lỗ thì được; box 3, shareLayers, lỗ lệch cell thì có lý do', () => {
    assert.strictEqual(T.v3HolesFit(V3_2, TPL, hole2), null);
    assert.strictEqual(T.v3HolesFit(V3_2, TPL, []), null);
    assert.match(T.v3HolesFit({ boxSizes: [3], ids: 30 }, TPL, hole2), /3/);
    assert.strictEqual(T.v3HolesFit(V3_2, TPL, [hole2[0]]), null);                   // 1 lỗ, box 2: genV3 tự chừa thêm 1 ô trống
    // shareLayers chỉ có tác dụng khi khoá dải id (lanePalettes), như genV3.
    assert.ok(T.v3HolesFit(Object.assign({ shareLayers: true, lanePalettes: [{ from: 1, to: 30 }] }, V3_2), TPL, hole2));
    assert.strictEqual(T.v3HolesFit(Object.assign({ shareLayers: true, lanePalettes: null }, V3_2), TPL, hole2), null);
    assert.ok(T.v3HolesFit(V3_2, TPL, [hole2[0], { cell: 8, depth: 0, slot: 0 }]));
});

test('genV3 chừa 2 lỗ ở box 2: đúng ô bằng 0, mọi item là bội của 2, tổng món = 324 − 2', () => {
    const r = T.genV3(Object.assign({ holes: hole2 }, V3_2), TPL);
    const items = r.levelJson.cells[7].itemsLayer[0].items;
    assert.deepStrictEqual([items[0], items[2]], [0, 0]);
    assert.ok(items[1] !== 0);
    const c = new Map(); let total = 0, z = 0;
    r.levelJson.cells.forEach((cell) => cell.itemsLayer.forEach((l) => l.items.forEach((v) => { if (v) { c.set(v, (c.get(v) || 0) + 1); total++; } else z++; })));
    assert.strictEqual(z, 2);
    assert.strictEqual(total, 322);
    c.forEach((n, id) => assert.strictEqual(n % 2, 0, 'item ' + id));
    assert.deepStrictEqual(H.plain(T.validateBoard(r.levelJson)), []);
    assert.throws(() => T.genV3(Object.assign({ holes: hole2 }, V3_2, { boxSizes: [3] }), TPL));
});

const msgOf = (gen, tutorial, emptyPct, boxSizes) => ({
    templateRaw: TPL, idBase: 1, levelMaxBoxes: 4, boardOptions: { tutorial, emptyPct },
    paramsV3: Object.assign({}, V3_2, { boxSizes }),
    // 27 item × tối thiểu 9 món: còn chỗ khi lỗ bớt ô (27 × 12 = 324 sẽ vượt 323 ô).
    paramsV1: { shelves: 36, layers: 3, ids: 27, copies: 9, aab: [0.7, 0.55, 0.55], boxSizes, allowImbalance: true },
});
const tutCfg = (on) => ({ cell: 7, on, hand: on.indexOf(true), id: null, boxSize: 0, preplaced: 0 });

test('generateSweepBoard: Rải theo dải hàng chừa lỗ, board sau áp tutorial hợp lệ', () => {
    const msg = msgOf('spread', tutCfg([true, true, false]), null, [1, 3]);
    const g = T.generateSweepBoard(msg, { gen: 'spread', seed: 1 });
    assert.strictEqual(g.levelJson.cells[7].itemsLayer[0].items[2], 0);
    const r = T.applyBoardOptions(g.levelJson, msg.boardOptions, g.seedUsed);
    assert.deepStrictEqual(H.plain(T.validateBoard(r.levelJson)), []);
});

test('generateSweepBoard: Bám pha box 3 dùng cách cũ và ghi chú; box 2 chừa lỗ', () => {
    const m3 = msgOf('v3', tutCfg([false, true, false]), null, [3]);
    m3.paramsV3 = { boxSizes: [3], ids: 30, seed: 1 };
    const g3 = T.generateSweepBoard(m3, { gen: 'v3', seed: 1 });
    assert.ok(g3.notes.some((n) => /Bám pha không chừa được lỗ tutorial/.test(n)));
    assert.ok(g3.levelJson.cells[7].itemsLayer[0].items.every((v) => v !== 0));
    const g2 = T.generateSweepBoard(msgOf('v3', tutCfg([false, true, false]), null, [2]), { gen: 'v3', seed: 1 });
    assert.deepStrictEqual(H.plain(g2.notes), []);
    assert.deepStrictEqual(H.plain(g2.levelJson.cells[7].itemsLayer[0].items.map((v) => v === 0)), [true, false, true]);
});

test('generateSweepBoard: Rải theo dải hàng không chừa lỗ khi trừ lỗ làm hỏng tính chia hết (box 3, mẫu [0, id, 0])', () => {
    const msg = msgOf('spread', tutCfg([false, true, false]), null, [3]);   // 324 ô chia hết 3, 322 thì không
    const g = T.generateSweepBoard(msg, { gen: 'spread', seed: 1 });
    assert.ok(g.notes.some((n) => /Rải theo dải hàng không chừa được lỗ tutorial/.test(n)));
    assert.ok(g.levelJson.cells[7].itemsLayer[0].items.every((v) => v !== 0));
    const r = T.applyBoardOptions(g.levelJson, msg.boardOptions, g.seedUsed);
    assert.deepStrictEqual(H.plain(T.validateBoard(r.levelJson)), []);
});

test('generateSweepBoard: Rải theo dải hàng không chia được số món cho ô còn lại thì sinh kín và ghi chú', () => {
    // Box 2+3, 30 item × tối thiểu 9: mỗi item tăng theo bước 3, nên 323 hoặc 322 ô không chia được.
    for (const on of [[true, true, false], [false, true, false]]) {
        const msg = msgOf('spread', tutCfg(on), null, [2, 3]);
        msg.paramsV1 = Object.assign({}, msg.paramsV1, { ids: 30, copies: 9 });
        const g = T.generateSweepBoard(msg, { gen: 'spread', seed: 1 });
        assert.ok(g.notes.some((n) => /Rải theo dải hàng không chừa được lỗ tutorial/.test(n)), JSON.stringify(on));
        assert.deepStrictEqual(H.plain(T.validateBoard(T.applyBoardOptions(g.levelJson, msg.boardOptions, g.seedUsed).levelJson)), []);
    }
    // Lấp kín đúng 27 × 12 = 324 ô: còn 322 ô thì không đủ chỗ cho số món tối thiểu.
    const exact = msgOf('spread', tutCfg([false, true, false]), null, [2]);
    exact.paramsV1 = Object.assign({}, exact.paramsV1, { ids: 27, copies: 12 });
    const ge = T.generateSweepBoard(exact, { gen: 'spread', seed: 1 });
    assert.ok(ge.notes.length === 1);
    assert.deepStrictEqual(H.plain(T.validateBoard(T.applyBoardOptions(ge.levelJson, exact.boardOptions, ge.seedUsed).levelJson)), []);
});

test('v1CopiesFit: như allocateCopies, null khi chia được', () => {
    assert.strictEqual(T.v1CopiesFit(10, 134, 12, [2]), null);
    assert.ok(T.v1CopiesFit(30, 323, 9, [2, 3]));
    assert.strictEqual(T.v1CopiesFit(30, 324, 9, [2, 3]), null);
});

test('generateSweepBoard: Rải theo dải hàng không chia được số món cho ô còn lại thì sinh kín và ghi chú', () => {
    // Box 2+3, 30 item × tối thiểu 9: mỗi item tăng theo bước 3, nên 323 hoặc 322 ô không chia được.
    for (const on of [[true, true, false], [false, true, false]]) {
        const msg = msgOf('spread', tutCfg(on), null, [2, 3]);
        msg.paramsV1 = Object.assign({}, msg.paramsV1, { ids: 30, copies: 9 });
        const g = T.generateSweepBoard(msg, { gen: 'spread', seed: 1 });
        assert.ok(g.notes.some((n) => /Rải theo dải hàng không chừa được lỗ tutorial/.test(n)), JSON.stringify(on));
        assert.deepStrictEqual(H.plain(T.validateBoard(T.applyBoardOptions(g.levelJson, msg.boardOptions, g.seedUsed).levelJson)), []);
    }
    // Lấp kín đúng 27 × 12 = 324 ô: còn 322 ô thì không đủ chỗ cho số món tối thiểu.
    const exact = msgOf('spread', tutCfg([false, true, false]), null, [2]);
    exact.paramsV1 = Object.assign({}, exact.paramsV1, { ids: 27, copies: 12 });
    const ge = T.generateSweepBoard(exact, { gen: 'spread', seed: 1 });
    assert.ok(ge.notes.length === 1);
    assert.deepStrictEqual(H.plain(T.validateBoard(T.applyBoardOptions(ge.levelJson, exact.boardOptions, ge.seedUsed).levelJson)), []);
});

test('v1CopiesFit: như allocateCopies, null khi chia được', () => {
    assert.strictEqual(T.v1CopiesFit(10, 134, 12, [2]), null);
    assert.ok(T.v1CopiesFit(30, 323, 9, [2, 3]));
    assert.strictEqual(T.v1CopiesFit(30, 324, 9, [2, 3]), null);
});

test('lỗ cộng % ô trống: board hợp lệ, ô lỗ tính vào lớp ngoài', () => {
    const msg = msgOf('spread', tutCfg([false, true, false]), [20, 20, 20], [1, 3]);
    const g = T.generateSweepBoard(msg, { gen: 'spread', seed: 2 });
    const r = T.applyBoardOptions(g.levelJson, msg.boardOptions, g.seedUsed);
    assert.deepStrictEqual(H.plain(T.validateBoard(r.levelJson)), []);
    assert.ok(r.achieved[0] >= 2);
});

test('genV3 box 2 với 1 lỗ tutorial: tự chừa thêm 1 ô trống cùng khối để số món còn chẵn', () => {
    const r = T.genV3(Object.assign({ holes: [hole2[0]] }, V3_2), TPL);
    const lj = H.plain(r.levelJson);
    const zeros = lj.cells.reduce((a, c) => a + c.itemsLayer[0].items.filter((x) => x === 0).length, 0);
    assert.strictEqual(zeros, 2);
    assert.strictEqual(lj.cells[hole2[0].cell].itemsLayer[0].items[hole2[0].slot], 0);
    assert.deepStrictEqual(H.plain(T.validateBoard(lj)), []);
});
