'use strict';
// Đo tiến độ thua so với loseAt của các kịch bản thua, khung 6x6 (3–5 lớp), cùng tham số board với target-matrix.
//   node tools/scripts/lose-at-probe.cjs [--steer]
// --steer thêm "steerLoseAt": true vào kịch bản. Mỗi dòng: kịch bản (+proj = pushTarget 'projected'), TB tiến độ thua
// và độ lệch so với loseAt, phân vị, tỉ lệ lượt thua sớm / muộn hơn loseAt quá 5% tiến độ, số lượt thắng.
const H = require('../test/helpers.cjs');
const T = H.loadEngine();
const raws = Object.fromEntries(H.scenarios().map(([f, r]) => [f.replace(/\.json$/, ''), r]));
const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
const steer = process.argv.includes('--steer');

function frameOf(cols, rows, L) {
    const lanes = Array.from({ length: rows }, (_, i) => ({ cells: cols, align: 'center', move: i % 2 ? 'left' : 'right' }));
    return H.plain(T.buildCustomFrame({
        rows: lanes, cols: [], gridRows: rows, gridCols: cols, span: cols, spacingX: 6, spacingY: 4, layers: L, cellType: 3,
    }).levelJson);
}
const quantile = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];
const signed = (v) => (v >= 0 ? '+' : '') + v.toFixed(3);

for (const L of [3, 4, 5]) {
    const frame = frameOf(6, 6, L);
    T.setViewport(T.viewportFromCounts({ cols: 4, rows: 6, spacingX: 6, spacingY: 4, scale: 0.7 }, frame));
    const fe = T.v3Feasibility(frame, { ids: 30, minBoxes: 2, maxBoxes: 6, depth: [L], aab: [0.7, 0.5, 0.4], boxSizes: [3] });
    const params = { ids: fe.minIds, depth: [L], minBoxes: 2, maxBoxes: 6, aab: [0.7, 0.5, 0.4], boxSizes: [3] };
    const levels = [1, 2, 3].map((seed) => {
        const lj = H.plain(T.genV3(Object.assign({}, params, { seed }), frame).levelJson);
        lj.maxBoxes = 4;
        return T.levelFromJson(lj);
    });
    for (const sc of ['two_waves_lose30', 'two_waves_lose50']) for (const proj of [false, true]) {
        const raw = Object.assign({}, raws[sc], proj ? { pushTarget: 'projected' } : {}, steer ? { steerLoseAt: true } : {});
        const ends = [];
        let wins = 0;
        for (const level of levels) for (const mode of ['patient', 'greedy']) for (const s of SEEDS) {
            const r = T.runScenario(level, raw, s, { patient: mode === 'patient', easyBoxes: 3 });
            if (r.outcome === 'LOSE') ends.push(r.endProgress); else wins++;
        }
        const mean = ends.reduce((a, b) => a + b, 0) / ends.length;
        const early = ends.filter((e) => e < raw.loseAt - 0.05).length / ends.length;
        const late = ends.filter((e) => e > raw.loseAt + 0.05).length / ends.length;
        console.log('6x6/' + L + ' ' + sc + (proj ? ' +proj' : '') + ': loseAt ' + raw.loseAt
            + ' | TB ' + mean.toFixed(3) + ' (lệch ' + signed(mean - raw.loseAt) + ')'
            + ' | p10 ' + quantile(ends, 0.1).toFixed(2) + ' p50 ' + quantile(ends, 0.5).toFixed(2) + ' p90 ' + quantile(ends, 0.9).toFixed(2)
            + ' | sớm>5% ' + (early * 100).toFixed(0) + '% muộn>5% ' + (late * 100).toFixed(0) + '%'
            + ' | thắng ' + wins + '/' + (ends.length + wins));
    }
}
