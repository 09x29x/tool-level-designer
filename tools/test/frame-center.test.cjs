'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
// Khung 3 cột × lưới 12 hàng: cột 1–2 đứng yên 5 cell, cột 3 chạy xuống 12 cell, giãn Y 6.
const frame = (align) => H.plain(T.buildCustomFrame({
    rows: [], cols: [
        { cells: 5, move: 'still', align: align },
        { cells: 5, move: 'still', align: align },
        { cells: 12, move: 'down', align: 'center' },
    ],
    gridRows: 12, gridCols: 3, span: 12, spacingX: 6, spacingY: 6, layers: 3, cellType: 3,
}).levelJson);
const useView = (raw) => {
    const vp = H.plain(T.viewportFromCounts({ cols: 3, rows: 5, spacingX: 6, spacingY: 6, scale: 0.7 }, raw));
    T.setViewport({ halfX: vp.halfX, halfY: vp.halfY, scale: 0.7 });
};

test('canh Giữa: cột đứng yên đối xứng quanh tâm nên tầm nhìn 5 hàng thấy đủ 5 cell', () => {
    const raw = frame('center');
    const ys = (col) => raw.cells.filter((c) => c.posX === col).map((c) => c.posY).sort((a, b) => a - b);
    assert.deepStrictEqual(ys(-6), [-12, -6, 0, 6, 12]);
    assert.deepStrictEqual(ys(0), [-12, -6, 0, 6, 12]);
    assert.deepStrictEqual(ys(6), [-33, -27, -21, -15, -9, -3, 3, 9, 15, 21, 27, 33]);
    useView(raw);
    assert.strictEqual(H.plain(T.measureViewport(raw)).deadCells, 0);
    T.setViewport(null);
});

test('canh Đầu vẫn bám vạch lưới', () => {
    const raw = frame('start');
    assert.deepStrictEqual(raw.cells.filter((c) => c.posX === -6).map((c) => c.posY), [-33, -27, -21, -15, -9]);
});

test('bot kiên nhẫn đào sau khi chờ đủ 90 giây thay vì báo STALL', () => {
    // Canh Đầu đẩy cell đứng yên ra ngoài tầm nhìn: box của item nằm ở đó chỉ còn cách đào.
    const raw = frame('start');
    useView(raw);
    const shelves = raw.cells.length;
    const g1 = T.genV1({ shelves, layers: 3, ids: 22, copies: 9, aab: [0.7, 0.5, 0.4], boxSizes: [3], seed: 2026, allowImbalance: true, geometryRaw: raw });
    const lv = H.plain(T.applyBoardToTemplate(raw, g1.board, 22, 3, [3]));
    lv.maxBoxes = 4;
    const sc = H.scenarios().find(([f]) => f === 'two_waves_win.json')[1];
    const r = H.plain(T.runScenario(T.levelFromJson(lv), sc, 10001, {}));
    T.setViewport(null);
    assert.ok(r.log.some((l) => l.startsWith('DIG')), 'không lần đào nào, kết cục ' + r.outcome + ' @' + Math.round(r.endProgress * 100) + '%');
});
