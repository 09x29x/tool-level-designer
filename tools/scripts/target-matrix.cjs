'use strict';
// Ma trận nghiệm thu luồng "Nhắm kịch bản": khung × số lớp × kích cỡ box × kịch bản × chặng.
//   node tools/scripts/target-matrix.cjs [--stages 0,1,2,3,4] [--out file.json] [--only 6x6:3] [--ids 30|auto]
//        [--frames 3x5,6x5,6x6,3x12,mix6x6,ex6x5,exv5x6,still3x5] [--layers 3,4,5,6] [--box-sizes "3;2;2,3"] [--max-boxes 4] [--progress]
//        [--free 4]  (box mở màn miễn phí, chỉ chặng 3; 0 = tắt như bản cũ)
// Chặng 0 kịch bản gốc; 1 thêm pushTarget 'projected'; 2 thêm nắn board; 3 vòng dò runTargetSearch;
// 4 như chặng 1 cộng steerLoseAt. Khung mix6x6: 6x6 ngang, hàng 3–4 (dưới lên) đứng yên 4 shelf.
// Box trộn (vd "2,3") xếp box 2 ở lớp ngoài, box 3 các lớp trong. Tỉ lệ cặp mặc định không xếp được (box 2 cần số
// cặp chẵn mỗi lớp) thì thử lần lượt AAB_TRY, ghi tỉ lệ đã dùng vào nhãn hàng.
const fs = require('fs');
const H = require('../test/helpers.cjs');
const T = H.loadEngine();

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const stages = arg('stages', '0,1,2,3').split(',').map(Number);
const outFile = arg('out', null);
const only = arg('only', null);
// Kho id (trần số item, như tool): mỗi ô dùng số item lớn nhất khung nhận mà không vượt kho; 'auto' = không giới hạn
// kho. Kho nhỏ hơn số item tối thiểu khung cần thì ô "không áp dụng". Số item đã dùng ghi vào nhãn hàng.
const IDS_ARG = arg('ids', '30');
const POOL = IDS_ARG === 'auto' ? Infinity : Number(IDS_ARG);
// Box mở màn miễn phí (ép lớp mặt + ghi openingBoxes) như ô "Box mở màn miễn phí" bước 5; 0 = tắt.
const FREE = Number(arg('free', 4));
// Cách xếp của luồng Tạo level: 'v3' (Bám pha) hoặc 'spread' (Rải theo dải hàng, chỉ chặng 3).
const GEN = arg('gen', 'v3');
const MAX_BOXES = Number(arg('max-boxes', 4)); // số box order mở cùng lúc ghi vào level (maxBoxes)
const FRAMES = arg('frames', '3x5,6x5,6x6,3x12').split(',');
const LAYERS = arg('layers', '3,4,5,6').split(',').map(Number);
const BOX_SETS = arg('box-sizes', '3').split(';').map((s) => s.split(',').map(Number));
const AAB_TRY = [[0.7, 0.5, 0.4], [0.7, 0.4, 0.4], [0.67, 0.33, 0.33], [0.5], [0]];
const SCEN = arg('scenarios', 'two_waves_win,two_waves_lose30,two_waves_lose50,hard_win,near_miss_win').split(',');
const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
const BOARD_SEEDS = [1, 2, 3];
const raws = Object.fromEntries(H.scenarios().map(([f, r]) => [f.replace(/\.json$/, ''), r]));
const log = (s) => process.stderr.write(s + '\n');

const { frameOf, setViewportFor } = require('./frames.cjs')(T, H);

const fmt = (c) => c.key === 'outcome' && Array.isArray(c.threshold) ? 'win ' + c.winRate.toFixed(2) // MIXED: tỉ lệ thắng
    : c.key + ' ' + (Number.isFinite(c.value) ? c.value.toFixed(2) : 'inf');
// Ô trượt: mỗi chỉ tiêu trượt ở kiểu chơi nào cũng ghi, lấy giá trị tệ hơn.
function failText(fit) {
    const worst = {};
    for (const m of ['patient', 'greedy']) for (const c of fit[m].criteria) if (!c.pass) {
        const w = worst[c.key];
        if (!w || (c.key === 'loseAt' ? c.value > w.value : c.value < w.value)) worst[c.key] = c;
    }
    return Object.values(worst).map(fmt).join(', ');
}
const passOf = (fit) => fit.patient.pass && fit.greedy.pass;

