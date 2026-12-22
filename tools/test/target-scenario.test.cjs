'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.cjs');

const T = H.loadEngine();
const [Types, Steering] = H.loadTsModules(['Core/ScenarioTypes.ts', 'Core/ScenarioSteering.ts']);
const scen = (file) => H.scenarios().find(([f]) => f === file)[1];
const TPL = H.templates()['level-6x6.json'];

test('parseScenarioConfig: pushTarget và loseAt', () => {
    const base = { enabled: true, phases: [{ until: 1, slotBand: [0, 1] }] };
    assert.strictEqual(Types.parseScenarioConfig(base).pushTarget, 'peak');
    assert.strictEqual(Types.parseScenarioConfig({ ...base, pushTarget: 'projected' }).pushTarget, 'projected');
    assert.strictEqual(Types.parseScenarioConfig({ ...base, pushTarget: 'abc' }).pushTarget, 'peak');
    assert.strictEqual(Types.parseScenarioConfig({ ...base, loseAt: 0.3 }).loseAt, 0.3);
    assert.strictEqual(Types.parseScenarioConfig({ ...base, loseAt: 1.2 }).loseAt, undefined);
    assert.strictEqual(Types.parseScenarioConfig({ ...base, loseAt: 0 }).loseAt, undefined);
});

const pushCfg = (pushTarget, allowLose) => Types.parseScenarioConfig({
    enabled: true, allowLose, pushTarget, phases: [{ until: 1, slotBand: [3, 4], rescue: 'off' }],
});
const ev = (id, risk) => ({ id, size: 3, onShelves: 9, inSlots: 0, cost: risk, risk, drain: 0, delta: risk });
const pushInput = (cfg) => ({
    config: cfg, phase: cfg.phases[0], occupancy: 1, totalSlots: 5,
    candidates: [ev(1, 1), ev(2, 2)], activeBoxRisks: [2, 1],
    lastCompletedBoxId: -1, rescueUsed: 0, rng: { pick: (a) => a[0] },
});

test('decideNextBox: projected bỏ pendingRisk khỏi mục tiêu PUSH', () => {
    // pendingRisk = 3: peak chọn risk 1 (peak 5 sát 4 hơn 6), projected chọn risk 2 (projected 3 sát 4 hơn 2).
    assert.strictEqual(Steering.decideNextBox(pushInput(pushCfg(undefined, true))).chosen.id, 1);
    const d = Steering.decideNextBox(pushInput(pushCfg('projected', true)));
    assert.strictEqual(d.mode, 'push');
    assert.strictEqual(d.chosen.id, 2);
});

test('decideNextBox: lọc an toàn — peak cộng 2 risk treo, projected cộng risk treo lớn nhất', () => {
    // Không cho thua. peak: 5 và 6 > totalSlots − 1 -> hết ứng viên an toàn -> rescue.
    assert.strictEqual(Steering.decideNextBox(pushInput(pushCfg('peak', false))).mode, 'rescue');
    // projected + risk treo lớn nhất (2): risk 1 -> 4 an toàn, risk 2 -> 5 bị loại.
    const d = Steering.decideNextBox(pushInput(pushCfg('projected', false)));
    assert.strictEqual(d.mode, 'push');
    assert.strictEqual(d.chosen.id, 1);
});

test('waveRiskSlack: nới lọc an toàn khi PUSH, chỉ nhận số nguyên >= 1', () => {
    const cfg = (slack) => Types.parseScenarioConfig({ enabled: true, pushTarget: 'projected', waveRiskSlack: slack,
        phases: [{ until: 1, slotBand: [3, 4], rescue: 'off' }] });
    assert.strictEqual(cfg(undefined).waveRiskSlack, undefined);
    assert.strictEqual(cfg(0).waveRiskSlack, undefined);
    assert.strictEqual(cfg(1.5).waveRiskSlack, undefined);
    assert.strictEqual(cfg(2).waveRiskSlack, 2);
    // Risk treo lớn nhất 2: không nới thì risk 2 (projected 3 + 2 = 5) bị loại; nới 1 thì 3 + 1 = 4 an toàn.
    assert.strictEqual(Steering.decideNextBox(pushInput(cfg(undefined))).chosen.id, 1);
    assert.strictEqual(Steering.decideNextBox(pushInput(cfg(1))).chosen.id, 2);
    // Không PUSH (đã trong band) thì không nới: occupancy 3, risk 1 -> 4 + 2 = 6 > 4, chỉ còn đường xả.
    assert.strictEqual(Steering.decideNextBox({ ...pushInput(cfg(1)), occupancy: 3 }).mode, 'rescue');
});

test('parseScenarioConfig: steerLoseAt chỉ bật khi đúng true', () => {
    const base = { enabled: true, loseAt: 0.3, phases: [{ until: 1, slotBand: [0, 1] }] };
    assert.strictEqual(Types.parseScenarioConfig(base).steerLoseAt, false);
    assert.strictEqual(Types.parseScenarioConfig({ ...base, steerLoseAt: true }).steerLoseAt, true);
    assert.strictEqual(Types.parseScenarioConfig({ ...base, steerLoseAt: 'true' }).steerLoseAt, false);
});

