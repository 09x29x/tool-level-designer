'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
const cell = (posX, layers, extra) => Object.assign({ posX, posY: 0, cellType: 0, moveType: 0, speed: 0, locked: 0, itemsLayer: layers.map((items) => ({ items })) }, extra);
const level = (sizes, cells) => ({ boxSizes: sizes, numberCellLock: 0, maxUniqueColors: 0, cells });
// Mỗi item 1, 2, 3 có 6 món.
const board = (sizes) => level(sizes, [cell(0, [[1, 1, 2], [2, 2, 1]]), cell(1, [[1, 3, 3], [3, 2, 2]]), cell(2, [[3, 1, 1], [2, 3, 3]])]);
const P = (c, d, s) => ({ cell: c, depth: d, slot: s });
const countOf = (raw, id) => raw.cells.reduce((n, c) => n + c.itemsLayer.reduce((m, l) => m + l.items.filter((v) => v === id).length, 0), 0);

test('validateBoard: board hợp lệ thì rỗng; lớp toàn 0, số món sai, tay chỉ vào ô trống đều bị báo', () => {
    assert.deepStrictEqual(H.plain(T.validateBoard(board([3]))), []);
    const bad = board([3]);
    bad.cells[0].itemsLayer[1].items = [0, 0, 0];               // lớp 2 toàn 0; item 2 còn 4, item 1 còn 5
    const msgs = T.validateBoard(bad);
    assert.strictEqual(msgs.length, 3);
    assert.ok(msgs.some((m) => /item 1\b/.test(m)) && msgs.some((m) => /item 2\b/.test(m)));
    const tut = Object.assign(board([3]), { tutorial: { tutShelfIndex: 0, indexTutGoods: 0 } });
    assert.deepStrictEqual(H.plain(T.validateBoard(tut)), []);
    const broken = T.setEmpty(tut, P(2, 0, 0), []).raw;        // shelf game 0 = cell 2 (posX lớn nhất), ô 0
    assert.strictEqual(T.validateBoard(broken).length, 1);      // món tay chỉ thành ô trống
});

test('setEmpty bỏ trọn bộ: ít món nhất để còn hợp lệ, ưu tiên cùng lớp và gần nhất', () => {
    const raw = board([3]);
    const r = T.setEmpty(raw, P(0, 0, 0), []);
    assert.deepStrictEqual(H.plain(r.removed), [P(0, 0, 0), P(0, 0, 1), P(1, 0, 0)]);
    assert.strictEqual(countOf(r.raw, 1), 3);
    assert.deepStrictEqual(H.plain(T.validateBoard(r.raw)), []);
    assert.deepStrictEqual(raw, board([3]));                    // đầu vào không đổi
    assert.deepStrictEqual(H.plain(T.setEmpty(board([2, 3]), P(0, 0, 0), []).removed), [P(0, 0, 0), P(0, 0, 1)]);
    assert.deepStrictEqual(H.plain(T.setEmpty(raw, P(0, 0, 0), ['0:0:1']).removed), [P(0, 0, 0), P(1, 0, 0), P(2, 0, 1)]);
});

test('setEmpty báo lỗi khi làm lớp toàn 0 hoặc không đủ món bỏ kèm', () => {
    assert.ok(T.setEmpty(level([1], [cell(0, [[4, 0, 0]]), cell(1, [[4, 5, 5]])]), P(0, 0, 0), []).error);
    const few = level([3], [cell(0, [[7, 7, 8]]), cell(1, [[7, 8, 8]])]);
    assert.ok(/trọn bộ/.test(T.setEmpty(few, P(0, 0, 0), ['1:0:0']).error));
});

