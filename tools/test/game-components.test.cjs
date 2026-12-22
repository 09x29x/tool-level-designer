'use strict';
// Component game (BoxManager, ScenarioDirector) nạp từ .ts thật; 'cc' và các component khác là bản giả.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const H = require('./helpers.cjs');

const ts = require(process.env.TS_MODULE || 'typescript');
const [types, steering, random, costRisk] = H.loadTsModules(['Core/ScenarioTypes.ts', 'Core/ScenarioSteering.ts', 'Modules/SeededRandom.ts', 'Core/CostRiskEvaluator.ts']);

/** Nạp component dưới assets/Scripts; import không có trong stubs nhận {}. */
function loadComponent(rel, stubs) {
    const src = fs.readFileSync(path.join(H.SCRIPTS, rel), 'utf8');
    const js = ts.transpileModule(src, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, experimentalDecorators: true } }).outputText;
    // @property(...) trả về decorator; @property trần được gọi thẳng với (target, key) và phải trả undefined.
    const property = (...args) => (args.length > 1 ? undefined : () => {});
    const cc = Object.assign({ _decorator: { ccclass: () => (c) => c, property }, Component: class {} }, stubs.cc);
    const mod = { exports: {} };
    new Function('exports', 'require', 'module', js)(mod.exports, (spec) => (spec === 'cc' ? cc : stubs[spec] || {}), mod);
    return mod.exports;
}

/** tween giả: callback của .call() chạy ngay khi start(). */
function tween() {
    const calls = [];
    const t = { to: () => t, call: (fn) => { calls.push(fn); return t; }, start: () => { calls.forEach((fn) => fn()); return t; } };
    return t;
}
const goods = (id) => ({ getId: () => id });
function traySlot(item) {
    return { item, isFull() { return !!this.item; }, getGoods() { return this.item; }, reset() { this.item = null; } };
}
/** Như Box.add: box đầy thì bỏ qua món đưa vào. */
function fakeBox(size) {
    return {
        got: [], node: { setParent() {}, setPosition() {} },
        initialize(id) { this.id = id; }, getId() { return this.id; },
        add(g) { if (this.got.length < size) this.got.push(g); },
        isFull() { return this.got.length >= size; },
    };
}

test('box mới chỉ lấy từ khay đủ số món còn thiếu, món thừa ở lại khay', () => {
    // [kích cỡ box, số món item 7 trong khay]
    for (const [size, inTray] of [[2, 3], [1, 2], [3, 4], [3, 2]]) {
        const { BoxManager } = loadComponent('Core/BoxManager.ts', {
            cc: { Vec3: class {}, easing: {}, tween },
            './ScenarioTypes': types,
            './ScenarioDirector': { ScenarioDirector: { instance: null } },
            '../BoxDataFactory': { default: { getRandomBoxData: () => ({ id: 7, total: size }) } },
        });
        const bm = new BoxManager();
        const box = fakeBox(size);
        bm.getNewBox = () => box;
        bm.nodePositions = [{ children: [] }];
        bm._maxBoxes = 1;
        bm.slotManager = { freeSlots: [7, 5, 7, 7, 7].slice(0, inTray + 1).map((id) => traySlot(goods(id))) };
        bm.fill();
        const left = bm.slotManager.freeSlots.filter((s) => s.item && s.item.getId() === 7).length;
        assert.strictEqual(box.got.length, Math.min(size, inTray), 'box ' + size + ', khay có ' + inTray);
        assert.strictEqual(left, inTray - box.got.length, 'box ' + size + ', khay có ' + inTray + ': món thừa phải ở lại khay');
        assert.ok(bm.slotManager.freeSlots.some((s) => s.item && s.item.getId() === 5), 'món khác item không bị đụng');
    }
});