test('decideNextBox: steerLoseAt giữ lọc an toàn trước loseAt, kể cả pha cho thua', () => {
    const cfg = Types.parseScenarioConfig({
        enabled: true, loseAt: 0.3, steerLoseAt: true, pushTarget: 'projected',
        phases: [{ until: 1, slotBand: [5, 5], rescue: 'off', allowLose: true }],
    });
    // occupancy 4 = totalSlots − 1: không cho thua thì luôn xả.
    const at = (progress, c) => Steering.decideNextBox({ ...pushInput(c), occupancy: 4, progress });
    assert.strictEqual(at(0.2, cfg).mode, 'rescue');
    assert.strictEqual(at(0.3, cfg).mode, 'push');
    assert.strictEqual(at(0.5, cfg).mode, 'push');
    // Thiếu cờ, thiếu loseAt hoặc thiếu progress thì như cũ: pha cho thua là thua được ngay.
    const noFlag = Types.parseScenarioConfig({ ...cfg, steerLoseAt: false });
    assert.strictEqual(at(0.2, noFlag).mode, 'push');
    const noLoseAt = Types.parseScenarioConfig({ ...cfg, loseAt: undefined });
    assert.strictEqual(at(0.2, noLoseAt).mode, 'push');
    assert.strictEqual(Steering.decideNextBox({ ...pushInput(cfg), occupancy: 4 }).mode, 'push');
});

test('scenarioPhasePlan: phân loại và gộp cửa sổ', () => {
    const w = T.scenarioPhasePlan(scen('two_waves_win.json'));
    assert.strictEqual(w.waveCount, 2);
    assert.deepStrictEqual(H.plain(w.windows.map((x) => x.kind)), ['calm', 'wave', 'calm', 'wave', 'calm']);
    assert.deepStrictEqual(H.plain(w.windows.map((x) => [x.from, x.to])), [[0, 0.15], [0.15, 0.35], [0.35, 0.5], [0.5, 0.8], [0.8, 1]]);
    assert.deepStrictEqual(H.plain(T.scenarioPhasePlan(scen('easy_win.json'))), { windows: [{ from: 0, to: 1, kind: 'calm', band: [0, 1] }], waveCount: 0 });
    assert.deepStrictEqual(H.plain(T.scenarioPhasePlan(scen('two_waves_lose30.json')).windows.map((x) => x.kind)), ['calm', 'wave', 'calm', 'lose']);
});

// Một lượt chạy giả: độ đầy TB theo 10 đoạn; đoạn null = đã thua trước đó.
const fakeRun = (outcome, occ10, endProgress = 1) => ({
    outcome, endProgress, avgBuckets: occ10,
    maxBuckets: occ10.map((v) => (v === null ? null : Math.round(v))),
    avgFine: occ10.flatMap((v) => [v, v, v, v, v]),
    maxFine: occ10.flatMap((v) => Array(5).fill(v === null ? null : Math.round(v))),
});
const GOOD = [0, 3.5, 3.5, 1, 1, 4, 4, 4, 1.5, 1.5];
const FLAT = [0, 1, 1, 1, 1, 1, 1, 1, 1, 1];
const byKey = (f) => Object.fromEntries(f.criteria.map((c) => [c.key, c]));

test('scenarioFitness: bám band thì đạt hết', () => {
    const f = T.scenarioFitness(Array(30).fill(fakeRun('WIN', GOOD)), scen('two_waves_win.json'), 'WIN');
    assert.strictEqual(f.pass, true);
    assert.deepStrictEqual(H.plain(f.criteria.map((c) => c.key)), ['outcome', 'band', 'waves']);
    assert.ok(Math.abs(f.windowOcc[1] - 3.4) < 1e-9);   // cửa sổ sóng [0.15, 0.35) đo bằng đỉnh: 8 đoạn 2% ở 4 + 2 đoạn ở 1
});

test('scenarioFitness: đi ngang thì trượt band và sóng', () => {
    const c = byKey(T.scenarioFitness(Array(30).fill(fakeRun('WIN', FLAT)), scen('two_waves_win.json'), 'WIN'));
    assert.strictEqual(c.outcome.pass, true);
    assert.strictEqual(c.band.value, 0.5);
    assert.strictEqual(c.band.pass, false);
    assert.strictEqual(c.waves.value, 0);
    assert.strictEqual(c.waves.pass, false);
});

test('scenarioFitness: ngưỡng kết cục 95% và loseRate', () => {
    const runs = (lose) => Array.from({ length: 30 }, (_, i) => fakeRun(i < lose ? 'LOSE' : 'WIN', GOOD));
    assert.strictEqual(byKey(T.scenarioFitness(runs(2), scen('two_waves_win.json'), 'WIN')).outcome.pass, false);
    const f1 = T.scenarioFitness(runs(1), scen('two_waves_win.json'), 'WIN');
    assert.strictEqual(byKey(f1).outcome.pass, true);
    assert.ok(Math.abs(f1.loseRate - 1 / 30) < 1e-9);
});

