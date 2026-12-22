'use strict';
// Hạ tầng test chung cho tool và các module thuần của game.
// Chạy từ GoodJam_PlayableAds: node --test "tools/test/*.test.cjs" (cần TS_MODULE trỏ tới typescript@5.5.4).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const PROJECT = path.resolve(__dirname, '..', '..');
const SCRIPTS = path.join(PROJECT, 'assets', 'Scripts');
const BASELINE_REF = '4dde954b';
const BUILD_BRANCH = 'mahjong-jam/iGMJJ/PAIH/MasterMatch3x5';
const SEEDS = [1, 2, 3, 4, 5];
const DIRECTOR_MODULES = {
    SeededRandom: 'Modules/SeededRandom.ts',
    ScenarioTypes: 'Core/ScenarioTypes.ts',
    ScenarioSteering: 'Core/ScenarioSteering.ts',
    CostRiskEvaluator: 'Core/CostRiskEvaluator.ts',
};
const BATTERY_OPTIONS = {
    seeds: SEEDS, modes: ['viewport'], patient: true, easyBoxes: 3,
    easyStart: { untilProgress: 0.2, maxOcc: 2 },
};
// Trường mà kế hoạch box trộn thêm vào kết quả sim: bỏ đi khi so với engine gốc.
const NEW_RESULT_KEYS = ['spawnSizes', 'sizeFallbacks', 'warmupHit', 'warmupTotal', 'avgFine', 'maxFine', 'sizeHist', 'fineAvg', 'finePeak', 'openingSpawned', 'openingSkipped'];
const COLS_3X5 = 'assets/Datas/level_3x5_dx6_dy6_colsOdd5_even4_twoTriplets_obj.json';

function gitShow(ref, rel) {
    return execFileSync('git', ['show', ref + ':GoodJam_PlayableAds/' + rel],
        { cwd: PROJECT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

let ts = null;
function transpile(source) {
    if (!ts) ts = require(process.env.TS_MODULE || 'typescript');
    return ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
    }).outputText;
}

function transpileModules(ref) {
    const out = {};
    for (const [name, rel] of Object.entries(DIRECTOR_MODULES)) {
        const src = ref === 'worktree'
            ? fs.readFileSync(path.join(SCRIPTS, rel), 'utf8')
            : gitShow(ref, 'assets/Scripts/' + rel);
        out[name] = transpile(src);
    }
    return out;
}

/** Nạp engine.js (bản đang sửa hoặc bản ở một commit) vào vm riêng; overrides = { tênModule: mã JS }. */
function loadEngine({ ref = 'worktree', overrides = null } = {}) {
    const src = ref === 'worktree'
        ? fs.readFileSync(path.join(PROJECT, 'tools/src/engine.js'), 'utf8')
        : gitShow(ref, 'tools/src/engine.js');
    const ctx = vm.createContext({ console });
    vm.runInContext(src, ctx, { filename: 'engine.js@' + ref });
    const T = ctx.LevelTool;
    if (overrides) {
        for (const [name, code] of Object.entries(overrides)) T.Registry.setOverride(name, code, name + '.ts');
    }
    return T;
}

/** Nạp các file .ts thuần (không import 'cc') của assets/Scripts, dùng chung một cache module. */
function loadTsModules(relPaths) {
    const cache = new Map();
    const load = (file) => {
        if (cache.has(file)) return cache.get(file).exports;
        const mod = { exports: {} };
        cache.set(file, mod);
        const req = (spec) => {
            if (!spec.startsWith('.')) {
                throw new Error(path.relative(SCRIPTS, file) + ' import "' + spec + '": module thuần không được phụ thuộc thư viện ngoài');
            }
            return load(path.resolve(path.dirname(file), spec + '.ts'));
        };
        new Function('exports', 'require', 'module', transpile(fs.readFileSync(file, 'utf8')))(mod.exports, req, mod);
        return mod.exports;
    };
    return relPaths.map((rel) => load(path.join(SCRIPTS, rel)));
}

const plain = (x) => JSON.parse(JSON.stringify(x));
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(PROJECT, rel), 'utf8'));

let templateText = null;
/** Hai khung mẫu 6x6 / 7x6 nhúng trong level-designer.html ở commit gốc. */
function templates() {
    if (!templateText) {
        const html = gitShow(BASELINE_REF, 'tools/level-designer.html');
        templateText = /<script type="application\/json" id="data-templates">([\s\S]*?)<\/script>/.exec(html)[1];
    }
    return JSON.parse(templateText);
}

