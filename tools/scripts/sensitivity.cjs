'use strict';
// Đo độ nhạy: đổi từng thông số một quanh một cấu hình gốc, ghi tỉ lệ thắng của máy chơi thử (kịch bản multi_waves).
//   node tools/scripts/sensitivity.cjs [--seeds 60] [--frames 3x5,ex6x5] [--layers 3,5] [--box-sizes "3;2"] [--pool 30] [--out f.json]
// Gốc: Box/item 2–6, tỉ lệ cặp đầu tiên xếp được, số item theo luật của tool (nhiều nhất ≤ kho; thiếu thì dùng lại id),
// 4 box order, 5 free slot. Board nắn theo cường độ sóng vòng 1 của vòng dò (initialIntensities), 3 board × 60 seed ×
// 2 kiểu chơi. Mỗi biến thể chỉ đổi một thông số. Box order và free slot là đầu vào thiết kế: đo để tham khảo.
const fs = require('fs');
const H = require('../test/helpers.cjs');
const T = H.loadEngine();
const { frameOf, setViewportFor } = require('./frames.cjs')(T, H);

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const FRAMES = arg('frames', '3x5,ex6x5,still3x5,6x6,3x12').split(',');
const LAYERS = arg('layers', '3,5').split(',').map(Number);
const BOX_SETS = arg('box-sizes', '3;2').split(';').map((s) => s.split(',').map(Number));
const POOL = Number(arg('pool', 30));
const outFile = arg('out', null);
const SEEDS = Array.from({ length: Number(arg('seeds', 60)) }, (_, i) => i + 1);
const BOARD_SEEDS = [1, 2, 3];
const AAB_TRY = [[0.7, 0.5, 0.4], [0.7, 0.4, 0.4], [0.67, 0.33, 0.33], [0.5], [0.33], [0.9, 0.7, 0.6], [0]];
const ITEM_BOXES = [[2, 6], [1, 6], [3, 6], [2, 3], [2, 4]];
const raw = Object.assign({}, H.scenarios().find(([f]) => f === 'multi_waves.json')[1]);
const plan = T.scenarioPhasePlan(raw);
const log = (s) => process.stderr.write(s + '\n');

/** Số item hợp lệ của tham số p: [{ n, reuse }] — n ≤ kho dùng riêng id, n > kho chỉ khi không lớp nào cần hơn kho. */
function itemOptions(frame, p) {
    const fe = T.v3Feasibility(frame, Object.assign({}, p, { ids: 1 }));
    if (fe.pairIssue || !fe.minIds) return [];
    const out = [];
    for (let n = fe.minIds; n <= fe.maxIds; n++) {
        const f = T.v3Feasibility(frame, Object.assign({}, p, { ids: n }));
        if (f.ok && (n <= POOL || f.depthItems.every((k) => k <= POOL))) out.push({ n, reuse: n > POOL });
    }
    return out;
}
/** Luật của tool: nhiều item nhất ≤ kho, không có thì ít item nhất (dùng lại id). */
const toolPick = (opts) => opts.filter((o) => !o.reuse).pop() || opts[0] || null;

function boards(frame, p, n) {
    return BOARD_SEEDS.map((seed) => {
        const lj = H.plain(T.genV3(Object.assign({}, p, { ids: n, seed }), frame).levelJson);
        if (n > POOL) {
            const rng = new (T.Registry.require('SeededRandom').SeededRandom)(seed);
            T.mapLevelIds(lj, H.plain(T.pickPoolIdsReuse(lj, { min: 1, max: POOL }, rng)));
        }
        return H.plain(T.shapeBoardForPhases(lj, plan, T.initialIntensities(plan), seed).levelJson);
    });
}
/** Tỉ lệ thắng mỗi kiểu chơi, gộp mọi board × seed. */
function winRates(ljs, maxBoxes, slots) {
    T.setTotalSlots(slots);
    const wins = { patient: 0, greedy: 0 };
    for (const lj of ljs) {
        lj.maxBoxes = maxBoxes;
        const level = T.levelFromJson(lj);
        for (const mode of ['patient', 'greedy']) {
            for (const s of SEEDS) if (T.runScenario(level, raw, s, { patient: mode === 'patient', easyBoxes: 3 }).outcome === 'WIN') wins[mode]++;
        }
    }
    T.setTotalSlots(5);
    const runs = ljs.length * SEEDS.length;
    return { patient: wins.patient / runs, greedy: wins.greedy / runs };
}
const pct = (x) => Math.round(x * 100) + '%';