test('scenarioFitness: mốc thua chỉ áp khi có loseAt', () => {
    const lose = scen('two_waves_lose30.json');
    const r = (p) => Array(30).fill(fakeRun('LOSE', [0, 3.5, 1, 5, null, null, null, null, null, null], p));
    assert.strictEqual(byKey(T.scenarioFitness(r(0.33), lose, 'LOSE')).loseAt.pass, true);
    const far = byKey(T.scenarioFitness(r(0.40), lose, 'LOSE')).loseAt;
    assert.strictEqual(far.pass, false);
    assert.ok(Math.abs(far.value - 0.10) < 1e-9);
    const noTarget = Object.assign({}, lose);
    delete noTarget.loseAt;
    assert.strictEqual(byKey(T.scenarioFitness(r(0.40), noTarget, 'LOSE')).loseAt, undefined);
});

test('scenarioFitness: kịch bản không có sóng thì chỉ tiêu sóng tự đạt', () => {
    const c = byKey(T.scenarioFitness(Array(30).fill(fakeRun('WIN', FLAT.map(() => 0.5))), scen('easy_win.json'), 'WIN'));
    assert.strictEqual(c.waves.pass, true);
});

test('scenarioFitness: sóng chấm bằng đỉnh, đoạn vắt ranh giới nhận band hai pha, pha thua không chấm band', () => {
    // TB sóng chỉ 2.4 nhưng đỉnh 3 → đạt; đoạn 0.3–0.4 (TB 2.4) vắt sóng [3,4] / êm [1,1] → đạt nhờ pha sóng.
    const run = fakeRun('WIN', [0, 0, 2.6, 2.6, 1, 3.6, 3.6, 3.6, 1.5, 1.5]);
    const c = byKey(T.scenarioFitness(Array(30).fill(run), scen('two_waves_win.json'), 'WIN'));
    assert.strictEqual(c.band.value, 1);
    // Pha [5,5] bị bỏ: chỉ đoạn 0–0.2 được chấm.
    const lose = T.scenarioFitness(Array(30).fill(fakeRun('LOSE', [0, 3.5, 3.8, null, null, null, null, null, null, null], 0.3)), scen('two_waves_lose30.json'), 'LOSE');
    assert.deepStrictEqual(H.plain(lose.buckets.map((b) => b.i)), [0, 1]);
});

test('diagnoseTarget: rỗng khi đạt; chỉ ra allowLose vs WIN, thua sớm cần steerLoseAt, sóng nguội', () => {
    const lj = { maxBoxes: 4, cells: [{ itemsLayer: [{}, {}, {}] }] };
    const cand = (raw, expect, runs) => {
        const f = T.scenarioFitness(runs, raw, expect);
        return { levelJson: lj, intensities: T.initialIntensities(T.scenarioPhasePlan(raw)), report: { unshapedWindows: [] }, fitness: { patient: f, greedy: f } };
    };
    const good = scen('two_waves_win.json');
    assert.deepStrictEqual(H.plain(T.diagnoseTarget(cand(good, 'WIN', Array(30).fill(fakeRun('WIN', GOOD))), good, 'WIN')), []);
    // Kịch bản mẫu đã sửa hết hai lỗi này: dựng lại bản lỗi để kiểm chẩn đoán.
    const multi = Object.assign({}, scen('multi_waves.json'), { allowLose: true });
    const d1 = T.diagnoseTarget(cand(multi, 'WIN', Array.from({ length: 30 }, (_, i) => fakeRun(i < 10 ? 'LOSE' : 'WIN', GOOD, 0.2))), multi, 'WIN');
    assert.match(d1.find((d) => d.key === 'outcome').fixes[0], /allowLose/);
    const l30 = Object.assign({}, scen('two_waves_lose30.json'), { steerLoseAt: false });
    const d2 = T.diagnoseTarget(cand(l30, 'LOSE', Array(30).fill(fakeRun('LOSE', [0, 3.5, 3.8, null, null, null, null, null, null, null], 0.2))), l30, 'LOSE');
    assert.match(d2.find((d) => d.key === 'loseAt').fixes[0], /steerLoseAt/);
    const d3 = T.diagnoseTarget(cand(good, 'WIN', Array(30).fill(fakeRun('WIN', FLAT))), good, 'WIN');
    assert.match(d3.find((d) => d.key === 'band').why, /Sóng chưa đủ cao/);
});

test('compareTargetBoards: số kiểu chơi đạt rồi tới kết cục, band, sóng', () => {
    const fit = (pass, outcome, band, waves) => ({ pass, criteria: [
        { key: 'outcome', value: outcome }, { key: 'band', value: band }, { key: 'waves', value: waves }] });
    const both = { fitness: { patient: fit(true, 1, 0.8, 0.9), greedy: fit(true, 1, 0.8, 0.9) } };
    const one = { fitness: { patient: fit(true, 1, 0.9, 1), greedy: fit(false, 0.9, 0.9, 1) } };
    const oneBetterBand = { fitness: { patient: fit(true, 1, 0.95, 1), greedy: fit(false, 0.9, 0.95, 1) } };
    assert.deepStrictEqual([one, oneBetterBand, both].sort(T.compareTargetBoards), [both, oneBetterBand, one]);
});