function evalBoards(levelJsons, raw, expect) {
    let best = null;
    for (const lj of levelJsons) {
        const level = T.levelFromJson(lj);
        const fitness = {};
        for (const mode of ['patient', 'greedy']) {
            const res = SEEDS.map((s) => T.runScenario(level, raw, s, { patient: mode === 'patient', easyBoxes: 3 }));
            fitness[mode] = H.plain(T.scenarioFitness(res, raw, expect, mode));
        }
        const cand = { fitness };
        if (!best || T.compareTargetBoards(cand, best) < 0) best = cand;
    }
    return best.fitness;
}

const rows = [];

/** Một dòng đo cách Rải: số món mỗi item 9 (có box 3) hoặc 6, số item lớn nhất lấp được bàn trong kho; chỉ chặng 3. */
function runSpreadRow(name, L, sizes, boxText, frame) {
    const total = frame.cells.reduce((a, c) => a + c.itemsLayer.reduce((k, ly) => k + ly.items.length, 0), 0);
    const copies = sizes.includes(3) ? 9 : 6;
    const ids = Math.min(POOL, Math.floor(total / copies));
    const label = name + ' / ' + L + ' lớp' + boxText + ' / Rải / id ' + ids;
    const row = { label, frame: name, layers: L, boxSizes: sizes, cells: {} };
    rows.push(row);
    const paramsV1 = { shelves: frame.cells.length, layers: L, ids, copies, aab: AAB_TRY[0], boxSizes: sizes, allowImbalance: true };
    for (const sc of SCEN) {
        const expect = T.scenarioWinRate(raws[sc]) ? 'MIXED' : T.scenarioCarefulWin(raws[sc]) ? 'CAREFUL' : /_lose/.test(sc) ? 'LOSE' : 'WIN';
        const rawProj = Object.assign({}, raws[sc], { pushTarget: 'projected' });
        const t0 = Date.now();
        let cell;
        try {
            const r = H.plain(T.runTargetSearch({
                templateRaw: frame, gen: 'spread', paramsV1, paramsV3: null, boardOptions: FREE > 0 ? { opening: FREE } : null, idBase: 1,
                levelMaxBoxes: MAX_BOXES, idPool: isFinite(POOL) ? { min: 1, max: POOL } : null, idCounts: isFinite(POOL) ? [ids] : null,
                scenario: { name: sc + '.json', raw: rawProj, expect }, seeds: SEEDS, boards: 3, maxRounds: 8, baseSeed: 1, easyBoxes: Math.max(1, FREE),
            }, null));
            const fit = r.best.fitness;
            cell = { pass: passOf(fit), text: passOf(fit) ? '✓' : failText(fit), fitness: fit, rounds: r.rounds, riskSlacks: r.best.riskSlacks };
        } catch (e) { cell = { na: true, text: 'n/a (' + e.message.slice(0, 80) + ')' }; }
        row.cells[sc] = { 3: cell };
        log(label + ' · ' + sc + ' · chặng 3: ' + cell.text + ' (' + Math.round((Date.now() - t0) / 1000) + 's)');
    }
}