test('swapSlots giữ số món, chặn lớp toàn 0; setItemId để validateBoard báo lỗi', () => {
    const s = T.swapSlots(board([3]), P(0, 0, 2), P(1, 0, 1)).raw;
    assert.deepStrictEqual([countOf(s, 2), countOf(s, 3)], [6, 6]);
    assert.strictEqual(s.cells[0].itemsLayer[0].items[2], 3);
    assert.ok(T.swapSlots(level([1], [cell(0, [[4, 0, 0]]), cell(1, [[0, 5, 5]])]), P(0, 0, 0), P(1, 0, 0)).error);
    const msgs = T.validateBoard(T.setItemId(board([3]), P(0, 0, 0), 9).raw);
    assert.strictEqual(msgs.length, 2);
    assert.ok(msgs.some((m) => /item 9\b/.test(m)));
});

const SR = T.Registry.require('SeededRandom').SeededRandom;
const TPL = H.templates()['level-6x6.json'];
const V3 = () => T.genV3({ boxSizes: [3], ids: 30, seed: 1 }, TPL).levelJson;
const V1 = () => { const p = { shelves: 36, layers: 3, ids: 27, copies: 12, boxSizes: [3], seed: 1 }; return T.applyBoardToTemplate(TPL, T.genV1(p).board, p.ids, p.layers, [3]); };
const tut = (o) => Object.assign({ cell: 7, on: [false, true, false], hand: 1, id: null, boxSize: 0, preplaced: 0 }, o);

[['v3', V3], ['v1', V1]].forEach(([name, make]) => {
    test('applyTutorial ' + name + ': lớp ngoài đúng mẫu, file có tutorial, board hợp lệ', () => {
        for (const cfg of [tut(), tut({ on: [true, true, false], hand: 0, preplaced: 1, boxSize: 3 }), tut({ on: [true, true, true], hand: 2 })]) {
            const src = make();
            const r = T.applyTutorial(src, cfg, new SR(5));
            assert.ok(!r.error, r.error);
            const front = H.plain(r.raw.cells[7].itemsLayer[0].items);
            assert.deepStrictEqual(front.map((v) => v !== 0), cfg.on);
            front.forEach((v) => assert.ok(v === 0 || v === r.tutorialId));
            assert.strictEqual(r.raw.tutorial.tutShelfIndex, T.gameShelfOrder(r.raw).indexOf(7));
            assert.strictEqual(r.raw.tutorial.indexTutGoods, cfg.hand);
            assert.strictEqual(r.raw.tutorial.tutorialBoxes[0].goods.length, cfg.preplaced);
            assert.deepStrictEqual(H.plain(T.validateBoard(r.raw)), []);
            assert.deepStrictEqual(src, make());
            assert.deepStrictEqual(H.plain(T.applyTutorial(make(), cfg, new SR(5))), H.plain(r));     // cùng seed cùng kết quả
        }
    });
});

test('applyTutorial báo lỗi và không đổi board', () => {
    const locked = V3(); locked.cells[7].locked = 1;
    assert.ok(/khoá/.test(T.applyTutorial(locked, tut(), new SR(1)).error));
    assert.ok(T.applyTutorial(V3(), tut({ on: [false, false, false] }), new SR(1)).error);
    assert.ok(T.applyTutorial(V3(), tut({ hand: 0 }), new SR(1)).error);
    assert.ok(T.applyTutorial(V3(), tut({ boxSize: 1, preplaced: 1 }), new SR(1)).error);
    assert.ok(T.applyTutorial(V3(), tut({ id: 999 }), new SR(1)).error);
    const tiny = level([3], [cell(0, [[1, 2, 3]]), cell(1, [[1, 2, 3]]), cell(2, [[1, 2, 3]])]);   // mỗi item 3 món
    assert.ok(T.applyTutorial(tiny, { cell: 0, on: [true, true, true], hand: 0, id: null, boxSize: 0, preplaced: 1 }, new SR(1)).error);
});

test('applyTutorial với id nhập tay dùng đúng id đó', () => {
    const src = V3();
    const id = src.cells[0].itemsLayer[0].items[0];
    assert.strictEqual(T.applyTutorial(src, tut({ id }), new SR(1)).tutorialId, id);
});

const layerSlots = (raw, d) => 3 * raw.cells.filter((c) => c.itemsLayer.length > d).length;
const emptyIn = (raw, d) => raw.cells.reduce((n, c) => n + (c.itemsLayer[d] ? c.itemsLayer[d].items.filter((v) => v === 0).length : 0), 0);

