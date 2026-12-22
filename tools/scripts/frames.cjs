'use strict';
// Khung dùng chung cho các script đo (target-matrix, sensitivity). require('./frames.cjs')(T, H).
// Khung đặc biệt: ex6x5 = khung mẫu của user (hàng 1 trôi trái 6, hàng 2 và 4 đứng yên 3, hàng 3 đứng yên 1, hàng 5 trôi
// phải 6); exv5x6 = bản dọc của nó; still3x5 = toàn đứng yên. Tên khác: CxR lưới đầy (mix: hàng 3–4 đứng yên 4 shelf).
module.exports = (T, H) => {
    const r = (cells, move) => ({ cells, align: 'center', move });
    const SPECIAL = {
        ex6x5: { rows: [r(6, 'left'), r(3, 'still'), r(1, 'still'), r(3, 'still'), r(6, 'right')] },
        exv5x6: { cols: [r(6, 'up'), r(3, 'still'), r(1, 'still'), r(3, 'still'), r(6, 'down')] },
        still3x5: { rows: [r(3, 'still'), r(3, 'still'), r(3, 'still'), r(3, 'still'), r(3, 'still')] },
    };
    const gridOf = (name) => name.match(/(\d+)x(\d+)/).slice(1).map(Number);

    function frameOf(name, L) {
        const [cols, rows] = gridOf(name);
        if (SPECIAL[name]) {
            const sp = SPECIAL[name];
            return H.plain(T.buildCustomFrame({
                rows: sp.rows || [], cols: sp.cols || [], gridRows: rows, gridCols: cols,
                span: sp.rows ? cols : rows, spacingX: 6, spacingY: 4, layers: L, cellType: 3,
            }).levelJson);
        }
        const mix = name.startsWith('mix');
        const horizontal = rows <= 6;
        const lanes = Array.from({ length: horizontal ? rows : cols }, (_, i) => (mix && (i === 2 || i === 3))
            ? { cells: 4, align: 'center', move: 'still' }
            : {
                cells: horizontal ? cols : rows, align: 'center',
                move: horizontal ? (i % 2 ? 'left' : 'right') : (i % 2 ? 'down' : 'up'),
            });
        return H.plain(T.buildCustomFrame({
            rows: horizontal ? lanes : [], cols: horizontal ? [] : lanes, gridRows: rows, gridCols: cols,
            span: horizontal ? cols : rows, spacingX: 6, spacingY: 4, layers: L, cellType: 3,
        }).levelJson);
    }

    /** Tầm nhìn như game: tối đa 4 cột (mix 6) × 6 hàng; khung dọc đặc biệt thấy đủ cột (cột trôi nằm hai bên). */
    function setViewportFor(name, frame) {
        const [cols, rows] = gridOf(name);
        T.setViewport(T.viewportFromCounts({ cols: SPECIAL[name] && SPECIAL[name].cols ? cols : Math.min(cols, name.startsWith('mix') ? 6 : 4), rows: Math.min(rows, 6), spacingX: 6, spacingY: 4, scale: 0.7 }, frame));
    }
    return { SPECIAL, gridOf, frameOf, setViewportFor };
};