const v3Board = (opts) => H.plain(T.genV3(Object.assign({ ids: 30, seed: 1, boxSizes: [3] }, opts), H.plain(TPL)).levelJson);
const itemCounts = (raw) => {
    const m = new Map();
    raw.cells.forEach((c) => c.itemsLayer.forEach((l) => l.items.forEach((v) => { if (v) m.set(v, (m.get(v) || 0) + 1); })));
    return m;
};
const layerOk = (items) => {
    const nz = items.filter((v) => v);
    return nz.every((v) => {
        const pos = items.map((x, i) => (x === v ? i : -1)).filter((i) => i >= 0);
        return pos.length < 3 && (pos.length < 2 || Math.abs(pos[0] - pos[1]) === 1);
    });
};
const plan2w = T.scenarioPhasePlan(scen('two_waves_win.json'));
const hot = (plan, v) => plan.windows.map((w) => (w.kind === 'calm' ? 0 : v));
const scenRaw = (phases) => ({ enabled: true, name: 't', allowLose: false, phases });

test('initialIntensities', () => {
    assert.deepStrictEqual(H.plain(T.initialIntensities(plan2w)), [0, 0.3, 0, 0.3, 0]);
    assert.deepStrictEqual(H.plain(T.initialIntensities(T.scenarioPhasePlan(scen('two_waves_lose30.json')))), [0, 0.3, 0, 1]);
});

test('shapeBoardForPhases: cường độ 0 hoặc kịch bản không sóng thì không đổi', () => {
    const b = v3Board();
    assert.deepStrictEqual(H.plain(T.shapeBoardForPhases(b, plan2w, hot(plan2w, 0), 7).levelJson), b);
    const easy = T.scenarioPhasePlan(scen('easy_win.json'));
    assert.deepStrictEqual(H.plain(T.shapeBoardForPhases(b, easy, [0.3], 7).levelJson), b);
});

for (const [name, opts] of [['3 lớp', {}], ['5 lớp', { depth: [5], ids: 50 }], ['box 2', { boxSizes: [2], aab: [0.67, 0.67, 0.33] }]]) {
    test('shapeBoardForPhases ' + name + ': giữ số món, luật lớp, validateBoard sạch', () => {
        const b = v3Board(opts);
        const r = T.shapeBoardForPhases(b, plan2w, hot(plan2w, 0.6), 7);
        const out = H.plain(r.levelJson);
        assert.deepStrictEqual(itemCounts(out), itemCounts(b));
        out.cells.forEach((c) => c.itemsLayer.forEach((l) => assert.ok(layerOk(l.items), JSON.stringify(l.items))));
        assert.deepStrictEqual(H.plain(T.validateBoard(out)), []);
        assert.ok(r.report.swapsByDepth.reduce((a, x) => a + x, 0) > 0);
        assert.notDeepStrictEqual(out, b);
    });
}

test('shapeBoardForPhases: tất định theo seed', () => {
    const b = v3Board();
    const a1 = H.plain(T.shapeBoardForPhases(b, plan2w, hot(plan2w, 0.6), 7).levelJson);
    assert.deepStrictEqual(H.plain(T.shapeBoardForPhases(b, plan2w, hot(plan2w, 0.6), 7).levelJson), a1);
    assert.notDeepStrictEqual(H.plain(T.shapeBoardForPhases(b, plan2w, hot(plan2w, 0.6), 8).levelJson), a1);
});

test('shapeBoardForPhases: lớp êm giữ nguyên từng ô', () => {
    // 5 lớp: lớp d phủ [d/5, (d+1)/5). Sóng [0.4, 0.8) phủ lớp 2 và 3; lớp 4 êm nên chỉ vắt 2 -> 3.
    const b = v3Board({ depth: [5], ids: 50 });
    const plan = T.scenarioPhasePlan(scenRaw([{ until: 0.4, slotBand: [0, 1] }, { until: 0.8, slotBand: [3, 4] }, { until: 1, slotBand: [0, 2] }]));
    const r = T.shapeBoardForPhases(b, plan, [0, 0.6, 0], 7);
    const out = H.plain(r.levelJson);
    out.cells.forEach((c, ci) => [0, 1, 4].forEach((d) => assert.deepStrictEqual(c.itemsLayer[d], b.cells[ci].itemsLayer[d])));
    assert.ok(r.report.swapsByDepth[2] > 0);
    assert.strictEqual(r.report.swapsByDepth[3], 0);
});

test('shapeBoardForPhases: sóng chỉ phủ lớp cuối thì báo unshapedWindows', () => {
    const b = v3Board();
    const plan = T.scenarioPhasePlan(scenRaw([{ until: 0.7, slotBand: [0, 1] }, { until: 1, slotBand: [3, 4] }]));
    const r = T.shapeBoardForPhases(b, plan, [0, 0.6], 7);
    assert.deepStrictEqual(H.plain(r.report.unshapedWindows), [1]);
    assert.deepStrictEqual(H.plain(r.levelJson), b);
});