/** Level đồng nhất hợp lệ: box 3 (số món bội 3) và box 2 (số món bội 6, ghi "boxSize": 2 như file cũ). */
function uniformLevels() {
    const t = templates();
    return {
        'tpl-6x6': t['level-6x6.json'],
        'tpl-7x6': t['level-7x6.json'],
        DropFood: readJson('assets/Datas/DropFood.json'),
        'OCD1 box2': Object.assign(readJson('assets/Datas/OCD1.json'), { boxSize: 2 }),
        'cols-3x5 box2': Object.assign(readJson(COLS_3X5), { boxSize: 2 }),
    };
}

/** Cùng các level trên nhưng khai "boxSizes": [2, 3]; số món là bội của 3 nên vẫn hợp lệ. */
function mixedLevels() {
    const t = templates();
    const mixed = (raw) => Object.assign(raw, { boxSizes: [2, 3] });
    return {
        'tpl-6x6': mixed(t['level-6x6.json']),
        'tpl-7x6': mixed(t['level-7x6.json']),
        DropFood: mixed(readJson('assets/Datas/DropFood.json')),
        OCD1: mixed(readJson('assets/Datas/OCD1.json')),
        'cols-3x5': mixed(readJson(COLS_3X5)),
    };
}

function scenarios() {
    const dir = path.join(PROJECT, 'tools/src/scenarios');
    return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
        .map((f) => [f, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))]);
}

// Trường kịch bản mà engine gốc (BASELINE_REF) chưa biết.
const NEW_SCENARIO_KEYS = ['pushTarget', 'steerLoseAt', 'slots', 'waveRiskSlack'];
// riskSlack nằm trong từng pha: kịch bản mẫu không có nên parity không cần bỏ.

/**
 * Kịch bản để so parity với engine gốc: bỏ các trường mới (về hành vi mặc định 'peak', không chặn theo loseAt,
 * 5 slot) để vẫn so được đường lái cũ trên mọi kịch bản mẫu; trường mới có test riêng.
 */
function parityScenarios() {
    return scenarios().map(([file, raw]) => {
        const legacy = Object.assign({}, raw);
        NEW_SCENARIO_KEYS.forEach((k) => { delete legacy[k]; });
        return [file, legacy];
    });
}

/** Mục kịch bản cho runBattery, dựng như thẻ Kiểm tra level (calm/tension theo ui.js). onlyParity: chỉ kịch bản so parity được. */
function scenarioEntries(onlyParity) {
    return (onlyParity ? parityScenarios() : scenarios()).map(([file, raw]) => ({
        name: file,
        expect: /_lose/.test(file) ? 'LOSE' : 'WIN',
        calm: raw.phases.every((p) => (p.slotBand || [0, 0])[1] <= 1),
        tension: raw.phases.some((p) => (p.slotBand || [0, 0])[1] >= 3),
        raw,
    }));
}

function spawnIds(log) {
    return log.map((line) => /^spawn id (\d+)/.exec(line)).filter(Boolean).map((m) => Number(m[1]));
}

function stripKeys(x, keys) {
    if (Array.isArray(x)) x.forEach((v) => stripKeys(v, keys));
    else if (x && typeof x === 'object') {
        keys.forEach((k) => { delete x[k]; });
        Object.values(x).forEach((v) => stripKeys(v, keys));
    }
    return x;
}

/** Kết quả runBattery rút gọn để so hai engine: log chỉ giữ chuỗi id box, bỏ các trường mới. */
function batteryDigest(battery) {
    const b = plain(battery);
    b.scenarios.forEach((entry) => Object.values(entry.modes).forEach((m) => {
        m.base.spawnIds = spawnIds(m.base.log);
        delete m.base.log;
    }));
    return stripKeys(b, NEW_RESULT_KEYS);
}

module.exports = {
    PROJECT, SCRIPTS, BASELINE_REF, BUILD_BRANCH, SEEDS, DIRECTOR_MODULES, BATTERY_OPTIONS,
    transpile, transpileModules, loadEngine, loadTsModules, plain, templates,
    uniformLevels, mixedLevels, scenarios, parityScenarios, scenarioEntries, spawnIds, batteryDigest,
};