for (const name of FRAMES) for (const L of LAYERS) for (const sizes of BOX_SETS) {
    const boxText = BOX_SETS.length > 1 || sizes.join() !== '3' ? ' / box ' + sizes.join('+') : '';
    if (only && only !== name + ':' + L) continue;
    const frame = frameOf(name, L);
    setViewportFor(name, frame);
    if (GEN === 'spread') { runSpreadRow(name, L, sizes, boxText, frame); continue; }
    const layerBoxSizes = sizes.length > 1 ? [2, 3] : undefined;
    const base = { minBoxes: 2, maxBoxes: 6, depth: [L], boxSizes: sizes, layerBoxSizes };
    let aab = AAB_TRY[0], fe = null;
    for (const a of AAB_TRY) {
        fe = T.v3Feasibility(frame, Object.assign({ ids: 1, aab: a }, base));
        aab = a;
        if (!fe.pairIssue) break;
    }
    let ids = null;
    if (!fe.pairIssue && fe.minIds) {
        for (let n = Math.min(fe.maxIds, POOL); n >= fe.minIds && ids === null; n--) {
            if (T.v3Feasibility(frame, Object.assign({ ids: n, aab }, base)).ok) ids = n;
        }
        // Kho nhỏ hơn số item tối thiểu: như tool, lấy số item nhỏ nhất mà không lớp nào cần nhiều item hơn kho (dùng lại id).
        for (let n = fe.minIds; ids === null && n <= fe.maxIds; n++) {
            const f = T.v3Feasibility(frame, Object.assign({ ids: n, aab }, base));
            if (f.ok && f.depthItems.every((k) => k <= POOL)) ids = n;
        }
    }
    const label = name + ' / ' + L + ' lớp' + boxText + (aab === AAB_TRY[0] ? '' : ' / cặp ' + aab.join(',')) + ' / id ' + ids + (ids > POOL ? ' (dùng lại trên kho ' + POOL + ')' : '');
    const row = { label, frame: name, layers: L, boxSizes: sizes, aab, cells: {} };
    rows.push(row);
    if (ids === null) {
        row.na = fe.pairIssue || !fe.minIds ? fe.reason : 'kho ' + POOL + ' id quá nhỏ kể cả dùng lại id';
        log(label + ': không áp dụng — ' + row.na); continue;
    }
    const params = Object.assign({ ids, aab }, base, FREE > 0 ? { starters: Math.max(FREE, 3), freeStarters: FREE } : {});
    let boards = null, why = null;
    try {
        boards = BOARD_SEEDS.map((seed) => {
            const lj = H.plain(T.genV3(Object.assign({}, params, { seed }), frame).levelJson);
            lj.maxBoxes = MAX_BOXES;
            return { seed, lj };
        });
    } catch (e) { why = 'genV3 ném lỗi: ' + e.message; }
    if (why) { row.na = why; log(label + ': không áp dụng — ' + why); continue; }
    for (const sc of SCEN) {
        const expect = T.scenarioWinRate(raws[sc]) ? 'MIXED' : T.scenarioCarefulWin(raws[sc]) ? 'CAREFUL' : /_lose/.test(sc) ? 'LOSE' : 'WIN';
        const rawProj = Object.assign({}, raws[sc], { pushTarget: 'projected' });
        const rawSteer = Object.assign({}, rawProj, { steerLoseAt: true });
        const cell = row.cells[sc] = {};
        for (const st of stages) {
            const t0 = Date.now();
            let fit, extra = {};
            if (st === 0) fit = evalBoards(boards.map((b) => b.lj), raws[sc], expect);
            else if (st === 1) fit = evalBoards(boards.map((b) => b.lj), rawProj, expect);
            else if (st === 4) fit = evalBoards(boards.map((b) => b.lj), rawSteer, expect);
            else if (st === 2) {
                const plan = T.scenarioPhasePlan(rawProj);
                fit = evalBoards(boards.map((b) => H.plain(T.shapeBoardForPhases(b.lj, plan, T.initialIntensities(plan), b.seed).levelJson)), rawProj, expect);
            } else {
                const r = H.plain(T.runTargetSearch({
                    templateRaw: frame, paramsV3: params, boardOptions: FREE > 0 ? { opening: FREE } : null, idBase: 1, levelMaxBoxes: MAX_BOXES,
                    idPool: isFinite(POOL) ? { min: 1, max: POOL } : null, idCounts: isFinite(POOL) ? [ids] : null,
                    scenario: { name: sc + '.json', raw: rawProj, expect }, seeds: SEEDS, boards: 3, maxRounds: 8, baseSeed: 1, easyBoxes: Math.max(1, FREE),
                }, process.argv.includes('--progress') ? (p) => log('  ' + label + ' · ' + p.label + ' (' + p.done + '/' + p.total + ' lượt)') : null));
                fit = r.best.fitness;
                extra = { rounds: r.rounds, intensities: r.best.intensities, riskSlacks: r.best.riskSlacks };
            }
            cell[st] = { pass: passOf(fit), text: passOf(fit) ? '✓' : failText(fit), fitness: fit, ...extra };
            log(label + ' · ' + sc + ' · chặng ' + st + ': ' + cell[st].text + ' (' + ((Date.now() - t0) / 1000).toFixed(0) + 's)');
        }
    }
}

for (const st of stages) {
    console.log('\n### Chặng ' + st + '\n');
    console.log('| Khung / lớp | ' + SCEN.join(' | ') + ' |');
    console.log('|---|' + SCEN.map(() => '---').join('|') + '|');
    let ok = 0, total = 0;
    for (const r of rows) {
        if (r.na) { console.log('| ' + r.label + ' | ' + SCEN.map(() => 'n/a').join(' | ') + ' |'); continue; }
        console.log('| ' + r.label + ' | ' + SCEN.map((s) => { const c = r.cells[s][st]; total++; if (c.pass) ok++; return c.text; }).join(' | ') + ' |');
    }
    console.log('| **Đạt** | ' + ok + '/' + total + ' ô áp dụng |' + ' |'.repeat(SCEN.length - 1));
}
console.log('\nKhông áp dụng:\n' + (rows.filter((r) => r.na).map((r) => '- ' + r.label + ': ' + r.na).join('\n') || '(không có)'));
if (outFile) fs.writeFileSync(outFile, JSON.stringify(rows, null, 1));