test('shapeBoardForPhases: không đụng ô 0 và ô bảo vệ; lane lệch số lớp vẫn hợp lệ', () => {
    const holes = [{ cell: 7, depth: 0, slot: 0 }, { cell: 7, depth: 0, slot: 2 }];
    const b = v3Board({ boxSizes: [2], aab: [0.67, 0.67, 0.33], holes });
    const protect = [0, 1, 2].map((slot) => ({ cell: 7, depth: 0, slot }));
    const out = H.plain(T.shapeBoardForPhases(b, plan2w, hot(plan2w, 1), 7, protect).levelJson);
    assert.deepStrictEqual(out.cells[7].itemsLayer[0], b.cells[7].itemsLayer[0]);
    const fe = T.v3Feasibility(H.plain(TPL), { ids: 30, minBoxes: 1, maxBoxes: 6, depth: [3, 2], aab: [0.7, 0.5, 0.4], boxSizes: [3] });
    const uneven = v3Board({ depth: [3, 2], minBoxes: 1, ids: fe.minIds });
    assert.deepStrictEqual(H.plain(T.validateBoard(T.shapeBoardForPhases(uneven, plan2w, hot(plan2w, 1), 7).levelJson)), []);
});

test('nextIntensities: dưới band tăng, vượt band giảm, thắng mà thua thì giảm, kẹp và làm tròn', () => {
    const fit = (occ, loseRate = 0) => ({ windowOcc: occ, loseRate });
    assert.deepStrictEqual(H.plain(T.nextIntensities(plan2w, [0, 0.3, 0, 0.3, 0], fit([0, 1, 1, 4.6, 1]), fit([0, 1, 1, 4.6, 1]), 'WIN')), [0, 0.45, 0, 0.15, 0]);
    assert.deepStrictEqual(H.plain(T.nextIntensities(plan2w, [0, 0.3, 0, 0.3, 0], fit([0, 3.5, 1, 4, 1], 0.1), fit([0, 3.5, 1, 4, 1]), 'WIN')), [0, 0.15, 0, 0.15, 0]);
    assert.deepStrictEqual(H.plain(T.nextIntensities(plan2w, [0, 0.1, 0, 0.95, 0], fit([0, 5, 1, 1, 1]), fit([0, 5, 1, 1, 1]), 'WIN')), [0, 0, 0, 1, 0]);
    const lose = T.scenarioPhasePlan(scen('two_waves_lose30.json'));
    assert.strictEqual(T.nextIntensities(lose, [0, 0.3, 0, 1], fit([0, 1, 1, 5]), fit([0, 1, 1, 5]), 'LOSE')[3], 1);
});

const targetMsg = (over) => Object.assign({
    templateRaw: H.plain(TPL), paramsV3: { ids: 30, boxSizes: [3] }, boardOptions: null, idBase: 1, levelMaxBoxes: 4,
    scenario: { name: 'two_waves_win.json', raw: Object.assign({}, scen('two_waves_win.json'), { pushTarget: 'projected' }), expect: 'WIN' },
    seeds: [1, 2], boards: 1, maxRounds: 2, baseSeed: 1, easyBoxes: 3,
}, over);

test('runTargetSearch: trả board hợp lệ, lịch sử và tiến độ có partial', () => {
    const partials = [];
    const r = H.plain(T.runTargetSearch(targetMsg(), (p) => { if (p.partial) partials.push(p.partial); }));
    assert.ok(r.rounds >= 1 && r.rounds <= 2);
    assert.strictEqual(r.history.length, r.rounds);
    assert.deepStrictEqual(H.plain(T.validateBoard(r.best.levelJson)), []);
    assert.deepStrictEqual(Object.keys(r.best.fitness).sort(), ['greedy', 'patient']);
    assert.ok(r.best.intensities.every((x) => x >= 0 && x <= 1));
    assert.strictEqual(partials.length, r.rounds);
    assert.ok(Array.isArray(r.best.notes));
});

test('runTargetSearch: khung Bám pha không nhận thì ném lỗi tiếng Việt', () => {
    const bad = H.plain(T.buildCustomFrame({ rows: [{ cells: 6, move: 'right', align: 'center' }, { cells: 6, move: 'left', align: 'center' }],
        gridRows: 2, gridCols: 6, span: 6, spacingX: 6, spacingY: 4, layers: 3, cellType: 3 }).levelJson);
    bad.cells[0].moveType = 4;   // một shelf trôi dọc giữa khung ngang
    assert.throws(() => T.runTargetSearch(targetMsg({ templateRaw: bad }), () => {}), /cùng một trục/);
});

test('runTargetSearch: cách Rải chạy được trên khung Bám pha không nhận (nắn theo lane hàng posY)', () => {
    const bad = H.plain(T.buildCustomFrame({ rows: [{ cells: 6, move: 'right', align: 'center' }, { cells: 6, move: 'left', align: 'center' }],
        gridRows: 2, gridCols: 6, span: 6, spacingX: 6, spacingY: 4, layers: 3, cellType: 3 }).levelJson);
    bad.cells[0].moveType = 4;   // trộn trục: Bám pha không nhận
    const r = H.plain(T.runTargetSearch(targetMsg({
        templateRaw: bad, gen: 'spread', paramsV3: null,
        paramsV1: { shelves: 12, layers: 3, ids: 9, copies: 12, aab: [0.7, 0.5, 0.4], boxSizes: [3], allowImbalance: true },
    }), () => {}));
    assert.deepStrictEqual(H.plain(T.validateBoard(r.best.levelJson)), []);
    const plan = T.scenarioPhasePlan(scen('multi_waves.json'));
    const shaped = H.plain(T.shapeBoardForPhases(r.best.levelJson, plan, plan.windows.map(() => 1), 3));
    assert.deepStrictEqual(H.plain(T.validateBoard(shaped.levelJson)), []);
});