[['v3', V3], ['v1', V1]].forEach(([name, make]) => {
    test('applyEmptyPercent ' + name + ': đạt % trong sai số làm tròn, board hợp lệ, ô bảo vệ không đổi', () => {
        const t0 = T.applyTutorial(make(), tut(), new SR(3));
        const r = T.applyEmptyPercent(t0.raw, [0, 10, 20], new SR(3), t0.protectedKeys);
        [0, 10, 20].forEach((pct, d) => {
            const want = Math.max(Math.round(pct / 100 * layerSlots(r.raw, d)), emptyIn(t0.raw, d));   // ô 0 có sẵn tính vào mục tiêu
            assert.ok(r.achieved[d] >= want && r.achieved[d] <= want + 2, name + ' lớp ' + d + ': ' + r.achieved[d] + '/' + want);
            assert.strictEqual(emptyIn(r.raw, d), r.achieved[d]);
        });
        assert.deepStrictEqual(H.plain(T.validateBoard(r.raw)), []);
        assert.deepStrictEqual(H.plain(r.raw.cells[7].itemsLayer[0].items), H.plain(t0.raw.cells[7].itemsLayer[0].items));
    });
});

test('applyEmptyPercent không đạt thì dừng, board vẫn hợp lệ và có ghi chú', () => {
    const r = T.applyEmptyPercent(board([3]), [60, 60], new SR(1), []);
    assert.deepStrictEqual(H.plain(T.validateBoard(r.raw)), []);
    [0, 1].forEach((d) => { if (r.achieved[d] < Math.round(0.6 * 9)) assert.ok(r.notes.some((n) => n.startsWith('lớp ' + (d + 1)))); });
});

// Shelf game 0 = cell 2 (lớp ngoài [3, 1, 1]), shelf game 1 = cell 1 ([1, 3, 3]): tay chỉ item 3, món đặt sẵn item 3.
const withPreplaced = () => Object.assign(board([3]), { tutorial: { tutShelfIndex: 0, indexTutGoods: 0, tutorialBoxes: [{ goods: [{ shelfIndex: 1, goodsIndex: 1 }], boxSize: 0 }] } });

test('validateBoard báo khi không box tutorial nào mang item tay chỉ', () => {
    assert.deepStrictEqual(H.plain(T.validateBoard(withPreplaced())), []);
    const swapped = T.swapSlots(withPreplaced(), P(1, 0, 1), P(0, 0, 0)).raw;   // món đặt sẵn thành item 1
    assert.strictEqual(T.validateBoard(swapped).length, 1);
});

test('validateBoard báo shelf tutorial hoặc món đặt sẵn nằm trên shelf khoá', () => {
    const lock = (c) => { const b = withPreplaced(); b.cells[c].locked = 1; return b; };
    assert.strictEqual(T.validateBoard(lock(2)).length, 1);                    // shelf tutorial khoá
    assert.strictEqual(T.validateBoard(lock(1)).length, 1);                    // món đặt sẵn trên shelf khoá
    assert.deepStrictEqual(H.plain(T.validateBoard(lock(0))), []);             // shelf khác khoá: không sao
});

test('applyTutorial không lấy món đặt sẵn từ shelf khoá', () => {
    const src = V3();
    src.cells.forEach((c, i) => { if (i !== 7 && i % 2 === 0) c.locked = 1; });
    const r = T.applyTutorial(src, tut({ on: [true, true, false], hand: 0, preplaced: 1, boxSize: 3 }), new SR(5));
    assert.ok(!r.error, r.error);
    const ref = r.raw.tutorial.tutorialBoxes[0].goods[0];
    assert.strictEqual(r.raw.cells[T.gameShelfOrder(r.raw)[ref.shelfIndex]].locked, 0);
    assert.deepStrictEqual(H.plain(T.validateBoard(r.raw)), []);
});