test('debug label của director hiện kích cỡ box được chọn và số lần dự phòng', (t) => {
    const { ScenarioDirector } = loadComponent('Core/ScenarioDirector.ts', {
        cc: { JsonAsset: class {}, Label: class {} },
        './ScenarioTypes': types,
        './ScenarioSteering': steering,
        '../Modules/SeededRandom': random,
    });
    // planSpawnStep (ScenarioSteering) gọi CostRiskEvaluator. Chỉ còn item 5 với box 3 trong khi phase chỉ cho box 2:
    // lượt nào cũng phải dự phòng.
    t.mock.method(costRisk.CostRiskEvaluator, 'evaluate', () => ({
        colors: [{ id: 5, size: 3, onShelves: 3, inSlots: 0, cost: 0, risk: 0, drain: 0, delta: 0 }], activeBoxRisks: [] }));
    const director = new ScenarioDirector();
    director.debugLabel = { string: '' };
    director.slotManager = { freeSlots: Array.from({ length: 7 }, () => ({ isFull: () => false })) };
    director.setExternalScenario({ enabled: true, name: 't', seed: 1, rescueTriggerAt: 4, rescueBudget: 2, allowLose: false,
        phases: [{ until: 1, slotBand: [0, 2], rescue: 'off', boxSizes: [2] }] });
    const ctx = { shelves: [], activeBoxes: [], lastCompletedBoxId: -1, progress: 0.5, boxSizes: [2, 3] };
    assert.deepStrictEqual(director.selectNextBox(ctx), { id: 5, size: 3 });
    director.selectNextBox(ctx);
    assert.match(director.debugLabel.string, /Chosen: id 5x3\b/);
    assert.match(director.debugLabel.string, /Fallback: 2\b/);
});

test('LevelLoader chọn nguồn config tutorial: mặc định đọc level, thiếu thì dùng scene, sai thì cảnh báo', (t) => {
    const { LevelLoader, ETutorialSource } = loadComponent('Core/LevelLoader.ts', {
        cc: { Vec2: class {}, Vec3: class {}, CCInteger: {}, JsonAsset: class {}, Node: class {}, Prefab: class {},
            Enum: (e) => e, ccenum: () => {} },
        './ScenarioTypes': types,
    });
    const warns = [];
    t.mock.method(console, 'warn', (m) => warns.push(m));
    const loader = new LevelLoader();
    loader.tutShelfIndex = 1; loader.indexTutGoods = 2; loader.tutorialBoxes = [{ goods: [], boxSize: 0 }];
    const cells = [{ itemsLayer: [{ items: [5, 0, 6] }] }, { itemsLayer: [{ items: [6, 6, 6] }] }];
    const fileTut = { tutShelfIndex: 0, indexTutGoods: 0, tutorialBoxes: [{ goods: [{ shelfIndex: 1, goodsIndex: 0 }], boxSize: 2 }] };
    const sceneTut = { tutShelfIndex: 1, indexTutGoods: 2, tutorialBoxes: [{ goods: [], boxSize: 0 }] };

    assert.strictEqual(loader.tutorialSource, ETutorialSource.LEVEL_DATA);
    assert.deepStrictEqual(H.plain(loader.resolveTutorialConfig({ cells, tutorial: fileTut })), fileTut);
    assert.deepStrictEqual(warns, []);
    assert.deepStrictEqual(H.plain(loader.resolveTutorialConfig({ cells })), sceneTut);         // level sau không dính level trước
    assert.deepStrictEqual(warns, []);                                                          // thiếu trường: không cảnh báo
    loader.tutorialSource = ETutorialSource.SCENE;
    assert.deepStrictEqual(H.plain(loader.resolveTutorialConfig({ cells, tutorial: fileTut })), sceneTut);
    loader.tutorialSource = ETutorialSource.LEVEL_DATA;
    assert.deepStrictEqual(H.plain(loader.resolveTutorialConfig({ cells, tutorial: { tutShelfIndex: 0, indexTutGoods: 1 } })), sceneTut);
    assert.strictEqual(warns.length, 2);                                                     // cảnh báo của parse + dùng scene
    warns.forEach((w) => assert.match(w, /^\[Tutorial\] /));

    const goodsOf = (ids) => ids.map((id) => (id ? { getId: () => id } : null));
    loader.nodeLevelParent = { children: [[5, 0, 6], [6, 6, 6]].map((ids) => ({ getComponent: () => ({ getGoods: () => goodsOf(ids) }) })) };
    loader.resolveTutorialConfig({ cells, tutorial: fileTut });
    assert.strictEqual(loader.getTutorialGoodsId(), 5);
    assert.deepStrictEqual(loader.resolveTutorialBoxes().map((p) => [p.id, p.goods.length, p.boxSize]), [[6, 1, 2]]);
});