// Bản multi_waves cũ (3 sóng cho thua, winRate 40–60%): kịch bản mẫu nay là 'CAREFUL', dựng lại để kiểm MIXED.
const MIXED_MULTI = { enabled: true, name: 'mixed_multi', seed: 24680, rescueTriggerAt: 4, rescueBudget: -1, allowLose: false,
    pushTarget: 'projected', winRate: [0.4, 0.6], phases: [
        { until: 0.10, slotBand: [0, 1], rescue: 'off' }, { until: 0.25, slotBand: [3, 4], rescue: 'off', allowLose: true },
        { until: 0.40, slotBand: [0, 1], rescue: 'auto' }, { until: 0.55, slotBand: [3, 4], rescue: 'off', allowLose: true },
        { until: 0.70, slotBand: [0, 1], rescue: 'auto' }, { until: 0.85, slotBand: [3, 4], rescue: 'off', allowLose: true },
        { until: 1.00, slotBand: [0, 2], rescue: 'auto' }] };

test('MIXED (winRate): đạt khi tỉ lệ thắng nằm trong khoảng; đủ sóng chỉ tính lượt thắng; vòng dò và chẩn đoán đi đúng chiều', () => {
    const multi = MIXED_MULTI;
    assert.deepStrictEqual(H.plain(T.scenarioWinRate(multi)), [0.4, 0.6]);
    assert.strictEqual(T.scenarioWinRate({ winRate: [0.7, 0.3] }), null);
    const runs = (wins) => Array.from({ length: 30 }, (_, i) => fakeRun(i < wins ? 'WIN' : 'LOSE', GOOD, i < wins ? 1 : 0.2));
    const half = byKey(T.scenarioFitness(runs(15), multi, 'MIXED'));
    assert.strictEqual(half.outcome.pass, true);
    assert.strictEqual(half.outcome.winRate, 0.5);
    const easy = T.scenarioFitness(runs(27), multi, 'MIXED');
    assert.strictEqual(byKey(easy).outcome.pass, false);
    assert.ok(Math.abs(byKey(easy).outcome.value - 0.7) < 1e-9); // 90% thắng, trần 60% → lệch 0.3
    // Lượt thua dừng ở 20% nên không có đủ sóng; chỉ lượt thắng được tính.
    assert.strictEqual(byKey(T.scenarioFitness(runs(15), multi, 'MIXED')).waves.value, byKey(T.scenarioFitness(runs(30), multi, 'MIXED')).waves.value);
    // Thắng nhiều quá → mọi sóng mạnh lên; thua nhiều quá → nhẹ đi.
    const plan = T.scenarioPhasePlan(multi);
    const start = T.initialIntensities(plan);
    const up = H.plain(T.nextIntensities(plan, start, easy, easy, 'MIXED'));
    const hard = T.scenarioFitness(runs(3), multi, 'MIXED');
    const down = H.plain(T.nextIntensities(plan, start, hard, hard, 'MIXED'));
    plan.windows.forEach((w, i) => {
        if (w.kind !== 'wave') return;
        assert.ok(up[i] >= start[i] && down[i] <= start[i], 'sóng ' + i);
    });
    const lj = { maxBoxes: 4, cells: [{ itemsLayer: [{}, {}, {}] }] };
    const cand = (f) => ({ levelJson: lj, intensities: start, report: { unshapedWindows: [] }, fitness: { patient: f, greedy: f } });
    const d = T.diagnoseTarget(cand(easy), multi, 'MIXED').find((x) => x.key === 'outcome');
    assert.match(d.why, /thắng 90%/);
    assert.match(d.fixes[0], /Thắng nhiều quá/);
});

test('CAREFUL (carefulWin): Cẩn thận phải thắng ≥ ngưỡng, Hấp tấp chỉ ghi; vòng dò hạ sóng khi Cẩn thận thua; chẩn đoán như WIN', () => {
    const multi = scen('multi_waves.json');
    assert.strictEqual(T.scenarioCarefulWin(multi), 0.9);
    assert.strictEqual(T.scenarioCarefulWin({ carefulWin: 1.5 }), null);
    assert.ok(multi.phases.every((p) => !p.allowLose) && !multi.allowLose, 'director không chủ động ép thua');
    const runs = (wins) => Array.from({ length: 30 }, (_, i) => fakeRun(i < wins ? 'WIN' : 'LOSE', GOOD, i < wins ? 1 : 0.5));
    const careful = byKey(T.scenarioFitness(runs(28), multi, 'CAREFUL', 'patient'));
    assert.deepStrictEqual([careful.outcome.pass, careful.outcome.threshold], [true, 0.9]);
    const weak = T.scenarioFitness(runs(24), multi, 'CAREFUL', 'patient');
    assert.strictEqual(byKey(weak).outcome.pass, false);
    const greedy = byKey(T.scenarioFitness(runs(10), multi, 'CAREFUL', 'greedy'));
    assert.deepStrictEqual([greedy.outcome.pass, greedy.outcome.info], [true, true]);
    // Cẩn thận thua quá ngưỡng → các sóng nhẹ đi.
    const plan = T.scenarioPhasePlan(multi);
    const start = plan.windows.map((w) => (w.kind === 'wave' ? 0.6 : 0));
    const next = H.plain(T.nextIntensities(plan, start, weak, weak, 'CAREFUL'));
    plan.windows.forEach((w, i) => { if (w.kind === 'wave') assert.ok(next[i] < start[i], 'sóng ' + i); });
    const lj = { maxBoxes: 4, cells: [{ itemsLayer: [{}, {}, {}] }] };
    const d = T.diagnoseTarget({ levelJson: lj, intensities: start, report: { unshapedWindows: [] }, fitness: { patient: weak, greedy: weak } }, multi, 'CAREFUL');
    assert.ok(d.find((x) => x.key === 'outcome'), 'có chẩn đoán kết cục');
});