test('applyTutorial: ô đặt sẵn của shelf tutorial vào box tutorial trước món ở shelf khác', () => {
    const V1b2 = () => { const p = { shelves: 36, layers: 3, ids: 27, copies: 12, boxSizes: [2], seed: 1 }; return T.applyBoardToTemplate(TPL, T.genV1(p).board, p.ids, p.layers, [2]); };
    for (const [make, cfg, refs] of [
        [V1b2, tut({ on: [true, true, false], pre: [true, false, false], hand: 1 }), 1],
        [V3, tut({ on: [true, true, false], pre: [true, false, false], hand: 1, boxSize: 3, preplaced: 1 }), 2],
    ]) {
        const r = T.applyTutorial(make(), cfg, new SR(5));
        assert.ok(!r.error, r.error);
        const front = H.plain(r.raw.cells[7].itemsLayer[0].items);
        assert.deepStrictEqual(front, [r.tutorialId, r.tutorialId, 0]);
        const tutShelf = T.gameShelfOrder(r.raw).indexOf(7);
        const goods = H.plain(r.raw.tutorial.tutorialBoxes[0].goods);
        assert.strictEqual(goods.length, refs);
        assert.deepStrictEqual(goods[0], { shelfIndex: tutShelf, goodsIndex: 0 });
        goods.slice(1).forEach((g) => assert.notStrictEqual(g.shelfIndex, tutShelf));
        assert.strictEqual(r.raw.tutorial.indexTutGoods, 1);
        assert.deepStrictEqual(H.plain(T.validateBoard(r.raw)), []);
    }
    assert.ok(T.applyTutorial(V3(), tut({ on: [false, true, false], pre: [true, false, false] }), new SR(1)).error);             // đặt sẵn ở ô tắt
    assert.ok(T.applyTutorial(V3(), tut({ on: [true, true, false], pre: [true, false, false], hand: 0 }), new SR(1)).error);    // tay chỉ vào ô đặt sẵn
    assert.ok(T.applyTutorial(V3(), tut({ on: [true, true, false], pre: [true, false, false], boxSize: 2, preplaced: 1 }), new SR(1)).error);   // 2 món đặt sẵn, box 2
});

test('ô trống không phá box tutorial ở level box 2+3 có 2 món đặt sẵn', () => {
    // Khung 7x6, 9 món mỗi item: khoét ô trống từng kéo item tutorial xuống 4 món, 2 món đặt sẵn không còn kích cỡ box nào.
    const p = { shelves: 42, layers: 3, ids: 42, copies: 9, boxSizes: [2, 3] };
    for (let seed = 1; seed <= 2; seed++) {
        const json = T.applyBoardToTemplate(H.templates()['level-7x6.json'], T.genV1(Object.assign({ seed }, p)).board, p.ids, p.layers, [2, 3]);
        for (let cellI = 0; cellI < json.cells.length; cellI += 3) {
            const r = T.applyBoardOptions(json, { tutorial: tut({ cell: cellI, preplaced: 2 }), emptyPct: [20, 20, 20] }, seed);
            assert.ok(!r.error, r.error);
            assert.deepStrictEqual(H.plain(T.validateBoard(r.levelJson)), [], 'seed ' + seed + ' cell ' + cellI);
        }
    }
});

test('applyBoardOptions: không bật gì thì trả nguyên board; bật thì áp cả hai', () => {
    const json = V3();
    assert.strictEqual(T.applyBoardOptions(json, null, 1).levelJson, json);
    assert.strictEqual(T.applyBoardOptions(json, { tutorial: null, emptyPct: [0, 0, 0] }, 1).levelJson, json);
    const r = T.applyBoardOptions(V3(), { tutorial: tut(), emptyPct: [0, 10, 10] }, 1);
    assert.ok(r.tutorialId > 0 && r.achieved[1] > 0);
    assert.deepStrictEqual(H.plain(T.validateBoard(r.levelJson)), []);
    assert.deepStrictEqual(H.plain(T.applyBoardOptions(V3(), { tutorial: tut(), emptyPct: [0, 10, 10] }, 1)), H.plain(r));
});