const results = [];
for (const name of FRAMES) for (const L of LAYERS) for (const sizes of BOX_SETS) {
    const frame = frameOf(name, L);
    setViewportFor(name, frame);
    const label = name + ' / ' + L + ' lớp / box ' + sizes.join('+');
    const base = { minBoxes: 2, maxBoxes: 6, depth: [L], boxSizes: sizes, layerBoxSizes: sizes.length > 1 ? [2, 3] : undefined };
    const aab = AAB_TRY.find((a) => !T.v3Feasibility(frame, Object.assign({ ids: 1, aab: a }, base)).pairIssue);
    if (!aab) { log(label + ': không xếp được tỉ lệ cặp nào'); continue; }
    const baseP = Object.assign({ aab }, base);
    const items = itemOptions(frame, baseP);
    const pick = toolPick(items);
    if (!pick) { log(label + ': không có số item hợp lệ'); continue; }
    const t0 = Date.now();
    const rows = [];
    const run = (knob, value, p, n, maxBoxes = 4, slots = 5) => {
        const w = winRates(boards(frame, p, n), maxBoxes, slots);
        rows.push({ knob, value, n, patient: w.patient, greedy: w.greedy });
    };
    const baseBoards = boards(frame, baseP, pick.n);
    const bw = winRates(baseBoards, 4, 5);
    rows.push({ knob: 'gốc', value: 'item ' + pick.n + (pick.reuse ? ' (dùng lại id)' : '') + ', cặp ' + aab.join(','), n: pick.n, patient: bw.patient, greedy: bw.greedy });
    // Số item: tối đa 5 mốc rải đều trên dải hợp lệ.
    const idx = [...new Set([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (items.length - 1))))];
    for (const i of idx) if (items[i].n !== pick.n) run('số item', items[i].n + (items[i].reuse ? ' (dùng lại id)' : ''), baseP, items[i].n);
    for (const a of AAB_TRY) {
        if (a === aab) continue;
        const p = Object.assign({}, baseP, { aab: a });
        const pk = toolPick(itemOptions(frame, p));
        if (pk) run('tỉ lệ cặp', a.join(',') + ' · item ' + pk.n, p, pk.n);
    }
    for (const [lo, hi] of ITEM_BOXES) {
        if (lo === 2 && hi === 6) continue;
        const p = Object.assign({}, baseP, { minBoxes: lo, maxBoxes: hi });
        const pk = toolPick(itemOptions(frame, p));
        if (pk) run('box/item', lo + '–' + hi + ' · item ' + pk.n, p, pk.n);
    }
    for (const mb of [2, 3]) { const w = winRates(baseBoards, mb, 5); rows.push({ knob: 'box order (tham khảo)', value: mb, n: pick.n, patient: w.patient, greedy: w.greedy }); }
    for (const sl of [4, 6, 7]) { const w = winRates(baseBoards, 4, sl); rows.push({ knob: 'free slot (tham khảo)', value: sl, n: pick.n, patient: w.patient, greedy: w.greedy }); }
    log(label + ': xong ' + rows.length + ' biến thể (' + ((Date.now() - t0) / 1000).toFixed(0) + 's)');
    results.push({ label, rows });
    console.log('\n### ' + label + '\n\n| Thông số | Giá trị | Cẩn thận | Hấp tấp |\n|---|---|---|---|');
    for (const r of rows) console.log('| ' + r.knob + ' | ' + r.value + ' | ' + pct(r.patient) + ' | ' + pct(r.greedy) + ' |');
}
if (outFile) fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