test('Cẩn thận chờ shelf dễ đào trôi vào: khung 3x12 (nửa số shelf ngoài màn) gần như luôn thắng; bản cũ đào ngay thì thua nhiều hơn', () => {
    const E = H.loadEngine();
    const frames = require('../scripts/frames.cjs')(E, H);
    const fr = frames.frameOf('3x12', 3);
    frames.setViewportFor('3x12', fr);
    const lj = H.plain(E.genV3({ ids: 36, seed: 1, minBoxes: 2, maxBoxes: 6, depth: [3], boxSizes: [3], aab: [0.7, 0.5, 0.4] }, fr).levelJson);
    E.mapLevelIds(lj, H.plain(E.pickPoolIdsReuse(lj, { min: 1, max: 30 }, new (E.Registry.require('SeededRandom').SeededRandom)(1))));
    lj.maxBoxes = 4;
    const level = E.levelFromJson(lj);
    const multi = scen('multi_waves.json');
    const loses = () => Array.from({ length: 40 }, (_, i) => E.runScenario(level, multi, i + 1, { patient: true, easyBoxes: 3 }))
        .filter((r) => r.outcome !== 'WIN').length;
    const now = loses();
    E.setCarefulWaitDig(false);
    const old = loses();
    E.setCarefulWaitDig(true);
    assert.ok(now <= 1, 'chờ shelf dễ đào: thua ' + now + '/40');
    assert.ok(old >= now + 3, 'bản cũ thua ' + old + '/40, bản mới ' + now + '/40');
});

test('planWaveHits: đếm sóng theo cửa sổ trên lưới 2%, thấy khoảng nghỉ 10% mà lưới 10% bỏ sót', () => {
    // Bản multi_waves có sóng đầu [2, 3] (dưới mức sóng, tính là nghỉ) để cố định cửa sổ cho test.
    const raw = { ...scen('multi_waves.json'), phases: scen('multi_waves.json').phases.map((ph, i) => (i === 1 ? { ...ph, slotBand: [2, 3] } : ph)) };
    const plan = T.scenarioPhasePlan(raw);
    // Cửa sổ: nghỉ 0–0.35, sóng 0.35–0.55, nghỉ 0.55–0.65, sóng 0.65–0.88, nghỉ 0.88–1.
    const run = (restLow) => ({ maxFine: Array.from({ length: 50 }, (_, j) => {
        const c = (j + 0.5) / 50;
        if (c >= 0.4 && c < 0.55) return 3;          // đỉnh sóng 2 (tới hết cửa sổ)
        if (c >= 0.66 && c < 0.88) return 4;         // đỉnh sóng 3 (từ đầu cửa sổ)
        if (c >= 0.58 && c < 0.62) return restLow;   // nghỉ giữa
        return c >= 0.55 && c < 0.66 ? 3 : 1;
    }) });
    assert.strictEqual(plan.waveCount, 2);
    assert.strictEqual(T.planWaveHits(run(2), plan), 2);
    assert.strictEqual(T.planWaveHits(run(3), plan), 1, 'không xả về dưới mức sóng thì hai sóng là một');
    const lost = run(2); lost.maxFine = lost.maxFine.map((v, j) => (j >= 30 ? null : v)); // thua ở 0.6
    assert.strictEqual(T.planWaveHits(lost, plan), 1);
    // Lưới 10% cùng lượt: ô 0.5–0.6 và 0.6–0.7 đều có đỉnh >= 3 nên đếm cũ chỉ ra 1 sóng.
    const buckets = Array.from({ length: 10 }, (_, b) => Math.max(...run(2).maxFine.slice(b * 5, b * 5 + 5)));
    assert.deepStrictEqual(buckets.slice(4, 8), [3, 3, 4, 4]);
});

test('planSpawnStep: box định sẵn đi trước, bỏ box không dùng được; director tắt thì chỉ còn box định sẵn', () => {
    const goods = (ids) => () => ids.map((id) => ({ getId: () => id }));
    const shelf = (layers) => ({ getRemainingLayers: () => layers.map((ids) => ({ getGoods: goods(ids), getAllGoods: goods(ids) })) });
    const ctx = { shelves: [shelf([[5, 5, 5], [7, 7, 7]])], activeBoxes: [], lastCompletedBoxId: -1, progress: 0.5, boxSizes: [3] };
    const base = { ctx, slotGoodsIds: [], occupancy: 0, totalSlots: 5, rescueUsed: 0, rng: { pick: (a) => a[0] } };
    const queue = [{ id: 9, size: 3 }, { id: 5, size: 3 }, { id: 7, size: 3 }];
    const op = Steering.planSpawnStep({ ...base, config: null, openingQueue: queue });
    assert.deepStrictEqual(op.box, { id: 5, size: 3 });
    assert.strictEqual(op.opening, true);
    assert.deepStrictEqual(op.skipped, [{ id: 9, size: 3 }]);
    assert.deepStrictEqual(queue, [{ id: 7, size: 3 }]);
    const off = Steering.planSpawnStep({ ...base, config: null, openingQueue: [] });
    assert.strictEqual(off.box, null);
    assert.strictEqual(off.decision, null);
    const cfg = Types.parseScenarioConfig({ enabled: true, phases: [{ until: 1, slotBand: [0, 1], rescue: 'off' }] });
    const on = Steering.planSpawnStep({ ...base, config: cfg, openingQueue: [] });
    assert.strictEqual(on.opening, false);
    assert.ok(on.decision && [5, 7].includes(on.box.id));
});

test('scenarioFromCurve: đường cong mức/đến% thành pha; gộp mức trùng; sai dạng thì ném lỗi', () => {
    const raw = T.scenarioFromCurve('0/10, 2/25, 0/35, 4/55, 0/65, 4/88, 1/100', 'c');
    assert.deepStrictEqual(H.plain(raw.phases.map((p) => p.slotBand)), scen('multi_waves.json').phases.map((p) => p.slotBand));
    assert.strictEqual(raw.carefulWin, 0.9);
    assert.ok(Types.parseScenarioConfig(raw));
    assert.strictEqual(T.scenarioPhasePlan(raw).waveCount, 2);
    assert.strictEqual(T.scenarioPhasePlan(T.scenarioFromCurve('0/10, 3/25, 0/35, 4/55, 0/65, 4/88, 1/100')).waveCount, 3);
    assert.strictEqual(T.scenarioFromCurve('0/20, 0/40, 4/100').phases.length, 2);
    const lose = T.scenarioFromCurve('0/30, 5/100');
    assert.strictEqual(lose.carefulWin, undefined);
    assert.strictEqual(lose.phases[1].allowLose, true);
    assert.throws(() => T.scenarioFromCurve('3/50, 2/40, 0/100'), /tăng dần/);
    assert.throws(() => T.scenarioFromCurve('0/50'), /100%/);
    assert.throws(() => T.scenarioFromCurve('x'), /mức\/đến%/);
});

test('riskSlack của pha: thắng waveRiskSlack khi PUSH; vòng dò nới/giảm đúng sóng', () => {
    const cfg = (phaseSlack, slack) => Types.parseScenarioConfig({ enabled: true, pushTarget: 'projected', waveRiskSlack: slack,
        phases: [{ until: 1, slotBand: [3, 4], rescue: 'off', riskSlack: phaseSlack }] });
    assert.strictEqual(cfg(0).phases[0].riskSlack, undefined);
    assert.strictEqual(cfg(2).phases[0].riskSlack, 2);
    // Risk treo lớn nhất 2: pha nới 1 thì risk 2 (3 + 1 = 4) an toàn dù kịch bản không nới.
    assert.strictEqual(Steering.decideNextBox(pushInput(cfg(1))).chosen.id, 2);
    assert.strictEqual(Steering.decideNextBox(pushInput(cfg(undefined, undefined))).chosen.id, 1);
    const three = T.scenarioFromCurve('0/10, 3/25, 0/35, 4/55, 0/65, 4/88, 1/100');   // 3 cửa sổ sóng
    const plan = T.scenarioPhasePlan(three);
    const waves = plan.windows.map((w, i) => (w.kind === 'wave' ? i : -1)).filter((i) => i >= 0);
    const fit = (outcomePass, wavesPass, hit, loseEnds) => ({
        criteria: [{ key: 'outcome', pass: outcomePass }, { key: 'waves', pass: wavesPass }], windowHit: hit, loseEnds });
    const zero = plan.windows.map(() => 0);
    const hit = plan.windows.map((w, i) => (i === waves[0] ? 0.5 : w.kind === 'wave' ? 0.9 : null));
    const up = H.plain(T.nextSlack(zero, fit(true, false, hit, []), 'CAREFUL', plan));
    assert.deepStrictEqual(up, H.plain(zero.map((_, i) => (i === waves[0] ? 1 : 0))));
    const lostAt = plan.windows[waves[2]].from + 0.01;
    const down = H.plain(T.nextSlack(plan.windows.map(() => 1), fit(false, true, hit, [lostAt]), 'CAREFUL', plan));
    assert.deepStrictEqual(H.plain(down.filter((_, i) => waves.includes(i))), [1, 1, 0]);
    assert.strictEqual(T.nextSlack(zero, fit(true, true, hit, []), 'CAREFUL', plan), zero);
    const raw = H.plain(T.withRiskSlacks(three, plan, up));
    assert.deepStrictEqual(H.plain(raw.phases.map((p) => p.riskSlack || 0)), [0, 1, 0, 0, 0, 0, 0]);
});
