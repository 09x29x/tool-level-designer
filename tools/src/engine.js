/**
 * Engine của Level Designer — chạy được ở 3 môi trường: main thread, Web Worker, Node (parity test).
 *
 * Chứa:
 *  - Registry: hệ module CommonJS mini, nhúng snapshot 4 module logic game
 *    (CostRiskEvaluator, ScenarioSteering, ScenarioTypes, SeededRandom) và cho phép
 *    ghi đè bằng code dịch từ file .ts mới.
 *  - Sim: port 1:1 từ sim-verify/sim.ts (player model, viewport, buckets, leverage).
 *  - Tạo khung theo lưới (hàng × cột) + cấu hình từng lane: buildCustomFrame.
 *  - Generator v1: port gen-level.ts; thêm rải cặp, lệch số món nhẹ, xếp theo cell đang hiện.
 *  - Generator v3: port gen-level-v3.ts (chỉ khung cùng một trục).
 *  - Analyze: port từ sim-verify/analyze-level.ts.
 *  - Battery + chấm điểm xếp hạng: theo sim-verify/pick-best.ts, verdict theo docs 03-kiem-thu mục 1.6.
 */
(function (global) {
'use strict';

var SNAPSHOT = {
    date: '2026-11-17',
    note: 'Transpile tự động từ assets/Scripts (Modules/SeededRandom.ts, Core/ScenarioTypes.ts, Core/ScenarioSteering.ts, Core/CostRiskEvaluator.ts) bằng tools/scripts/embed-modules.cjs, nhánh mahjong-jam/develop, nguồn 4affc8815a',
};

// ═══════════════════════════ Module registry ═══════════════════════════

var Registry = {
    defaults: {},
    overrides: {},
    _cache: null,
    define: function (name, factory) { this.defaults[name] = factory; },
    setOverride: function (name, code, fileName, loadedAt) {
        this.overrides[name] = { code: code, fileName: fileName, loadedAt: loadedAt || new Date().toISOString() };
        this._cache = null;
    },
    clearOverride: function (name) { delete this.overrides[name]; this._cache = null; },
    clearAllOverrides: function () { this.overrides = {}; this._cache = null; },
    moduleNames: function () { return Object.keys(this.defaults); },
    require: function (name) {
        if (!this._cache) this._cache = {};
        if (this._cache[name]) return this._cache[name].exports;
        var mod = { exports: {} };
        this._cache[name] = mod;
        var self_ = this;
        var req = function (path) {
            var base = String(path).replace(/\\/g, '/').split('/').pop().replace(/\.(ts|js)$/, '');
            return self_.require(base);
        };
        var ov = this.overrides[name];
        if (ov) {
            var fn = new Function('exports', 'require', 'module', ov.code + '\n');
            fn(mod.exports, req, mod);
        } else {
            var factory = this.defaults[name];
            if (!factory) throw new Error('Không tìm thấy module: ' + name);
            factory(mod.exports, req);
        }
        return mod.exports;
    },
};

// ── BEGIN module nhúng (tools/scripts/embed-modules.cjs) ──

// ── SeededRandom (Modules/SeededRandom.ts) ──

Registry.define('SeededRandom', function (exports, require) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.SeededRandom = void 0;
    /**
     * RNG có seed (mulberry32) để tái lập kết quả khi test kịch bản.
     * Không truyền seed thì tự sinh seed ngẫu nhiên.
     */
    class SeededRandom {
        constructor(seed) {
            if (seed === undefined || seed === null || !isFinite(seed)) {
                seed = Math.floor(Math.random() * 0xffffffff);
            }
            this._state = seed >>> 0;
        }
        /** Trả về số thực trong [0, 1). */
        next() {
            this._state = (this._state + 0x6d2b79f5) >>> 0;
            let t = this._state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        }
        /** Trả về số nguyên trong [min, max]. */
        nextInt(min, max) {
            return Math.floor(this.next() * (max - min + 1)) + min;
        }
        /** Chọn ngẫu nhiên một phần tử trong mảng. */
        pick(list) {
            return list[Math.floor(this.next() * list.length)];
        }
    }
    exports.SeededRandom = SeededRandom;
});

// ── ScenarioTypes (Core/ScenarioTypes.ts) ──

Registry.define('ScenarioTypes', function (exports, require) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.DEFAULT_MAX_SPEED_MULTIPLIER = exports.DEFAULT_SHELF_SPEED = exports.WARMUP_BOX_SIZE = exports.SUPPORTED_BOX_SIZES = exports.DEFAULT_SCENARIO_SLOTS = void 0;
    exports.parseScenarioConfig = parseScenarioConfig;
    exports.scaleSlotValue = scaleSlotValue;
    exports.scaleScenarioToSlots = scaleScenarioToSlots;
    exports.parseLevelBoxSizes = parseLevelBoxSizes;
    exports.parseLevelMaxBoxes = parseLevelMaxBoxes;
    exports.parseLevelWarmupBoxes = parseLevelWarmupBoxes;
    exports.parseLevelOpeningBoxes = parseLevelOpeningBoxes;
    exports.takeOpeningBox = takeOpeningBox;
    exports.parseLevelTutorial = parseLevelTutorial;
    exports.isValidItemCount = isValidItemCount;
    exports.canSplit = canSplit;
    exports.chooseTutorialBoxSize = chooseTutorialBoxSize;
    exports.parseLevelShelfSpeed = parseLevelShelfSpeed;
    exports.checkLevelSimulation = checkLevelSimulation;
    /** Số free slot mặc định mà kịch bản được viết cho. */
    exports.DEFAULT_SCENARIO_SLOTS = 5;
    /**
     * Parse + validate config kịch bản từ JSON thô (JsonAsset hoặc customize config).
     * Trả về null nếu config không hợp lệ hoặc enabled = false.
     */
    function parseScenarioConfig(raw) {
        var _a, _b;
        if (!raw || typeof raw !== 'object') {
            return null;
        }
        const obj = raw;
        if (!obj.enabled) {
            return null;
        }
        if (!Array.isArray(obj.phases) || obj.phases.length === 0) {
            return null;
        }
        const phases = [];
        for (const rawPhase of obj.phases) {
            const phase = parsePhase(rawPhase);
            if (phase) {
                phases.push(phase);
            }
        }
        if (phases.length === 0) {
            return null;
        }
        phases.sort((a, b) => a.until - b.until);
        // Phase cuối luôn phủ đến hết trận
        phases[phases.length - 1].until = Math.max(phases[phases.length - 1].until, 1);
        const loseAt = toFiniteNumber(obj.loseAt);
        const slots = toFiniteNumber(obj.slots);
        const waveRiskSlack = toFiniteNumber(obj.waveRiskSlack);
        return {
            enabled: true,
            name: typeof obj.name === 'string' && obj.name ? obj.name : 'scenario',
            seed: toFiniteNumber(obj.seed),
            rescueTriggerAt: (_a = toFiniteNumber(obj.rescueTriggerAt)) !== null && _a !== void 0 ? _a : 4,
            rescueBudget: (_b = toFiniteNumber(obj.rescueBudget)) !== null && _b !== void 0 ? _b : -1,
            allowLose: !!obj.allowLose,
            pushTarget: obj.pushTarget === 'projected' ? 'projected' : 'peak',
            loseAt: loseAt !== undefined && loseAt > 0 && loseAt < 1 ? loseAt : undefined,
            steerLoseAt: obj.steerLoseAt === true,
            slots: slots !== undefined && Number.isInteger(slots) && slots >= 1 ? slots : exports.DEFAULT_SCENARIO_SLOTS,
            waveRiskSlack: waveRiskSlack !== undefined && Number.isInteger(waveRiskSlack) && waveRiskSlack >= 1 ? waveRiskSlack : undefined,
            phases,
        };
    }
    /** Một số slot viết cho refSlots, quy về totalSlots: làm tròn, kẹp trong [0, totalSlots]. */
    function scaleSlotValue(value, totalSlots, refSlots) {
        if (totalSlots <= 0 || refSlots <= 0 || totalSlots === refSlots) {
            return value;
        }
        return Math.max(0, Math.min(totalSlots, Math.round(value * totalSlots / refSlots)));
    }
    /**
     * Kịch bản quy về số free slot thật: slotBand và rescueTriggerAt nhân theo totalSlots / config.slots.
     * Cùng số slot (hoặc totalSlots <= 0) thì trả nguyên config, hành vi không đổi.
     */
    function scaleScenarioToSlots(config, totalSlots) {
        const ref = config.slots;
        if (totalSlots <= 0 || totalSlots === ref) {
            return config;
        }
        const scaled = Object.assign({}, config);
        scaled.slots = totalSlots;
        scaled.rescueTriggerAt = scaleSlotValue(config.rescueTriggerAt, totalSlots, ref);
        scaled.phases = config.phases.map(phase => {
            const copy = Object.assign({}, phase);
            copy.slotBand = [scaleSlotValue(phase.slotBand[0], totalSlots, ref), scaleSlotValue(phase.slotBand[1], totalSlots, ref)];
            return copy;
        });
        return scaled;
    }
    function parsePhase(raw) {
        var _a, _b;
        if (!raw || typeof raw !== 'object') {
            return null;
        }
        const obj = raw;
        const until = toFiniteNumber(obj.until);
        if (until === undefined || until <= 0) {
            return null;
        }
        let min = 0;
        let max = 0;
        if (Array.isArray(obj.slotBand)) {
            min = Math.max(0, Math.floor((_a = toFiniteNumber(obj.slotBand[0])) !== null && _a !== void 0 ? _a : 0));
            max = Math.max(0, Math.floor((_b = toFiniteNumber(obj.slotBand[1])) !== null && _b !== void 0 ? _b : min));
        }
        if (min > max) {
            [min, max] = [max, min];
        }
        const phase = {
            until: Math.min(until, 1),
            slotBand: [min, max],
            rescue: obj.rescue === 'auto' ? 'auto' : 'off',
        };
        if (typeof obj.allowLose === 'boolean') {
            phase.allowLose = obj.allowLose;
        }
        const riskSlack = toFiniteNumber(obj.riskSlack);
        if (riskSlack !== undefined && Number.isInteger(riskSlack) && riskSlack >= 1) {
            phase.riskSlack = riskSlack;
        }
        const list = obj.boxSizes;
        if (Array.isArray(list)) {
            const boxSizes = exports.SUPPORTED_BOX_SIZES.filter(s => list.includes(s));
            if (boxSizes.length > 0) {
                phase.boxSizes = boxSizes;
            }
        }
        return phase;
    }
    function toFiniteNumber(value) {
        const num = typeof value === 'string' ? parseFloat(value) : value;
        return typeof num === 'number' && isFinite(num) ? num : undefined;
    }
    //#region Kích cỡ box
    /** Kích cỡ box mà game và tool hỗ trợ. */
    exports.SUPPORTED_BOX_SIZES = [1, 2, 3];
    function isSupportedBoxSize(value) {
        return typeof value === 'number' && exports.SUPPORTED_BOX_SIZES.includes(value);
    }
    /**
     * Kích cỡ box của level: mảng boxSizes (1/2/3, bỏ trùng, tăng dần) -> boxSize -> [3].
     * Game (BoxManager) và tool (sim, thẻ Kiểm tra level) cùng đọc bằng hàm này.
     */
    function parseLevelBoxSizes(raw) {
        const warnings = [];
        const obj = (raw && typeof raw === 'object' ? raw : {});
        const list = obj.boxSizes;
        if (Array.isArray(list)) {
            const bad = list.filter(v => !isSupportedBoxSize(v));
            if (bad.length > 0) {
                warnings.push(`boxSizes có giá trị không hỗ trợ (${bad.join(', ')}), chỉ nhận 1, 2 và 3.`);
            }
            const sizes = exports.SUPPORTED_BOX_SIZES.filter(s => list.includes(s));
            if (sizes.length > 0) {
                return { sizes, warnings };
            }
            warnings.push('boxSizes không còn giá trị hợp lệ, xét tiếp boxSize.');
        }
        else if (list !== undefined) {
            warnings.push(`boxSizes = ${JSON.stringify(list)} không phải mảng (cần dạng [2, 3]), xét tiếp boxSize.`);
        }
        if (obj.boxSize !== undefined) {
            if (isSupportedBoxSize(obj.boxSize)) {
                return { sizes: [obj.boxSize], warnings };
            }
            warnings.push(`boxSize = ${obj.boxSize} không hỗ trợ, chỉ nhận 1, 2 và 3; dùng [3].`);
        }
        return { sizes: [3], warnings };
    }
    /**
     * Số box order tối đa cùng lúc của level (maxBoxes, số nguyên >= 1).
     * null: game dùng mọi vị trí box của scene, tool dùng 4.
     */
    function parseLevelMaxBoxes(raw) {
        const value = (raw && typeof raw === 'object' ? raw : {}).maxBoxes;
        if (value === undefined) {
            return { maxBoxes: null, warnings: [] };
        }
        if (typeof value === 'number' && Number.isInteger(value) && value >= 1) {
            return { maxBoxes: value, warnings: [] };
        }
        return { maxBoxes: null, warnings: [`maxBoxes = ${JSON.stringify(value)} không hợp lệ (cần số nguyên ≥ 1), bỏ qua.`] };
    }
    /** Kích cỡ box của các box làm quen đầu game. */
    exports.WARMUP_BOX_SIZE = 2;
    /**
     * Số box đầu game buộc là box 2 (warmupBoxes, số nguyên >= 0, tính cả box tutorial).
     * Chỉ có tác dụng khi kích cỡ của level (sizes) có box 2 và ít nhất một kích cỡ khác; không thì 0.
     */
    function parseLevelWarmupBoxes(raw, sizes) {
        const value = (raw && typeof raw === 'object' ? raw : {}).warmupBoxes;
        if (value === undefined || value === 0) {
            return { warmupBoxes: 0, warnings: [] };
        }
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
            return { warmupBoxes: 0, warnings: [`warmupBoxes = ${JSON.stringify(value)} không hợp lệ (cần số nguyên ≥ 0), bỏ qua.`] };
        }
        if (!sizes.includes(exports.WARMUP_BOX_SIZE) || sizes.length < 2) {
            return { warmupBoxes: 0, warnings: [`warmupBoxes chỉ dùng cho level có box ${exports.WARMUP_BOX_SIZE} trộn với kích cỡ khác (level đang là [${sizes.join(', ')}]), bỏ qua.`] };
        }
        return { warmupBoxes: value, warnings: [] };
    }
    /**
     * openingBoxes của level: mỗi phần tử { id: số nguyên >= 1, size: thuộc kích cỡ của level }.
     * Thiếu trường -> []. Phần tử sai bị bỏ kèm cảnh báo, các phần tử còn lại giữ thứ tự.
     */
    function parseLevelOpeningBoxes(raw, sizes) {
        const value = (raw && typeof raw === 'object' ? raw : {}).openingBoxes;
        if (value === undefined) {
            return { boxes: [], warnings: [] };
        }
        if (!Array.isArray(value)) {
            return { boxes: [], warnings: [`openingBoxes = ${JSON.stringify(value)} không phải mảng, bỏ qua.`] };
        }
        const boxes = [];
        const warnings = [];
        value.forEach((item, i) => {
            const id = item && typeof item === 'object' ? item.id : undefined;
            const size = item && typeof item === 'object' ? item.size : undefined;
            if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || sizes.indexOf(size) < 0) {
                warnings.push(`openingBoxes[${i}] = ${JSON.stringify(item)} cần id là số nguyên ≥ 1 và size thuộc [${sizes.join(', ')}], bỏ qua.`);
                return;
            }
            boxes.push({ id, size });
        });
        return { boxes, warnings };
    }
    /**
     * Lấy box định sẵn kế tiếp khỏi queue (queue bị rút dần). Box bị bỏ khi item đang có box mở hoặc cặp
     * (id, size) không có trong ứng viên (colors của CostRiskEvaluator: không đủ món hoặc phần còn lại không tách được thành box).
     */
    function takeOpeningBox(queue, activeIds, colors) {
        const skipped = [];
        while (queue.length > 0) {
            const next = queue.shift();
            const fits = activeIds.indexOf(next.id) < 0 && colors.some(c => c.id === next.id && c.size === next.size);
            if (fits) {
                return { box: next, skipped };
            }
            skipped.push(next);
        }
        return { box: null, skipped };
    }
    /**
     * Config tutorial của level (trường tutorial). cellsInGameOrder: cells đã theo thứ tự game (sau HandleData.sortData).
     * Thiếu trường -> null, không cảnh báo. Sai -> null kèm đúng một cảnh báo (lỗi đầu tiên).
     * Món đặt sẵn trỏ vào ô trống, trùng ô hoặc khác item vẫn nhận: resolveTutorialBoxes bỏ qua và cảnh báo lúc chạy.
     */
    function parseLevelTutorial(raw, cellsInGameOrder) {
        if (raw === undefined) {
            return { tutorial: null, warnings: [] };
        }
        const fail = (why) => ({ tutorial: null, warnings: [`tutorial: ${why}, bỏ qua.`] });
        const isIndex = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            return fail('không phải object');
        }
        const obj = raw;
        const shelf = obj.tutShelfIndex;
        const slot = obj.indexTutGoods;
        if (!isIndex(shelf) || shelf >= cellsInGameOrder.length) {
            return fail(`tutShelfIndex = ${JSON.stringify(shelf)} phải là số nguyên từ 0 đến ${cellsInGameOrder.length - 1}`);
        }
        if (!isIndex(slot) || slot > 2) {
            return fail(`indexTutGoods = ${JSON.stringify(slot)} phải là 0, 1 hoặc 2`);
        }
        const front = cellsInGameOrder[shelf].itemsLayer[0];
        if (!front || !front.items[slot]) {
            return fail(`shelf ${shelf} ô ${slot} là ô trống`);
        }
        const boxesRaw = obj.tutorialBoxes === undefined ? [] : obj.tutorialBoxes;
        if (!Array.isArray(boxesRaw)) {
            return fail('tutorialBoxes phải là mảng');
        }
        const tutorialBoxes = [];
        for (let i = 0; i < boxesRaw.length; i++) {
            const box = boxesRaw[i];
            if (!box || typeof box !== 'object') {
                return fail(`box ${i} phải là object`);
            }
            const goodsRaw = box.goods === undefined ? [] : box.goods;
            const boxSize = box.boxSize === undefined ? 0 : box.boxSize;
            if (!Array.isArray(goodsRaw)) {
                return fail(`box ${i}: goods phải là mảng`);
            }
            if (boxSize !== 0 && !isSupportedBoxSize(boxSize)) {
                return fail(`box ${i}: boxSize = ${JSON.stringify(boxSize)} phải là 0, 1, 2 hoặc 3`);
            }
            const goods = [];
            for (const ref of goodsRaw) {
                if (!ref || !isIndex(ref.shelfIndex) || !isIndex(ref.goodsIndex)) {
                    return fail(`box ${i}: món ${JSON.stringify(ref)} cần shelfIndex và goodsIndex là số nguyên ≥ 0`);
                }
                goods.push({ shelfIndex: ref.shelfIndex, goodsIndex: ref.goodsIndex });
            }
            tutorialBoxes.push({ goods, boxSize });
        }
        return { tutorial: { tutShelfIndex: shelf, indexTutGoods: slot, tutorialBoxes }, warnings: [] };
    }
    /** Luật data: số món n của một item chia hết cho ít nhất một kích cỡ box của level. */
    function isValidItemCount(n, sizes) {
        return sizes.some(s => n % s === 0);
    }
    /** n món tách được thành tổng các kích cỡ trong sizes (0 luôn tách được). */
    function canSplit(n, sizes) {
        const ok = [true];
        for (let i = 1; i <= n; i++) {
            ok[i] = sizes.some(s => i >= s && ok[i - s]);
        }
        return ok[n] === true;
    }
    /**
     * Kích cỡ box tutorial. requested (0 = tự chọn) hợp lệ khi thuộc sizes, lớn hơn số món đặt sẵn,
     * và item còn đủ món để phần còn lại chia được thành box. Sai thì tự chọn kích cỡ nhỏ nhất hợp lệ;
     * không có kích cỡ nào thì size = 0 (bỏ box tutorial).
     */
    function chooseTutorialBoxSize(requested, prefill, pool, sizes) {
        const fits = (s) => sizes.includes(s) && s > prefill && pool >= s && canSplit(pool - s, sizes);
        if (requested > 0 && fits(requested)) {
            return { size: requested, warning: null };
        }
        const reason = requested > 0
            ? `kích cỡ ${requested} không dùng được (cần thuộc [${sizes.join(', ')}], lớn hơn ${prefill} món đặt sẵn và để lại số món chia được thành box), `
            : '';
        const auto = sizes.find(fits);
        if (auto === undefined) {
            return { size: 0, warning: `${reason}không có kích cỡ nào hợp lệ cho ${prefill} món đặt sẵn (item còn ${pool} món), bỏ box tutorial này.` };
        }
        return { size: auto, warning: requested > 0 ? `${reason}chuyển sang tự chọn box ${auto}.` : null };
    }
    //#endregion
    //#region simulation
    /** Tốc độ shelf mặc định = hiện trạng game: speed của prefab MovingShelf và MovingShelf.maxSpeedMultiplier. */
    exports.DEFAULT_SHELF_SPEED = 50;
    exports.DEFAULT_MAX_SPEED_MULTIPLIER = 5;
    /**
     * Tốc độ shelf của level: shelfSpeed (tốc độ gốc, > 0) và maxSpeedMultiplier (hệ số lúc hết màn, >= 1).
     * Thiếu thì null (game dùng prefab, tool dùng ô ở bước 3); sai thì null kèm cảnh báo.
     * Tốc độ lúc chơi = shelfSpeed × (1 + tiến độ × (maxSpeedMultiplier − 1)).
     */
    function parseLevelShelfSpeed(raw) {
        const obj = (raw && typeof raw === 'object' ? raw : {});
        const warnings = [];
        const read = (key, value, min, strict) => {
            if (value === undefined) {
                return null;
            }
            if (typeof value === 'number' && isFinite(value) && (strict ? value > min : value >= min)) {
                return value;
            }
            warnings.push(`${key} = ${JSON.stringify(value)} không hợp lệ (cần số ${strict ? '>' : '>='} ${min}), bỏ qua.`);
            return null;
        };
        return {
            speed: read('shelfSpeed', obj.shelfSpeed, 0, true),
            maxMultiplier: read('maxSpeedMultiplier', obj.maxSpeedMultiplier, 1, false),
            warnings,
        };
    }
    /**
     * So những gì tool đã mô phỏng với giá trị thật của game: trường simulation, tốc độ shelf ghi trong level
     * (lệch khi game không dùng tốc độ của data) và trường scenario. Mỗi chỗ khác nhau một câu: tool dùng gì,
     * game là gì, sửa ở đâu. Level không có các trường này (level cũ, level làm tay) thì không so phần đó.
     */
    function checkLevelSimulation(raw, actual) {
        const level = (raw && typeof raw === 'object' ? raw : {});
        const out = [];
        const show = (v) => JSON.stringify(v);
        if (level.scenario !== undefined && !actual.director) {
            out.push('Level có kịch bản (trường scenario) nhưng ScenarioDirector.enableScenarioDirector đang tắt: game random box, không chạy theo kịch bản. Sửa: bật enableScenarioDirector trên scene.');
        }
        const speed = parseLevelShelfSpeed(raw);
        if (speed.speed !== null && actual.shelfSpeed !== null && speed.speed !== actual.shelfSpeed) {
            out.push(`Tốc độ shelf: level ghi ${speed.speed}, game đang dùng ${actual.shelfSpeed}. Sửa: bật LevelLoader.useDataShelfSpeed để dùng tốc độ của level, hoặc đặt "Tốc độ shelf" ở bước 3 của tool = ${actual.shelfSpeed} rồi tạo lại level.`);
        }
        if (speed.maxMultiplier !== null && actual.shelfSpeed !== null && speed.maxMultiplier !== actual.maxSpeedMultiplier) {
            out.push(`Hệ số tăng tốc shelf cuối màn: level ghi ${speed.maxMultiplier}, game đang dùng ${actual.maxSpeedMultiplier}. Sửa: bật LevelLoader.useDataShelfSpeed, hoặc đặt "Hệ số tăng tốc cuối màn" ở bước 3 của tool = ${actual.maxSpeedMultiplier} rồi tạo lại level.`);
        }
        if (level.simulation === undefined) {
            return out;
        }
        if (!level.simulation || typeof level.simulation !== 'object' || Array.isArray(level.simulation)) {
            out.push(`simulation = ${show(level.simulation)} không phải object, không so được thông số mô phỏng. Sửa: tải lại level từ tool.`);
            return out;
        }
        const sim = level.simulation;
        const check = (key, ok, label, game, fix) => {
            const value = sim[key];
            if (value === undefined) {
                return;
            }
            if (!ok(value)) {
                out.push(`simulation.${key} = ${show(value)} sai kiểu, bỏ qua. Sửa: tải lại level từ tool.`);
                return;
            }
            if (value !== game) {
                out.push(`${label}: tool mô phỏng với ${show(value)}, game đang là ${show(game)}. Sửa: ${fix}`);
            }
        };
        check('freeSlots', v => typeof v === 'number' && isFinite(v), 'Số free slot', actual.freeSlots, `đặt "Số free slot" ở bước 3 của tool = ${actual.freeSlots} rồi tạo lại level, hoặc sửa số FreeSlot của SlotManager trên scene.`);
        check('tutorial', v => typeof v === 'boolean', 'Tutorial', actual.tutorial, actual.tutorial
            ? 'TutorialController.enableTut đang bật nên game chạy tutorial theo config scene: tắt enableTut, hoặc thêm tutorial ở bước 2 của tool rồi tạo lại level.'
            : 'TutorialController.enableTut đang tắt nên tutorial của level bị bỏ: bật enableTut trên scene.');
        return out;
    }
    //#endregion
});

// ── ScenarioSteering (Core/ScenarioSteering.ts) ──

Registry.define('ScenarioSteering', function (exports, require) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.ESteerMode = void 0;
    exports.resolvePhase = resolvePhase;
    exports.pickCandidates = pickCandidates;
    exports.decideNextBox = decideNextBox;
    exports.planSpawnStep = planSpawnStep;
    const CostRiskEvaluator_1 = require("./CostRiskEvaluator");
    const ScenarioTypes_1 = require("./ScenarioTypes");
    /**
     * Logic lái tension thuần (không phụ thuộc engine 'cc') để ScenarioDirector
     * trong game và script simulation dùng chung, tránh lệch hành vi.
     */
    /** Chế độ lái tension tại một lần spawn box. */
    var ESteerMode;
    (function (ESteerMode) {
        /** Occupancy thấp hơn band -> ép đào (kéo tension lên bandMax). */
        ESteerMode["PUSH"] = "push";
        /** Occupancy trong band -> giữ ổn định. */
        ESteerMode["NEUTRAL"] = "neutral";
        /** Occupancy cao hơn band -> kéo tension xuống bandMin. */
        ESteerMode["RELEASE"] = "release";
        /** Xả slot tối đa (phase rescue hoặc khẩn cấp khi không còn lựa chọn an toàn). */
        ESteerMode["RESCUE"] = "rescue";
    })(ESteerMode || (exports.ESteerMode = ESteerMode = {}));
    function resolvePhase(config, progress) {
        for (const phase of config.phases) {
            if (progress < phase.until) {
                return phase;
            }
        }
        return config.phases[config.phases.length - 1];
    }
    /**
     * Ứng viên cho box mới: bỏ item đang có box mở, rồi giới hạn kích cỡ theo phase.boxSizes
     * (giao với kích cỡ của level); warmup = true thì chỉ cho box 2, đè lên phase.boxSizes.
     * Giới hạn làm hết ứng viên thì dùng lại toàn bộ (sizeFallback = true).
     */
    function pickCandidates(colors, activeIds, phase, sizes, warmup = false) {
        const base = colors.filter(ev => activeIds.indexOf(ev.id) < 0);
        const wanted = warmup ? [ScenarioTypes_1.WARMUP_BOX_SIZE] : (phase && phase.boxSizes ? phase.boxSizes : []);
        const allowed = wanted.filter(s => sizes.includes(s));
        if (allowed.length === 0 || allowed.length === sizes.length) {
            return { candidates: base, sizeFallback: false };
        }
        const limited = base.filter(ev => allowed.includes(ev.size));
        if (limited.length === 0 && base.length > 0) {
            return { candidates: base, sizeFallback: true };
        }
        return { candidates: limited, sizeFallback: false };
    }
    /**
     * Chọn item và kích cỡ cho box mới.
     *
     * Hai lớp quyết định:
     * 1. Lọc an toàn (khi kịch bản không cho thua), 2 tầng:
     *    - projected = occupancy - drain + risk của ứng viên <= totalSlots - 1:
     *      theo đuổi riêng box này không bao giờ tự ép player vượt ngưỡng thua;
     *    - projected + risk treo <= totalSlots - 1: risk treo là tổng 2 risk lớn nhất
     *      của box active ('peak'), hoặc chỉ risk lớn nhất ('projected', đổi lấy sóng
     *      cao hơn; player đào xen kẽ nhiều box có thể thua).
     *    Không còn ứng viên an toàn -> chuyển xả khẩn cấp (không tốn budget).
     * 2. Steering bám band: push/release chọn ứng viên có projected gần
     *    bandMax nhất, neutral giữ nguyên, rescue xả tối đa.
     */
    function decideNextBox(input) {
        var _a, _b, _c, _d, _e, _f;
        const { config, phase, occupancy, totalSlots, candidates, activeBoxRisks, lastCompletedBoxId, rescueUsed, rng, progress } = input;
        // Phase có thể override allowLose toàn cục (vd: chỉ mở cửa thua ở đợt sóng cuối).
        // steerLoseAt: chưa tới loseAt thì chưa cho thua, để người chơi thua sát mốc thay vì sớm hơn.
        const beforeLoseAt = config.steerLoseAt && config.loseAt !== undefined && typeof progress === 'number' && progress < config.loseAt;
        const allowLose = ((_a = phase.allowLose) !== null && _a !== void 0 ? _a : config.allowLose) && !beforeLoseAt;
        // Tension riêng của ứng viên nếu player theo đuổi box này
        const projectedOf = (ev) => occupancy - ev.drain + ev.risk;
        // Risk treo của các box active: player thường chỉ đào dở dang tối đa ~2 box
        // trước khi có box hoàn thành, nên lấy tổng 2 risk lớn nhất. Tổng tất cả
        // quá bi quan (director không dám đẩy tension), max đơn lẻ quá lạc quan
        // (thua oan khi player đào xen kẽ).
        const sortedRisks = [...activeBoxRisks].sort((a, b) => b - a);
        const pendingRisk = ((_b = sortedRisks[0]) !== null && _b !== void 0 ? _b : 0) + ((_c = sortedRisks[1]) !== null && _c !== void 0 ? _c : 0);
        const peakOf = (ev) => projectedOf(ev) + pendingRisk;
        // Xác định mode + target theo band của phase
        const [bandMin, bandMax] = phase.slotBand;
        let mode;
        let target;
        let rescueConsumed = false;
        if (!allowLose && totalSlots > 0 && occupancy >= totalSlots - 1) {
            // Guard chống thua oan: sát ngưỡng thua thì luôn xả, không tốn budget
            mode = ESteerMode.RESCUE;
            target = bandMin;
        }
        else if (phase.rescue === 'auto'
            && occupancy >= config.rescueTriggerAt
            && (config.rescueBudget < 0 || rescueUsed < config.rescueBudget)) {
            mode = ESteerMode.RESCUE;
            target = bandMin;
            rescueConsumed = true;
        }
        else if (occupancy < bandMin) {
            mode = ESteerMode.PUSH;
            target = bandMax;
        }
        else if (occupancy > bandMax) {
            mode = ESteerMode.RELEASE;
            target = bandMax;
        }
        else {
            mode = ESteerMode.NEUTRAL;
            target = occupancy;
        }
        if (candidates.length === 0) {
            return { mode, target, chosen: null, peak: occupancy, rescueConsumed: false };
        }
        // Kịch bản không cho thua -> loại lựa chọn có thể ép player vượt ngưỡng thua.
        // Nếu không còn lựa chọn an toàn nào thì chuyển sang xả khẩn cấp (không tốn budget).
        let pool = candidates;
        if (!allowLose && totalSlots > 0) {
            // peak <= totalSlots - 1: chạm đủ totalSlots là thua ngay lập tức,
            // nên worst-case phải chừa lại ít nhất 1 slot trống.
            // 'projected' chỉ cộng risk treo lớn nhất: risk nhảy bậc ~3 mỗi lớp nên cộng 2 risk
            // treo loại hết box khó và sóng không thành hình (đo 2026-11-02, khung 6x6).
            // riskSlack của phase / waveRiskSlack của kịch bản (tool dò theo level): khi PUSH trừ bớt risk treo —
            // người chơi cẩn thận ít khi phải ăn hết risk treo.
            const slack = mode === ESteerMode.PUSH ? ((_e = (_d = phase.riskSlack) !== null && _d !== void 0 ? _d : config.waveRiskSlack) !== null && _e !== void 0 ? _e : 0) : 0;
            const safetyPending = Math.max(0, (config.pushTarget === 'projected' ? ((_f = sortedRisks[0]) !== null && _f !== void 0 ? _f : 0) : pendingRisk) - slack);
            const safe = candidates.filter(ev => projectedOf(ev) <= totalSlots - 1 && projectedOf(ev) + safetyPending <= totalSlots - 1);
            if (safe.length > 0) {
                pool = safe;
            }
            else {
                mode = ESteerMode.RESCUE;
                target = 0;
                rescueConsumed = false;
            }
        }
        // PUSH dàn risk vừa phải lên nhiều box thay vì dồn 1 box risk lớn:
        // 1 box risk lớn player có thể trì hoãn (làm box dễ trước) -> tension không
        // thành hình; nhiều box cùng bắt đào thì kiểu gì cũng phải ăn junk.
        const pushRiskCap = Math.max(1, Math.floor((totalSlots - 1) / 2));
        const keyOf = (ev) => {
            const completedPenalty = ev.id === lastCompletedBoxId ? 1 : 0;
            const projected = projectedOf(ev);
            switch (mode) {
                case ESteerMode.RESCUE:
                    // Giải phóng nhiều slot nhất, rồi mới tới risk thấp
                    return [-ev.drain, ev.risk, completedPenalty];
                case ESteerMode.PUSH:
                    // Kéo peak (gồm cả risk đang treo) lên sát target bằng các box
                    // risk 1..cap: risk dàn đều nhiều box mới materialize thành
                    // tension thật; box risk 0 hoặc risk quá lớn xếp sau
                    return [
                        ev.risk === 0 || ev.risk > pushRiskCap ? 1 : 0,
                        // 'projected' bỏ pendingRisk: rủi ro treo ít khi thành rác thật nên không tính vào mục tiêu
                        Math.abs((config.pushTarget === 'projected' ? projectedOf(ev) : peakOf(ev)) - target),
                        -ev.cost,
                        completedPenalty,
                    ];
                case ESteerMode.RELEASE:
                    // Hạ tension về lại trong band, ưu tiên xả nhiều
                    return [Math.abs(projected - target), -ev.drain, ev.risk, completedPenalty];
                case ESteerMode.NEUTRAL:
                default:
                    // Giữ occupancy ổn định, ưu tiên risk thấp
                    return [Math.abs(projected - target), ev.risk, completedPenalty];
            }
        };
        let bestKey = null;
        let best = [];
        for (const candidate of pool) {
            const key = keyOf(candidate);
            const cmp = bestKey === null ? -1 : compareKeys(key, bestKey);
            if (cmp < 0) {
                bestKey = key;
                best = [candidate];
            }
            else if (cmp === 0) {
                best.push(candidate);
            }
        }
        const chosen = best.length === 1 ? best[0] : rng.pick(best);
        return { mode, target, chosen, peak: peakOf(chosen), rescueConsumed };
    }
    function compareKeys(a, b) {
        const length = Math.min(a.length, b.length);
        for (let i = 0; i < length; i++) {
            if (a[i] !== b[i]) {
                return a[i] - b[i];
            }
        }
        return a.length - b.length;
    }
    /**
     * Một lần sinh box, dùng chung cho BoxManager/ScenarioDirector trong game và mô phỏng của tool:
     * box định sẵn còn dùng được đi trước, sau đó director chọn theo kịch bản.
     */
    function planSpawnStep(input) {
        const { config, ctx } = input;
        const evaluation = CostRiskEvaluator_1.CostRiskEvaluator.evaluate(ctx.shelves, input.slotGoodsIds, ctx.activeBoxes, ctx.boxSizes);
        const activeIds = ctx.activeBoxes.map(box => box.id);
        const step = { box: null, opening: false, skipped: [], decision: null, phase: null, candidates: [], sizeFallback: false };
        if (input.openingQueue.length > 0) {
            const op = (0, ScenarioTypes_1.takeOpeningBox)(input.openingQueue, activeIds, evaluation.colors);
            step.skipped = op.skipped;
            if (op.box) {
                step.box = { id: op.box.id, size: op.box.size };
                step.opening = true;
                return step;
            }
        }
        if (!config) {
            return step;
        }
        step.phase = resolvePhase(config, ctx.progress);
        const pick = pickCandidates(evaluation.colors, activeIds, step.phase, ctx.boxSizes, !!ctx.warmup);
        step.candidates = pick.candidates;
        step.sizeFallback = pick.sizeFallback;
        step.decision = decideNextBox({
            config,
            phase: step.phase,
            occupancy: input.occupancy,
            totalSlots: input.totalSlots,
            candidates: pick.candidates,
            activeBoxRisks: evaluation.activeBoxRisks,
            lastCompletedBoxId: ctx.lastCompletedBoxId,
            rescueUsed: input.rescueUsed,
            rng: input.rng,
            progress: ctx.progress,
        });
        if (step.decision.chosen) {
            step.box = { id: step.decision.chosen.id, size: step.decision.chosen.size };
        }
        return step;
    }
    //#endregion
});

// ── CostRiskEvaluator (Core/CostRiskEvaluator.ts) ──

Registry.define('CostRiskEvaluator', function (exports, require) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.CostRiskEvaluator = void 0;
    const ScenarioTypes_1 = require("./ScenarioTypes");
    /**
     * Đánh giá Cost/Risk từng item từ trạng thái live của shelves + free slots.
     *
     * Model: để lấy goods ở layer d của một shelf phải dọn sạch mọi layer 0..d-1
     * của shelf đó. Item dọn ra nếu khớp box active (hoặc cùng id box sắp spawn)
     * thì bay vào box, ngược lại chiếm một free slot (risk).
     *
     * Xấp xỉ v1: chọn goods "rẻ nhất" theo greedy (ít item chắn nhất); blocker
     * khớp box active được coi là luôn còn chỗ trong box đó; blockers của các box
     * khác nhau không khấu trừ phần dùng chung.
     */
    class CostRiskEvaluator {
        /**
         * @param shelves Tất cả shelf của level (lấy từ LevelLoader.getShelves()).
         * @param slotGoodsIds Id của goods đang nằm trong free slot (mỗi goods một phần tử).
         * @param activeBoxes Các box đang active kèm số goods còn thiếu.
         * @param boxSizes Kích cỡ box của level, tăng dần (số `n` được coi là `[n]`).
         */
        static evaluate(shelves, slotGoodsIds, activeBoxes, boxSizes = 3) {
            // Quét id goods còn lại theo từng shelf, index 0 = currentLayer (ngoài cùng)
            const layerIdsByShelf = shelves.map(shelf => {
                if (!shelf || !shelf.getRemainingLayers) {
                    return [];
                }
                return shelf.getRemainingLayers().map(layer => layer.getAllGoods()
                    .map(good => CostRiskEvaluator.getGoodsId(good))
                    .filter(id => id > 0));
            });
            // Gom vị trí goods theo id
            const entriesByColor = new Map();
            layerIdsByShelf.forEach((layers, shelfIndex) => {
                let ahead = 0;
                layers.forEach((ids, depth) => {
                    ids.forEach(id => {
                        let list = entriesByColor.get(id);
                        if (!list) {
                            list = [];
                            entriesByColor.set(id, list);
                        }
                        list.push({ shelfIndex, depth, blockersAhead: ahead });
                    });
                    ahead += ids.length;
                });
            });
            const slotCountById = new Map();
            slotGoodsIds.forEach(id => {
                slotCountById.set(id, (slotCountById.get(id) || 0) + 1);
            });
            const activeSet = new Set(activeBoxes.map(box => box.id));
            // Risk còn lại của từng box active: goods trong slot KHÔNG tự bay vào
            // box active (chỉ được hút lúc spawn box mới), nên needed = remaining từ shelf.
            const activeBoxRisks = activeBoxes.map(box => CostRiskEvaluator.computeDigCost(box.id, box.remaining, layerIdsByShelf, entriesByColor, activeSet).risk);
            const sizes = Array.isArray(boxSizes) ? boxSizes : [boxSizes];
            const colors = [];
            // Dùng Array.from(...).concat thay vì spread trực tiếp Map iterator: khi build hạ
            // cấp xuống ES5 (không bật downlevelIteration), `[...map.keys()]` bị dịch sai
            // (nhét nguyên iterator object vào mảng thay vì trải phần tử), khiến allColorIds
            // gần như rỗng và không box nào được chọn.
            const allColorIds = new Set(Array.from(entriesByColor.keys()).concat(Array.from(slotCountById.keys())));
            allColorIds.forEach(id => {
                const entries = entriesByColor.get(id) || [];
                const inSlots = slotCountById.get(id) || 0;
                const pool = entries.length + inSlots;
                // Mỗi kích cỡ là một ứng viên riêng; bỏ kích cỡ không đủ món hoặc để lại phần không chia được thành box.
                sizes.forEach(size => {
                    if (pool < size || !(0, ScenarioTypes_1.canSplit)(pool - size, sizes)) {
                        return;
                    }
                    const drain = Math.min(inSlots, size);
                    const { cost, risk } = CostRiskEvaluator.computeDigCost(id, size - drain, layerIdsByShelf, entriesByColor, activeSet);
                    colors.push({ id, size, onShelves: entries.length, inSlots, cost, risk, drain, delta: risk - drain });
                });
            });
            return { colors, activeBoxRisks };
        }
        /**
         * Chi phí đào để gom `needed` goods có id `id` từ shelf:
         * chọn greedy các goods ít bị chắn nhất, blockers union theo shelf.
         */
        static computeDigCost(id, needed, layerIdsByShelf, entriesByColor, activeSet) {
            if (needed <= 0) {
                return { cost: 0, risk: 0 };
            }
            const entries = entriesByColor.get(id) || [];
            if (entries.length === 0) {
                return { cost: 0, risk: 0 };
            }
            // Sắp theo depth trước (player đào chỗ goods lộ ra sớm nhất), rồi mới tới số blocker
            const sorted = [...entries].sort((a, b) => a.depth - b.depth || a.blockersAhead - b.blockersAhead);
            const selected = sorted.slice(0, Math.min(needed, sorted.length));
            // Union blocker theo shelf: chỉ cần dọn tới độ sâu lớn nhất được chọn trên shelf đó
            const maxDepthByShelf = new Map();
            selected.forEach(entry => {
                const current = maxDepthByShelf.get(entry.shelfIndex);
                maxDepthByShelf.set(entry.shelfIndex, current === undefined ? entry.depth : Math.max(current, entry.depth));
            });
            let cost = 0;
            let risk = 0;
            maxDepthByShelf.forEach((maxDepth, shelfIndex) => {
                const layers = layerIdsByShelf[shelfIndex];
                for (let depth = 0; depth < maxDepth; depth++) {
                    for (const blockerId of layers[depth]) {
                        if (blockerId === id) {
                            continue; // cùng id -> bay vào box, không phải cost
                        }
                        cost++;
                        if (!activeSet.has(blockerId)) {
                            risk++; // không có box nhận -> chiếm free slot
                        }
                    }
                }
            });
            return { cost, risk };
        }
        static getGoodsId(good) {
            const goods = good;
            return goods && typeof goods.getId === 'function' ? goods.getId() : 0;
        }
    }
    exports.CostRiskEvaluator = CostRiskEvaluator;
});

// ── END module nhúng ──

// ═══════════════════════════ Level helpers ═══════════════════════════

var SHELF_SPEED = 1.5; // mọi level thật đều 1.5; sim không đọc field này (docs 04 mục 10.3)
var POS_X_UNIT = 75;
var POS_Y_UNIT = 80; // LevelLoader.ts: new Vec3(posX * 75, posY * 80, 0)
var MOVE_LEFT_TO_RIGHT = 2;
var MOVE_RIGHT_TO_LEFT = 3;
var MOVE_BOTTOM_TO_TOP = 4;
var MOVE_TOP_TO_BOTTOM = 5;

/**
 * Port loadLevel của sim.ts: raw level JSON -> { items, geom, loopSpan }.
 * Mở rộng so với sim.ts CLI: nhận cả moveType dọc (4/5) và đứng yên (0).
 *
 * Chu vi wrap tính THEO TỪNG LANE cho cả hai trục, đúng như game:
 * MovingShelf.getLaneShelves() gom shelf cùng moveType + cùng toạ độ trục vuông góc,
 * rồi calculateLoopSpan() = (max - min) + spacing TRUNG BÌNH của lane đó, và trả về 0
 * khi lane có dưới 2 shelf (wrapAround() thoát sớm -> shelf đó trôi đi vĩnh viễn).
 *
 * Trước đây trục ngang dùng một loopSpan chung tính từ toàn bộ posX. Với khung đầy và
 * thẳng hàng thì hai cách trùng nhau, nhưng khung lệch (hàng ít cell hơn) hoặc khung
 * so le (hàng chạy phải và hàng chạy trái lệch một vạch lưới — ví dụ
 * "assets/Datas/5 hang 25 item v2.json": lane thật 2700, cách cũ ra 3150) thì sai
 * trên mọi lane mà không có guard nào bắt được.
 */
/** Kích cỡ box của level, tăng dần — cùng hàm parseLevelBoxSizes mà game (BoxManager) dùng. */
function levelBoxSizes(raw) { return Registry.require('ScenarioTypes').parseLevelBoxSizes(raw).sizes; }

function levelFromJson(raw) {
    var cells = raw.cells;
    var items = cells.map(function (cell) {
        return cell.itemsLayer.map(function (layer) {
            return layer.items.filter(function (id) { return id !== 0; });
        });
    });
    var geom = cells.map(function (cell) {
        var mt = cell.moveType;
        var axis = (mt === MOVE_LEFT_TO_RIGHT || mt === MOVE_RIGHT_TO_LEFT) ? 'h'
            : (mt === MOVE_BOTTOM_TO_TOP || mt === MOVE_TOP_TO_BOTTOM) ? 'v'
                : 'none';
        return {
            axis: axis,
            moveType: mt,
            baseX: cell.posX * POS_X_UNIT,
            baseY: cell.posY * POS_Y_UNIT,
            dir: axis === 'h' ? (mt === MOVE_LEFT_TO_RIGHT ? 1 : -1)
                : axis === 'v' ? (mt === MOVE_BOTTOM_TO_TOP ? 1 : -1)
                    : 0,
            hLoopSpan: 0,
            vLoopSpan: 0,
        };
    });
    // Chu vi vòng lặp của một lane, đúng MovingShelf.calculateLoopSpan:
    // dưới 2 shelf -> 0 (không wrap); còn lại (max - min) + spacing trung bình.
    var spanOfLane = function (values) {
        if (values.length < 2) return 0;
        var sorted = values.slice().sort(function (a, b) { return a - b; });
        var spacingSum = 0;
        for (var i = 1; i < sorted.length; i++) spacingSum += sorted[i] - sorted[i - 1];
        return (sorted[sorted.length - 1] - sorted[0]) + spacingSum / (sorted.length - 1);
    };
    // Gom lane theo cách của MovingShelf.getLaneShelves: cùng moveType, cùng toạ độ
    // trục vuông góc (ngang -> cùng baseY; dọc -> cùng baseX).
    var lanes = new Map();
    geom.forEach(function (g) {
        if (g.axis !== 'h' && g.axis !== 'v') return;
        var key = g.moveType + ':' + (g.axis === 'h' ? g.baseY : g.baseX);
        if (!lanes.has(key)) lanes.set(key, []);
        lanes.get(key).push(g);
    });
    lanes.forEach(function (lane) {
        var isH = lane[0].axis === 'h';
        var span = spanOfLane(lane.map(function (g) { return isH ? g.baseX : g.baseY; }));
        lane.forEach(function (g) {
            if (isH) g.hLoopSpan = span;
            else g.vLoopSpan = span;
        });
    });
    // loopSpan cấp level vẫn được giữ để tương thích (visibilityProfile/v3 dùng làm
    // chu vi lấy mẫu): lấy lane ngang dài nhất, không có thì lane dọc dài nhất.
    var spans = [];
    geom.forEach(function (g) {
        if (g.axis === 'h' && g.hLoopSpan > 0) spans.push(g.hLoopSpan);
        else if (g.axis === 'v' && g.vLoopSpan > 0) spans.push(g.vLoopSpan);
    });
    var loopSpan = spans.length ? Math.max.apply(null, spans) : 0;
    var types = Registry.require('ScenarioTypes');
    var sizes = types.parseLevelBoxSizes(raw);
    var maxBoxes = types.parseLevelMaxBoxes(raw);
    var warmup = types.parseLevelWarmupBoxes(raw, sizes.sizes);
    // ScenarioTypes.ts cũ thả ở thẻ Code game chưa có openingBoxes: coi như không có.
    var opening = types.parseLevelOpeningBoxes ? types.parseLevelOpeningBoxes(raw, sizes.sizes) : { boxes: [], warnings: [] };
    var speed = types.parseLevelShelfSpeed ? types.parseLevelShelfSpeed(raw) : { speed: null, maxMultiplier: null, warnings: [] };
    return {
        shelfSpeed: speed.speed, maxSpeedMultiplier: speed.maxMultiplier, shelfSpeedWarnings: speed.warnings,
        items: items, geom: geom, loopSpan: loopSpan,
        boxSizes: sizes.sizes, boxSizeWarnings: sizes.warnings,
        maxBoxes: maxBoxes.maxBoxes, maxBoxWarnings: maxBoxes.warnings,
        warmupBoxes: warmup.warmupBoxes, warmupWarnings: warmup.warnings,
        openingBoxes: opening.boxes, openingWarnings: opening.warnings,
    };
}

/**
 * Port analyze-level.ts: đo độ cụm AAA/AAB/ABC theo depth + kiểm tra luật data
 * (số món mỗi item chia hết cho ít nhất một kích cỡ box của level, isValidItemCount).
 */
function analyzeLevel(raw) {
    var types = Registry.require('ScenarioTypes');
    var sizes = types.parseLevelBoxSizes(raw);
    var maxBoxes = types.parseLevelMaxBoxes(raw);
    var warmup = types.parseLevelWarmupBoxes(raw, sizes.sizes);
    var cells = raw.cells;
    var perDepth = new Map();
    var countById = new Map();
    cells.forEach(function (cell) {
        cell.itemsLayer.forEach(function (layer, depth) {
            var ids = layer.items.filter(function (id) { return id !== 0; });
            ids.forEach(function (id) { countById.set(id, (countById.get(id) || 0) + 1); });
            if (ids.length !== 3) return;
            var uniq = new Set(ids).size;
            var bucket = perDepth.get(depth) || { AAA: 0, AAB: 0, ABC: 0 };
            if (uniq === 1) bucket.AAA++;
            else if (uniq === 2) bucket.AAB++;
            else bucket.ABC++;
            perDepth.set(depth, bucket);
        });
    });
    var copies = Array.from(countById.values());
    var badIds = Array.from(countById.entries())
        .filter(function (e) { return !types.isValidItemCount(e[1], sizes.sizes); })
        .map(function (e) { return { id: e[0], count: e[1] }; });
    var depths = Array.from(perDepth.keys()).sort(function (a, b) { return a - b; });
    return {
        boxSizes: sizes.sizes,
        boxSizeWarnings: sizes.warnings,
        maxBoxes: maxBoxes.maxBoxes,
        maxBoxWarnings: maxBoxes.warnings,
        warmupBoxes: warmup.warmupBoxes,
        warmupWarnings: warmup.warnings,
        shelves: cells.length,
        idCount: countById.size,
        totalItems: copies.reduce(function (a, b) { return a + b; }, 0),
        minCopies: copies.length ? Math.min.apply(null, copies) : 0,
        maxCopies: copies.length ? Math.max.apply(null, copies) : 0,
        badIds: badIds,
        perDepth: depths.map(function (d) {
            var b = perDepth.get(d);
            var total = b.AAA + b.AAB + b.ABC;
            return { depth: d, AAA: b.AAA, AAB: b.AAB, ABC: b.ABC, total: total };
        }),
    };
}

/**
 * Thứ tự shelf trong game — cách đánh số của tutShelfIndex: HandleData.updatePositionSingleShelf dời
 * posX −2 cho shelf đơn (cellType 1/2), rồi sortData xếp posY tăng dần, cùng posY thì posX giảm dần.
 * Trả về mảng: index trong game -> index trong raw.cells.
 */
function gameShelfOrder(raw) {
    var x = function (c) { return c.posX - (c.cellType === 1 || c.cellType === 2 ? 2 : 0); };
    return raw.cells.map(function (c, i) { return i; }).sort(function (a, b) {
        var ca = raw.cells[a], cb = raw.cells[b];
        return ca.posY !== cb.posY ? ca.posY - cb.posY : x(cb) - x(ca);
    });
}

/** "7:0/2; 3:1,3:2" -> [{ refs: [{ shelf: 7, goods: 0 }], boxSize: 2 }, { refs: [...], boxSize: 0 }]; sai cú pháp -> null. */
function parseTutorialSpec(text) {
    if (!String(text).trim()) return [];
    var boxes = String(text).split(';').map(function (part) {
        var m = /^(.*?)(?:\/\s*(\d+))?\s*$/.exec(part);
        var refs = m[1].split(',').filter(function (s) { return s.trim(); }).map(function (s) {
            var r = /^\s*(\d+)\s*:\s*(\d+)\s*$/.exec(s);
            return r ? { shelf: Number(r[1]), goods: Number(r[2]) } : null;
        });
        return refs.every(function (r) { return r; }) ? { refs: refs, boxSize: m[2] ? Number(m[2]) : 0 } : null;
    });
    return boxes.every(function (b) { return b; }) ? boxes : null;
}

/**
 * Box tutorial như BoxManager.spawnTutorialBoxes: món đặt sẵn đọc ở lớp ngoài trước khi lấy món nào ra,
 * cùng một item, tối đa (kích cỡ lớn nhất của level − 1) món. Box không có món nào hợp lệ mang id tutorial
 * (tutorialId = id của món tay chỉ) như game; không biết tutorialId thì bỏ qua box đó. Chỉ nhận K box đầu
 * (K = maxBoxes của level, không ghi thì 4).
 * spec: [{ refs: [{ shelf, goods }], boxSize }] từ parseTutorialSpec — shelf theo thứ tự game, goods là ô
 * ở lớp ngoài, boxSize 0 = tự chọn.
 * Trả về { boxes: [{ position, id, size, cells, refs }], problems: [chuỗi] }; cells là index trong raw.cells,
 * size là kích cỡ box theo chooseTutorialBoxSize.
 */
function resolveTutorialBoxes(raw, spec, tutorialId) {
    var types = Registry.require('ScenarioTypes');
    var order = gameShelfOrder(raw);
    var sizes = types.parseLevelBoxSizes(raw).sizes;
    var maxSize = sizes[sizes.length - 1];
    var K = types.parseLevelMaxBoxes(raw).maxBoxes || 4;
    var used = new Set();
    var boxes = [];
    var problems = [];
    (spec || []).forEach(function (entry, position) {
        var name = 'Box tutorial ' + (position + 1);
        if (position >= K) {
            problems.push(name + ': level chỉ có ' + K + ' box order, bỏ qua.');
            return;
        }
        var box = { position: position, id: 0, size: 0, cells: [], refs: [] };
        entry.refs.forEach(function (ref) {
            var cell = order[ref.shelf];
            var front = cell === undefined ? null : raw.cells[cell].itemsLayer[0];
            var id = front ? front.items[ref.goods] : 0;
            var key = ref.shelf + ':' + ref.goods;
            if (!id || used.has(key) || (box.id && id !== box.id)) {
                problems.push(name + ': bỏ qua shelf ' + ref.shelf + ' ô ' + ref.goods + ' (ô trống, đã dùng hoặc khác item).');
                return;
            }
            if (box.cells.length >= maxSize - 1) {
                problems.push(name + ': box ' + maxSize + ' món chỉ đặt sẵn được tối đa ' + (maxSize - 1) + ' món, bỏ qua shelf ' + ref.shelf + ' ô ' + ref.goods + '.');
                return;
            }
            used.add(key);
            box.id = id;
            box.cells.push(cell);
            box.refs.push(ref);
        });
        if (!box.id) {
            if (!tutorialId) {
                problems.push(name + ': không có món đặt sẵn hợp lệ, tool bỏ qua box này.');
                return;
            }
            box.id = tutorialId;
        }
        var pool = 0;
        raw.cells.forEach(function (c) {
            c.itemsLayer.forEach(function (layer) {
                layer.items.forEach(function (v) { if (v === box.id) pool++; });
            });
        });
        boxes.forEach(function (b) { if (b.id === box.id) pool -= b.size; });
        var choice = types.chooseTutorialBoxSize(entry.boxSize, box.cells.length, pool, sizes);
        if (choice.warning) problems.push(name + ': ' + choice.warning);
        if (choice.size === 0) return;
        box.size = choice.size;
        boxes.push(box);
    });
    return { boxes: boxes, problems: problems };
}

// ═══════════════════════════ Tutorial của file ═══════════════════════════

/** Khoá của một ô { cell, depth, slot } (cell là index trong raw.cells): 'cell:depth:slot'. */
function slotKey(pos) { return pos.cell + ':' + pos.depth + ':' + pos.slot; }

/**
 * Trường tutorial của file theo cú pháp của parseTutorialSpec, đọc bằng parseLevelTutorial của game
 * trên cells theo thứ tự game. tutorialId là id ở ô tay chỉ; không có tutorial hợp lệ thì spec null, id 0.
 */
function levelTutorialSpec(raw) {
    var order = gameShelfOrder(raw);
    var parsed = Registry.require('ScenarioTypes').parseLevelTutorial(raw.tutorial, order.map(function (i) { return raw.cells[i]; }));
    var tut = parsed.tutorial;
    if (!tut) return { spec: null, tutorialId: 0, warnings: parsed.warnings };
    return {
        spec: tut.tutorialBoxes.map(function (b) {
            return { refs: b.goods.map(function (g) { return { shelf: g.shelfIndex, goods: g.goodsIndex }; }), boxSize: b.boxSize };
        }),
        tutorialId: raw.cells[order[tut.tutShelfIndex]].itemsLayer[0].items[tut.indexTutGoods],
        warnings: parsed.warnings,
    };
}

/** Chiều ngược của parseTutorialSpec. Box không có món luôn ghi /N (kể cả /0), vì chuỗi rỗng đọc lại là không có box. */
function formatTutorialSpec(spec) {
    return spec.map(function (b) {
        var refs = b.refs.map(function (r) { return r.shelf + ':' + r.goods; }).join(',');
        return refs + (b.boxSize > 0 || !b.refs.length ? '/' + b.boxSize : '');
    }).join('; ');
}

/** Box tutorial cho sim, đọc từ trường tutorial của file; không có thì []. */
function tutorialBoxesOf(raw) {
    var t = levelTutorialSpec(raw);
    return t.spec ? resolveTutorialBoxes(raw, t.spec, t.tutorialId).boxes : [];
}

/** Ô được bảo vệ: 3 ô lớp ngoài của shelf tutorial rồi các món đặt sẵn, bỏ trùng. Không có tutorial hợp lệ thì []. */
function tutorialProtectedKeys(raw) {
    var t = levelTutorialSpec(raw);
    if (!t.spec) return [];
    var order = gameShelfOrder(raw);
    var cell = order[raw.tutorial.tutShelfIndex];
    var keys = [0, 1, 2].map(function (s) { return slotKey({ cell: cell, depth: 0, slot: s }); });
    t.spec.forEach(function (b) {
        b.refs.forEach(function (r) {
            if (order[r.shelf] === undefined) return;
            var k = slotKey({ cell: order[r.shelf], depth: 0, slot: r.goods });
            if (keys.indexOf(k) < 0) keys.push(k);
        });
    });
    return keys;
}

// ═══════════════════════════ Sửa board ═══════════════════════════
// Hàm thuần: làm trên bản sao level, lỗi thì trả { error } và không đổi gì.

function cloneLevel(raw) { return JSON.parse(JSON.stringify(raw)); }

/** Lớp d của cell c còn ít nhất một món khi bỏ các ô trong gone (tập slotKey). */
function layerKeepsGoods(raw, c, d, gone) {
    return raw.cells[c].itemsLayer[d].items.some(function (v, s) { return v !== 0 && !gone.has(slotKey({ cell: c, depth: d, slot: s })); });
}

/** Luật board (spec 5.3): số món mỗi item, không lớp toàn 0, tutorial đọc được. Trả mảng câu lỗi, rỗng là hợp lệ. */
function validateBoard(raw) {
    var an = analyzeLevel(raw);
    var problems = an.badIds.map(function (b) {
        return 'item ' + b.id + ': ' + b.count + ' món, không chia hết cho kích cỡ box nào (' + an.boxSizes.join(', ') + ').';
    });
    raw.cells.forEach(function (c) {
        c.itemsLayer.forEach(function (layer, d) {
            if (layer.items.every(function (v) { return v === 0; })) {
                problems.push('Shelf (posX ' + c.posX + ', posY ' + c.posY + ') lớp ' + (d + 1) + ': cả 3 ô trống, shelf sẽ kẹt.');
            }
        });
    });
    if (raw.tutorial !== undefined) {
        var t = levelTutorialSpec(raw);
        problems = problems.concat(t.warnings);
        if (t.spec) {
            var res = resolveTutorialBoxes(raw, t.spec, t.tutorialId);
            problems = problems.concat(res.problems);
            if (t.spec.length && !res.boxes.some(function (b) { return b.id === t.tutorialId; })) {
                problems.push('Không box tutorial nào mang item tay chỉ (item ' + t.tutorialId + '): tay hướng dẫn sẽ chỉ món đó bay vào box khác item.');
            }
            if (raw.cells[gameShelfOrder(raw)[raw.tutorial.tutShelfIndex]].locked > 0) {
                problems.push('Shelf tutorial (shelf ' + raw.tutorial.tutShelfIndex + ') đang khoá: người chơi không bấm được món tay chỉ.');
            }
            res.boxes.forEach(function (b) {
                b.cells.forEach(function (c, i) {
                    if (raw.cells[c].locked > 0) problems.push('Box tutorial ' + (b.position + 1) + ': món đặt sẵn ở shelf ' + b.refs[i].shelf + ' nằm trên shelf khoá.');
                });
            });
        }
    }
    return problems;
}

/**
 * Đặt 0 ô pos, bỏ trọn bộ: bỏ r món cùng item, r nhỏ nhất để số còn lại là 0 hoặc hợp lệ.
 * Món bỏ kèm không thuộc protectedKeys và không làm lớp nào thành toàn 0; chọn cùng lớp trước, rồi gần
 * shelf bấm (|ΔposX| + |ΔposY|), rồi cell, depth, slot tăng dần. Trả { raw, removed } (removed[0] là pos).
 */
function setEmpty(raw, pos, protectedKeys) {
    var out = cloneLevel(raw);
    var id = out.cells[pos.cell].itemsLayer[pos.depth].items[pos.slot];
    if (!id) return { error: 'Ô này đã trống.' };
    var types = Registry.require('ScenarioTypes');
    var sizes = levelBoxSizes(out);
    var n = 0;
    out.cells.forEach(function (c) { c.itemsLayer.forEach(function (l) { l.items.forEach(function (v) { if (v === id) n++; }); }); });
    var r = 1;
    while (n - r > 0 && !types.isValidItemCount(n - r, sizes)) r++;
    var first = { cell: pos.cell, depth: pos.depth, slot: pos.slot };
    var gone = new Set([slotKey(first)]);
    if (!layerKeepsGoods(out, first.cell, first.depth, gone)) {
        return { error: 'Không đặt 0 được: lớp ' + (first.depth + 1) + ' của shelf này sẽ thành toàn 0.' };
    }
    var keep = new Set(protectedKeys || []);
    var origin = out.cells[first.cell];
    var cands = [];
    out.cells.forEach(function (c, ci) {
        c.itemsLayer.forEach(function (l, d) {
            l.items.forEach(function (v, s) {
                var p = { cell: ci, depth: d, slot: s };
                if (v !== id || gone.has(slotKey(p)) || keep.has(slotKey(p))) return;
                cands.push({ pos: p, other: d === first.depth ? 0 : 1, dist: Math.abs(c.posX - origin.posX) + Math.abs(c.posY - origin.posY) });
            });
        });
    });
    cands.sort(function (a, b) {
        return a.other - b.other || a.dist - b.dist || a.pos.cell - b.pos.cell || a.pos.depth - b.pos.depth || a.pos.slot - b.pos.slot;
    });
    var removed = [first];
    for (var i = 0; i < cands.length && removed.length < r; i++) {
        var key = slotKey(cands[i].pos);
        gone.add(key);
        if (layerKeepsGoods(out, cands[i].pos.cell, cands[i].pos.depth, gone)) removed.push(cands[i].pos);
        else gone.delete(key);
    }
    if (removed.length < r) {
        return { error: 'Không bỏ được trọn bộ item ' + id + ': cần bỏ ' + r + ' món nhưng chỉ bỏ được ' + removed.length + '.' };
    }
    removed.forEach(function (p) { out.cells[p.cell].itemsLayer[p.depth].items[p.slot] = 0; });
    return { raw: out, removed: removed };
}

/** Đổi chỗ hai ô; số món không đổi. Lỗi nếu một lớp thành toàn 0. */
function swapSlots(raw, a, b) {
    var out = cloneLevel(raw);
    var la = out.cells[a.cell].itemsLayer[a.depth].items;
    var lb = out.cells[b.cell].itemsLayer[b.depth].items;
    var t = la[a.slot];
    la[a.slot] = lb[b.slot];
    lb[b.slot] = t;
    var empty = function (items) { return items.every(function (v) { return v === 0; }); };
    if (empty(la) || empty(lb)) return { error: 'Không đổi chỗ được: một lớp sẽ thành toàn 0.' };
    return { raw: out };
}

/** Cường độ vắt lớp mặc định cho từng cửa sổ của plan: 0.3 sóng, 1 pha thua, 0 êm. */
function initialIntensities(plan) {
    return plan.windows.map(function (w) { return w.kind === 'lose' ? 1 : (w.kind === 'wave' ? 0.3 : 0); });
}

/** Một lớp 3 ô hợp lệ: mỗi id tối đa 2 món và hai món cùng id phải kề nhau. Cùng luật genV3. */
function layerRuleOk(items) {
    var seen = {};
    for (var i = 0; i < items.length; i++) {
        var v = items[i];
        if (!v) continue;
        if (seen[v] === undefined) seen[v] = i;
        else if (seen[v] < 0 || i - seen[v] !== 1) return false;
        else seen[v] = -1;
    }
    return true;
}

/**
 * Nắn board theo pha bằng "bộ vắt lớp": trong các lớp mà cửa sổ sóng/thua phủ tới, đổi một bản của item X
 * xuống sâu hơn một lớp (cùng lane, khác shelf) để hoàn thành box X buộc người chơi đào. Lớp êm giữ nguyên.
 * Lớp d phủ khoảng progress [d/L, (d+1)/L). intensities khớp chỉ số plan.windows; protect: mảng { cell, depth, slot }.
 * Không sửa levelJson đầu vào. Trả { levelJson, report: { swapsByDepth, skipped, unshapedWindows } }.
 */
function shapeBoardForPhases(levelJson, plan, intensities, seed, protect) {
    var out = cloneLevel(levelJson);
    var L = 0;
    out.cells.forEach(function (c) { L = Math.max(L, c.itemsLayer.length); });
    var swapsByDepth = [];
    for (var d0 = 0; d0 < L; d0++) swapsByDepth.push(0);
    var report = { swapsByDepth: swapsByDepth, skipped: 0, unshapedWindows: [] };
    var overlaps = function (w, d) { return w.from < (d + 1) / L && w.to > d / L; };
    var heat = [];
    for (var d1 = 0; d1 < L; d1++) {
        var h = null;
        plan.windows.forEach(function (w, wi) {
            if (w.kind !== 'calm' && overlaps(w, d1)) h = Math.max(h === null ? 0 : h, intensities[wi] || 0);
        });
        heat.push(h);
    }
    plan.windows.forEach(function (w, wi) {
        if (w.kind === 'calm' || !overlaps(w, L - 1)) return;
        for (var d = 0; d < L - 1; d++) if (overlaps(w, d)) return;
        report.unshapedWindows.push(wi);
    });

    var G;
    try { G = v3Geometry(out.cells); } catch (e) {
        // Khung Bám pha không nhận (vd trộn trục, board của cách Rải): mỗi hàng posY là một lane.
        var ys = Array.from(new Set(out.cells.map(function (c) { return c.posY; }))).sort(function (a, b) { return a - b; });
        G = { laneCount: ys.length, laneOf: function (c) { return ys.indexOf(c.posY); } };
    }
    var B = levelBoxSizes(out)[0];
    var rng = new (Registry.require('SeededRandom').SeededRandom)(seed);
    var touched = new Set();
    var guard = new Set((protect || []).map(slotKey));
    var itemsOf = function (pos) { return out.cells[pos.cell].itemsLayer[pos.depth].items; };
    var free = function (pos) { var k = slotKey(pos); return !guard.has(k) && !touched.has(k); };
    // Ô của lane ở lớp depth: mọi (cell, slot) với cell thuộc lane và có lớp đó.
    var laneSlots = function (cellsOfLane, depth) {
        var list = [];
        cellsOfLane.forEach(function (ci) {
            var layer = out.cells[ci].itemsLayer[depth];
            if (!layer) return;
            for (var s = 0; s < layer.items.length; s++) list.push({ cell: ci, depth: depth, slot: s });
        });
        return list;
    };
    var pickOf = function (list) { return list[Math.floor(rng.next() * list.length)]; };

    for (var d = 0; d < L - 1; d++) {
        if (heat[d] === null || heat[d + 1] === null) continue;
        for (var lane = 0; lane < G.laneCount; lane++) {
            var cellsOfLane = [];
            out.cells.forEach(function (c, ci) { if (G.laneOf(c) === lane && c.itemsLayer[d + 1]) cellsOfLane.push(ci); });
            if (!cellsOfLane.length) continue;
            var upper = laneSlots(cellsOfLane, d);
            var lower = laneSlots(cellsOfLane, d + 1);
            var filled = upper.filter(function (p) { return itemsOf(p)[p.slot] !== 0; }).length;
            var n = Math.round(heat[d] * filled / B);
            for (var k = 0; k < n; k++) {
                var done = false;
                for (var t = 0; t < 20 && !done; t++) {
                    var a = pickOf(upper);
                    var X = itemsOf(a)[a.slot];
                    if (!X || !free(a)) continue;
                    var hasMate = upper.some(function (p) { return p.cell !== a.cell && itemsOf(p)[p.slot] === X; });
                    if (!hasMate) continue;
                    var b = pickOf(lower);
                    var Y = itemsOf(b)[b.slot];
                    if (!Y || Y === X || !free(b) || b.cell === a.cell) continue;
                    if (itemsOf({ cell: b.cell, depth: d, slot: 0 }).indexOf(X) >= 0) continue;
                    itemsOf(a)[a.slot] = Y;
                    itemsOf(b)[b.slot] = X;
                    if (layerRuleOk(itemsOf(a)) && layerRuleOk(itemsOf(b))) {
                        touched.add(slotKey(a));
                        touched.add(slotKey(b));
                        swapsByDepth[d]++;
                        done = true;
                    } else {
                        itemsOf(a)[a.slot] = X;
                        itemsOf(b)[b.slot] = Y;
                    }
                }
                if (!done) report.skipped++;
            }
        }
    }
    return { levelJson: out, report: report };
}

/** Đặt id (số nguyên ≥ 1) cho một ô; không tự sửa, lỗi bội số hiện qua validateBoard. */
function setItemId(raw, pos, id) {
    if (!(Number.isInteger(id) && id >= 1)) return { error: 'Id phải là số nguyên ≥ 1.' };
    var out = cloneLevel(raw);
    out.cells[pos.cell].itemsLayer[pos.depth].items[pos.slot] = id;
    return { raw: out };
}

/** Gọi fn(id, pos) cho mọi ô của board. */
function forEachSlot(raw, fn) {
    raw.cells.forEach(function (c, ci) {
        c.itemsLayer.forEach(function (l, d) {
            l.items.forEach(function (v, s) { fn(v, { cell: ci, depth: d, slot: s }); });
        });
    });
}

/** Rải theo dải hàng chia được số món cho `slots` ô không (đúng các kiểm của allocateCopies): null nếu được, ngược lại là câu lý do. */
function v1CopiesFit(ids, slots, copies, sizes) {
    try { allocateCopies(ids, slots, copies, sizes, 1); return null; } catch (e) { return e.message; }
}

/** Ô tắt của mẫu tutorial là lỗ mà bộ sinh không lấp (spec 11.3): [{ cell, depth: 0, slot }]. */
function tutorialHoles(cfg) {
    var out = [];
    cfg.on.forEach(function (b, s) { if (!b) out.push({ cell: cfg.cell, depth: 0, slot: s }); });
    return out;
}

/**
 * Áp tutorial (spec 7.1): lớp ngoài của cfg.cell theo mẫu cfg.on (bật = id tutorial, tắt = 0), tay chỉ ô cfg.hand,
 * một box tutorial cfg.boxSize; món đặt sẵn là các ô cfg.pre của shelf tutorial (ô bật, đứng đầu goods) rồi
 * cfg.preplaced món ở lớp ngoài shelf khác; giữ luật bội số.
 * cfg = { cell, on: [b, b, b], pre: [b, b, b] (tuỳ chọn), hand, id (null = tự chọn), boxSize, preplaced }.
 * Trả { raw, protectedKeys, tutorialId } hoặc { error }.
 */
function applyTutorial(raw, cfg, rng) {
    var origin = raw.cells[cfg.cell];
    if (!origin) return { error: 'Shelf tutorial không có trong board.' };
    if (origin.locked > 0) return { error: 'Shelf tutorial đang khoá (locked), người chơi không bấm được món tutorial.' };
    var onCount = cfg.on.filter(Boolean).length;
    if (!onCount) return { error: 'Cần bật ít nhất một ô ở lớp ngoài của shelf tutorial.' };
    var preSlots = [0, 1, 2].filter(function (s) { return cfg.pre && cfg.pre[s]; });
    if (preSlots.some(function (s) { return !cfg.on[s]; })) return { error: 'Ô đặt sẵn phải là ô có item tutorial, không phải ô trống.' };
    if (!cfg.on[cfg.hand] || preSlots.indexOf(cfg.hand) >= 0) return { error: 'Món tay chỉ phải nằm ở một ô đã bật, không phải ô đặt sẵn.' };
    var totalPre = preSlots.length + cfg.preplaced;
    if (cfg.boxSize > 0 && cfg.boxSize <= totalPre) {
        return { error: 'Box tutorial ' + cfg.boxSize + ' món phải lớn hơn số món đặt sẵn (' + totalPre + ').' };
    }
    var need = onCount + cfg.preplaced;
    var out = cloneLevel(raw);
    var counts = new Map();
    forEachSlot(out, function (v) { if (v) counts.set(v, (counts.get(v) || 0) + 1); });
    var dist = function (ci) { return Math.abs(out.cells[ci].posX - origin.posX) + Math.abs(out.cells[ci].posY - origin.posY); };
    var at = function (p) { return out.cells[p.cell].itemsLayer[p.depth].items[p.slot]; };
    var unlocked = function (p) { return !(out.cells[p.cell].locked > 0); };
    var outerOthers = function (x) {
        var list = [];
        forEachSlot(out, function (v, p) { if (v === x && p.depth === 0 && p.cell !== cfg.cell && unlocked(p)) list.push(p); });
        return list;
    };

    var id = cfg.id;
    if (id !== null && id !== undefined) {
        if ((counts.get(id) || 0) < need) {
            return { error: 'Item ' + id + ' có ' + (counts.get(id) || 0) + ' món, cần ít nhất ' + need + ' (mẫu ' + onCount + ' + đặt sẵn ' + cfg.preplaced + ').' };
        }
    } else {
        var front0 = out.cells[cfg.cell].itemsLayer[0].items;
        var best = null, ties = [];
        Array.from(counts.keys()).sort(function (a, b) { return a - b; }).forEach(function (x) {
            if (counts.get(x) < need) return;
            var cost = cfg.on.filter(function (b, s) { return b && front0[s] !== x; }).length
                + Math.max(0, cfg.preplaced - outerOthers(x).length);
            if (best === null || cost < best) { best = cost; ties = [x]; }
            else if (cost === best) ties.push(x);
        });
        if (!ties.length) return { error: 'Không item nào có đủ ' + need + ' món cho tutorial (mẫu ' + onCount + ' + đặt sẵn ' + cfg.preplaced + ').' };
        id = ties[rng.nextInt(0, ties.length - 1)];
    }

    // Ô bật: kéo món id tutorial về, ưu tiên ô tắt cùng shelf, rồi lớp sâu, rồi gần shelf tutorial.
    var patternKeys = [0, 1, 2].map(function (s) { return slotKey({ cell: cfg.cell, depth: 0, slot: s }); });
    for (var s = 0; s < 3; s++) {
        var target = { cell: cfg.cell, depth: 0, slot: s };
        if (!cfg.on[s] || at(target) === id) continue;
        var cands = [];
        forEachSlot(out, function (v, p) {
            if (v === id && !(p.cell === cfg.cell && p.depth === 0 && cfg.on[p.slot])) cands.push(p);
        });
        cands.sort(function (a, b) {
            var ra = a.cell === cfg.cell && a.depth === 0 ? 0 : 1, rb = b.cell === cfg.cell && b.depth === 0 ? 0 : 1;
            return ra - rb || b.depth - a.depth || dist(a.cell) - dist(b.cell) || a.cell - b.cell || a.slot - b.slot;
        });
        var sw = swapSlots(out, target, cands[0]);
        if (sw.error) return { error: 'Không đưa được item ' + id + ' vào ô ' + s + ' của shelf tutorial: ' + sw.error };
        out = sw.raw;
    }
    // Ô tắt: đặt 0, bỏ trọn bộ ở chỗ khác.
    for (s = 0; s < 3; s++) {
        var off = { cell: cfg.cell, depth: 0, slot: s };
        if (cfg.on[s] || !at(off)) continue;
        var e = setEmpty(out, off, patternKeys);
        if (e.error) return { error: 'Không làm trống ô ' + s + ' của shelf tutorial: ' + e.error };
        out = e.raw;
    }
    // Món đặt sẵn: id tutorial ở lớp ngoài shelf khác; thiếu thì kéo món sâu nhất lên.
    var chosen = new Set(patternKeys);
    var refs = preSlots.map(function (s) { return { cell: cfg.cell, depth: 0, slot: s }; });
    for (var k = 0; k < cfg.preplaced; k++) {
        var outer = outerOthers(id).filter(function (p) { return !chosen.has(slotKey(p)); });
        outer.sort(function (a, b) { return dist(a.cell) - dist(b.cell) || a.cell - b.cell || a.slot - b.slot; });
        if (!outer.length) {
            var deep = [], spots = [];
            forEachSlot(out, function (v, p) {
                if (v === id && p.depth > 0) deep.push(p);
                if (v && v !== id && p.depth === 0 && p.cell !== cfg.cell && unlocked(p) && !chosen.has(slotKey(p))) spots.push(p);
            });
            deep.sort(function (a, b) { return b.depth - a.depth || dist(a.cell) - dist(b.cell) || a.cell - b.cell || a.slot - b.slot; });
            spots.sort(function (a, b) { return dist(a.cell) - dist(b.cell) || a.cell - b.cell || a.slot - b.slot; });
            if (!deep.length || !spots.length) return { error: 'Không đủ món item ' + id + ' để đặt sẵn ' + cfg.preplaced + ' món.' };
            out = swapSlots(out, deep[0], spots[0]).raw;
            outer = [spots[0]];
        }
        chosen.add(slotKey(outer[0]));
        refs.push(outer[0]);
    }
    var order = gameShelfOrder(out);
    out.tutorial = {
        tutShelfIndex: order.indexOf(cfg.cell),
        indexTutGoods: cfg.hand,
        tutorialBoxes: [{
            goods: refs.map(function (p) { return { shelfIndex: order.indexOf(p.cell), goodsIndex: p.slot }; }),
            boxSize: cfg.boxSize,
        }],
    };
    return { raw: out, protectedKeys: tutorialProtectedKeys(out), tutorialId: id };
}

/**
 * Khoét ô trống theo % từng lớp (spec 7.1). pct[d] là % của lớp d (0 = lớp ngoài). Mục tiêu tính trên tổng ô 0
 * của lớp, kể cả ô 0 có sẵn. Mỗi lượt bỏ trọn bộ một item ngay trong lớp d (món đầu ngẫu nhiên, các món sau gần
 * nhất); không item nào đủ món trong lớp thì đổi chỗ để gom món vào lớp đó. Không đạt thì dừng và ghi chú.
 * Trả { raw, achieved, notes }.
 */
function applyEmptyPercent(raw, pct, rng, protectedKeys) {
    var out = cloneLevel(raw);
    var keep = new Set(protectedKeys || []);
    var types = Registry.require('ScenarioTypes');
    var sizes = levelBoxSizes(out);
    var achieved = [], notes = [];
    // Item của tutorial (món tay chỉ, các box tutorial) không bị khoét: bớt món của nó có thể làm box tutorial hết kích cỡ hợp lệ.
    var tutIds = new Set();
    var tutSpec = levelTutorialSpec(out);
    if (tutSpec.spec) {
        tutIds.add(tutSpec.tutorialId);
        resolveTutorialBoxes(out, tutSpec.spec, tutSpec.tutorialId).boxes.forEach(function (b) { tutIds.add(b.id); });
    }
    var zerosIn = function (d) {
        var n = 0;
        forEachSlot(out, function (v, p) { if (!v && p.depth === d) n++; });
        return n;
    };
    var removeCount = function (x) {
        var n = 0;
        forEachSlot(out, function (v) { if (v === x) n++; });
        var r = 1;
        while (n - r > 0 && !types.isValidItemCount(n - r, sizes)) r++;
        return r;
    };
    var removableIn = function (d) {
        var byItem = new Map();
        forEachSlot(out, function (v, p) {
            if (!v || p.depth !== d || keep.has(slotKey(p)) || tutIds.has(v)) return;
            if (!byItem.has(v)) byItem.set(v, []);
            byItem.get(v).push(p);
        });
        return byItem;
    };
    pct.forEach(function (percent, d) {
        var target = Math.round(percent / 100 * 3 * out.cells.filter(function (c) { return c.itemsLayer.length > d; }).length);
        var skip = new Set();
        // Đổi chỗ để lớp d có đủ món của một item còn dùng được; false nếu không item nào gom được.
        var gather = function () {
            var inLayer = removableIn(d);
            var ids = Array.from(inLayer.keys()).filter(function (x) { return !skip.has(x); })
                .sort(function (a, b) { return inLayer.get(b).length - inLayer.get(a).length || a - b; });
            for (var i = 0; i < ids.length; i++) {
                var g = ids[i];
                var more = removeCount(g) - inLayer.get(g).length;
                var sources = [], targets = [];
                forEachSlot(out, function (v, p) {
                    if (keep.has(slotKey(p))) return;
                    if (v === g && p.depth !== d) sources.push(p);
                    if (v && v !== g && p.depth === d) targets.push(p);
                });
                if (sources.length < more || targets.length < more) continue;
                for (var k = 0; k < more; k++) {
                    var t = targets.splice(rng.nextInt(0, targets.length - 1), 1)[0];
                    out = swapSlots(out, sources[k], t).raw;
                }
                return true;
            }
            return false;
        };
        for (var guard = 0; zerosIn(d) < target && guard < 10000; guard++) {
            var inLayer = removableIn(d);
            var ok = Array.from(inLayer.keys()).filter(function (x) { return !skip.has(x) && inLayer.get(x).length >= removeCount(x); })
                .sort(function (a, b) { return a - b; });
            if (!ok.length) {
                if (!gather()) break;
                continue;
            }
            var x = ok[rng.nextInt(0, ok.length - 1)];
            var list = inLayer.get(x);
            var lock = new Set(keep);
            forEachSlot(out, function (v, p) { if (v === x && p.depth !== d) lock.add(slotKey(p)); });
            var e = setEmpty(out, list[rng.nextInt(0, list.length - 1)], Array.from(lock));
            if (e.error) skip.add(x);
            else out = e.raw;
        }
        var got = zerosIn(d);
        achieved.push(got);
        if (got < target) notes.push('lớp ' + (d + 1) + ': đạt ' + got + '/' + target + ' ô');
    });
    return { raw: out, achieved: achieved, notes: notes };
}

/**
 * Box mở màn định sẵn gợi ý cho board cuối: item có đủ món ở lớp mặt của các shelf nhìn thấy lúc t=0 (tầm nhìn
 * hiện hành), khác item của box tutorial. Kích cỡ lớn nhất của level mà số món lộ ra đủ và phần còn lại của item
 * tách được thành box; còn trong warmupBoxes box đầu thì ưu tiên box 2. Nhiều món lộ ra trước, rồi id nhỏ trước.
 */
function suggestOpeningBoxes(levelJson, count) {
    var types = Registry.require('ScenarioTypes');
    var level = levelFromJson(levelJson);
    var state = { geom: level.geom, dist: 0 };
    var tutIds = tutorialBoxesOf(levelJson).map(function (tb) { return tb.id; });
    var total = new Map(), front = new Map();
    level.items.forEach(function (layers, i) {
        var visible = isVisible(state, i);
        layers.forEach(function (ids, d) {
            ids.forEach(function (id) {
                total.set(id, (total.get(id) || 0) + 1);
                if (d === 0 && visible) front.set(id, (front.get(id) || 0) + 1);
            });
        });
    });
    var ids = Array.from(front.keys()).filter(function (id) { return tutIds.indexOf(id) < 0; })
        .sort(function (a, b) { return front.get(b) - front.get(a) || a - b; });
    var out = [];
    for (var k = 0; k < ids.length && out.length < count; k++) {
        var id = ids[k];
        var valid = level.boxSizes.filter(function (s) {
            return s <= front.get(id) && types.canSplit(total.get(id) - s, level.boxSizes);
        });
        if (!valid.length) continue;
        var warm = tutIds.length + out.length < level.warmupBoxes && valid.indexOf(2) >= 0;
        out.push({ id: id, size: warm ? 2 : valid[valid.length - 1] });
    }
    return out;
}

/**
 * Áp tutorial, ô trống rồi box mở màn định sẵn lên board vừa sinh (spec 7.2).
 * opts = { tutorial: cfg | null, emptyPct: number[] | null, opening: số box định sẵn (0 = không ghi) }.
 * Không bật gì thì trả lại đúng levelJson đầu vào. rng tách khỏi chuỗi random của bộ sinh.
 */
function applyBoardOptions(levelJson, opts, seedUsed) {
    var opening = opts && opts.opening > 0 ? Math.floor(opts.opening) : 0;
    var res = applyTutorialAndEmpty(levelJson, opts, seedUsed);
    if (res.error || !opening) return res;
    var boxes = suggestOpeningBoxes(res.levelJson, opening);
    res.levelJson.openingBoxes = boxes;
    if (boxes.length < opening) res.notes = res.notes.concat(['mở màn định sẵn: chỉ tìm được ' + boxes.length + '/' + opening + ' box lộ đủ món lúc bắt đầu']);
    return res;
}

function applyTutorialAndEmpty(levelJson, opts, seedUsed) {
    var tut = opts && opts.tutorial ? opts.tutorial : null;
    var pct = opts && opts.emptyPct && opts.emptyPct.some(function (p) { return p > 0; }) ? opts.emptyPct : null;
    if (!tut && !pct) return { levelJson: levelJson, tutorialId: 0, achieved: null, notes: [] };
    var rng = new (Registry.require('SeededRandom').SeededRandom)((seedUsed ^ 0x7f4a7c15) >>> 0);
    var raw = levelJson, keys = [], tutorialId = 0;
    if (tut) {
        var t = applyTutorial(raw, tut, rng);
        if (t.error) return { error: t.error };
        raw = t.raw;
        keys = t.protectedKeys;
        tutorialId = t.tutorialId;
    }
    var e = pct ? applyEmptyPercent(raw, pct, rng, keys) : { raw: raw, achieved: null, notes: [] };
    return { levelJson: e.raw, tutorialId: tutorialId, achieved: e.achieved, notes: e.notes };
}

// ═══════════════════════════ Sim (port sim-verify/sim.ts) ═══════════════════════════

var TOTAL_SLOTS = 5;

/** Số free slot của scene khi mô phỏng; thiếu hoặc sai thì 5. Như setViewport, mỗi message worker đặt lại. */
function setTotalSlots(n) {
    TOTAL_SLOTS = Number.isInteger(n) && n >= 1 ? n : 5;
}

/** Kịch bản đã parse và quy về TOTAL_SLOTS (như ScenarioDirector trong game); null nếu tắt / sai. */
function scenarioConfigOf(scenarioRaw) {
    var types = Registry.require('ScenarioTypes');
    var cfg = types.parseScenarioConfig(scenarioRaw);
    // ScenarioTypes.ts cũ thả ở thẻ Code game chưa có hàm quy đổi: chạy như bản cũ.
    return cfg && types.scaleScenarioToSlots ? types.scaleScenarioToSlots(cfg, TOTAL_SLOTS) : cfg;
}

/** Mức độ đầy coi là sóng: 3 trên 5 slot, quy theo TOTAL_SLOTS. */
function waveLevel() {
    var types = Registry.require('ScenarioTypes');
    return types.scaleSlotValue ? types.scaleSlotValue(3, TOTAL_SLOTS, 5) : 3;
}
// ── Tầm nhìn ───────────────────────────────────────────────────────────────
// Đại lượng engine thật sự dùng là NỬA TẦM NHÌN local (halfX / halfY): shelf hiện lên
// khi |toạ độ local| <= nửa tầm nhìn. Mọi cách khai khác chỉ là cách tính ra hai số này.
//
// Mặc định = GamePortrait.scene: canvas 1080x1920, node Level scale 0.7
// -> halfX = 540/0.7, halfY = 960/0.7. Parity với sim-verify neo vào hai số mặc định này,
// đừng đổi chúng.
var LEVEL_SCALE = 0.7;
var CANVAS_HALF_WIDTH = 540;
var CANVAS_HALF_HEIGHT = 960;
var VISIBLE_HALF_LOCAL = CANVAS_HALF_WIDTH / LEVEL_SCALE;
var VISIBLE_HALF_LOCAL_Y = CANVAS_HALF_HEIGHT / LEVEL_SCALE;
var DEFAULT_VIEWPORT = { canvasW: 1080, canvasH: 1920, scale: 0.7 };
var VIEW = { canvasW: 1080, canvasH: 1920, scale: 0.7 };

/**
 * Đổi tầm nhìn. Nhận một trong hai cách khai:
 *   { halfX, halfY }                -> đặt thẳng nửa tầm nhìn (tool khai theo số hàng/cột)
 *   { canvasW, canvasH, scale }     -> suy ra halfX = canvasW/2/scale (cách cũ, vẫn nhận)
 *
 * setViewport(null) đưa về mặc định portrait — nhờ vậy mỗi message gửi cho worker là tự
 * chứa, không thừa hưởng tầm nhìn của message trước (worker có thể được dùng lại).
 * Mặc định phải khớp BIT với bản cũ: 1080/2/0.7 === 540/0.7.
 */
function setViewport(v) {
    if (!v) { v = DEFAULT_VIEWPORT; }
    if (Number(v.halfX) > 0 || Number(v.halfY) > 0) {
        var sc0 = Number(v.scale) > 0 ? Number(v.scale) : VIEW.scale;
        VISIBLE_HALF_LOCAL = Number(v.halfX) > 0 ? Number(v.halfX) : VISIBLE_HALF_LOCAL;
        VISIBLE_HALF_LOCAL_Y = Number(v.halfY) > 0 ? Number(v.halfY) : VISIBLE_HALF_LOCAL_Y;
        LEVEL_SCALE = sc0;
        CANVAS_HALF_WIDTH = VISIBLE_HALF_LOCAL * sc0;
        CANVAS_HALF_HEIGHT = VISIBLE_HALF_LOCAL_Y * sc0;
        VIEW = { canvasW: CANVAS_HALF_WIDTH * 2, canvasH: CANVAS_HALF_HEIGHT * 2, scale: sc0 };
        return;
    }
    var w = Number(v.canvasW) > 0 ? Number(v.canvasW) : VIEW.canvasW;
    var h = Number(v.canvasH) > 0 ? Number(v.canvasH) : VIEW.canvasH;
    var sc = Number(v.scale) > 0 ? Number(v.scale) : VIEW.scale;
    VIEW = { canvasW: w, canvasH: h, scale: sc };
    LEVEL_SCALE = sc;
    CANVAS_HALF_WIDTH = w / 2;
    CANVAS_HALF_HEIGHT = h / 2;
    VISIBLE_HALF_LOCAL = CANVAS_HALF_WIDTH / LEVEL_SCALE;
    VISIBLE_HALF_LOCAL_Y = CANVAS_HALF_HEIGHT / LEVEL_SCALE;
}

function getViewport() {
    return { canvasW: VIEW.canvasW, canvasH: VIEW.canvasH, scale: VIEW.scale,
             halfX: VISIBLE_HALF_LOCAL, halfY: VISIBLE_HALF_LOCAL_Y };
}

/**
 * Nửa tầm nhìn cho một trục ĐỨNG YÊN, suy từ vị trí thật của các lane.
 *
 * Trục đứng yên thì lane nằm cố định, nên số lane thấy được chỉ nhảy theo bậc: khung 6
 * hàng đối xứng quanh tâm (|y| = 160,160,480,480,800,800) chỉ đạt được 2, 4 hoặc 6 hàng
 * — **không có cách nào thấy đúng 3 hàng**. Hàm trả về bậc lớn nhất <= mong muốn (thà
 * thấy ít hơn còn hơn hứa nhiều hơn thực tế), kèm con số đạt được để UI báo lại.
 */
function staticHalfFor(absPositions, want) {
    var sorted = absPositions.slice().sort(function (a, b) { return a - b; });
    var n = sorted.length;
    if (!n) return { half: 0, count: 0, choices: [] };
    var spacing = n > 1 ? (sorted[n - 1] - sorted[0]) / Math.max(1, n - 1) : sorted[0] * 2;
    // Bậc k đạt được khi có khe giữa lane thứ k và k+1 (hoặc k = hết lane).
    var choices = [];
    for (var k = 1; k <= n; k++) {
        if (k === n || sorted[k] > sorted[k - 1]) choices.push(k);
    }
    var w = Math.max(1, Math.round(want));
    var pick = null;
    for (var c = 0; c < choices.length; c++) {
        if (choices[c] <= w) pick = choices[c];
    }
    if (pick === null) pick = choices[0];
    var half = pick === n
        ? sorted[n - 1] + Math.max(spacing, 1) / 2
        : (sorted[pick - 1] + sorted[pick]) / 2;
    return { half: half, count: pick, choices: choices };
}

/**
 * Suy nửa tầm nhìn từ SỐ CELL nhìn thấy cùng lúc — cách khai của tool.
 *
 * Hai trục xử lý khác nhau, và đây là chỗ dễ sai:
 *
 * - **Trục ĐANG TRÔI** (X của khung ngang): cell trượt liên tục nên số cell thấy được
 *   dao động theo pha; số ĐỈNH = floor(2 * half / (giãn * đơn vị)) + 1. halfX hợp lệ nằm
 *   trong [(V-1)/2, V/2) * giãn * đơn vị — lấy ĐIỂM GIỮA để xa cả hai biên nhất. Trục này
 *   khai bao nhiêu cũng đạt được.
 * - **Trục ĐỨNG YÊN** (Y của khung ngang): lane cố định nên số lane thấy được nhảy theo
 *   bậc — xem staticHalfFor. Khai số không đạt được thì bị hạ xuống bậc gần nhất.
 *
 * Truyền geometryRaw để dùng vị trí thật; không truyền thì rơi về công thức liên tục cho
 * cả hai trục (đúng cho khung đối xứng chuẩn, lệch cho khung lạ).
 *
 * Trả { halfX, halfY, scale, achievedCols, achievedRows, colChoices, rowChoices }.
 */
function viewportFromCounts(o, geometryRaw) {
    var cols = Math.max(1, Number(o.cols) || 1);
    var rows = Math.max(1, Number(o.rows) || 1);
    var sx = Math.max(0.01, Number(o.spacingX) || 6);
    var sy = Math.max(0.01, Number(o.spacingY) || 4);
    var out = {
        halfX: (cols - 0.5) / 2 * sx * POS_X_UNIT,
        halfY: (rows - 0.5) / 2 * sy * POS_Y_UNIT,
        scale: Number(o.scale) > 0 ? Number(o.scale) : VIEW.scale,
        achievedCols: cols,
        achievedRows: rows,
        colChoices: null,
        rowChoices: null,
    };
    var cells = geometryRaw && geometryRaw.cells;
    if (!cells || !cells.length) return out;

    var movesX = cells.some(function (c) { return c.moveType === MOVE_LEFT_TO_RIGHT || c.moveType === MOVE_RIGHT_TO_LEFT; });
    var movesY = cells.some(function (c) { return c.moveType === MOVE_BOTTOM_TO_TOP || c.moveType === MOVE_TOP_TO_BOTTOM; });
    var uniq = function (vals) { return Array.from(new Set(vals)); };

    if (!movesX) {
        var r1 = staticHalfFor(uniq(cells.map(function (c) { return c.posX; })).map(function (v) { return Math.abs(v * POS_X_UNIT); }), cols);
        out.halfX = r1.half; out.achievedCols = r1.count; out.colChoices = r1.choices;
    }
    if (!movesY) {
        var r2 = staticHalfFor(uniq(cells.map(function (c) { return c.posY; })).map(function (v) { return Math.abs(v * POS_Y_UNIT); }), rows);
        out.halfY = r2.half; out.achievedRows = r2.count; out.rowChoices = r2.choices;
    }
    return out;
}

/**
 * Toạ độ mọi shelf tại một PHA băng chuyền, để UI vẽ bản xem trước.
 *
 * Phép tính vị trí + wrap + "có nhìn thấy không" nằm NGUYÊN ở engine, dùng đúng
 * shelfLocalX / shelfLocalY / isVisible mà sim dùng. Nếu UI tự tính lại thì bản xem trước
 * sẽ trôi khỏi thứ mô phỏng thật sự chạy — đúng loại lỗi khó thấy nhất.
 *
 * phase01 ∈ [0,1) là vị trí trong một vòng lặp băng chuyền. Không quy ra giây: mọi shelf
 * chạy cùng một tốc độ (prefab, không phải field `speed` trong data — field đó chết), nên
 * giây chỉ là pha nhân một hằng số.
 *
 * neverVisible quét đủ 72 pha nên nó là kết luận chắc, không phải ảnh chụp một pha.
 */
function framePreview(geometryRaw, phase01) {
    var data = levelFromJson(geometryRaw);
    var span = Math.max(data.loopSpan, 1);
    var mk = function (dist) {
        return { geom: data.geom, loopSpan: data.loopSpan, dist: dist };
    };
    var PHASES = 72;
    var everSeen = data.geom.map(function () { return false; });
    for (var ph = 0; ph < PHASES; ph++) {
        var st = mk((ph / PHASES) * span);
        for (var k = 0; k < data.geom.length; k++) {
            if (isVisible(st, k)) everSeen[k] = true;
        }
    }
    var state = mk((Number(phase01) || 0) * span);
    var cells = data.geom.map(function (g, i) {
        return {
            x: g.axis === 'h' ? shelfLocalX(state, i) : g.baseX,
            y: g.axis === 'v' ? shelfLocalY(state, i) : g.baseY,
            baseX: g.baseX,
            baseY: g.baseY,
            axis: g.axis,
            dir: g.dir,
            moveType: g.moveType,
            visible: isVisible(state, i),
            neverVisible: !everSeen[i],
            loopSpan: g.axis === 'v' ? g.vLoopSpan : g.hLoopSpan,
        };
    });
    return {
        cells: cells,
        halfX: VISIBLE_HALF_LOCAL,
        halfY: VISIBLE_HALF_LOCAL_Y,
        loopSpan: data.loopSpan,
        wrapLimitX: WRAP_LIMIT,
    };
}

/**
 * Đo số cell THẬT SỰ nhìn thấy trên một khung, quét qua 72 pha băng chuyền.
 * Dùng đúng isVisible mà sim dùng — không phải công thức xấp xỉ song song.
 * Trả { cellsMin, cellsMax, colsMax, rowsMax, deadCells } theo tầm nhìn hiện hành.
 */
function measureViewport(geometryRaw) {
    var data = levelFromJson(geometryRaw);
    var PHASES = 72;
    var state = { geom: data.geom, loopSpan: data.loopSpan, dist: 0 };
    var span = Math.max(data.loopSpan, 1);
    var axis = data.geom.length && data.geom[0].axis === 'v' ? 'v' : 'h';
    var cellsMin = Infinity, cellsMax = 0, colsMax = 0, rowsMax = 0, cellsSum = 0;
    var everSeen = data.geom.map(function () { return false; });

    for (var ph = 0; ph < PHASES; ph++) {
        state.dist = (ph / PHASES) * span;
        var seen = [];
        for (var i = 0; i < data.geom.length; i++) {
            if (isVisible(state, i)) { seen.push(i); everSeen[i] = true; }
        }
        cellsMin = Math.min(cellsMin, seen.length);
        cellsMax = Math.max(cellsMax, seen.length);
        cellsSum += seen.length;
        // Lane = trục shelf KHÔNG trôi theo. Khung ngang: lane là hàng (baseY).
        var byLane = new Map();
        seen.forEach(function (i2) {
            var key = axis === 'v' ? data.geom[i2].baseX : data.geom[i2].baseY;
            byLane.set(key, (byLane.get(key) || 0) + 1);
        });
        var widest = 0;
        byLane.forEach(function (n) { widest = Math.max(widest, n); });
        if (axis === 'v') {
            rowsMax = Math.max(rowsMax, widest);
            colsMax = Math.max(colsMax, byLane.size);
        } else {
            colsMax = Math.max(colsMax, widest);
            rowsMax = Math.max(rowsMax, byLane.size);
        }
    }
    return {
        axis: axis,
        cellsMin: cellsMin === Infinity ? 0 : cellsMin,
        cellsMax: cellsMax,
        cellsAvg: cellsSum / PHASES,
        colsMax: colsMax,
        rowsMax: rowsMax,
        totalCells: data.geom.length,
        deadCells: everSeen.filter(function (x) { return !x; }).length,
    };
}

// WRAP_LIMIT / VERT_LIMIT_* KHÔNG dẫn xuất từ tầm nhìn: chúng là biên wrap của băng
// chuyền (MovingShelfBoundsLimit trong scene), không phải khung camera. Ghép vào sẽ
// đổi hình học board chứ không chỉ tầm nhìn, và phá parity với sim-verify/sim.ts.
var WRAP_LIMIT = 1130;
var VERT_LIMIT_TOP = 1500;
var VERT_LIMIT_BOTTOM = -1300;
// Tốc độ shelf khi level không ghi shelfSpeed / maxSpeedMultiplier: ô ở bước 3, mặc định theo game hiện tại
// (speed 50 của prefab MovingShelf, MovingShelf.maxSpeedMultiplier 5). Mỗi message worker đặt lại như setTotalSlots.
// Tốc độ lúc chơi = shelfSpeed × (1 + tiến độ × (maxSpeedMultiplier − 1)), đúng MovingShelf.getSpeedMultiplier.
var SIM_SHELF_SPEED = 50;
var SIM_MAX_SPEED_MULT = 5;

function setShelfSpeed(speed, maxMultiplier) {
    SIM_SHELF_SPEED = typeof speed === 'number' && speed > 0 ? speed : 50;
    SIM_MAX_SPEED_MULT = typeof maxMultiplier === 'number' && maxMultiplier >= 1 ? maxMultiplier : 5;
}

/**
 * Thông số mô phỏng ghi vào level (trường simulation): những thứ game lấy từ scene chứ không từ level data.
 * Game so lại bằng checkLevelSimulation (ScenarioTypes) và báo lỗi khi scene khác. tutorial bỏ trống =
 * level có trường tutorial (luồng sinh mô phỏng box tutorial theo đúng trường đó).
 */
function simulationRecord(levelJson, totalSlots, tutorial) {
    return {
        freeSlots: totalSlots,
        tutorial: tutorial === undefined ? levelJson.tutorial !== undefined : !!tutorial,
    };
}
var MAX_WAIT = 90;
// 10 seed đầu là bộ kiểm thử gốc, giữ nguyên thứ tự để so được với kết quả cũ.
var FIXED_SEEDS = [10001, 12345, 20002, 30003, 42, 777, 888, 1234, 5678, 999983,
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

// Vị trí X của shelf ngang: wrap theo chu vi CỦA LANE đó (MovingShelf.wrapAround).
// hLoopSpan = 0 (lane chỉ có 1 shelf) -> game không wrap, shelf trôi đi vĩnh viễn.
function shelfLocalX(state, index) {
    var g = state.geom[index];
    var x = g.baseX + g.dir * state.dist;
    if (g.hLoopSpan <= 0) return x;
    if (g.dir > 0) {
        while (x >= WRAP_LIMIT) x -= g.hLoopSpan;
    } else {
        while (x <= -WRAP_LIMIT) x += g.hLoopSpan;
    }
    return x;
}

// Vị trí Y của shelf dọc: wrap khi vượt giới hạn, lùi lại đúng chu vi lane (MovingShelf.wrapAround)
function shelfLocalY(state, index) {
    var g = state.geom[index];
    var y = g.baseY + g.dir * state.dist;
    if (g.vLoopSpan <= 0) return y;
    if (g.dir > 0) {
        while (y >= VERT_LIMIT_TOP) y -= g.vLoopSpan;
    } else {
        while (y <= VERT_LIMIT_BOTTOM) y += g.vLoopSpan;
    }
    return y;
}

function isVisible(state, index) {
    var g = state.geom[index];
    // Khung ngang: shelf chỉ trôi theo X nên baseY cố định — nhưng VẪN phải xét Y, nếu
    // không thì "số hàng nhìn thấy" là vô nghĩa và bàn 12 hàng bị coi như thấy hết cùng lúc.
    // No-op trên mọi level hiện có (|posY*80| max = 800 < halfY mặc định 1371).
    if (g.axis === 'h') {
        return Math.abs(shelfLocalX(state, index)) <= VISIBLE_HALF_LOCAL
            && Math.abs(g.baseY) <= VISIBLE_HALF_LOCAL_Y;
    }
    if (g.axis === 'v') {
        return Math.abs(g.baseX) <= VISIBLE_HALF_LOCAL
            && Math.abs(shelfLocalY(state, index)) <= VISIBLE_HALF_LOCAL_Y;
    }
    // NONE (và FALLING chưa cài trong game): shelf đứng yên tại chỗ
    return Math.abs(g.baseX) <= VISIBLE_HALF_LOCAL && Math.abs(g.baseY) <= VISIBLE_HALF_LOCAL_Y;
}

function advanceTime(state, dt) {
    var progress = state.totalItems > 0 ? state.picked / state.totalItems : 0;
    state.dist += state.shelfSpeed * (1 + progress * (state.maxSpeedMultiplier - 1)) * dt;
}

function makeShelfStubs(shelves) {
    return shelves.map(function (layers) {
        return {
            getRemainingLayers: function () {
                return layers.map(function (ids) {
                    var goods = function () {
                        return ids.map(function (id) { return { getId: function () { return id; } }; });
                    };
                    return { getGoods: goods, getAllGoods: goods };
                });
            },
        };
    });
}

function selectNextBox(state) {
    var steering = Registry.require('ScenarioSteering');
    var progress = state.picked / state.totalItems;
    var activeBoxes = state.boxes.filter(function (b) { return b; }).map(function (b) { return { id: b.id, remaining: b.remaining }; });
    // Giống BoxManager: box tutorial cũng tính vào warmupBoxes box đầu game.
    var warmup = state.spawns.length < state.warmupBoxes;
    // Cùng một hàm với BoxManager/ScenarioDirector: box định sẵn đi trước director.
    var step = steering.planSpawnStep({
        config: state.config,
        ctx: {
            shelves: makeShelfStubs(state.shelves), activeBoxes: activeBoxes, lastCompletedBoxId: state.lastCompletedBoxId,
            progress: progress, boxSizes: state.boxSizes, warmup: warmup,
        },
        slotGoodsIds: state.slots.slice(),
        occupancy: state.slots.length,
        totalSlots: TOTAL_SLOTS,
        openingQueue: state.opening,
        rescueUsed: state.rescueUsed,
        rng: state.rng,
    });
    step.skipped.forEach(function (b) {
        state.openingSkipped++;
        state.log.push('opening skip id ' + b.id + ' size ' + b.size);
    });
    if (step.opening) {
        state.log.push('spawn id ' + step.box.id + ' size ' + step.box.size + ' opening occ=' + state.slots.length + ' prog=' + (progress * 100).toFixed(0) + '%');
        return { id: step.box.id, size: step.box.size, fallback: false, opening: true };
    }
    var decision = step.decision;
    if (!decision) return null;
    var candidates = step.candidates;
    if (decision.rescueConsumed) state.rescueUsed++;
    var risks = candidates.map(function (ev) { return ev.risk; });
    state.leverage.push({
        p: progress,
        maxRisk: risks.length ? Math.max.apply(null, risks) : 0,
        minRisk: risks.length ? Math.min.apply(null, risks) : 0,
        cands: new Set(candidates.map(function (ev) { return ev.id; })).size,
        hasLow: risks.some(function (r) { return r <= 1; }),
        hasMid: risks.some(function (r) { return r >= 1 && r <= 2; }),
        hasHigh: risks.some(function (r) { return r >= 3; }),
        emergency: decision.mode === 'rescue' && !decision.rescueConsumed && state.slots.length < TOTAL_SLOTS - 1,
    });
    if (decision.chosen) {
        if (step.sizeFallback) state.sizeFallbacks++;
        state.log.push('spawn id ' + decision.chosen.id + ' size ' + decision.chosen.size + (warmup ? ' warmup' : '') + (step.sizeFallback ? ' fallback' : '') + ' mode=' + decision.mode + ' occ=' + state.slots.length + ' prog=' + (progress * 100).toFixed(0) + '% risk=' + decision.chosen.risk + ' drain=' + decision.chosen.drain + ' peak=' + decision.peak);
        return { id: decision.chosen.id, size: decision.chosen.size, fallback: step.sizeFallback };
    }
    return null;
}

function fill(state) {
    var changed = true;
    while (changed) {
        changed = false;
        for (var i = 0; i < state.boxes.length; i++) {
            if (state.boxes[i]) continue;
            var pick = selectNextBox(state);
            if (!pick) continue;
            var box = { id: pick.id, size: pick.size, remaining: pick.size };
            state.boxes[i] = box;
            state.spawns.push({
                p: state.picked / state.totalItems, size: pick.size, fallback: pick.fallback, opening: !!pick.opening,
                open: state.boxes.filter(function (b) { return b; }).length,
            });
            changed = true;
            for (var s = state.slots.length - 1; s >= 0 && box.remaining > 0; s--) {
                if (state.slots[s] === pick.id) {
                    state.slots.splice(s, 1);
                    box.remaining--;
                }
            }
            if (box.remaining === 0) {
                completeBox(state, i);
            }
        }
    }
    if (state.boxes.every(function (b) { return !b; })) {
        state.outcome = 'WIN';
    }
}

function completeBox(state, position) {
    var box = state.boxes[position];
    state.completions.push(state.picked);
    state.lastCompletedBoxId = box.id;
    state.boxes[position] = null;
    fill(state);
    state.lastCompletedBoxId = -1;
}

function findFrontMatch(state, visibleOnly) {
    var activeBoxes = state.boxes.filter(function (b) { return b && b.remaining > 0; });
    for (var bi = 0; bi < activeBoxes.length; bi++) {
        var box = activeBoxes[bi];
        for (var i = 0; i < state.shelves.length; i++) {
            if (visibleOnly && !isVisible(state, i)) continue;
            var current = state.shelves[i][0];
            if (!current) continue;
            var idx = current.indexOf(box.id);
            if (idx >= 0) return { shelf: state.shelves[i], index: idx };
        }
    }
    return null;
}

/**
 * Người chơi Cẩn thận chờ shelf dễ đào nhất trôi vào màn (tối đa MAX_WAIT) thay vì đào ngay ở shelf đang thấy mà tốn
 * nhiều món lỗi hơn — shelf chạy vòng nên người thật chờ được. false = như bản cũ (chỉ xét shelf đang thấy); test so
 * với engine gốc tắt cờ này.
 */
var CAREFUL_WAIT_DIG = true;
function setCarefulWaitDig(on) {
    CAREFUL_WAIT_DIG = on !== false;
}

/** Shelf nên đào (visibleOnly: chỉ shelf đang thấy). Trả { shelf, index, key } hoặc null; key[0] = số món lỗi (Cẩn thận). */
function findDig(state, visibleOnly) {
    var activeBoxes = state.boxes.filter(function (b) { return b && b.remaining > 0; });
    var activeIds = new Set(activeBoxes.map(function (b) { return b.id; }));
    var bestShelf = null;
    var bestKey = [Infinity, Infinity];

    for (var i = 0; i < state.shelves.length; i++) {
        if (visibleOnly !== false && !isVisible(state, i)) continue;
        var shelf = state.shelves[i];
        if (!shelf[0] || shelf[0].length === 0) continue;
        for (var d = 1; d < shelf.length; d++) {
            if (!shelf[d].some(function (id) { return activeIds.has(id); })) continue;
            var junk = 0;
            for (var above = 0; above < d; above++) {
                junk += shelf[above].filter(function (id) { return !activeIds.has(id); }).length;
            }
            var key = state.opts.patient ? [junk, d] : [d, junk];
            if (key[0] < bestKey[0] || (key[0] === bestKey[0] && key[1] < bestKey[1])) {
                bestKey = key;
                bestShelf = shelf;
            }
            break;
        }
    }
    return bestShelf ? { shelf: bestShelf, index: 0, key: bestKey } : null;
}

function playerStep(state) {
    var waited = 0;
    for (;;) {
        var found = findFrontMatch(state, true);
        if (found) {
            pickAt(state, found.shelf, found.index);
            advanceTime(state, state.opts.pickInterval);
            return true;
        }

        var offscreen = findFrontMatch(state, false) !== null;
        var cautious = state.slots.length >= TOTAL_SLOTS - 1;
        var patience = state.opts.patient
            ? (offscreen ? MAX_WAIT : 0)
            : (cautious ? state.opts.cautiousPatience : state.opts.patience);
        // waited cộng dồn số thực: 150 × 0.6 = 89.99999…, so thẳng với 90 thì không bao giờ tới lượt đào
        var waitForCheapDig = false;
        if (waited + 1e-9 >= patience && state.opts.patient && CAREFUL_WAIT_DIG && waited + 1e-9 < MAX_WAIT) {
            var visDig = findDig(state, true), anyDig = findDig(state, false);
            waitForCheapDig = !!anyDig && (!visDig || anyDig.key[0] < visDig.key[0]);
        }
        if (waited + 1e-9 >= patience && !waitForCheapDig) {
            var dig = findDig(state, true);
            var fallback = state.shelves.findIndex(function (shelf, i) {
                return isVisible(state, i) && shelf[0] && shelf[0].length > 0;
            });
            var target = dig || (fallback >= 0 ? { shelf: state.shelves[fallback], index: 0 } : null);
            if (target) {
                var boxIds = state.boxes.filter(function (b) { return b; }).map(function (b) { return b.id + 'x' + b.remaining; }).join(',');
                var front = Array.from(new Set(state.shelves.flatMap(function (s) { return s[0] || []; }))).sort(function (a, b) { return a - b; }).join(',');
                state.log.push('DIG occ=' + state.slots.length + ' boxes=[' + boxIds + '] mặt ngoài=[' + front + ']');
                state.forcedJunk++;
                pickAt(state, target.shelf, target.index);
                advanceTime(state, state.opts.pickInterval);
                return true;
            }
        }
        advanceTime(state, state.opts.pickInterval);
        waited += state.opts.pickInterval;
        state.waited += state.opts.pickInterval;
        if (waited > MAX_WAIT) return false;
    }
}

function pickAt(state, shelf, index) {
    var id = shelf[0].splice(index, 1)[0];
    if (shelf[0].length === 0) {
        shelf.shift();
    }
    state.picked++;

    var box = state.boxes.find(function (b) { return b && b.id === id && b.remaining > 0; });
    if (box) {
        box.remaining--;
        if (box.remaining === 0) {
            completeBox(state, state.boxes.indexOf(box));
        }
        return;
    }
    state.slots.push(id);
    if (state.slots.length >= TOTAL_SLOTS) {
        state.outcome = 'LOSE';
    }
}

/**
 * Chạy 1 lượt sim. levelData từ levelFromJson; scenarioRaw là JSON kịch bản thô.
 * opts: { patient, pickInterval, patience, cautiousPatience, easyBoxes }
 */
function runScenario(levelData, scenarioRaw, seedOverride, opts) {
    var SeededRandom = Registry.require('SeededRandom').SeededRandom;
    var config = scenarioConfigOf(scenarioRaw);
    if (!config) {
        throw new Error('Config kịch bản không hợp lệ / disabled');
    }
    if (seedOverride !== undefined && seedOverride !== null) {
        config.seed = seedOverride;
    }
    var options = {
        patient: opts && opts.patient !== undefined ? !!opts.patient : true,
        pickInterval: (opts && opts.pickInterval) || 0.6,
        patience: (opts && opts.patience !== undefined) ? opts.patience : 2,
        cautiousPatience: (opts && opts.cautiousPatience !== undefined) ? opts.cautiousPatience : 20,
    };
    var easyBoxes = Math.max(1, Math.floor((opts && opts.easyBoxes) || 3));

    var shelves = levelData.items.map(function (s) { return s.map(function (l) { return l.slice(); }); });
    var totalItems = shelves.reduce(function (sum, s) {
        return sum + s.reduce(function (x, l) { return x + l.length; }, 0);
    }, 0);
    var state = {
        shelves: shelves,
        // level ghi tốc độ thì dùng số của level (như game khi useDataShelfSpeed bật), không thì ô ở bước 3
        shelfSpeed: levelData.shelfSpeed || SIM_SHELF_SPEED,
        maxSpeedMultiplier: levelData.maxSpeedMultiplier || SIM_MAX_SPEED_MULT,
        boxSizes: levelData.boxSizes,
        warmupBoxes: levelData.warmupBoxes || 0,
        opening: (levelData.openingBoxes || []).slice(),
        openingSkipped: 0,
        boxes: new Array(levelData.maxBoxes || 4).fill(null),
        spawns: [],
        sizeFallbacks: 0,
        slots: [],
        picked: 0,
        totalItems: totalItems,
        lastCompletedBoxId: -1,
        rescueUsed: 0,
        rng: new SeededRandom(config.seed),
        outcome: null,
        config: config,
        log: [],
        leverage: [],
        completions: [],
        geom: levelData.geom,
        loopSpan: levelData.loopSpan,
        dist: 0,
        forcedJunk: 0,
        waited: 0,
        opts: options,
    };

    // Món đặt sẵn trong box tutorial rời shelf ngay từ đầu và tính là đã nhặt (LevelLoader.onItemPicked).
    (levelData.tutorialBoxes || []).forEach(function (tb) {
        tb.cells.forEach(function (c) {
            var front = shelves[c][0];
            front.splice(front.indexOf(tb.id), 1);
            if (front.length === 0) shelves[c].shift();
            state.picked++;
        });
        state.boxes[tb.position] = { id: tb.id, size: tb.size, remaining: tb.size - tb.cells.length };
        state.spawns.push({ p: 0, size: tb.size, fallback: false, tutorial: true, open: state.boxes.filter(function (b) { return b; }).length });
    });

    fill(state);

    var trajectory = [];
    var maxOcc = 0;
    var picksAt3Plus = 0;
    var guard = 0;
    while (!state.outcome && guard++ < 10000) {
        if (!playerStep(state)) {
            state.outcome = state.boxes.every(function (b) { return !b; }) ? 'WIN' : 'STALL';
            break;
        }
        var occ = state.slots.length;
        maxOcc = Math.max(maxOcc, occ);
        if (occ >= 3) picksAt3Plus++;
        trajectory.push({ p: state.picked / state.totalItems, occ: occ });
    }
    if (!state.outcome) state.outcome = 'STALL';

    var fineSum = [], fineCnt = [], maxFine = [];
    for (var fi = 0; fi < 50; fi++) { fineSum.push(0); fineCnt.push(0); maxFine.push(null); }
    trajectory.forEach(function (t) {
        var f = fineBucketOf(t.p);
        fineSum[f] += t.occ;
        fineCnt[f]++;
        maxFine[f] = maxFine[f] === null ? t.occ : Math.max(maxFine[f], t.occ);
    });
    var avgFine = fineSum.map(function (s, i) { return fineCnt[i] ? s / fineCnt[i] : null; });
    // Đoạn 10% b gộp 5 đoạn 2% liền nhau; occupancy là số nguyên nên tổng cộng dồn không lệch số cũ.
    var avgBuckets = [], maxBuckets = [];
    for (var bi = 0; bi < 10; bi++) {
        var sum = 0, cnt = 0, peak = null;
        for (var fk = 5 * bi; fk < 5 * bi + 5; fk++) {
            sum += fineSum[fk];
            cnt += fineCnt[fk];
            if (maxFine[fk] !== null) peak = peak === null ? maxFine[fk] : Math.max(peak, maxFine[fk]);
        }
        avgBuckets.push(cnt ? sum / cnt : null);
        maxBuckets.push(peak);
    }
    var avgLine = avgBuckets.map(function (v) { return v === null ? '-' : v.toFixed(1); }).join(' ');
    var maxLine = maxBuckets.map(function (v) { return v === null ? '-' : String(v); }).join(' ');
    var endProgress = state.picked / state.totalItems;

    var levBuckets = [];
    for (var li = 0; li < 10; li++) levBuckets.push([]);
    state.leverage.forEach(function (l) { levBuckets[Math.min(9, Math.floor(l.p * 10))].push(l); });
    var leverageBuckets = levBuckets.map(function (b) {
        if (!b.length) return null;
        return {
            maxRisk: b.reduce(function (x, y) { return x + y.maxRisk; }, 0) / b.length,
            cands: b.reduce(function (x, y) { return x + y.cands; }, 0) / b.length,
            lowRate: b.filter(function (y) { return y.hasLow; }).length / b.length,
            midRate: b.filter(function (y) { return y.hasMid; }).length / b.length,
            highRate: b.filter(function (y) { return y.hasHigh; }).length / b.length,
        };
    });
    var leverageLine = leverageBuckets.map(function (v) {
        return v === null ? '-' : v.maxRisk.toFixed(1) + '|' + v.cands.toFixed(0);
    }).join('  ');

    var thinBuckets = 0;
    var rangeGaps = 0;
    for (var lbi = 0; lbi <= 8; lbi++) {
        var lb = leverageBuckets[lbi];
        if (!lb) continue;
        if (lb.cands < 2) thinBuckets++;
        if (lbi <= 7 && (lb.lowRate < 0.5 || lb.midRate < 0.5)) rangeGaps++;
    }

    return {
        outcome: state.outcome,
        maxOcc: maxOcc,
        picksAt3Plus: picksAt3Plus,
        rescueUsed: state.rescueUsed,
        avgBuckets: avgBuckets,
        maxBuckets: maxBuckets,
        avgFine: avgFine,
        maxFine: maxFine,
        avgLine: avgLine,
        maxLine: maxLine,
        endProgress: endProgress,
        leverageBuckets: leverageBuckets,
        leverageLine: leverageLine,
        bandRmse: bandRmseOf(avgBuckets, config),
        waves: countOccWaves(maxBuckets),
        thinBuckets: thinBuckets,
        rangeGaps: rangeGaps,
        emergencyRescue: state.leverage.filter(function (l) { return l.emergency; }).length,
        openingSpawned: state.spawns.filter(function (s) { return s.opening; }).length,
        openingSkipped: state.openingSkipped,
        box1: state.completions.length > 0 ? state.completions[0] : null,
        // Số pick để xong N box đầu — N do "mở màn dễ" đặt (mặc định 3, như bản cũ).
        easyBoxes: easyBoxes,
        boxN: state.completions.length >= easyBoxes ? state.completions[easyBoxes - 1] : null,
        log: state.log,
        forcedJunk: state.forcedJunk,
        waited: state.waited,
        picks: state.picked,
        spawnSizes: state.spawns,
        sizeFallbacks: state.sizeFallbacks,
        // Trong warmupBoxes box đầu (tính cả box tutorial), bao nhiêu box thật sự là box 2.
        warmupHit: state.spawns.slice(0, state.warmupBoxes).filter(function (sp) { return sp.size === 2; }).length,
        warmupTotal: Math.min(state.warmupBoxes, state.spawns.length),
    };
}

/** Đoạn 2% (0..49) của progress p; luôn nằm trong đoạn 10% floor(p*10), nên 5 đoạn gộp lại đúng đoạn 10% cũ. */
function fineBucketOf(p) {
    var coarse = Math.min(9, Math.floor(p * 10));
    return Math.min(Math.max(Math.floor(p * 50), coarse * 5), coarse * 5 + 4);
}

function bandAtProgress(cfg, progress) {
    if (!cfg || !cfg.phases || !cfg.phases.length) return [0, 5];
    for (var i = 0; i < cfg.phases.length; i++) {
        if (progress < cfg.phases[i].until) return cfg.phases[i].slotBand;
    }
    return cfg.phases[cfg.phases.length - 1].slotBand;
}

function bandRmseOf(avgBuckets, cfg) {
    var sum = 0, n = 0;
    for (var i = 0; i < avgBuckets.length; i++) {
        if (avgBuckets[i] === null || avgBuckets[i] === undefined) continue;
        var band = bandAtProgress(cfg, i / 10 + 0.05);
        var occ = avgBuckets[i];
        var err = occ < band[0] ? band[0] - occ : (occ > band[1] ? occ - band[1] : 0);
        sum += err * err;
        n++;
    }
    return n ? Math.sqrt(sum / n) : 0;
}

function countOccWaves(maxBuckets) {
    var waves = 0;
    var inWave = false;
    var level = waveLevel();
    for (var i = 0; i < maxBuckets.length; i++) {
        var v = maxBuckets[i];
        if (v === null || v === undefined) continue;
        if (v >= level) {
            if (!inWave) { waves++; inWave = true; }
        } else if (v <= level - 1) {
            inWave = false;
        }
    }
    return waves;
}

// ═══════════════════════════ Nhắm một kịch bản ═══════════════════════════

/**
 * Số sóng của kịch bản mà một lượt chạy đã có, đo theo từng cửa sổ của plan trên lưới 2% (maxFine): cửa sổ sóng tính khi
 * đỉnh chạm mức sóng VÀ trước nó slot đã xả về dưới mức (<= mức - 1) ở cửa sổ nghỉ (hoặc ở chính cửa sổ sóng trước không
 * đạt). Lưới 10% (countOccWaves) không thấy được khoảng nghỉ 10% vắt qua hai ô nên đếm hai sóng dính làm một.
 */
function planWaveHits(run, plan) {
    var level = waveLevel();
    var hits = 0, rested = true;
    plan.windows.forEach(function (w) {
        var peak = null, low = null;
        run.maxFine.forEach(function (v, j) {
            var c = (j + 0.5) / run.maxFine.length;
            if (v === null || c < w.from || c >= w.to) return;
            peak = peak === null ? v : Math.max(peak, v);
            low = low === null ? v : Math.min(low, v);
        });
        if (peak === null) return; // cửa sổ chưa tới (lượt kết thúc sớm)
        if (w.kind === 'wave' && peak >= level && rested) { hits++; rested = false; return; }
        if (w.kind !== 'wave' || peak < level) rested = rested || low <= level - 1;
    });
    return hits;
}

/**
 * Chia kịch bản thành các cửa sổ progress: 'lose' (pha cho thua và band chạm trần slot), 'wave' (band từ 3 trở lên),
 * còn lại 'calm'. Cửa sổ liền nhau cùng loại được gộp. Trả null nếu kịch bản không bật.
 */
function scenarioPhasePlan(scenarioRaw) {
    var cfg = scenarioConfigOf(scenarioRaw);
    if (!cfg) return null;
    var windows = [];
    var from = 0;
    var level = waveLevel();
    cfg.phases.forEach(function (ph) {
        var allowLose = ph.allowLose !== undefined ? ph.allowLose : cfg.allowLose;
        var kind = allowLose && ph.slotBand[1] >= TOTAL_SLOTS ? 'lose' : (ph.slotBand[0] >= level ? 'wave' : 'calm');
        var last = windows[windows.length - 1];
        if (last && last.kind === kind) {
            last.to = ph.until;
            last.band = [Math.min(last.band[0], ph.slotBand[0]), Math.max(last.band[1], ph.slotBand[1])];
        } else {
            windows.push({ from: from, to: ph.until, kind: kind, band: [ph.slotBand[0], ph.slotBand[1]] });
        }
        from = ph.until;
    });
    return {
        windows: windows,
        waveCount: windows.filter(function (w) { return w.kind === 'wave'; }).length,
    };
}

/**
 * Tỉ lệ thắng mục tiêu của kịch bản thắng-thua ngẫu nhiên (trường winRate: [min, max] trong 0..1, chỉ tool đọc;
 * game bỏ qua). null nếu không có hoặc sai. Có trường này thì kết cục cần đạt là 'MIXED'.
 */
function scenarioWinRate(raw) {
    var w = raw && raw.winRate;
    return Array.isArray(w) && w.length === 2 && typeof w[0] === 'number' && typeof w[1] === 'number'
        && w[0] >= 0 && w[1] <= 1 && w[0] <= w[1] ? [w[0], w[1]] : null;
}

/**
 * Ngưỡng thắng của người chơi cẩn thận (trường carefulWin, 0 < x <= 1, chỉ tool đọc; game bỏ qua). Có trường này thì kết
 * cục cần đạt là 'CAREFUL': kiểu chơi Cẩn thận phải thắng >= ngưỡng, kiểu Hấp tấp được thua (chỉ ghi). null nếu thiếu/sai.
 */
/**
 * Kịch bản từ đường cong độ khó (P3). text: các cặp "mức/đến%" cách nhau dấu phẩy, vd "0/10, 3/25, 0/35, 4/55".
 * Mức: 0 êm [0,1] tự cứu · 1 thả lỏng [0,2] tự cứu · 2 nhẹ [2,3] · 3 sóng vừa [3,3] · 4 sóng mạnh [3,4] · 5 cho thua [4,5].
 * Mức liền nhau trùng thì gộp. Không có mức 5 thì kịch bản là CAREFUL (carefulWin 0.9). Sai định dạng thì ném lỗi tiếng Việt.
 */
var CURVE_LEVELS = [
    { slotBand: [0, 1], rescue: 'auto' }, { slotBand: [0, 2], rescue: 'auto' }, { slotBand: [2, 3], rescue: 'off' },
    { slotBand: [3, 3], rescue: 'off' }, { slotBand: [3, 4], rescue: 'off' }, { slotBand: [4, 5], rescue: 'off', allowLose: true },
];
function scenarioFromCurve(text, name) {
    var parts = String(text || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!parts.length) throw new Error('Đường cong trống. Ví dụ: 0/10, 3/25, 0/35, 4/55, 0/65, 4/88, 1/100');
    var phases = [], last = 0, lose = false;
    parts.forEach(function (part) {
        var m = /^(\d)\s*\/\s*(\d+(?:\.\d+)?)\s*%?$/.exec(part);
        if (!m) throw new Error('"' + part + '" sai dạng mức/đến%, vd 3/25.');
        var lv = Number(m[1]), until = Number(m[2]) / 100;
        if (lv > 5) throw new Error('"' + part + '": mức chỉ từ 0 đến 5.');
        if (!(until > last) || until > 1) throw new Error('"' + part + '": mốc % phải tăng dần và không quá 100.');
        var ph = Object.assign({ until: until }, JSON.parse(JSON.stringify(CURVE_LEVELS[lv])));
        if (lv === 5) lose = true;
        var prev = phases[phases.length - 1];
        if (prev && prev.lv === lv) prev.until = until; else { ph.lv = lv; phases.push(ph); }
        last = until;
    });
    if (last < 1) throw new Error('Mốc cuối phải là 100%.');
    var raw = {
        enabled: true, name: name || 'curve', seed: 24680, rescueTriggerAt: 4, rescueBudget: -1, allowLose: false,
        pushTarget: 'projected',
        phases: phases.map(function (ph) { var o = Object.assign({}, ph); delete o.lv; return o; }),
    };
    if (!lose) raw.carefulWin = 0.9;
    return raw;
}

function scenarioCarefulWin(raw) {
    var x = raw && raw.carefulWin;
    return typeof x === 'number' && x > 0 && x <= 1 ? x : null;
}

/** Kết cục cần đạt đọc như WIN (band êm/căng, chẩn đoán): 'WIN' và 'CAREFUL'. */
function winLike(expect) {
    return expect === 'WIN' || expect === 'CAREFUL';
}

/** Tỉ lệ thắng của các lượt và nó có nằm trong range [min, max] không. */
function winRateIn(runs, range) {
    var rate = runs.length ? runs.filter(function (r) { return r.outcome === 'WIN'; }).length / runs.length : 0;
    return { rate: rate, ok: rate >= range[0] && rate <= range[1] };
}

/**
 * Chấm một loạt lượt chạy với kịch bản: kết cục, bám band, đủ số sóng, và (kịch bản thua có loseAt) mốc thua.
 * results: mảng kết quả runScenario; expect: 'WIN'|'LOSE'|'MIXED'|'CAREFUL'; mode: 'patient'|'greedy' (chỉ CAREFUL cần).
 * CAREFUL (kịch bản có carefulWin): Cẩn thận đạt khi tỉ lệ thắng >= carefulWin; Hấp tấp chỉ ghi tỉ lệ thắng (info, luôn
 * đạt); đủ sóng chỉ tính lượt thắng. MIXED (kịch bản có winRate): kết cục đạt khi tỉ lệ
 * thắng nằm trong winRate, value = 1 − khoảng cách tới khoảng đó (cao hơn là tốt hơn, để xếp hạng như WIN/LOSE);
 * đủ sóng chỉ tính trên lượt thắng vì lượt thua dừng giữa chừng, không thể đi hết các sóng.
 */
function scenarioFitness(results, scenarioRaw, expect, mode) {
    var cfg = scenarioConfigOf(scenarioRaw);
    var plan = scenarioPhasePlan(scenarioRaw);
    var n = results.length;
    var criteria = [];

    var wins = results.filter(function (r) { return r.outcome === 'WIN'; }).length;
    if (expect === 'CAREFUL') {
        var cw = scenarioCarefulWin(scenarioRaw) || 0.9;
        var cwr = n ? wins / n : 0;
        criteria.push(mode === 'greedy'
            ? { key: 'outcome', value: cwr, threshold: null, info: true, winRate: cwr, pass: true }
            : { key: 'outcome', value: cwr, threshold: cw, winRate: cwr, pass: cwr >= cw });
    } else if (expect === 'MIXED') {
        var range = scenarioWinRate(scenarioRaw) || [0, 1];
        var wr = n ? wins / n : 0;
        var gap = wr < range[0] ? range[0] - wr : (wr > range[1] ? wr - range[1] : 0);
        criteria.push({ key: 'outcome', value: 1 - gap, threshold: range, winRate: wr, pass: gap === 0 });
    } else {
        var okCount = results.filter(function (r) { return r.outcome === expect; }).length;
        var outcomeRate = n ? okCount / n : 0;
        criteria.push({ key: 'outcome', value: outcomeRate, threshold: 0.95, pass: outcomeRate >= 0.95 });
    }

    // Band theo đoạn 10%: so với mọi pha phủ đoạn đó (đoạn vắt ranh giới sóng/êm nhận band của cả hai — slot cần
    // thời gian xả). Pha sóng chấm bằng ĐỈNH TB (sóng là lúc chạm 3–4 slot, TB cả đoạn ở 3–4 nghĩa là sắp thua liên
    // tục); pha êm chấm bằng TB. Pha thua (band chạm trần) không chấm band — kết cục và mốc thua lo phần đó.
    var level = waveLevel();
    var phaseRanges = [];
    var from0 = 0;
    cfg.phases.forEach(function (ph) {
        var allowLose = ph.allowLose !== undefined ? ph.allowLose : cfg.allowLose;
        if (!(allowLose && ph.slotBand[1] >= TOTAL_SLOTS)) {
            phaseRanges.push({ from: from0, to: ph.until, band: ph.slotBand, wave: ph.slotBand[0] >= level });
        }
        from0 = ph.until;
    });
    var meanAt = function (key, i) {
        var vals = [];
        results.forEach(function (r) { if (typeof r[key][i] === 'number') vals.push(r[key][i]); });
        return vals.length ? avgOf(vals) : null;
    };
    var hit = 0, seen = 0, buckets = [];
    for (var i = 0; i < 10; i++) {
        var avg = meanAt('avgBuckets', i);
        var peak = meanAt('maxBuckets', i);
        var live = phaseRanges.filter(function (p) { return p.from < (i + 1) / 10 && p.to > i / 10; });
        if (avg === null || !live.length) continue;
        // Pha lệch ít nhất quyết định; dev > 0 là quá nóng, < 0 là quá nguội.
        var bestDev = null, bestPh = null;
        live.forEach(function (p) {
            var occ = p.wave && peak !== null ? peak : avg;
            var dev = occ < p.band[0] ? occ - p.band[0] : (occ > p.band[1] ? occ - p.band[1] : 0);
            if (bestDev === null || Math.abs(dev) < Math.abs(bestDev)) { bestDev = dev; bestPh = p; }
        });
        seen++;
        var ok = Math.abs(bestDev) <= 0.5;
        if (ok) hit++;
        buckets.push({ i: i, avg: avg, peak: peak, band: bestPh.band, wave: bestPh.wave, dev: bestDev, ok: ok });
    }
    var bandRate = seen ? hit / seen : 0;
    criteria.push({ key: 'band', value: bandRate, threshold: 2 / 3, pass: bandRate >= 2 / 3 });

    var waveRuns = expect === 'MIXED' || expect === 'CAREFUL' ? results.filter(function (r) { return r.outcome === 'WIN'; }) : results;
    var wavesRate = waveRuns.length ? waveRuns.filter(function (r) { return planWaveHits(r, plan) >= plan.waveCount; }).length / waveRuns.length : 0;
    criteria.push({ key: 'waves', value: wavesRate, threshold: 0.8, pass: wavesRate >= 0.8 });

    if (expect === 'LOSE' && cfg.loseAt !== undefined) {
        var ends = results.filter(function (r) { return r.outcome === 'LOSE'; }).map(function (r) { return r.endProgress; });
        var off = ends.length ? Math.abs(avgOf(ends) - cfg.loseAt) : Infinity;
        criteria.push({ key: 'loseAt', value: off, threshold: 0.05, pass: off <= 0.05 });
    }

    // Cửa sổ sóng đo bằng đỉnh (maxFine), cùng thước với chỉ tiêu band; cửa sổ khác đo bằng TB.
    var windowOcc = plan.windows.map(function (w) {
        var sum = 0, cnt = 0;
        results.forEach(function (r) {
            (w.kind === 'wave' ? r.maxFine : r.avgFine).forEach(function (v, j) {
                var c = (j + 0.5) / 50;
                if (v === null || c < w.from || c >= w.to) return;
                sum += v;
                cnt++;
            });
        });
        return cnt ? sum / cnt : null;
    });

    // Cửa sổ sóng: tỉ lệ lượt (cùng tập với chỉ tiêu đủ sóng) có đỉnh chạm mức sóng trong cửa sổ — vòng dò nới theo từng sóng.
    var windowHit = plan.windows.map(function (w) {
        if (w.kind !== 'wave' || !waveRuns.length) return null;
        return waveRuns.filter(function (r) {
            return r.maxFine.some(function (v, j) { var c = (j + 0.5) / r.maxFine.length; return v !== null && c >= w.from && c < w.to && v >= level; });
        }).length / waveRuns.length;
    });

    var loseEnds = results.filter(function (r) { return r.outcome === 'LOSE'; }).map(function (r) { return r.endProgress; });
    return {
        pass: criteria.every(function (c) { return c.pass; }),
        windowHit: windowHit,
        criteria: criteria,
        windowOcc: windowOcc,
        loseRate: n ? loseEnds.length / n : 0,
        winRate: n ? wins / n : 0,
        // Cho phần chẩn đoán: band từng đoạn, mốc thua, số sóng TB / cần.
        buckets: buckets,
        loseEnds: loseEnds,
        wavesAvg: n ? avgOf(results.map(function (r) { return planWaveHits(r, plan); })) : 0,
        wavesNeed: plan.waveCount,
    };
}

/**
 * So hai board đã chấm (a.fitness.patient/greedy): âm = a tốt hơn.
 * Thứ tự: số kiểu chơi đạt, kết cục tệ nhất, TB band, TB sóng, độ lệch mốc thua (nhỏ hơn tốt hơn).
 */
function compareTargetBoards(a, b) {
    var modes = ['patient', 'greedy'];
    var val = function (x, key, missing) {
        return modes.map(function (m) {
            var c = x.fitness[m].criteria.filter(function (k) { return k.key === key; })[0];
            return c ? c.value : missing;
        });
    };
    var passes = function (x) { return modes.filter(function (m) { return x.fitness[m].pass; }).length; };
    var d = passes(b) - passes(a);
    if (d) return d;
    d = Math.min.apply(null, val(b, 'outcome', 0)) - Math.min.apply(null, val(a, 'outcome', 0));
    if (d) return d;
    d = avgOf(val(b, 'band', 0)) - avgOf(val(a, 'band', 0));
    if (d) return d;
    d = avgOf(val(b, 'waves', 0)) - avgOf(val(a, 'waves', 0));
    if (d) return d;
    return avgOf(val(a, 'loseAt', 0)) - avgOf(val(b, 'loseAt', 0));
}

/**
 * Vì sao board nhắm kịch bản trượt và nên thử gì. best: ứng viên của runTargetSearch (fitness, intensities, report,
 * levelJson). Trả [{ key, why, fixes: [chuỗi] }] — rỗng khi đạt. Gợi ý dựa trên số đo của chính board này.
 * ponytail: luật tay theo số đo ma trận 6x6 (2026-11-12), chưa tự chạy thử gợi ý — thêm "what-if" nếu luật đoán sai nhiều.
 */
function diagnoseTarget(best, scenarioRaw, expect) {
    // CAREFUL: chỉ kiểu Cẩn thận chấm kết cục (Hấp tấp luôn đạt), nên chẩn đoán như WIN.
    if (expect === 'CAREFUL') expect = 'WIN';
    var cfg = scenarioConfigOf(scenarioRaw);
    var plan = scenarioPhasePlan(scenarioRaw);
    var modes = [['patient', 'Cẩn thận'], ['greedy', 'Hấp tấp']];
    var crit = function (m, k) { return best.fitness[m].criteria.filter(function (c) { return c.key === k; })[0]; };
    var failIn = function (k) {
        return modes.filter(function (m) { var c = crit(m[0], k); return c && !c.pass; });
    };
    var pct = function (p) { return Math.round(p * 100) + '%'; };
    var bandTxt = function (b) { return '[' + b[0] + ', ' + b[1] + ']'; };
    var L = 0;
    best.levelJson.cells.forEach(function (c) { L = Math.max(L, c.itemsLayer.length); });
    var M = best.levelJson.maxBoxes || 4;
    var phaseAt = function (p) {
        var from = 0;
        for (var i = 0; i < cfg.phases.length; i++) {
            if (p < cfg.phases[i].until) return { from: from, ph: cfg.phases[i] };
            from = cfg.phases[i].until;
        }
        return { from: from, ph: cfg.phases[cfg.phases.length - 1] };
    };
    var loseOk = function (ph) { return ph.allowLose !== undefined ? ph.allowLose : cfg.allowLose; };
    var out = [];

    if (failIn('outcome').length) {
        var lines = [], fixes = [];
        modes.forEach(function (m) {
            var f = best.fitness[m[0]];
            if (crit(m[0], 'outcome').pass) return;
            if (expect === 'MIXED') {
                var oc = crit(m[0], 'outcome');
                lines.push(m[1] + ': thắng ' + pct(f.winRate) + ' lượt, cần ' + pct(oc.threshold[0]) + '–' + pct(oc.threshold[1]));
            } else if (expect === 'WIN') {
                // Đếm lượt thua theo pha (lấy TB sẽ rơi vào pha êm khi thua rải ở nhiều sóng).
                var byPhase = {};
                f.loseEnds.forEach(function (p) {
                    var a = phaseAt(p);
                    var k = pct(a.from) + '–' + pct(a.ph.until) + ' band ' + bandTxt(a.ph.slotBand);
                    byPhase[k] = (byPhase[k] || 0) + 1;
                });
                var where = Object.keys(byPhase).map(function (k) { return k + ': ' + byPhase[k]; }).join(', ');
                lines.push(m[1] + ': thua ' + pct(f.loseRate) + ' lượt' + (where ? ' (' + where + ')' : ''));
            } else {
                lines.push(m[1] + ': chỉ thua ' + pct(f.loseRate) + ' lượt');
            }
        });
        var loseWaves = cfg.phases.filter(function (ph) { return loseOk(ph) && ph.slotBand[1] < TOTAL_SLOTS; });
        if (expect === 'MIXED') {
            var range2 = scenarioWinRate(scenarioRaw) || [0, 1];
            var avgWin = avgOf(modes.map(function (m) { return best.fitness[m[0]].winRate; }));
            if (avgWin > range2[1]) {
                fixes.push('Thắng nhiều quá — làm sóng khó hơn: thêm 1 lớp shelf (' + L + ' → ' + (L + 1) + ').');
                if (M > 2) fixes.push('Giảm "Số box order tối đa" ' + M + ' → ' + (M - 1) + '.');
                if (!loseWaves.length) fixes.push('Thêm "allowLose": true cho các pha sóng — không pha nào cho thua thì director chặn mọi lượt thua.');
                else fixes.push('Bỏ rescue "auto" ở pha êm ngay sau sóng, để sóng kéo dài hơn.');
            } else {
                fixes.push('Thua nhiều quá — làm sóng dễ hơn: tăng "Số box order tối đa" ' + M + ' → ' + (M + 1) + '.');
                if (L >= 4) fixes.push('Bớt 1 lớp shelf (' + L + ' → ' + (L - 1) + ').');
                if (loseWaves.length > 1) fixes.push('Bỏ allowLose ở 1 trong ' + loseWaves.length + ' pha sóng.');
            }
        } else if (expect === 'WIN' && (cfg.allowLose || cfg.phases.some(loseOk))) {
            fixes.push('Kịch bản có pha allowLose nên director được phép đẩy tới thua — không board nào giữ được ≥95% thắng. '
                + 'Bỏ allowLose ở ' + (loseWaves.length ? loseWaves.length + ' pha sóng' : 'các pha') + ', hoặc đổi "Kết cục cần đạt" thành LOSE.');
        } else if (expect === 'WIN') {
            fixes.push('Tăng "Số box order tối đa" ' + M + ' → ' + (M + 1) + ' (nhiều box mở thì ít món kẹt slot).');
            fixes.push('Hạ band của pha hay thua đi 1, hoặc để rescue "auto" ở pha đó.');
            if (L >= 4) fixes.push('Bớt 1 lớp shelf (' + L + ' → ' + (L - 1) + ').');
        } else {
            if (M > 2) fixes.push('Giảm "Số box order tối đa" ' + M + ' → ' + (M - 1) + '.');
            fixes.push('Thêm 1 lớp shelf (' + L + ' → ' + (L + 1) + ').');
            fixes.push('Pha cuối cần allowLose: true và band chạm trần [' + TOTAL_SLOTS + ', ' + TOTAL_SLOTS + '].');
        }
        out.push({ key: 'outcome', why: lines.join(' · '), fixes: fixes });
    }

    if (failIn('loseAt').length) {
        var ends = [];
        modes.forEach(function (m) { ends = ends.concat(best.fitness[m[0]].loseEnds); });
        var at2 = avgOf(ends);
        var early = at2 < cfg.loseAt;
        out.push({
            key: 'loseAt',
            why: 'Thua TB ở ' + pct(at2) + ', mục tiêu ' + pct(cfg.loseAt) + ' — ' + (early ? 'sớm' : 'muộn') + ' quá 5%.',
            fixes: early
                ? (cfg.steerLoseAt ? ['Đã bật steerLoseAt; hạ band sóng trước mốc thua, hoặc tăng "Số box order tối đa" ' + M + ' → ' + (M + 1) + '.']
                    : ['Bật "steerLoseAt": true trong kịch bản — director giữ không cho thua trước loseAt (đo 6x6: lệch còn 1–5%).'])
                : ['Cho pha thua bắt đầu sớm hơn, hoặc giảm "Số box order tối đa" ' + M + ' → ' + Math.max(1, M - 1) + '.'],
        });
    }

    if (failIn('band').length) {
        // Gộp đoạn trượt của cả hai kiểu chơi; mỗi đoạn lấy lệch lớn nhất.
        var worst = {};
        modes.forEach(function (m) {
            best.fitness[m[0]].buckets.forEach(function (b) {
                if (b.ok) return;
                if (!worst[b.i] || Math.abs(b.dev) > Math.abs(worst[b.i].dev)) worst[b.i] = b;
            });
        });
        var groups = { cold: [], hot: [] };
        Object.keys(worst).forEach(function (k) {
            var b = worst[k];
            var g = b.wave && b.dev < 0 ? 'cold' : (!b.wave && b.dev > 0 ? 'hot' : null);
            if (g) groups[g].push(b);
        });
        var desc = function (b) {
            return pct(b.i / 10) + '–' + pct((b.i + 1) / 10) + ': ' + (b.wave ? 'đỉnh ' + b.peak.toFixed(1) : 'TB ' + b.avg.toFixed(1))
                + ' / band ' + bandTxt(b.band);
        };
        if (groups.cold.length) {
            var waveIdx = [];
            plan.windows.forEach(function (w, wi) { if (w.kind === 'wave') waveIdx.push(wi); });
            var maxed = waveIdx.length && waveIdx.every(function (wi) { return (best.intensities[wi] || 0) >= 1; });
            var f2 = [];
            if (cfg.pushTarget !== 'projected') f2.push('Bật "Nhắm sóng theo độ đầy thật" (pushTarget: "projected").');
            f2.push('Thêm 1 lớp shelf (' + L + ' → ' + (L + 1) + ') — nhiều lớp thì đủ chỗ vùi item khó (đo 6x6: two_waves_win chỉ đạt ở 4 lớp).');
            if (M > 2) f2.push('Giảm "Số box order tối đa" ' + M + ' → ' + (M - 1) + ' (ít box mở thì món kẹt slot nhiều hơn — nhưng dễ thua hơn).');
            var high = groups.cold.filter(function (b) { return b.band[0] > 3; });
            if (high.length) f2.push('Band ' + bandTxt(high[0].band) + ' rất nóng; [3, 4] dễ đạt hơn nhiều.');
            out.push({
                key: 'band', why: 'Sóng chưa đủ cao — ' + groups.cold.map(desc).join('; ')
                    + (maxed ? '. Cường độ nắn đã chạm 1, board không còn vắt thêm được.' : '.'),
                fixes: f2,
            });
        }
        if (groups.hot.length) {
            out.push({
                key: 'band', why: 'Pha êm quá nóng — ' + groups.hot.map(desc).join('; ') + '.',
                fixes: ['Pha êm ngay sau sóng cần thời gian xả slot: kéo dài pha đó, hoặc nới band lên [0, 2].',
                    'Tăng "Số box order tối đa" ' + M + ' → ' + (M + 1) + '.'],
            });
        }
    }

    if (failIn('waves').length) {
        var f0 = best.fitness.patient, f1 = best.fitness.greedy;
        var gaps = [];
        plan.windows.forEach(function (w, wi) {
            if (w.kind === 'calm' && wi > 0 && wi < plan.windows.length - 1) gaps.push(w.to - w.from);
        });
        var f3 = [];
        var shortGap = gaps.filter(function (g) { return g < 0.15; }).length;
        if (shortGap) f3.push(shortGap + ' khoảng êm giữa hai sóng ngắn hơn 15% tiến độ — độ đầy chưa kịp rơi về ≤ ' + (waveLevel() - 1) + ' nên hai sóng dính làm một. Kéo dài khoảng êm.');
        if (best.report && best.report.unshapedWindows.length) f3.push('Có sóng chỉ rơi vào lớp cuối nên không nắn được — dời sóng sớm hơn hoặc thêm lớp.');
        f3.push('Thêm 1 lớp shelf (' + L + ' → ' + (L + 1) + ').');
        out.push({
            key: 'waves', why: 'TB ' + f0.wavesAvg.toFixed(1) + ' (cẩn thận) / ' + f1.wavesAvg.toFixed(1) + ' (hấp tấp) sóng mỗi lượt, cần ' + f0.wavesNeed + '.',
            fixes: f3,
        });
    }
    return out;
}

// ═══════════════════════════ Battery + chấm điểm ═══════════════════════════

function avgOf(xs) {
    return xs.length ? xs.reduce(function (a, b) { return a + b; }, 0) / xs.length : 0;
}

/**
 * Biểu đồ: trung bình qua mọi lượt của độ đầy TB và đỉnh từng đoạn 2%; đoạn mà lượt đã thua trước đó không tính.
 * results: mảng kết quả runScenario (cần avgFine, maxFine).
 */
function fineSeriesOf(results) {
    var fineSum = [], finePeakSum = [], fineCnt = [];
    for (var fi = 0; fi < 50; fi++) { fineSum.push(0); finePeakSum.push(0); fineCnt.push(0); }
    results.forEach(function (r) {
        r.avgFine.forEach(function (v, i) {
            if (v === null) return;
            fineSum[i] += v;
            finePeakSum[i] += r.maxFine[i];
            fineCnt[i]++;
        });
    });
    return {
        fineAvg: fineSum.map(function (s, i) { return fineCnt[i] ? s / fineCnt[i] : null; }),
        finePeak: finePeakSum.map(function (s, i) { return fineCnt[i] ? s / fineCnt[i] : null; }),
    };
}

/**
 * scenarios: [{ name, raw, expect: 'WIN'|'LOSE', calm, tension }]
 * options: { seeds: [...], modes: ['viewport'], patient }
 */
function runBattery(levelData, scenarios, options, onProgress) {
    var stepsPerScenarioMode = 1 + options.seeds.length;
    var total = scenarios.length * options.modes.length * stepsPerScenarioMode;
    var done = 0;
    var result = { scenarios: [], score: null };

    scenarios.forEach(function (sc) {
        var entry = { name: sc.name, expect: sc.expect, calm: sc.calm, tension: sc.tension, modes: {} };
        if (sc.expect === 'MIXED') entry.winRate = scenarioWinRate(sc.raw) || [0, 1];
        if (sc.expect === 'CAREFUL') entry.carefulWin = scenarioCarefulWin(sc.raw) || 0.9;
        options.modes.forEach(function (mode) {
            var simOpts = { patient: options.patient !== false, easyBoxes: options.easyBoxes };
            var base = runScenario(levelData, sc.raw, undefined, simOpts);
            // Số box từng kích cỡ hiện ở mỗi đoạn 2%, cộng qua seed gốc và mọi seed.
            var sizeHist = { 1: [], 2: [], 3: [] };
            [1, 2, 3].forEach(function (s) { for (var i = 0; i < 50; i++) sizeHist[s].push(0); });
            var sizeFallbacks = 0, warmupHit = 0, warmupTotal = 0;
            var countSizes = function (r) {
                r.spawnSizes.forEach(function (s) { sizeHist[s.size][fineBucketOf(s.p)]++; });
                sizeFallbacks += r.sizeFallbacks;
                warmupHit += r.warmupHit;
                warmupTotal += r.warmupTotal;
            };
            countSizes(base);
            done++;
            if (onProgress) onProgress(done, total, sc.name + ' [' + mode + '] seed gốc');
            var runs = [];
            var fullRuns = [];
            options.seeds.forEach(function (seed) {
                var r = runScenario(levelData, sc.raw, seed, simOpts);
                countSizes(r);
                fullRuns.push({ avgFine: r.avgFine, maxFine: r.maxFine });
                runs.push({
                    seed: seed,
                    outcome: r.outcome,
                    maxOcc: r.maxOcc,
                    endProgress: r.endProgress,
                    box1: r.box1,
                    boxN: r.boxN,
                    maxBuckets: r.maxBuckets,
                    forcedJunk: r.forcedJunk,
                    waited: r.waited,
                    picks: r.picks,
                    rescueUsed: r.rescueUsed,
                });
                done++;
                if (onProgress) onProgress(done, total, sc.name + ' [' + mode + '] seed ' + seed);
            });
            var fine = fineSeriesOf(fullRuns);
            var outcomes = {};
            var touched4 = 0;
            runs.forEach(function (r) {
                outcomes[r.outcome] = (outcomes[r.outcome] || 0) + 1;
                if (r.maxOcc >= 4) touched4++;
            });
            base.log = base.log.slice(0, 800);
            entry.modes[mode] = {
                base: base,
                runs: runs,
                outcomes: outcomes,
                touched4: touched4,
                endAt: runs.map(function (r) { return (r.endProgress * 100).toFixed(0) + '%'; }),
                box1Avg: avgOf(runs.filter(function (r) { return r.box1 !== null; }).map(function (r) { return r.box1; })),
                boxNAvg: avgOf(runs.filter(function (r) { return r.boxN !== null; }).map(function (r) { return r.boxN; })),
                junkAvg: avgOf(runs.map(function (r) { return r.forcedJunk; })),
                waitAvg: avgOf(runs.map(function (r) { return r.waited; })),
                maxOccAll: Math.max.apply(null, runs.map(function (r) { return r.maxOcc; }).concat([base.maxOcc])),
                sizeHist: sizeHist,
                sizeFallbacks: sizeFallbacks,
                warmupHit: warmupHit,
                warmupTotal: warmupTotal,
                fineAvg: fine.fineAvg,
                finePeak: fine.finePeak,
            };
        });
        result.scenarios.push(entry);
    });

    result.score = scoreBattery(result.scenarios, options);
    return result;
}

/** Chấm điểm theo đúng tiêu chí pick-best.ts. */
function scoreBattery(scenarioEntries, options) {
    var correct = 0;
    var totalRuns = 0;
    var easyTouch4 = 0;
    var tensionTouch4 = 0;
    var tensionMax = 0;
    var box1s = [], boxNs = [], waits = [], picks = [], loseEnds = [];
    // Cổng "mở màn dễ": X% progress đầu không được vượt trần occupancy C.
    // Đọc từ maxBuckets (đỉnh) mà runScenario đã tính sẵn -> không phải đụng runScenario,
    // nhờ vậy sim-verify/sim.ts không phải sửa theo.
    var ES = options.easyStart || null;
    var easyBoxes = Math.max(1, Math.floor(options.easyBoxes || 3));
    var easyBreach = 0, easyWorst = 0, easyRunsBad = 0, easyRunsSeen = 0;

    /** Số lát trong cửa sổ mở màn có đỉnh độ đầy vượt trần, cho MỘT lượt chạy. */
    function easyBreachOf(maxBuckets) {
        if (!ES || !maxBuckets) return { n: 0, worst: 0 };
        var last = Math.min(9, Math.ceil(ES.untilProgress * 10) - 1);
        var n = 0, worst = 0;
        for (var i = 0; i <= last; i++) {
            var peak = maxBuckets[i];
            // bucket null = lượt chạy không chạm decile đó; coi là 0 sẽ âm thầm cho qua
            // một cửa sổ đã vi phạm, nên bỏ qua hẳn.
            if (peak === null || peak === undefined) continue;
            if (peak > ES.maxOcc) { n++; worst = Math.max(worst, peak); }
        }
        return { n: n, worst: worst };
    }

    var metricsMode = options.modes.indexOf('viewport') >= 0 ? 'viewport' : options.modes[0];
    var thinBuckets = 0, rangeGaps = 0, emergencyRescue = 0, waveFails = 0;
    var bandErrs = [];

    scenarioEntries.forEach(function (sc) {
        options.modes.forEach(function (mode) {
            var agg = sc.modes[mode];
            // MIXED: từng lượt không có kết cục "đúng"; cả nhóm đúng khi tỉ lệ thắng nằm trong winRate.
            var mixOk = sc.winRate ? winRateIn(agg.runs, sc.winRate).ok : false;
            agg.runs.forEach(function (r) {
                totalRuns++;
                // CAREFUL: Cẩn thận đúng khi thắng, Hấp tấp không chấm (luôn tính đúng).
                if (sc.carefulWin ? (mode !== 'patient' || r.outcome === 'WIN') : (sc.winRate ? mixOk : r.outcome === sc.expect)) correct++;
            });
            if (mode === metricsMode) {
                agg.runs.forEach(function (r) {
                    if (sc.calm && r.maxOcc >= 4) easyTouch4++;
                    if (sc.tension && r.maxOcc >= 4) tensionTouch4++;
                    if (r.box1 !== null) box1s.push(r.box1);
                    if (r.boxN !== null) boxNs.push(r.boxN);
                    waits.push(r.waited);
                    picks.push(r.picks);
                    if (sc.expect === 'LOSE' && r.outcome === 'LOSE') loseEnds.push(r.endProgress);
                });
                if (sc.tension) tensionMax += agg.runs.length;
                var base = agg.base;
                thinBuckets += base.thinBuckets || 0;
                rangeGaps += base.rangeGaps || 0;
                emergencyRescue += base.emergencyRescue || 0;
                if (winLike(sc.expect)) {
                    bandErrs.push(base.bandRmse || 0);
                    if (/two_waves/i.test(sc.name) && (base.waves || 0) < 2) waveFails++;
                }
                // Áp cho MỌI kịch bản kể cả _lose: mở màn phải êm bất kể kết cục.
                // Quét đủ MỌI seed, không chỉ seed gốc: board êm ở seed gốc mà nóng ở 9 seed
                // còn lại từng lọt qua cổng này. Mọi tiêu chí khác đều quét mọi seed.
                if (ES) {
                    agg.runs.forEach(function (r2) {
                        var e = easyBreachOf(r2.maxBuckets);
                        easyRunsSeen++;
                        if (e.n > 0) easyRunsBad++;
                        easyBreach += e.n;
                        easyWorst = Math.max(easyWorst, e.worst);
                    });
                }
            }
        });
    });

    return {
        correct: correct,
        total: totalRuns,
        easyTouch4: easyTouch4,
        tensionTouch4: tensionTouch4,
        tensionMax: tensionMax,
        box1: avgOf(box1s),
        easyBoxes: easyBoxes,
        boxN: avgOf(boxNs),
        wait: avgOf(waits),
        picks: avgOf(picks),
        loseEnd: avgOf(loseEnds),
        thinBuckets: thinBuckets,
        rangeGaps: rangeGaps,
        bandRmse: avgOf(bandErrs),
        emergencyRescue: emergencyRescue,
        waveFails: waveFails,
        easyStart: ES,
        easyBreach: easyBreach,
        easyWorst: easyWorst,
        easyRunsBad: easyRunsBad,
        easyRunsSeen: easyRunsSeen,
    };
}

/**
 * Sắp hạng board theo pick-best.ts: đúng desc, mở-màn-dễ asc, êm asc, căng desc, boxN asc, chờ asc.
 * Cổng mở màn dễ tắt -> mọi board easyBreach = 0 -> thứ hạng giống hệt bản cũ.
 */
function rankCompare(a, b) {
    var sa = a.battery.score, sb = b.battery.score;
    return (sb.correct - sa.correct)
        || ((sa.easyBreach || 0) - (sb.easyBreach || 0))
        || (sa.easyTouch4 - sb.easyTouch4)
        || (sb.tensionTouch4 - sa.tensionTouch4)
        || ((sa.thinBuckets || 0) - (sb.thinBuckets || 0))
        || ((sa.rangeGaps || 0) - (sb.rangeGaps || 0))
        || ((sa.bandRmse || 0) - (sb.bandRmse || 0))
        || ((sa.emergencyRescue || 0) - (sb.emergencyRescue || 0))
        || ((sa.waveFails || 0) - (sb.waveFails || 0))
        || (sa.boxN - sb.boxN)
        || (sa.wait - sb.wait);
}

/**
 * Verdict theo docs 03-kiem-thu mục 1.6 cho 1 kịch bản trên 1 chế độ.
 * Trả về mảng { level: 'pass'|'fail'|'warn'|'info', text }.
 */
function computeVerdicts(scEntry, mode, scenarioRaw, easyStart) {
    var agg = scEntry.modes[mode];
    if (!agg) return [];
    var cfg = scenarioConfigOf(scenarioRaw);
    var out = [];
    var n = agg.runs.length;
    var ok = agg.runs.filter(function (r) { return r.outcome === scEntry.expect; }).length;

    if (scEntry.carefulWin) {
        var wr = n ? agg.runs.filter(function (r) { return r.outcome === 'WIN'; }).length / n : 0;
        out.push(mode === 'patient'
            ? { level: wr >= scEntry.carefulWin ? 'pass' : 'fail', text: 'Cẩn thận thắng ' + (wr * 100).toFixed(0) + '% (cần ≥ '
                + (scEntry.carefulWin * 100).toFixed(0) + '%) qua ' + n + ' seed' }
            : { level: 'info', text: 'Hấp tấp thắng ' + (wr * 100).toFixed(0) + '% qua ' + n + ' seed (được thua, chỉ ghi)' });
    } else if (scEntry.winRate) {
        var w = winRateIn(agg.runs, scEntry.winRate);
        out.push({ level: w.ok ? 'pass' : 'fail', text: 'Tỉ lệ thắng ' + (w.rate * 100).toFixed(0) + '% (cần '
            + (scEntry.winRate[0] * 100).toFixed(0) + '–' + (scEntry.winRate[1] * 100).toFixed(0) + '%) qua ' + n + ' seed' });
    } else if (ok === n) {
        out.push({ level: 'pass', text: 'Kết cục đúng ' + ok + '/' + n + ' seed (' + scEntry.expect + ')' });
    } else {
        var badList = agg.runs.filter(function (r) { return r.outcome !== scEntry.expect; })
            .map(function (r) { return 'seed ' + r.seed + ': ' + r.outcome + ' @' + (r.endProgress * 100).toFixed(0) + '%'; });
        out.push({ level: 'fail', text: 'Kết cục sai ' + (n - ok) + '/' + n + ' — ' + badList.join(', ') });
    }

    if (winLike(scEntry.expect)) {
        if (scEntry.calm) {
            if (agg.maxOccAll > 2) out.push({ level: 'fail', text: 'Kịch bản êm nhưng maxOcc = ' + agg.maxOccAll + ' (tiêu chí ≤ 2)' });
            else out.push({ level: 'pass', text: 'maxOcc ' + agg.maxOccAll + ' ≤ 2, đúng chất "êm"' });
            if (agg.touched4 > 0) out.push({ level: 'fail', text: agg.touched4 + ' seed chạm occ ≥ 4 (tiêu chí: 0)' });
        } else if (scEntry.tension) {
            var touched3 = agg.runs.filter(function (r) { return r.maxOcc >= 3; }).length;
            if (touched3 === 0) out.push({ level: 'warn', text: 'Không seed nào chạm occ ≥ 3 — sóng khó chưa thành hình' });
            else out.push({ level: 'pass', text: touched3 + '/' + n + ' seed chạm occ ≥ 3 ở vùng cao trào' });
        }
        // Sức khỏe data: đòn bẩy còn >= 2 ứng viên đến ~90% progress
        var thin = [];
        for (var i = 0; i <= 8; i++) {
            var lb = agg.base.leverageBuckets[i];
            if (lb && lb.cands < 2) thin.push((i * 10) + '–' + (i * 10 + 10) + '%');
        }
        if (thin.length > 0) out.push({ level: 'warn', text: 'Đòn bẩy mỏng (<2 ứng viên) tại: ' + thin.join(', ') });
        var gaps = [];
        for (var j = 0; j <= 7; j++) {
            var rb = agg.base.leverageBuckets[j];
            if (!rb) continue;
            var miss = [];
            if ((rb.lowRate || 0) < 0.5) miss.push('thiếu item dễ');
            if ((rb.midRate || 0) < 0.5) miss.push('thiếu item hơi khó');
            if (miss.length) gaps.push((j * 10) + '–' + (j * 10 + 10) + '% (' + miss.join(', ') + ')');
        }
        if (gaps.length > 0) out.push({ level: 'warn', text: 'Dải item hẹp tại: ' + gaps.join('; ') });
        if (typeof agg.base.bandRmse === 'number') {
            if (agg.base.bandRmse > 1.2) out.push({ level: 'warn', text: 'Độ đầy ô lệch vùng kịch bản (RMSE ' + agg.base.bandRmse.toFixed(2) + ')' });
            else out.push({ level: 'pass', text: 'Bám vùng kịch bản RMSE ' + agg.base.bandRmse.toFixed(2) });
        }
        if (/two_waves/i.test(scEntry.name)) {
            if ((agg.base.waves || 0) < 2) out.push({ level: 'warn', text: 'Hai sóng: chỉ thấy ' + (agg.base.waves || 0) + ' lần căng — thiếu đoạn dễ ở giữa' });
            else out.push({ level: 'pass', text: 'Hai sóng: ' + agg.base.waves + ' lần căng tách nhau' });
        }
        if ((agg.base.emergencyRescue || 0) > 0) {
            out.push({ level: 'warn', text: 'Cứu khẩn (hết item an toàn): ' + agg.base.emergencyRescue + ' lần ở seed gốc' });
        }

        // Cổng "mở màn dễ": X% progress đầu không được vượt trần độ đầy.
        // Tính trên ĐỦ mọi seed — seed gốc êm không có nghĩa là board êm.
        if (easyStart) {
            var lastB = Math.min(9, Math.ceil(easyStart.untilProgress * 10) - 1);
            var hitBuckets = {};
            var worst = 0, badRuns = 0;
            agg.runs.forEach(function (r3) {
                var mb = r3.maxBuckets;
                if (!mb) return;
                var bad = false;
                for (var bi = 0; bi <= lastB; bi++) {
                    var pk = mb[bi];
                    if (pk === null || pk === undefined) continue;
                    if (pk > easyStart.maxOcc) {
                        hitBuckets[bi] = true;
                        worst = Math.max(worst, pk);
                        bad = true;
                    }
                }
                if (bad) badRuns++;
            });
            var winTxt = '0–' + Math.round(easyStart.untilProgress * 100) + '%';
            var keys = Object.keys(hitBuckets).map(Number).sort(function (a, b) { return a - b; });
            if (keys.length) {
                out.push({ level: 'fail', text: 'Mở màn dễ: vượt trần tại '
                    + keys.map(function (b) { return (b * 10) + '–' + (b * 10 + 10) + '%'; }).join(', ')
                    + ' (đỉnh ' + worst + ' > ' + easyStart.maxOcc + ' ô, ' + badRuns + '/' + agg.runs.length + ' seed)' });
            } else {
                out.push({ level: 'pass', text: 'Mở màn dễ: ' + winTxt + ' giữ độ đầy <= '
                    + easyStart.maxOcc + ' ô ở cả ' + agg.runs.length + ' seed' });
            }
        }
    }

    // Box mở màn miễn phí chỉ có tác dụng nếu đạo diễn THỰC SỰ chọn item đó.
    // decideNextBox: phase đầu slotBand bắt đầu từ 0 -> mode NEUTRAL, key [|projected|, risk, ...]
    // -> item risk thấp nhất thắng -> starter được chọn.
    // slotBand bắt đầu > 0 -> mode PUSH, mà thành phần ĐẦU TIÊN của key PUSH là
    // (risk === 0 || risk > pushRiskCap ? 1 : 0) -> item risk 0 bị đẩy xuống cuối.
    if (cfg && cfg.phases.length && cfg.phases[0].slotBand[0] > 0) {
        out.push({ level: 'warn', text: 'Box mở màn miễn phí sẽ không có tác dụng ở kịch bản này: phase đầu có'
            + ' slotBand bắt đầu từ ' + cfg.phases[0].slotBand[0] + ' (>0) nên đạo diễn chạy chế độ PUSH và né'
            + ' item risk 0. Hạ slotBand đầu về 0 nếu muốn mở màn dễ.' });
    }

    if (scEntry.expect === 'LOSE' && cfg) {
        var windows = [];
        var prev = 0;
        cfg.phases.forEach(function (ph) {
            var allow = ph.allowLose !== undefined ? ph.allowLose : cfg.allowLose;
            if (allow) windows.push([prev, ph.until]);
            prev = ph.until;
        });
        if (windows.length === 0) {
            out.push({ level: 'warn', text: 'Kịch bản lose nhưng không phase nào có allowLose hiệu lực — không thể thua' });
        } else {
            var loses = agg.runs.filter(function (r) { return r.outcome === 'LOSE'; });
            var outside = loses.filter(function (r) {
                return !windows.some(function (w) { return r.endProgress >= w[0] - 0.02 && r.endProgress <= w[1] + 0.02; });
            });
            var winStr = windows.map(function (w) { return (w[0] * 100).toFixed(0) + '–' + (w[1] * 100).toFixed(0) + '%'; }).join(', ');
            if (outside.length > 0) {
                out.push({ level: 'warn', text: outside.length + ' seed chết ngoài vùng thiết kế (' + winStr + ')' });
            } else if (loses.length > 0) {
                var ends = loses.map(function (r) { return r.endProgress; });
                out.push({ level: 'pass', text: 'Chết tập trung ' + (Math.min.apply(null, ends) * 100).toFixed(0) + '–' + (Math.max.apply(null, ends) * 100).toFixed(0) + '% trong vùng thiết kế (' + winStr + ')' });
            }
        }
    }

    var stalls = agg.runs.filter(function (r) { return r.outcome === 'STALL'; }).length;
    if (stalls > 0) out.push({ level: 'warn', text: stalls + ' seed STALL (kẹt không pick được)' });

    return out;
}

/** Báo cáo text đúng định dạng console của sim.ts (để đối chiếu quen mắt). */
function formatScenarioReport(scEntry, mode) {
    var agg = scEntry.modes[mode];
    if (!agg) return '';
    var base = agg.base;
    var lines = [];
    lines.push('=== ' + scEntry.name + ' (seed gốc) -> ' + base.outcome + ' @' + (base.endProgress * 100).toFixed(0) + '% | maxOcc ' + base.maxOcc + '/5 | picks occ>=3: ' + base.picksAt3Plus + ' | rescue: ' + base.rescueUsed);
    lines.push('    occupancy TB theo 10% progress  : [' + base.avgLine + ']');
    lines.push('    occupancy ĐỈNH theo 10% progress: [' + base.maxLine + ']');
    lines.push('    đòn bẩy (maxRisk|số ứng viên)   : [' + base.leverageLine + ']');
    lines.push('    onboarding: box đầu sau ' + (base.box1 !== null ? base.box1 : '-') + ' pick, '
        + base.easyBoxes + ' box sau ' + (base.boxN !== null ? base.boxN : '-') + ' pick');
    if (mode === 'viewport') {
        lines.push('    viewport: ' + base.picks + ' pick, tap bừa vì không thấy gì ' + base.forcedJunk + ' (' + Math.round(base.forcedJunk / Math.max(1, base.picks) * 100) + '%), tổng chờ ' + base.waited.toFixed(1) + 's');
    }
    lines.push('    ' + agg.runs.length + ' seeds: ' + JSON.stringify(agg.outcomes) + ' | số lần chạm occ>=4: ' + agg.touched4 + ' | kết thúc tại: ' + agg.endAt.join(' '));
    lines.push('    ' + agg.runs.length + ' seeds onboarding TB: box đầu ' + agg.box1Avg.toFixed(1)
        + ' pick, ' + agg.base.easyBoxes + ' box ' + agg.boxNAvg.toFixed(1) + ' pick');
    if (mode === 'viewport') {
        lines.push('    ' + agg.runs.length + ' seeds viewport TB: tap bừa ' + agg.junkAvg.toFixed(1) + ', chờ ' + agg.waitAvg.toFixed(1) + 's');
    }
    return lines.join('\n');
}

// ═══════════════════════════ Tạo khung tùy ý ═══════════════════════════

function emptyItemsLayer(layers) {
    var out = [];
    for (var i = 0; i < layers; i++) out.push({ items: [0, 0, 0] });
    return out;
}

/**
 * Dựng level JSON theo đúng một trục.
 * Một ô chỉ có một hướng chạy — không khai hàng và cột cùng lúc
 * (ô giao nhau không biết đi trái hay đi xuống).
 * Hàng: move left|right|still. Cột: move up|down|still. align: center|start|end.
 *
 * spec.span = số vạch của lưới theo trục cell (khai theo hàng thì là số cột,
 * khai theo cột thì là số hàng). Có span thì cell canh Đầu/Cuối snap vào đúng vạch lưới;
 * canh Giữa đối xứng quanh tâm nên lane khác chẵn lẻ với span lệch nửa ô. Lane đầy (v3 chỉ
 * nhận lưới đầy) thì hai cách trùng nhau, nên số vị trí phân biệt vẫn bằng span cho v3 đọc LANE_LEN.
 * Không có span (spec cũ) thì giữ cách canh liên tục theo lane dài nhất.
 *
 * Vẫn nhận spec cũ { axis, lanes }.
 */
function buildCustomFrame(spec) {
    var rows = spec.rows ? spec.rows.slice() : [];
    var cols = spec.cols ? spec.cols.slice() : [];
    if (!rows.length && !cols.length && spec.lanes && spec.lanes.length) {
        if (spec.axis === 'v') cols = spec.lanes.slice();
        else rows = spec.lanes.slice();
    }
    if (rows.length && cols.length) {
        throw new Error('Một ô thuộc cả hàng lẫn cột. Không thể vừa đi theo hàng vừa đi theo cột. Chọn một: khai theo hàng hoặc khai theo cột.');
    }
    if (!rows.length && !cols.length) throw new Error('Chưa khai hàng hoặc cột nào.');

    var axis = cols.length ? 'v' : 'h';
    var lanes = cols.length ? cols : rows;
    var layers = spec.layers || 3;
    var spacingX = spec.spacingX || 6;
    var spacingY = spec.spacingY || 4;
    // Field speed của từng cell là field chết (mọi level thật đều 1.5, game và sim đều không đọc).
    // Tốc độ băng chuyền nằm ở shelfSpeed / maxSpeedMultiplier của level (ô ở bước 3).
    var speed = SHELF_SPEED;
    var cellType = spec.cellType !== undefined ? spec.cellType : 3;
    var n = lanes.length;
    var declaredSpan = Math.round(Number(spec.span) || 0);
    var maxCells = 0;
    lanes.forEach(function (l) {
        var c = Math.max(1, Math.round(Number(l.cells) || 1));
        l.cells = c;
        if (c > maxCells) maxCells = c;
    });
    if (declaredSpan > 0 && maxCells > declaredSpan) {
        throw new Error('Có dòng khai ' + maxCells + ' cell nhưng lưới chỉ có ' + declaredSpan
            + ' vạch theo trục đó. Tăng kích thước lưới hoặc giảm số cell.');
    }
    var span = Math.max(maxCells, declaredSpan);

    function posAlong(count, index, align, spacing) {
        if (declaredSpan > 0 && (align === 'start' || align === 'end')) {
            // Lưới đã khai: Đầu/Cuối snap cell vào vạch lưới
            var off = align === 'start' ? 0 : span - count;
            return (off + index - (span - 1) / 2) * spacing;
        }
        if (declaredSpan > 0) {
            // Giữa: đối xứng quanh tâm màn hình (tâm tầm nhìn của game), lệch nửa ô với lane khác chẵn lẻ
            return (index - (count - 1) / 2) * spacing;
        }
        var full = (span - 1) * spacing;
        var left = -full / 2;
        var width = (count - 1) * spacing;
        var start = align === 'start' ? left : (align === 'end' ? left + full - width : -width / 2);
        return start + index * spacing;
    }

    var cells = [];
    var warnings = [];
    if (axis === 'h') {
        for (var r = 0; r < n; r++) {
            var lane = lanes[r];
            var posY = (r - (n - 1) / 2) * spacingY;
            if (lane.move === 'up' || lane.move === 'down') {
                throw new Error('Hàng ' + (r + 1) + ' (từ dưới lên): chỉ dùng trái / phải / đứng yên.');
            }
            var mt = lane.move === 'left' ? MOVE_RIGHT_TO_LEFT : (lane.move === 'right' ? MOVE_LEFT_TO_RIGHT : 0);
            if (mt !== 0 && lane.cells < 2) {
                // MovingShelf.calculateLoopSpan trả 0 khi lane dưới 2 shelf, wrapAround()
                // thoát sớm -> shelf trôi ra khỏi màn hình và không bao giờ quay lại.
                warnings.push('Hàng ' + (r + 1) + ' chỉ có 1 cell nhưng đang chạy — game không cuộn vòng lane 1 shelf,'
                    + ' shelf này trôi đi vĩnh viễn. Hãy thêm cell hoặc đổi hàng này thành đứng yên.');
            }
            for (var c = 0; c < lane.cells; c++) {
                var posX = posAlong(lane.cells, c, lane.align || 'center', spacingX);
                if (mt === 0 && Math.abs(posX * POS_X_UNIT) > VISIBLE_HALF_LOCAL) {
                    warnings.push('Hàng ' + (r + 1) + ' cell ' + (c + 1) + ' đứng yên ngoài màn hình — không bao giờ thấy.');
                }
                cells.push({
                    posX: posX, posY: posY, cellType: cellType, moveType: mt, speed: speed,
                    locked: 0, itemsLayer: emptyItemsLayer(layers),
                });
            }
        }
    } else {
        for (var col = 0; col < n; col++) {
            var laneV = lanes[col];
            var px = (col - (n - 1) / 2) * spacingX;
            if (laneV.move === 'left' || laneV.move === 'right') {
                throw new Error('Cột ' + (col + 1) + ' (từ trái sang): chỉ dùng lên / xuống / đứng yên.');
            }
            var mtV = laneV.move === 'up' ? MOVE_BOTTOM_TO_TOP : (laneV.move === 'down' ? MOVE_TOP_TO_BOTTOM : 0);
            if (mtV !== 0 && laneV.cells < 2) {
                warnings.push('Cột ' + (col + 1) + ' chỉ có 1 cell nhưng đang chạy — game không cuộn vòng lane 1 shelf,'
                    + ' shelf này trôi đi vĩnh viễn. Hãy thêm cell hoặc đổi cột này thành đứng yên.');
            }
            if (Math.abs(px * POS_X_UNIT) > VISIBLE_HALF_LOCAL) {
                // Cột chỉ trôi theo trục Y nên posX cố định vĩnh viễn: nằm ngoài bề
                // ngang màn hình là không bao giờ hiện, dù có đang trôi.
                warnings.push('Cột ' + (col + 1) + ' nằm ngoài bề ngang màn hình (posX ' + px
                    + ') — không bao giờ thấy. Giảm "Giãn cột (X)" hoặc bớt số cột.');
            }
            for (var rr = 0; rr < laneV.cells; rr++) {
                var py = posAlong(laneV.cells, rr, laneV.align || 'center', spacingY);
                if (mtV === 0 && Math.abs(py * POS_Y_UNIT) > VISIBLE_HALF_LOCAL_Y) {
                    warnings.push('Cột ' + (col + 1) + ' cell ' + (rr + 1) + ' đứng yên ngoài chiều cao màn hình.');
                }
                cells.push({
                    posX: px, posY: py, cellType: cellType, moveType: mtV, speed: speed,
                    locked: 0, itemsLayer: emptyItemsLayer(layers),
                });
            }
        }
    }
    // GamePortrait.scene nạp prefab theo cellType: 0 -> NormalShelf, 1 -> SingleShelf (cả hai
    // không có MovingShelf), 2/3 -> NormalMovingShelf2. HandleData.updatePositionSingleShelf
    // dời posX -2 cho loại 1 và 2. Sim không đọc cellType nên phải nói ra hai khác biệt này.
    var anyMoving = lanes.some(function (l) { return l.move && l.move !== 'still'; });
    if (anyMoving && (cellType === 0 || cellType === 1)) {
        warnings.push('Loại shelf ' + cellType + ' dùng prefab đứng yên trong game — shelf sẽ KHÔNG trôi dù đang'
            + ' khai hướng chạy, còn mô phỏng vẫn cho trôi. Dùng loại 3 (mọi level thật đang dùng).');
    }
    if (cellType === 1 || cellType === 2) {
        warnings.push('Loại shelf ' + cellType + ' bị game dời posX −2 lúc nạp level — mô phỏng và bản xem trước'
            + ' không tính phần dời này. Dùng loại 3 nếu không cố ý.');
    }
    return {
        levelJson: { numberCellLock: 0, maxUniqueColors: 0, cells: cells },
        warnings: warnings,
        shelves: cells.length,
    };
}

/**
 * Chia số món cho từng item: mỗi item ≥ minCopies, lệch nhẹ, tổng = totalSlots, số món mỗi item
 * chia hết cho ít nhất một kích cỡ trong sizes. Một kích cỡ thì không dùng seed.
 */
function allocateCopies(ids, totalSlots, minCopies, sizes, seed) {
    var rules = Registry.require('ScenarioTypes');
    var mixed = sizes.length > 1;
    var box = sizes[0];
    if (!rules.isValidItemCount(minCopies, sizes)) {
        throw new Error(mixed ? 'Số món tối thiểu phải là bội của ' + sizes.join(' hoặc ') + '.'
            : 'Số món tối thiểu phải là bội của ' + box + ' (một box ăn đúng ' + box + ' món).');
    }
    if (ids * minCopies > totalSlots) {
        throw new Error('Không đủ chỗ: ' + ids + ' item × ' + minCopies + ' món > ' + totalSlots + ' ô. Bớt item hoặc giảm số món tối thiểu.');
    }
    var extra = totalSlots - ids * minCopies;
    if (!mixed && extra % box !== 0) {
        throw new Error('Bàn có ' + totalSlots + ' ô, không chia hết cho box ' + box + ' món — không thể để mọi item'
            + ' là bội của ' + box + '. Hãy đổi số shelf/số lớp hoặc số món mỗi box.');
    }
    var copies = Array.from({ length: ids }, function () { return minCopies; });
    var cap = minCopies * 2;
    if (ids * cap < totalSlots) {
        throw new Error('Quá ít item cho bàn này: mỗi item nhận tối đa gấp đôi số món tối thiểu (' + cap
            + ' món), nên ' + ids + ' item chỉ lấp được ' + (ids * cap) + '/' + totalSlots + ' ô. Cần >= '
            + Math.ceil(totalSlots / cap) + ' item, hoặc tăng "Món mỗi item (tối thiểu)".');
    }
    if (mixed) {
        var rng = new (Registry.require('SeededRandom').SeededRandom)(seed);
        // Bước cộng thêm của từng item: một kích cỡ chia hết minCopies; nhiều kích cỡ thoả thì chọn theo seed.
        var steps = copies.map(function () {
            var ok = sizes.filter(function (s) { return minCopies % s === 0; });
            return ok.length > 1 ? rng.pick(ok) : ok[0];
        });
        var stepSizes = sizes.filter(function (s) { return steps.indexOf(s) >= 0; });
        var progressed = true;
        while (extra > 0 && progressed) {
            progressed = false;
            for (var i = 0; i < ids && extra > 0; i++) {
                // Phần dư còn lại phải lấp được bằng các bước đang có.
                if (copies[i] + steps[i] <= cap && steps[i] <= extra && rules.canSplit(extra - steps[i], stepSizes)) {
                    copies[i] += steps[i];
                    extra -= steps[i];
                    progressed = true;
                }
            }
        }
        if (extra !== 0) {
            throw new Error('Không chia được ' + totalSlots + ' ô thành số món là bội của ' + sizes.join(' hoặc ') + ' cho ' + ids
                + ' item (trần ' + cap + ' món mỗi item). Hãy đổi số item, số món tối thiểu hoặc khung.');
        }
        return copies;
    }
    var cursor = 0;
    var guard = 0;
    while (extra > 0 && guard++ < 100000) {
        if (copies[cursor] + box <= cap) {
            copies[cursor] += box;
            extra -= box;
        }
        cursor = (cursor + 1) % ids;
        if (guard > ids * 3 && copies.every(function (n) { return n >= cap; })) {
            throw new Error('Không chia được phần dư mà vẫn giữ lệch nhẹ (mỗi item ≤ ' + cap + '). Hãy thêm item.');
        }
    }
    return copies;
}

function laneIndexOfCells(cells, axis) {
    var keys = Array.from(new Set(cells.map(function (c) { return axis === 'v' ? c.posX : c.posY; })))
        .sort(function (a, b) { return a - b; });
    return cells.map(function (c) { return keys.indexOf(axis === 'v' ? c.posX : c.posY); });
}

/** Tỉ lệ thời gian mỗi cell nằm trong màn (cùng công thức với chế độ viewport). */
function visibilityProfile(geometryRaw) {
    var data = levelFromJson(geometryRaw);
    var PHASES = 24;
    var hits = data.geom.map(function () { return 0; });
    var peak = data.geom.map(function () { return 0; });
    var state = { geom: data.geom, loopSpan: data.loopSpan, dist: 0 };
    var span = Math.max(data.loopSpan, 1);
    for (var p = 0; p < PHASES; p++) {
        state.dist = (p / PHASES) * span;
        for (var i = 0; i < data.geom.length; i++) {
            if (isVisible(state, i)) {
                hits[i]++;
                peak[i] = p;
            }
        }
    }
    return hits.map(function (h, i) { return { score: h / PHASES, peak: peak[i] }; });
}

// ═══════════════════════════ Generator v1 (port gen-level.ts) ═══════════════════════════

var ITEMS_PER_LAYER = 3;

/**
 * params: { shelves, layers, ids, copies, aab:[...], seed, boxSizes?,
 *   allowImbalance?, useVisibility?, geometryRaw?, lanePalettes?, paletteAxis? }
 * copies = số món tối thiểu mỗi item (chia hết cho ít nhất một kích cỡ trong boxSizes, mặc định [3]).
 * Không bật allowImbalance thì mọi item đúng bằng copies và tổng ô phải khớp — giữ parity với gen-level.ts.
 */
function genV1(params) {
    var SeededRandom = Registry.require('SeededRandom').SeededRandom;
    var shelves = params.shelves, layers = params.layers, ids = params.ids, copies = params.copies;
    var sizes = params.boxSizes || [3];
    var seed = params.seed !== undefined ? params.seed : 424242;
    var aabFrac = params.aab && params.aab.length ? params.aab : [0.7, 0.55, 0.55];
    var allowImbalance = !!params.allowImbalance;
    var useVisibility = !!params.useVisibility;
    var enhanced = allowImbalance || useVisibility || (params.lanePalettes && params.lanePalettes.length);
    // Lỗ tutorial (spec 11.3): ô không lấp, sức chứa trừ số lỗ; lớp có lỗ không làm lớp cặp.
    var holes = params.holes || [];
    var holeCount = function (s, d) { return holes.filter(function (h) { return h.cell === s && h.depth === d; }).length; };
    var isHole = function (s, d, slot) { return holes.some(function (h) { return h.cell === s && h.depth === d && h.slot === slot; }); };
    var pairShelvesAt = function (d) {
        var free = 0;
        for (var s = 0; s < shelves; s++) if (!holeCount(s, d)) free++;
        return Math.min(Math.round(shelves * fracAt(d)), free);
    };

    if (!shelves || !layers || !ids || !copies) {
        throw new Error('Thiếu tham số shelves/layers/ids/copies.');
    }
    if (!Registry.require('ScenarioTypes').isValidItemCount(copies, sizes)) {
        throw new Error(sizes.length > 1 ? 'Số món mỗi item (' + copies + ') phải là bội của ' + sizes.join(' hoặc ') + '.'
            : 'Số món mỗi item (' + copies + ') phải là bội của ' + sizes[0] + ' — một box ăn đúng ' + sizes[0] + ' món.');
    }
    var totalSlots = shelves * layers * ITEMS_PER_LAYER - holes.length;
    var copiesOf;
    if (allowImbalance) {
        copiesOf = allocateCopies(ids, totalSlots, copies, sizes, seed);
    } else {
        if (totalSlots !== ids * copies) {
            throw new Error('Tổng ô (' + shelves + 'x' + layers + 'x' + ITEMS_PER_LAYER + (holes.length ? ' − ' + holes.length + ' lỗ tutorial' : '')
                + '=' + totalSlots + ') phải bằng tổng món (' + ids + 'x' + copies + '=' + (ids * copies) + ').');
        }
        copiesOf = Array.from({ length: ids }, function () { return copies; });
    }
    if (aabFrac.some(function (f) { return isNaN(f) || f < 0 || f > 1; })) {
        throw new Error('"Tỉ lệ cặp theo lớp" không hợp lệ: cần các số 0..1, cách nhau bằng dấu phẩy.');
    }
    var fracAt = function (depth) { return aabFrac[Math.min(depth, aabFrac.length - 1)]; };
    // Số cặp chỉ phụ thuộc số shelf/lớp/tỉ lệ/số món — đổi seed không cứu được, nên báo ngay
    // thay vì để vòng retry cháy 20 lần rồi khuyên "đổi seed".
    var pairsWanted = 0;
    for (var dw = 0; dw < layers; dw++) pairsWanted += pairShelvesAt(dw);
    var pairsMax = copiesOf.reduce(function (s, n) { return s + Math.floor(n / 2); }, 0);
    if (pairsWanted > pairsMax) {
        throw new Error('"Tỉ lệ cặp theo lớp" đòi ' + pairsWanted + ' cặp nhưng số món chỉ tạo được tối đa '
            + pairsMax + ' cặp. Hãy giảm tỉ lệ cặp hoặc tăng "Món mỗi item (tối thiểu)".');
    }
    var vis = (useVisibility && params.geometryRaw) ? visibilityProfile(params.geometryRaw) : null;
    var laneOf = (params.geometryRaw && params.lanePalettes)
        ? laneIndexOfCells(params.geometryRaw.cells, params.paletteAxis === 'v' ? 'v' : 'h')
        : null;
    var palettes = params.lanePalettes || null;

    // genV1 chia số món cho từng item TRƯỚC, không biết gì về lane; sau đó mới rải theo
    // shelf. Khoá dải item theo lane cần chia có-nhận-thức-lane (như genV3 làm) chứ không
    // phải lọc lúc rải, nên nhánh này chưa bao giờ chạy được: nó luôn cháy hết 20 lần thử
    // rồi báo "Đổi seed hoặc nới AAB" — một lời khuyên vô ích vì đổi seed không cứu được.
    // Thà nói thật ngay. genV3 hỗ trợ khoá dải id đúng cách, dùng cách đó.
    // ponytail: muốn genV1 hỗ trợ thì phải viết lại allocateCopies theo từng lane, giống
    // khối "2b" của genV3 — chỉ đáng làm khi có khung lệch/trộn trục thật sự cần khoá item.
    if (palettes && palettes.some(function (x) { return x; })) {
        var eV1 = new Error('Cách "Rải theo dải hàng" không hỗ trợ khoá dải id theo hàng/cột:'
            + ' nó chia số món cho từng item trước khi biết item đó nằm hàng nào, nên không lấp'
            + ' đầy được từng hàng đúng dải. Hãy dùng "Bám pha băng chuyền" (có hỗ trợ), hoặc'
            + ' tắt khoá dải id.');
        eV1.fatal = true;
        throw eV1;
    }

    function idsAllowedOnShelf(shelfIndex) {
        if (!palettes || !laneOf) return null;
        var pal = palettes[laneOf[shelfIndex]];
        if (!pal || pal.from == null || pal.to == null) return null;
        var lo = Math.min(pal.from, pal.to), hi = Math.max(pal.from, pal.to);
        var list = [];
        for (var id = lo; id <= hi; id++) {
            if (id >= 1 && id <= ids) list.push(id);
        }
        return list.length ? list : null;
    }

    function build(seedEff) {
        var rng = new SeededRandom(seedEff);
        var shuffle = function (arr) {
            for (var i = arr.length - 1; i > 0; i--) {
                var j = Math.floor(rng.next() * (i + 1));
                var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
            }
            return arr;
        };

        // 1. Số layer AAB mỗi depth + kiểm tra đủ nguồn cặp
        var aabCount = [];
        for (var d = 0; d < layers; d++) {
            aabCount.push(pairShelvesAt(d));
        }
        var totalPairs = aabCount.reduce(function (a, b) { return a + b; }, 0);
        var maxPairsAll = copiesOf.reduce(function (s, n) { return s + Math.floor(n / 2); }, 0);
        if (totalPairs > maxPairsAll) {
            throw new Error('Cần ' + totalPairs + ' cặp nhưng tối đa ' + maxPairsAll + '. Giảm AAB hoặc tăng số món mỗi item.');
        }

        // 2. Chia cặp theo sức chứa từng item (item nhiều món hơn được nhiều cặp hơn)
        var pairsPerId = new Map();
        var idOrder = shuffle(Array.from({ length: ids }, function (_, i) { return i + 1; }));
        idOrder.forEach(function (id) { pairsPerId.set(id, 0); });
        var leftPairs = totalPairs;
        var pi = 0;
        while (leftPairs > 0) {
            var idP = idOrder[pi % ids];
            if (pairsPerId.get(idP) < Math.floor(copiesOf[idP - 1] / 2)) {
                pairsPerId.set(idP, pairsPerId.get(idP) + 1);
                leftPairs--;
            }
            pi++;
            if (pi > ids * totalPairs + 10) throw new Error('Không chia được cặp cho các item.');
        }

        // 3. Gán cặp vào vị trí AAB — rải theo dải shelf; ưu tiên cell đang hiện nếu có visibility
        var pairTokens = [];
        pairsPerId.forEach(function (nPairs, id) {
            for (var k = 0; k < nPairs; k++) pairTokens.push(id);
        });
        shuffle(pairTokens);
        var plan = Array.from({ length: shelves }, function () { return new Array(layers).fill(-1); });
        var token = 0;
        var pickShelves = function (count, depth) {
            if (!enhanced) {
                var all = Array.from({ length: shelves }, function (_, i) { return i; });
                if (holes.length) all = all.filter(function (s) { return !holeCount(s, depth); });
                return shuffle(all).slice(0, count);
            }
            var bands = Math.min(6, shelves);
            var buckets = Array.from({ length: bands }, function () { return []; });
            for (var si = 0; si < shelves; si++) {
                if (holeCount(si, depth)) continue;
                buckets[Math.min(bands - 1, Math.floor(si * bands / shelves))].push(si);
            }
            buckets.forEach(function (b) {
                if (vis && depth === 0) {
                    b.sort(function (a, c) { return (vis[c].score - vis[a].score) || (rng.next() - 0.5); });
                } else {
                    shuffle(b);
                }
            });
            var picked = [];
            var cursor = 0;
            var guard = 0;
            while (picked.length < count && guard++ < shelves * 3) {
                var bucket = buckets[cursor % bands];
                if (bucket.length) {
                    var chosen = vis && depth === 0 && vis[bucket[0]].score === 0 && bucket.length > 1
                        ? bucket.pop()
                        : bucket.shift();
                    picked.push(chosen);
                }
                cursor++;
            }
            return picked;
        };
        for (var d2 = 0; d2 < layers; d2++) {
            var shelfIdx = pickShelves(aabCount[d2], d2);
            for (var k2 = 0; k2 < shelfIdx.length; k2++) {
                var sid = shelfIdx[k2];
                var allowed = idsAllowedOnShelf(sid);
                var tok = -1;
                if (!allowed) {
                    tok = pairTokens.shift();
                } else {
                    var found = -1;
                    for (var ti = 0; ti < pairTokens.length; ti++) {
                        if (allowed.indexOf(pairTokens[ti]) >= 0) { found = ti; break; }
                    }
                    if (found < 0) throw new Error('Không còn item hợp lệ cho hàng/cột của shelf ' + sid + '.');
                    tok = pairTokens.splice(found, 1)[0];
                }
                plan[sid][d2] = tok;
            }
        }

        // 4. Điền single greedy
        var singlesLeft = new Map();
        for (var id1 = 1; id1 <= ids; id1++) {
            singlesLeft.set(id1, copiesOf[id1 - 1] - 2 * (pairsPerId.get(id1) || 0));
        }
        var content = plan.map(function (row) { return row.map(function (p) { return p >= 0 ? [p, p] : []; }); });
        var slots = [];
        plan.forEach(function (row, s) {
            row.forEach(function (p, d3) {
                var need = p >= 0 ? 1 : ITEMS_PER_LAYER - holeCount(s, d3);
                for (var k3 = 0; k3 < need; k3++) slots.push({ s: s, d: d3 });
            });
        });
        shuffle(slots);

        for (var si = 0; si < slots.length; si++) {
            var slot = slots[si];
            var used = new Set(content[slot.s][slot.d]);
            var allowedSingle = idsAllowedOnShelf(slot.s);
            var bestCount = 0;
            var best = [];
            singlesLeft.forEach(function (count, id2) {
                if (count <= 0 || used.has(id2)) return;
                if (allowedSingle && allowedSingle.indexOf(id2) < 0) return;
                if (count > bestCount) {
                    bestCount = count;
                    best.length = 0;
                    best.push(id2);
                } else if (count === bestCount) {
                    best.push(id2);
                }
            });
            if (best.length === 0) {
                throw new Error('greedy bí chỗ điền single');
            }
            var chosen = best[Math.floor(rng.next() * best.length)];
            content[slot.s][slot.d].push(chosen);
            singlesLeft.set(chosen, singlesLeft.get(chosen) - 1);
        }

        // 5. Xáo vị trí trong từng layer; lớp có lỗ: món vào các ô không phải lỗ, lỗ = 0
        return content.map(function (row, s) {
            return row.map(function (items, d) {
                var mixed = shuffle(items.slice());
                if (!holeCount(s, d)) return mixed;
                var placed = [], k = 0;
                for (var slotI = 0; slotI < ITEMS_PER_LAYER; slotI++) placed.push(isHole(s, d, slotI) ? 0 : mixed[k++]);
                return placed;
            });
        });
    }

    var board = null;
    var seedUsed = seed;
    var lastErr = '';
    for (var attempt = 0; attempt < 20 && !board; attempt++) {
        seedUsed = seed + attempt * 1000003;
        try {
            board = build(seedUsed);
        } catch (e) {
            board = null;
            lastErr = e.message;
        }
    }
    if (!board) {
        throw new Error('Không sinh được board hợp lệ sau 20 lần thử (lỗi cuối: ' + lastErr
            + '). Đổi seed hoặc giảm "Tỉ lệ cặp theo lớp".');
    }

    // Sanity check
    var countById = new Map();
    board.forEach(function (row) { row.forEach(function (items) { items.forEach(function (id) { if (id) countById.set(id, (countById.get(id) || 0) + 1); }); }); });
    for (var idc = 1; idc <= ids; idc++) {
        if (countById.get(idc) !== copiesOf[idc - 1]) {
            throw new Error('Sanity fail: id ' + idc + ' có ' + (countById.get(idc) || 0) + ' món, cần ' + copiesOf[idc - 1] + '.');
        }
    }
    var profile = [];
    for (var dp = 0; dp < layers; dp++) {
        var aab = 0, aaa = 0;
        for (var sh = 0; sh < shelves; sh++) {
            var nz = board[sh][dp].filter(function (v) { return v !== 0; });
            var uniq = new Set(nz).size;
            if (nz.length === ITEMS_PER_LAYER && uniq === 1) aaa++;
            else if (nz.length === ITEMS_PER_LAYER && uniq === 2) aab++;
        }
        if (aaa > 0) {
            throw new Error('Sanity fail: depth ' + dp + ' có ' + aaa + ' layer AAA.');
        }
        profile.push({ depth: dp, aab: aab, total: shelves });
    }

    return { board: board, seedUsed: seedUsed, profile: profile };
}

/** Áp board v1 vào template level thật (chỉ thay items, giữ nguyên hình học) và ghi boxSizes. */
function applyBoardToTemplate(templateRaw, board, ids, layers, boxSizes) {
    var template = JSON.parse(JSON.stringify(templateRaw));
    if (!Array.isArray(template.cells) || template.cells.length !== board.length) {
        throw new Error('Template có ' + (template.cells ? template.cells.length : 0) + ' cells, cần ' + board.length + '.');
    }
    template.cells.forEach(function (cell, s) {
        if (!Array.isArray(cell.itemsLayer) || cell.itemsLayer.length !== layers) {
            throw new Error('Template cell ' + s + ' có ' + (cell.itemsLayer ? cell.itemsLayer.length : 0) + ' itemsLayer, cần ' + layers + '.');
        }
        cell.itemsLayer.forEach(function (layer, d) {
            if (!Array.isArray(layer.items) || layer.items.length !== ITEMS_PER_LAYER) {
                throw new Error('Template cell ' + s + ' depth ' + d + ' có ' + (layer.items ? layer.items.length : 0) + ' items, cần ' + ITEMS_PER_LAYER + '.');
            }
            layer.items = board[s][d];
        });
    });
    template.maxUniqueColors = ids;
    template.boxSizes = boxSizes || [3];
    delete template.boxSize;
    return template;
}

/**
 * Dời toàn bộ id của level sang dải [idBase, idBase + n - 1].
 * Cả hai generator đều sinh id 1..N; dải id do người dùng khai được áp đúng MỘT lần ở
 * đây, sau khi sinh và trước khi mô phỏng — không phải mổ vào generator.
 * id 0 = ô trống, không dời.
 */
/** Đổi id 1..N của level thành list[0..N-1]; id 0 = ô trống, giữ nguyên. */
function mapLevelIds(levelJson, list) {
    levelJson.cells.forEach(function (cell) {
        cell.itemsLayer.forEach(function (layer) {
            layer.items = layer.items.map(function (id) { return id === 0 ? 0 : list[id - 1]; });
        });
    });
    return levelJson;
}

/** n id không trùng bốc từ kho [pool.min, pool.max] theo rng, tăng dần; n >= cỡ kho thì lấy cả kho. */
function pickPoolIds(pool, n, rng) {
    var ids = [];
    for (var id = pool.min; id <= pool.max; id++) ids.push(id);
    if (n >= ids.length) return ids;
    for (var i = 0; i < n; i++) {
        var j = rng.nextInt(i, ids.length - 1);
        var t = ids[i]; ids[i] = ids[j]; ids[j] = t;
    }
    return ids.slice(0, n).sort(function (a, b) { return a - b; });
}

/**
 * Kho nhỏ hơn số item của board: đổi id 1..N sang id trong kho, một id kho được dùng cho nhiều item miễn các item đó
 * không chung lớp nào (luật lớp — mỗi lớp tối đa 2 món cùng id, kề nhau — vẫn giữ vì mỗi lớp chỉ gặp một item của id
 * đó). Gán vòng qua kho đã xáo theo rng, lớp ngoài trước, nên mọi id kho đều được dùng và dùng lại đều nhau.
 * Trả list như mapLevelIds; không gán được thì ném lỗi (lớp có nhiều item hơn kho).
 */
function pickPoolIdsReuse(levelJson, pool, rng) {
    var ids = [];
    for (var id = pool.min; id <= pool.max; id++) ids.push(id);
    for (var i = ids.length - 1; i > 0; i--) {
        var j = rng.nextInt(0, i);
        var t = ids[i]; ids[i] = ids[j]; ids[j] = t;
    }
    var depthsOf = {};
    var n = 0;
    levelJson.cells.forEach(function (cell) {
        cell.itemsLayer.forEach(function (layer, d) {
            layer.items.forEach(function (x) {
                if (!x) return;
                (depthsOf[x] = depthsOf[x] || {})[d] = true;
                n = Math.max(n, x);
            });
        });
    });
    var items = [];
    for (var g = 1; g <= n; g++) if (depthsOf[g]) items.push(g);
    var minD = function (g) { return Math.min.apply(null, Object.keys(depthsOf[g]).map(Number)); };
    items.sort(function (a, b) { return minD(a) - minD(b) || a - b; });
    var usedAt = {};
    var list = new Array(n);
    var ptr = 0;
    items.forEach(function (g) {
        var ds = Object.keys(depthsOf[g]);
        for (var k = 0; k < ids.length; k++) {
            var pid = ids[(ptr + k) % ids.length];
            var used = usedAt[pid] || {};
            if (ds.some(function (d) { return used[d]; })) continue;
            ds.forEach(function (d) { used[d] = true; });
            usedAt[pid] = used;
            list[g - 1] = pid;
            ptr = (ptr + k + 1) % ids.length;
            return;
        }
        throw new Error('Kho ' + ids.length + ' id không đủ: lớp ' + (Number(ds[0]) + 1)
            + ' cần nhiều item khác nhau hơn số id trong kho. Mở rộng kho id hoặc giảm số lớp.');
    });
    return list;
}

function shiftLevelIds(levelJson, idBase) {
    var off = Math.floor(idBase || 1) - 1;
    if (!off) return levelJson;
    levelJson.cells.forEach(function (cell) {
        cell.itemsLayer.forEach(function (layer) {
            layer.items = layer.items.map(function (id) { return id === 0 ? 0 : id + off; });
        });
    });
    return levelJson;
}

// ═══════════════════════════ Generator v3 (port gen-level-v3.ts) ═══════════════════════════

var V3_PHASES = 72;

/**
 * Hình học lane cho v3. "Lane" = một băng chuyền trôi như một khối, "slot" = vị trí
 * của shelf trong lane đó:
 *   - khung ngang: lane là hàng (posY), slot là cột (posX), trôi theo trục X;
 *   - khung dọc:   lane là cột (posX), slot là hàng (posY), trôi theo trục Y.
 * Nhờ vậy toàn bộ thuật toán v3 (bộ 3 món nằm ở các slot kề nhau trong cùng lane,
 * rải các bộ của một item quanh vòng lặp để lúc nào cũng có bộ trên màn) dùng chung
 * cho cả hai trục.
 */
function v3Geometry(cells) {
    var isH = function (mt) { return mt === MOVE_LEFT_TO_RIGHT || mt === MOVE_RIGHT_TO_LEFT; };
    var isV = function (mt) { return mt === MOVE_BOTTOM_TO_TOP || mt === MOVE_TOP_TO_BOTTOM; };
    // Shelf đứng yên (moveType 0/1, như sim) nằm trên băng chuyền "không trôi" của trục mà các shelf trôi dùng;
    // khung không có shelf trôi nào thì coi là khung ngang. Trộn shelf trôi ngang với shelf trôi dọc thì không nhận.
    var anyH = cells.some(function (c) { return isH(c.moveType); });
    var anyV = cells.some(function (c) { return isV(c.moveType); });
    if (anyH && anyV) {
        throw new Error('Cách "Bám pha băng chuyền" cần mọi shelf trôi cùng một trục, nhưng khung hiện tại trộn cả shelf ngang và shelf dọc. Hãy tách thành hai khung riêng hoặc dùng cách "Rải theo dải hàng".');
    }
    var axis = anyV ? 'v' : 'h';
    var laneWord = axis === 'h' ? 'hàng ' : 'cột ';
    var along = function (c) { return axis === 'h' ? c.posX : c.posY; };
    var across = function (c) { return axis === 'h' ? c.posY : c.posX; };
    var unit = axis === 'h' ? POS_X_UNIT : POS_Y_UNIT;

    var laneKeys = Array.from(new Set(cells.map(across))).sort(function (a, b) { return a - b; });
    // Mỗi băng chuyền có dãy slot riêng (số shelf, vị trí); slot = thứ tự theo trục trôi trong băng chuyền.
    // slotCellsOf[lane][slot] = [across, along] của slot đó (toạ độ level, chưa nhân đơn vị).
    var slotCellsOf = laneKeys.map(function (k) {
        return Array.from(new Set(cells.filter(function (c) { return across(c) === k; }).map(along)))
            .sort(function (a, b) { return a - b; }).map(function (a) { return [k, a]; });
    });

    // Mỗi băng chuyền một hướng (+1 / −1 / 0 = đứng yên), nếu không nó không trôi như một khối và
    // mô hình "bộ món luôn giữ khoảng cách với nhau" sụp đổ.
    var dirOfLane = new Array(laneKeys.length).fill(null);
    cells.forEach(function (c) {
        var lane = laneKeys.indexOf(across(c));
        var dir = !isH(c.moveType) && !isV(c.moveType) ? 0
            : (c.moveType === MOVE_LEFT_TO_RIGHT || c.moveType === MOVE_BOTTOM_TO_TOP) ? 1 : -1;
        if (dirOfLane[lane] === null) dirOfLane[lane] = dir;
        else if (dirOfLane[lane] !== dir) {
            throw new Error('Cách "Bám pha băng chuyền" cần mỗi băng chuyền chạy một hướng (hoặc đứng yên cả băng), nhưng '
                + laneWord + (lane + 1) + ' có shelf ' + (dirOfLane[lane] === 0 || dir === 0 ? 'vừa trôi vừa đứng yên.' : 'chạy cả hai hướng.'));
        }
    });

    // Gộp các băng chuyền đứng yên thành một: shelf đứng yên luôn trong màn (kiểm bên dưới) nên người chơi thấy hết cùng
    // lúc, một box rải qua nhiều hàng đứng yên vẫn gom được ngay. Chỉ gộp khi hàng đứng yên dài khác nhau, có hàng lẻ
    // hoặc ngắn hơn 3 shelf (vd hàng 1 shelf không chứa nổi một box); hàng đứng yên đều và chẵn giữ như cũ.
    var staticLanes = [];
    dirOfLane.forEach(function (dir, l) { if (dir === 0) staticLanes.push(l); });
    var staticLens = staticLanes.map(function (l) { return slotCellsOf[l].length; });
    // Khung toàn đứng yên thì giữ từng hàng: gộp hết thành một băng chuyền sẽ vướng luật "mỗi item tối đa 1 hộp trên mỗi
    // băng chuyền" (chỉ còn 1 băng chuyền) mà không được gì, vì hàng nào cũng luôn thấy.
    var anyMoving = dirOfLane.some(function (dir) { return dir !== 0; });
    var mergeStatic = anyMoving && staticLanes.length >= 2 && staticLens.some(function (n) {
        return n !== staticLens[0] || n < 3 || n % 2 === 1;
    });
    var mergedLane = -1;
    if (mergeStatic) {
        var merged = [];
        staticLanes.forEach(function (l) { merged = merged.concat(slotCellsOf[l]); });
        var keepFirst = staticLanes[0];
        slotCellsOf = slotCellsOf.map(function (sl, l) { return l === keepFirst ? merged : sl; })
            .filter(function (_, l) { return l === keepFirst || staticLanes.indexOf(l) < 0; });
        dirOfLane = dirOfLane.filter(function (_, l) { return l === keepFirst || staticLanes.indexOf(l) < 0; });
        mergedLane = dirOfLane.indexOf(0);
    }
    var laneByPos = {}, slotByPos = {};
    slotCellsOf.forEach(function (sl, l) {
        sl.forEach(function (xy, j) { laneByPos[xy[0] + ':' + xy[1]] = l; slotByPos[xy[0] + ':' + xy[1]] = j; });
    });
    var laneOf = function (cell) { return laneByPos[across(cell) + ':' + along(cell)]; };
    var slotOf = function (cell) { return slotByPos[across(cell) + ':' + along(cell)]; };
    var laneLens = slotCellsOf.map(function (sl) { return sl.length; });
    var slotPosOf = slotCellsOf.map(function (sl) { return sl.map(function (xy) { return xy[1] * unit; }); });
    // Chu vi quay vòng riêng từng băng chuyền: cuối − đầu + khoảng cách hai slot đầu (dưới 2 shelf thì 0, không quay vòng).
    var loopSpanOf = slotPosOf.map(function (pos, l) {
        return dirOfLane[l] !== 0 && pos.length > 1 ? pos[pos.length - 1] - pos[0] + (pos[1] - pos[0]) : 0;
    });

    // Shelf trôi chỉ trôi theo trục của băng chuyền, nên toạ độ trục còn lại là cố định: băng chuyền nằm ngoài bề ngang
    // màn hình thì vĩnh viễn không hiện. Khung ngang không xét trục Y — đúng như gen-level-v3.ts.
    // Băng chuyền đứng yên: từng slot thấy hay không theo cả hai trục, như isVisible của sim.
    var crossVisible = slotCellsOf.map(function (sl) {
        return axis === 'h' ? true : Math.abs(sl[0][0] * POS_X_UNIT) <= VISIBLE_HALF_LOCAL;
    });
    var staticVisibleOf = slotCellsOf.map(function (sl, l) {
        if (dirOfLane[l] !== 0) return null;
        return sl.map(function (xy) {
            var x = (axis === 'h' ? xy[1] : xy[0]) * POS_X_UNIT, y = (axis === 'h' ? xy[0] : xy[1]) * POS_Y_UNIT;
            return Math.abs(x) <= VISIBLE_HALF_LOCAL && Math.abs(y) <= VISIBLE_HALF_LOCAL_Y;
        });
    });
    var hidden = [];
    staticVisibleOf.forEach(function (vis, l) {
        if (vis) vis.forEach(function (v, s) {
            var xy = slotCellsOf[l][s];
            if (!v) hidden.push(laneWord + (laneKeys.indexOf(xy[0]) + 1) + ' ô ' + (slotCellsOf[l].filter(function (o) { return o[0] === xy[0] && o[1] <= xy[1]; }).length));
        });
    });
    if (hidden.length) {
        throw new Error('Cách "Bám pha băng chuyền": shelf đứng yên nằm ngoài màn hình vĩnh viễn (' + hidden.join(', ')
            + ') — món trên đó không bao giờ bấm được. Hãy bỏ các shelf đó, mở rộng tầm nhìn, hoặc cho băng chuyền đó trôi.');
    }

    // Slot gần tâm màn hình nhất của từng băng chuyền — nơi ép bộ mở màn để player thấy ngay lúc t=0.
    // Khung 6 cột chuẩn cho ra [2,3], đúng hằng số CENTER_COLS của gen-level-v3.ts.
    // Nhóm đứng yên đã gộp: slot gần tâm theo cả hai trục.
    var centerSlotsOf = slotPosOf.map(function (pos, l) {
        var dist = l === mergedLane
            ? slotCellsOf[l].map(function (xy) { return Math.abs(xy[0] * (axis === 'h' ? POS_Y_UNIT : POS_X_UNIT)) + Math.abs(xy[1] * unit); })
            : pos.map(function (p) { return Math.abs(p); });
        var minAbs = Math.min.apply(null, dist);
        var out = [];
        dist.forEach(function (p, j) { if (Math.abs(p - minAbs) < 1e-6) out.push(j); });
        return out;
    });
    var uniform = laneLens.every(function (n) { return n === laneLens[0]; });

    return {
        axis: axis,
        laneCount: slotCellsOf.length,
        laneLens: laneLens,
        // Chỉ số băng chuyền gộp mọi shelf đứng yên; -1 nếu không gộp.
        mergedStaticLane: mergedLane,
        // Số shelf mỗi băng chuyền khi mọi băng chuyền dài bằng nhau; null nếu khác nhau.
        laneLen: uniform ? laneLens[0] : null,
        laneOf: laneOf,
        slotOf: slotOf,
        slotPosOf: slotPosOf,
        loopSpanOf: loopSpanOf,
        // Chu kỳ lấy mẫu pha: băng chuyền trôi dài nhất (mọi băng chuyền cùng tốc độ).
        loopSpan: Math.max.apply(null, loopSpanOf.filter(function (s, l) { return dirOfLane[l] !== 0; }).concat([0])),
        dirOfLane: dirOfLane,
        crossVisible: crossVisible,
        staticVisibleOf: staticVisibleOf,
        centerSlotsOf: centerSlotsOf,
        visibleHalf: axis === 'h' ? VISIBLE_HALF_LOCAL : VISIBLE_HALF_LOCAL_Y,
        limitPos: axis === 'h' ? WRAP_LIMIT : VERT_LIMIT_TOP,
        limitNeg: axis === 'h' ? -WRAP_LIMIT : VERT_LIMIT_BOTTOM,
    };
}

/** Kích thước băng chuyền dùng trong câu báo lỗi: "6" khi đều, "5–7" khi lệch. */
function v3LaneLenText(G) {
    var lo = Math.min.apply(null, G.laneLens), hi = Math.max.apply(null, G.laneLens);
    return lo === hi ? String(lo) : lo + '–' + hi;
}

/**
 * Kích cỡ box thật của từng lớp và số ô trống tự chừa của từng khối (băng chuyền, lớp) cho cách Bám pha.
 * Box nằm gọn trong một lớp của một băng chuyền, nên băng chuyền số shelf lẻ có số món mỗi lớp lẻ (3 × lẻ):
 *   - level trộn box 2 và box 3: lớp đặt box 2 thì dùng box 3 (không mất ô nào; item vẫn có thể có 6 món nên
 *     director vẫn mở được box 2 lúc chơi);
 *   - level chỉ box 2: khối đó chừa 1 ô trống để còn số món chẵn (băng chuyền 1 shelf: 1 cặp + 1 ô trống).
 * Băng chuyền đều số shelf chẵn thì không đổi gì (board cũ giữ nguyên từng byte).
 */
function v3BlockPlan(G, layerBox, sizes) {
    var hasThree = (sizes || [3]).indexOf(3) >= 0;
    var anyOdd = G.laneLens.some(function (n) { return n % 2 === 1; });
    var boxAt = function (d) {
        var b = v3BoxAt(layerBox, d);
        return b === 2 && hasThree && anyOdd ? 3 : b;
    };
    var autoHoles = function (lane, d) { return boxAt(d) === 2 && G.laneLens[lane] % 2 === 1 ? 1 : 0; };
    return { boxAt: boxAt, autoHoles: autoHoles };
}

/** Lỗi đầu tiên khi một kích cỡ box (sau v3BlockPlan) không hợp với một băng chuyền nào đó; null = được. */
function v3BoxFitAll(G, layerBox, sizes) {
    var plan = v3BlockPlan(G, layerBox, sizes);
    var lens = Array.from(new Set(G.laneLens));
    for (var i = 0; i < layerBox.length; i++) {
        for (var j = 0; j < lens.length; j++) {
            var why = v3BoxFitReason(lens[j], plan.boxAt(i), G.axis === 'h' ? 'hàng' : 'cột', G.axis === 'h' ? 'cột' : 'hàng');
            if (why) return why;
        }
    }
    return null;
}

/**
 * Một khối (lane, lớp) có `laneLen` slot; `wantPairs` slot chứa một cặp cùng item.
 * Bộ 3 kiểu S chiếm 3 slot LIÊN TIẾP, bộ kiểu P chiếm slot cặp + 1 slot kề.
 * Hỏi: có xếp vừa khít không?
 *
 * Duyệt vét cạn trên L = 4..15 (giải hệ phủ x[j-2]+x[j-1]+x[j] = sức chứa còn lại)
 * cho thấy trường hợp bất khả thi DUY NHẤT là: đúng 1 cặp trên lane có số slot chia
 * hết cho 3. Khi đó hệ phương trình phủ mâu thuẫn — không seed nào cứu được, nên
 * vòng retry 60 lần chỉ tốn thời gian.
 */
function blockLayoutPossible(laneLen, wantPairs) {
    if (wantPairs < 0 || wantPairs > laneLen) return false;
    return !(wantPairs === 1 && laneLen % 3 === 0);
}

// ── Box N món (N != 3) ─────────────────────────────────────────────────────────
// Một khối (lane, lớp) có L slot, mỗi slot 3 món. Box N món thì khối chứa 3L/N bộ:
//   - bộ có cặp: 2 món ở ô cặp + (N-2) món đơn trên cửa sổ N-1 slot liền nhau chứa ô cặp;
//   - bộ toàn đơn: N món đơn trên N slot liền nhau.
// N = 3 vẫn đi đường cũ (solveBlock + blockLayoutPossible) để board cũ không lệch một byte.

function gcd(a, b) { while (b) { var t = a % b; a = b; b = t; } return a; }

/**
 * Lấp phần món đơn còn lại của khối bằng các bộ N món đơn (cửa sổ N slot liền nhau, vòng tròn).
 * cap[j] = số món đơn còn phải đặt ở slot j. Trả s[t] = số bộ bắt đầu ở slot t, hoặc null.
 *
 * Giải đúng, không thử mò: cap[j] = s[j-N+1] + ... + s[j], trừ hai phương trình kề nhau được
 * s[j] = s[j-N] + (cap[j] - cap[j-1]). Đi theo bước N quanh vòng (mỗi lớp đồng dư mod gcd(N, L)
 * là một vòng riêng) ra s = base + tổng tiền tố; vòng phải khép kín, base đủ lớn để không âm,
 * và một phương trình cửa sổ chốt tổng các base. `pick(n)` rải phần base dư (ngẫu nhiên hoá).
 */
function v3TileSingles(cap, N, pick) {
    var L = cap.length;
    if (N > L) return null;
    var g = gcd(N, L);
    var P = new Array(L).fill(0);
    var mins = [];
    for (var k = 0; k < g; k++) {
        var j = k, acc = 0, mn = 0;
        for (var m = 1; m < L / g; m++) {
            var nj = (j + N) % L;
            acc += cap[nj] - cap[(nj - 1 + L) % L];
            P[nj] = acc;
            if (acc < mn) mn = acc;
            j = nj;
        }
        var nk = (j + N) % L;
        if (acc + cap[nk] - cap[(nk - 1 + L) % L] !== 0) return null;
        mins.push(-mn);
    }
    var coef = N / g, constSum = 0;
    for (var i = 0; i < N; i++) constSum += P[(L - i) % L];
    var num = cap[0] - constSum;
    if (num % coef !== 0) return null;
    var B = num / coef;
    var minSum = mins.reduce(function (a, b) { return a + b; }, 0);
    if (B < minSum) return null;
    var base = mins.slice();
    for (var e = B - minSum; e > 0; e--) base[pick ? pick(g) : 0]++;
    var s = new Array(L);
    for (var q = 0; q < L; q++) s[q] = base[q % g] + P[q];
    // Kiểm lại mọi phương trình — rẻ, và chặn mọi sai sót đại số.
    for (var jj = 0; jj < L; jj++) {
        var sum = 0;
        for (var ii = 0; ii < N; ii++) sum += s[(jj - ii + L) % L];
        if (sum !== cap[jj] || s[jj] < 0) return null;
    }
    return s;
}

/**
 * Giải cấu trúc một khối box N món (N != 3) với các ô cặp cho trước: DFS chọn cửa sổ cho từng
 * bộ có cặp, lá = v3TileSingles. Trả { pairs:[{c, singles}], starts } | null (không giải được)
 * | undefined (vượt ngân sách số lá).
 */
function v3SolveBlockN(L, N, pairSlots, shuffle, pick, budget, capInit) {
    var W = N - 1;
    // capInit: sức chứa từng slot khi khối có lỗ tutorial; mặc định mỗi slot 3 món.
    var cap = capInit ? capInit.slice() : new Array(L).fill(ITEMS_PER_LAYER);
    pairSlots.forEach(function (c) { cap[c] -= 2; });
    var order = shuffle(pairSlots.slice());
    var pairs = [], leaves = 0, out = null, overBudget = false;
    var wrapL = function (c) { return ((c % L) + L) % L; };
    function dfs(step) {
        if (step === order.length) {
            if (++leaves > budget) { overBudget = true; return true; }
            var s = v3TileSingles(cap, N, pick);
            if (!s) return false;
            out = { pairs: pairs.slice(), starts: s };
            return true;
        }
        var c = order[step];
        var offs = shuffle(Array.from({ length: W }, function (_, i) { return i; }));
        for (var oi = 0; oi < offs.length; oi++) {
            var start = wrapL(c - offs[oi]);
            var singles = [];
            for (var i = 0; i < W; i++) {
                var sl = wrapL(start + i);
                if (sl !== c) singles.push(sl);
            }
            if (singles.some(function (x) { return cap[x] <= 0; })) continue;
            singles.forEach(function (x) { cap[x]--; });
            pairs.push({ c: c, singles: singles });
            if (dfs(step + 1)) return true;
            pairs.pop();
            singles.forEach(function (x) { cap[x]++; });
        }
        return false;
    }
    dfs(0);
    if (overBudget) return undefined;
    return out;
}

var v3LayoutCache = {};
/**
 * Mọi cách đặt P ô cặp (vòng L slot) mà khối box N món giải được — vét cạn một lần rồi nhớ.
 * Chỉ dùng cho N != 3. Trả mảng placement, [] nếu không cách nào được, null nếu vượt ngân sách.
 * Lưới tối đa 12 thì cả bảng N = 2..6 chỉ tốn ~0,2 s.
 */
function v3PairLayouts(L, P, N) {
    var key = L + ':' + P + ':' + N;
    if (v3LayoutCache.hasOwnProperty(key)) return v3LayoutCache[key];
    var res = [];
    if (N >= 2 && N <= L && (ITEMS_PER_LAYER * L) % N === 0 && P >= 0 && P <= Math.min(L, ITEMS_PER_LAYER * L / N)) {
        // Quay vòng không đổi tính khả thi -> chỉ thử các cách đặt có ô 0, rồi nhân bản theo vòng.
        var canon = [];
        var cur = P > 0 ? [0] : [];
        (function rec(start) {
            if (cur.length === P) { canon.push(cur.slice()); return; }
            for (var i = start; i < L; i++) { cur.push(i); rec(i + 1); cur.pop(); }
        })(1);
        var same = function (a) { return a; };
        var seen = {};
        for (var ci = 0; ci < canon.length && res !== null; ci++) {
            var r = v3SolveBlockN(L, N, canon[ci], same, null, 2000000);
            if (r === undefined) { res = null; break; }
            if (!r) continue;
            for (var rot = 0; rot < L; rot++) {
                var p = canon[ci].map(function (c) { return (c + rot) % L; }).sort(function (a, b) { return a - b; });
                if (!seen[p.join(',')]) { seen[p.join(',')] = true; res.push(p); }
            }
        }
    }
    v3LayoutCache[key] = res;
    return res;
}

/** Khối L slot với P ô cặp có xếp vừa khít box N món không (null-layout = chưa biết, cho thử). */
function v3BlockPossible(laneLen, wantPairs, box) {
    if (box === 3) return blockLayoutPossible(laneLen, wantPairs);
    var lay = v3PairLayouts(laneLen, wantPairs, box);
    return lay === null || lay.length > 0;
}

/** Lý do tỉ lệ cặp không dựng được khối, kèm các tỉ lệ dùng được. */
function v3PairIssueText(layerNo, frac, laneLen, wantPairs, box) {
    if (box === 3) {
        return 'Lớp ' + layerNo + ': tỉ lệ cặp ' + frac + ' × ' + laneLen
            + ' shelf = ' + wantPairs + ' cặp, mà đúng 1 cặp thì không xếp được trên băng chuyền có'
            + ' số shelf chia hết cho 3 (' + laneLen + ' shelf). Hãy dùng tỉ lệ >= '
            + (1.5 / laneLen).toFixed(2) + ' (ra >= 2 cặp) hoặc <= '
            + (0.49 / laneLen).toFixed(2) + ' (ra 0 cặp).';
    }
    var okPairs = [];
    for (var w = 0; w <= laneLen; w++) if (v3BlockPossible(laneLen, w, box)) okPairs.push(w);
    return 'Lớp ' + layerNo + ': tỉ lệ cặp ' + frac + ' × ' + laneLen + ' shelf = ' + wantPairs
        + ' cặp, không xếp vừa khít được với box ' + box + ' món (mỗi lớp có ' + (ITEMS_PER_LAYER * laneLen / box)
        + ' box). Số cặp mỗi lớp xếp được: ' + okPairs.join(', ') + ' — tức tỉ lệ '
        + okPairs.map(function (w2) { return (w2 / laneLen).toFixed(2); }).join(' / ') + '.';
}

/**
 * Box N món có hợp với băng chuyền L shelf không (cách "Bám pha băng chuyền" giữ cả box nằm
 * cạnh nhau trong một lớp của một băng chuyền). null = được, chuỗi = lý do.
 */
function v3BoxFitReason(laneLen, box, laneWord, colWord) {
    if (box < 2) return 'Cách "Bám pha băng chuyền" cần box ít nhất 2 món.';
    var okLens = [];
    for (var l = box; l <= Math.max(12, laneLen); l++) if ((ITEMS_PER_LAYER * l) % box === 0) okLens.push(l);
    var hint = ' Hãy dùng ' + laneWord + ' có ' + okLens.slice(0, 6).join(', ') + ' ' + colWord
        + ', đổi số món mỗi box, hoặc dùng cách "Rải theo dải hàng".';
    if (box === 2 && laneLen === 1) return null; // 1 cặp + 1 ô trống (v3BlockPlan)
    if (box > laneLen) {
        return 'Box ' + box + ' món dài hơn ' + laneWord + ' ' + laneLen + ' ' + colWord
            + ' — không đặt được cả box cạnh nhau trên một ' + laneWord + '.' + hint;
    }
    if ((ITEMS_PER_LAYER * laneLen) % box !== 0 && box !== 2) { // box 2 trên băng chuyền lẻ: chừa 1 ô trống (v3BlockPlan)
        return 'Box ' + box + ' món: mỗi lớp của một ' + laneWord + ' có ' + laneLen + ' × 3 = '
            + (ITEMS_PER_LAYER * laneLen) + ' món, không chia hết cho ' + box
            + ' — không thể để mọi box nằm gọn trong một lớp.' + hint;
    }
    return null;
}

/**
 * Kích cỡ box từng lớp của cách Bám pha, lớp ngoài trước. Bám pha chỉ xếp box 2 và box 3;
 * box 1 của level không đổi cách xếp. Level có cả box 2 và box 3 thì lấy layerBoxSizes
 * (đọc bằng v3BoxAt). Sai thì ném Error có fatal = true.
 */
function v3LayerBoxSizes(boxSizes, layerBoxSizes) {
    var v3 = (boxSizes || [3]).filter(function (s) { return s === 2 || s === 3; });
    var fail = function (text) { var e = new Error(text); e.fatal = true; throw e; };
    if (v3.length === 0) fail('Bám pha chỉ xếp box 2 hoặc box 3. Chỉ chọn box 1 thì dùng cách "Rải theo dải hàng".');
    if (v3.length === 1) return [v3[0]];
    var list = layerBoxSizes || [];
    if (!list.length || list.some(function (s) { return s !== 2 && s !== 3; })) {
        fail('Bám pha với box 2 và box 3 cần ô "Box theo lớp", mỗi số là 2 hoặc 3, lớp ngoài trước (ví dụ 3,2,2).');
    }
    return list.slice();
}

/** Kích cỡ box của lớp d: danh sách ngắn hơn số lớp thì các lớp sau lấy số cuối. */
function v3BoxAt(layerBox, d) {
    return layerBox[Math.min(d, layerBox.length - 1)];
}

/**
 * "Dùng chung item giữa các lớp" chỉ có tác dụng khi có khoá dải (cùng điều kiện v3LaneIds trả khác null),
 * và khi đó mọi lớp phải cùng kích cỡ box. null = được, chuỗi = lý do.
 */
function v3ShareLayersError(shareLayers, lanePalettes, layerBox, maxDepth) {
    if (!shareLayers || !lanePalettes || !lanePalettes.some(function (x) { return x; })) return null;
    for (var d = 1; d < maxDepth; d++) {
        if (v3BoxAt(layerBox, d) !== layerBox[0]) return '"Dùng chung item giữa các lớp" chỉ chạy khi mọi lớp cùng kích cỡ box.';
    }
    return null;
}

/**
 * Khung + số item + trần/sàn hộp này có sinh được board không — trả lời NGAY, không phải
 * chạy generator rồi chờ nó hỏng.
 *
 * Lặp lại ĐÚNG số học mà genV3 dùng ở bước chia bảng item theo lớp:
 *   - Số bộ ở lớp d = (số băng chuyền có lớp d) × (3 × số shelf mỗi băng chuyền / kích cỡ box của lớp d).
 *   - Trần thực tế ở lớp d = min(trần khai, số băng chuyền có lớp d) — vì mỗi item chỉ
 *     được 1 bộ trên mỗi băng chuyền.
 *   - Số item chia cho lớp d theo tỉ lệ số bộ (làm tròn), lớp cuối lấy phần dư —
 *     hoặc đúng opts.palette nếu người dùng khai "Chia item theo lớp".
 * Không gọi solveBlock nên không tốn gì, và không dùng RNG nên kết quả tất định.
 *
 * Dải item hợp lệ được tìm bằng cách QUÉT chứ không giải bất phương trình: khung lớp lệch
 * làm phép chia theo tỉ lệ không đơn điệu, công thức đóng dễ sai ở ca biên.
 *
 * Trả { ok, reason, minIds, maxIds, totalGroups, laneCount, laneLen, axis, perDepth }.
 */
function v3Feasibility(geometryRaw, opts) {
    var cells = geometryRaw && geometryRaw.cells;
    if (!cells || !cells.length) return { ok: false, reason: 'Khung rỗng.' };
    var G;
    try { G = v3Geometry(cells); }
    catch (e) { return { ok: false, reason: e.message, notV3: true }; }

    var layerBox;
    try { layerBox = v3LayerBoxSizes(opts.boxSizes, opts.layerBoxSizes); }
    catch (e) {
        return { ok: false, boxIssue: true, reason: e.message, minIds: null, maxIds: null,
                 laneCount: G.laneCount, laneLen: G.laneLen, laneLens: G.laneLens, axis: G.axis };
    }
    var fitWhy = v3BoxFitAll(G, layerBox, opts.boxSizes);
    if (fitWhy) {
        return { ok: false, boxIssue: true, reason: fitWhy, minIds: null, maxIds: null,
                 laneCount: G.laneCount, laneLen: G.laneLen, laneLens: G.laneLens, axis: G.axis };
    }
    var plan = v3BlockPlan(G, layerBox, opts.boxSizes);
    var groupsPerBlock = function (lane, d) { return (ITEMS_PER_LAYER * G.laneLens[lane] - plan.autoHoles(lane, d)) / plan.boxAt(d); };
    var minBoxes = Math.max(1, Math.floor(Number(opts.minBoxes) || 1));
    var maxBoxes = Math.max(minBoxes, Math.floor(Number(opts.maxBoxes) || minBoxes));
    var aabFracs = (opts.aab && opts.aab.length) ? opts.aab : [0.7, 0.5, 0.4];
    var depthValues = (opts.depth && opts.depth.length) ? opts.depth : [3];
    var depthOfLane = Array.from({ length: G.laneCount }, function (_, l) {
        return Math.max(1, Math.floor(depthValues[Math.min(l, depthValues.length - 1)]) || 1);
    });
    var maxDepth = Math.max.apply(null, depthOfLane);

    // Số bộ và số băng chuyền ở từng lớp
    var depths = [];
    var totalGroups = 0;
    for (var d = 0; d < maxDepth; d++) {
        var lanesHere = 0, groupsHere = 0, maxBlock = 0;
        depthOfLane.forEach(function (dl, l) {
            if (dl > d) { lanesHere++; groupsHere += groupsPerBlock(l, d); maxBlock = Math.max(maxBlock, groupsPerBlock(l, d)); }
        });
        if (!lanesHere) continue;
        depths.push({ depth: d, lanes: lanesHere, groups: groupsHere, cap: Math.min(maxBoxes, lanesHere), maxBlock: maxBlock });
        totalGroups += groupsHere;
    }

    // "Chia item theo lớp": genV3 lấy đúng các số này thay cho phép chia theo tỉ lệ.
    var palette = (opts.palette && opts.palette.length) ? opts.palette : null;
    var palSum = palette ? palette.reduce(function (a, b) { return a + b; }, 0) : 0;
    var palBad = palette && (palette.length !== depths.length
        || palette.some(function (k) { return !(Math.floor(k) === k && k >= 1); }));

    var lastKs = [];
    /** null = chạy được; chuỗi = lý do hỏng. Lặp đúng thứ tự chia của genV3. Ghi số item từng lớp vào lastKs. */
    function check(ids) {
        lastKs = [];
        if (!(ids >= 1)) return 'Số item phải >= 1.';
        if (ids * minBoxes > totalGroups) {
            return ids + ' item × tối thiểu ' + minBoxes + ' hộp = ' + (ids * minBoxes)
                + ' hộp > ' + totalGroups + ' hộp của cả board.';
        }
        if (palBad) {
            return '"Chia item theo lớp" cần đúng ' + depths.length + ' số nguyên >= 1 (mỗi lớp một số, lớp ngoài trước).';
        }
        if (palette && palSum !== ids) {
            return '"Chia item theo lớp" có tổng ' + palSum + ' item nhưng dải id có ' + ids + ' item.';
        }
        var assigned = 0;
        for (var i = 0; i < depths.length; i++) {
            var dd = depths[i];
            var k = palette ? palette[i] : (i === depths.length - 1)
                ? ids - assigned
                : Math.round((ids * dd.groups) / totalGroups);
            assigned += k;
            lastKs.push(k);
            if (k < 1) return 'Lớp ' + (dd.depth + 1) + ' không được chia item nào.';
            if (k * minBoxes > dd.groups) {
                return 'Lớp ' + (dd.depth + 1) + ': ' + k + ' item × tối thiểu ' + minBoxes
                    + ' hộp = ' + (k * minBoxes) + ' > ' + dd.groups + ' hộp của lớp đó.';
            }
            if (k * dd.cap < dd.groups) {
                return 'Lớp ' + (dd.depth + 1) + ': ' + k + ' item × trần ' + dd.cap + ' hộp = '
                    + (k * dd.cap) + ' < ' + dd.groups + ' hộp cần lấp.';
            }
            // Mỗi item tối đa 1 hộp trên mỗi băng chuyền, nên lớp cần ít nhất số hộp của băng chuyền dài nhất.
            // Băng chuyền đều thì điều kiện trên đã kéo theo điều này; băng chuyền dài khác nhau thì không.
            if (k < dd.maxBlock) {
                return 'Lớp ' + (dd.depth + 1) + ': ' + k + ' item < ' + dd.maxBlock + ' hộp của băng chuyền dài nhất'
                    + ' (mỗi item tối đa 1 hộp trên mỗi băng chuyền).';
            }
        }
        return null;
    }

    // Tỉ lệ cặp có dựng được cấu trúc không — kiểm trước, vì lỗi này không phụ thuộc
    // số item nên không cần quét dải.
    var lensUsed = Array.from(new Set(G.laneLens));
    for (var di = 0; di < depths.length; di++) {
        var dFrac = aabFracs[Math.min(depths[di].depth, aabFracs.length - 1)];
        var dBox = plan.boxAt(depths[di].depth);
        for (var li = 0; li < lensUsed.length; li++) {
            var len = lensUsed[li];
            if (dBox === 2 && len % 2 === 1) continue; // khối có ô trống: genV3 tự thử các số cặp giải được
            var wp = Math.round(len * dFrac);
            if (!v3BlockPossible(len, wp, dBox)) {
                return {
                    ok: false, pairIssue: true,
                    reason: v3PairIssueText(depths[di].depth + 1, dFrac, len, wp, dBox),
                    minIds: null, maxIds: null,
                    totalGroups: totalGroups, laneCount: G.laneCount, laneLen: G.laneLen, laneLens: G.laneLens,
                    axis: G.axis, maxDepth: maxDepth, perDepth: depths,
                    capClamped: maxBoxes > G.laneCount,
                };
            }
        }
    }

    var lo = null, hi = null;
    var ceiling = Math.floor(totalGroups / minBoxes);
    for (var n = 1; n <= ceiling; n++) {
        if (!check(n)) { if (lo === null) lo = n; hi = n; }
    }
    var reason = check(Math.floor(Number(opts.ids) || 0));
    return {
        ok: !reason, reason: reason,
        minIds: lo, maxIds: hi,
        depthItems: reason ? null : lastKs,
        totalGroups: totalGroups, laneCount: G.laneCount, laneLen: G.laneLen, laneLens: G.laneLens,
        axis: G.axis, maxDepth: maxDepth, perDepth: depths,
        capClamped: maxBoxes > G.laneCount,
    };
}

/**
 * Khoá dải item theo băng chuyền cho v3 — kiểm tra + chuẩn hoá.
 *
 * lanePalettes = [{from,to}, ...] theo đúng thứ tự lane của v3Geometry
 * (index 0 = posY nhỏ nhất với khung ngang, posX nhỏ nhất với khung dọc).
 *
 * Chỉ nhận PHÂN HOẠCH ĐẦY ĐỦ, RỜI NHAU của 1..ids. Mỗi bộ 3 của v3 nằm gọn trong một
 * lane, nên khoá item = ghim item vào đúng một lane và số bộ của lane phải khớp chính xác.
 * Lane bỏ trống hoặc dải chồng nhau biến bài toán thành luồng hai phía — allocator khác
 * hẳn, thà báo lỗi còn hơn hỗ trợ nửa vời.
 *
 * SỨC CHỨA — chỗ này dễ sai nhất, ghi rõ để khỏi phải suy lại (viết cho box 3 món; box N món
 * thì thay LANE_LEN bằng số bộ mỗi khối PER = 3 × LANE_LEN / N, và floor(L/3) bằng floor(L/N);
 * N là kích cỡ box của lớp đó, nên kMin/kMax tính riêng từng lớp):
 *   Một khối = (lane, depth), có đúng LANE_LEN bộ.
 *   Slot không phải pair-slot chứa 3 single đến từ 3 BỘ KHÁC NHAU, nên 3 item đó phải
 *   khác nhau -> mỗi khối cần >= 3 item. wantPairs = round(LANE_LEN * frac) với frac < 1
 *   nên khối nào cũng có slot không-pair -> ràng buộc này luôn áp dụng.
 *   Kết hợp với "mỗi item >= minBoxes bộ trong khối của nó":
 *       kMax = floor(LANE_LEN / minBoxes)  và BẮT BUỘC kMax >= 3
 *       => LANE_LEN >= 3 * minBoxes.
 *   Với minBoxes = 3 (luật >= 9 món/id) thì lane phải có >= 9 shelf.
 *
 * shareLayers = true: các lớp của một lane DÙNG CHUNG bảng item của lane (xem v3SharedLaneRange).
 * idOffset chỉ dùng để in thông báo theo id người dùng gõ (dải id không bắt đầu từ 1).
 *
 * Trả null (= hành vi cũ, không lệch một byte) hoặc { listOf, laneOfId, kMin, kMax, shareLayers },
 * kMin/kMax là mảng theo lớp. Lỗi ở đây là TẤT ĐỊNH -> gắn .fatal để vòng retry không thử lại 60 lần vô ích.
 */
function v3LaneIds(lanePalettes, G, idsArg, depthOfLane, minBoxes, maxBoxes, shareLayers, idOffset, layerBox) {
    if (!lanePalettes || !lanePalettes.some(function (x) { return x; })) return null;

    var laneWord = G.axis === 'h' ? 'hàng' : 'cột';
    var colWord = G.axis === 'h' ? 'cột' : 'hàng';
    var Lane = laneWord.charAt(0).toUpperCase() + laneWord.slice(1);
    var fail = function (msg) { var e = new Error(msg); e.fatal = true; throw e; };
    if (G.laneLen === null) {
        fail('Khoá dải id theo ' + laneWord + ' chưa hỗ trợ khung có các ' + laneWord + ' dài khác nhau ('
            + v3LaneLenText(G) + ' ' + colWord + '). Hãy tắt khoá dải id.');
    }
    var LANE_LEN = G.laneLen;
    var perAt = function (d) { return ITEMS_PER_LAYER * LANE_LEN / v3BoxAt(layerBox, d); };   // số bộ (box) của một khối (lane, lớp d)
    var mixed = layerBox.some(function (s) { return s !== layerBox[0]; });
    var show = function (id) { return id + Math.floor(idOffset || 0); };

    if (lanePalettes.length !== G.laneCount) {
        fail('Khoá dải item khai ' + lanePalettes.length + ' dải nhưng khung có ' + G.laneCount + ' ' + laneWord + '.');
    }

    var kMax = [];
    var kMin = [];
    for (var d = 0; d < Math.max.apply(null, depthOfLane); d++) {
        var BOX = v3BoxAt(layerBox, d);
        var PER = perAt(d);
        kMax.push(Math.floor(PER / minBoxes));
        kMin.push(Math.max(3, Math.ceil(PER / Math.min(maxBoxes, PER))));
        if (shareLayers) continue;
        if (kMax[d] < 3) {
            fail('Không khoá dải item theo ' + laneWord + ' được trên khung này: ' + (mixed ? 'lớp ' + (d + 1) : 'mỗi lớp')
                + ' của một ' + laneWord
                + ' chỉ có ' + PER + ' box (' + LANE_LEN + ' ' + colWord + ' × 3 món ÷ ' + BOX + '), mà mỗi lớp cần'
                + ' >= 3 item khác nhau và mỗi item cần >= ' + minBoxes + ' box (' + (minBoxes * BOX) + ' món) -> cần >= '
                + (minBoxes * BOX) + ' ' + colWord + ' mỗi ' + laneWord + '. Hãy tăng lên >= ' + (minBoxes * BOX) + ' '
                + colWord + ', bật "dùng chung item giữa các lớp", hoặc tắt khoá dải item.');
        }
        if (kMin[d] > kMax[d]) {
            fail('Khoá dải item: hộp tối thiểu ' + minBoxes + ' và hộp tối đa ' + maxBoxes
                + ' không cùng thoả trên lớp ' + (mixed ? (d + 1) + ' có ' : '') + PER + ' box của ' + laneWord + ' '
                + LANE_LEN + ' ' + colWord + '.');
        }
    }
    var range = function (a, b) { return a === b ? String(a) : a + '–' + b; };
    var layerRule = function (dr) {
        return range(kMin[dr], kMax[dr]) + ' item, mỗi item ' + minBoxes + '–' + Math.min(maxBoxes, perAt(dr)) + ' hộp';
    };

    var listOf = [];
    var laneOfId = new Map();
    for (var L = 0; L < lanePalettes.length; L++) {
        var pal = lanePalettes[L];
        if (!pal) {
            fail(Lane + ' ' + (L + 1) + ' chưa khai dải item. Xếp bám pha băng chuyền cần mỗi item thuộc'
                + ' đúng một ' + laneWord + ', nên phải khai đủ cả ' + lanePalettes.length + ' ' + laneWord + '.');
        }
        var from = Math.floor(Number(pal.from));
        var to = Math.floor(Number(pal.to));
        if (!isFinite(from) || !isFinite(to) || from > to) {
            fail(Lane + ' ' + (L + 1) + ': dải item không hợp lệ.');
        }
        if (from < 1 || to > idsArg) {
            fail(Lane + ' ' + (L + 1) + ' khai item ' + show(from) + '–' + show(to) + ' nhưng dải id chỉ có '
                + idsArg + ' item (' + show(1) + '–' + show(idsArg) + ').');
        }
        var list = [];
        for (var id = from; id <= to; id++) {
            if (laneOfId.has(id)) {
                fail('Item ' + show(id) + ' thuộc cả ' + laneWord + ' ' + (laneOfId.get(id) + 1) + ' và '
                    + laneWord + ' ' + (L + 1) + ' — mỗi item chỉ được thuộc một ' + laneWord + '.');
            }
            laneOfId.set(id, L);
            list.push(id);
        }
        var blocks = depthOfLane[L];
        if (shareLayers) {
            // Dùng chung item chỉ chạy khi mọi lớp cùng kích cỡ box (v3ShareLayersError), nên lớp 0 đại diện cả lane.
            var sr = v3SharedLaneRange(LANE_LEN, blocks, minBoxes, maxBoxes, layerBox[0]);
            if (!sr.ok || list.length < sr.lo || list.length > sr.hi) {
                fail(Lane + ' ' + (L + 1) + ' khai ' + list.length + ' item (' + show(from) + '–' + show(to) + ') nhưng '
                    + LANE_LEN + ' ' + colWord + ' × ' + blocks + ' lớp dùng chung item '
                    + (sr.ok ? 'phải có ' + (sr.lo === sr.hi ? 'đúng ' + sr.lo : sr.lo + '–' + sr.hi) + ' item'
                        : 'không nhận số item nào')
                    + ' (mỗi lớp >= 3 item, mỗi item ' + minBoxes + '–' + sr.cap + ' hộp, mỗi lớp tối đa '
                    + Math.floor(LANE_LEN / layerBox[0]) + ' hộp của một item). Hãy đổi số item, "box/item tối thiểu/tối đa",'
                    + ' hoặc số ' + colWord + '/số lớp của khung.');
            }
            listOf.push(list);
            continue;
        }
        var lo = 0;
        var hi = 0;
        for (var dk = 0; dk < blocks; dk++) { lo += kMin[dk]; hi += kMax[dk]; }
        if (list.length < lo || list.length > hi) {
            var rules = mixed
                ? kMin.slice(0, blocks).map(function (_, dr) { return 'lớp ' + (dr + 1) + ' (box ' + v3BoxAt(layerBox, dr) + '): ' + layerRule(dr); }).join('; ')
                : 'mỗi lớp ' + layerRule(0);
            fail(Lane + ' ' + (L + 1) + ' khai ' + list.length + ' item (' + show(from) + '–' + show(to) + ') nhưng '
                + LANE_LEN + ' ' + colWord + ' × ' + blocks + ' lớp (mỗi item nằm gọn trong một lớp) phải có '
                + (lo === hi ? 'đúng ' + lo : lo + '–' + hi) + ' item (' + rules + '). Hãy khai '
                + (lo === hi ? 'đúng ' + lo : lo + '–' + hi) + ' item cho ' + laneWord + ' này, bật "Dùng chung item'
                + ' giữa các lớp", hoặc đổi số ' + colWord + '/số lớp của khung.');
        }
        listOf.push(list);
    }
    for (var v = 1; v <= idsArg; v++) {
        if (!laneOfId.has(v)) {
            fail('Item ' + show(v) + ' không thuộc ' + laneWord + ' nào — các dải phải phủ kín '
                + show(1) + '–' + show(idsArg) + '.');
        }
    }
    // Lane khuất vĩnh viễn: dưới khoá item thì mọi món của item đó không bao giờ bấm được -> kẹt chắc chắn.
    for (var L2 = 0; L2 < G.laneCount; L2++) {
        if (!G.crossVisible[L2] && listOf[L2].length > 0) {
            fail(Lane + ' ' + (L2 + 1) + ' nằm ngoài màn hình vĩnh viễn, không thể khoá item vào đó — mọi món của item '
                + show(listOf[L2][0]) + '–' + show(listOf[L2][listOf[L2].length - 1])
                + ' sẽ không bao giờ bấm được. Hãy giảm số ' + laneWord + ' hoặc mở rộng tầm nhìn.');
        }
    }
    return { listOf: listOf, laneOfId: laneOfId, kMin: kMin, kMax: kMax, shareLayers: !!shareLayers };
}

/**
 * Số item một lane nhận được khi các lớp DÙNG CHUNG bảng item của lane.
 *   - Mỗi lớp vẫn cần >= 3 item (slot thường chứa 3 single khác item) -> lane >= 3 item.
 *   - Các bộ cùng item trong một lớp không được chạm chung slot, và một bộ chiếm tới N slot,
 *     nên mỗi lớp chỉ nhận an toàn floor(laneLen / N) bộ của một item
 *     -> trần mỗi item = min(maxBoxes, blocks * floor(laneLen / N)).
 * Bộ của từng item được chia VÒNG TRÒN qua các lớp (xem genV3), nên mỗi lớp nhận <= ceil(cap / blocks)
 * <= floor(laneLen / N) bộ của một item; mỗi lớp có 3·laneLen/N bộ nên có >= 3 item — cả hai giữ được.
 * box = số món mỗi box (N), mặc định 3.
 */
function v3SharedLaneRange(laneLen, blocks, minBoxes, maxBoxes, box) {
    var N = box || 3;
    var total = blocks * ITEMS_PER_LAYER * laneLen / N;
    var cap = Math.min(maxBoxes, blocks * Math.floor(laneLen / N));
    if (cap < 1) return { ok: false, lo: null, hi: null, cap: 0 };
    var lo = Math.max(3, Math.ceil(total / cap));
    var hi = Math.floor(total / minBoxes);
    return { ok: lo <= hi, lo: lo, hi: hi, cap: cap };
}

/**
 * Khoá dải item có chạy được không — gọi đúng v3LaneIds của genV3, nên UI báo cùng một lỗi
 * với lúc bấm chạy, ngay khi đang gõ. Trả null = chạy được, chuỗi = lý do.
 * opts: { lanePalettes, ids, depth:[...theo lane], minBoxes, maxBoxes, shareLayers, idOffset, boxSizes, layerBoxSizes? }
 */
function v3LaneCheck(geometryRaw, opts) {
    try {
        var G = v3Geometry(geometryRaw.cells);
        var layerBox = v3LayerBoxSizes(opts.boxSizes, opts.layerBoxSizes);
        var fitWhy = v3BoxFitAll(G, layerBox, opts.boxSizes);
        if (fitWhy) return fitWhy;
        if (opts.lanePalettes && G.laneLens.some(function (n, l) { return v3BlockPlan(G, layerBox, opts.boxSizes).autoHoles(l, 0) > 0; })) {
            return 'Khoá dải id chưa hỗ trợ băng chuyền phải chừa ô trống (box 2 trên ' + (G.axis === 'h' ? 'hàng' : 'cột') + ' có số shelf lẻ).';
        }
        var depthValues = opts.depth && opts.depth.length ? opts.depth : [3];
        var depthOfLane = Array.from({ length: G.laneCount }, function (_, l) {
            return depthValues[Math.min(l, depthValues.length - 1)];
        });
        var shareWhy = v3ShareLayersError(opts.shareLayers, opts.lanePalettes, layerBox, Math.max.apply(null, depthOfLane));
        if (shareWhy) return shareWhy;
        if (!v3LaneIds(opts.lanePalettes, G, opts.ids, depthOfLane, opts.minBoxes, opts.maxBoxes, opts.shareLayers, opts.idOffset, layerBox)) {
            return 'Chưa khai dải id cho ' + (G.axis === 'h' ? 'hàng' : 'cột') + ' nào.';
        }
        return null;
    } catch (e) {
        return e.message;
    }
}

/**
 * Chia n item cho lo.length lớp, lớp k trong [lo[k], hi[k]]. Không dùng lại splitGroups:
 * khác đơn vị (item/lớp vs hộp/item), splitGroups có trọng số alpha và chuỗi lỗi của nó
 * nói "id"/"bộ" sẽ sai ngữ cảnh ở đây.
 */
function spreadIds(n, lo, hi) {
    var blocks = lo.length;
    var out = lo.slice();
    var left = n - lo.reduce(function (a, b) { return a + b; }, 0);
    var span = Math.max.apply(null, hi.map(function (h, k) { return h - lo[k]; })) + 1;
    for (var i = 0; left > 0 && i < blocks * span; i++) {
        var k = i % blocks;
        if (out[k] < hi[k]) { out[k]++; left--; }
    }
    if (left !== 0) {
        throw new Error('không chia được ' + n + ' item cho ' + blocks + ' lớp trong [' + lo.join('/') + ',' + hi.join('/') + ']');
    }
    return out;
}

/**
  * params: { ids, depth:[...theo lane], aab:[...], alpha, minBoxes, maxBoxes, starters,
 *           palette:[...]|null, lanePalettes:[{from,to},...]|null, shareLayers?, idOffset?,
 *           boxSizes? (kích cỡ box của level, mặc định [3]), layerBoxSizes?, seed }
 * geometryRaw: level JSON thật làm khuôn hình học (khung ngang hoặc khung dọc).
 * depth tính theo lane: khung ngang là từng hàng (dưới lên), khung dọc là từng cột (trái sang).
 * Trả về { levelJson, seedUsed, report }.
 */
/**
 * Bám pha chừa được lỗ tutorial không (spec 11.3): null nếu được, ngược lại là câu lý do.
 * Mỗi bộ nằm trọn trong một lớp của một băng chuyền, nên khối có lỗ phải còn bội của box.
 */
function v3HolesFit(params, geometryRaw, holes) {
    if (!holes || !holes.length) return null;
    var cell = holes[0].cell;
    if (holes.some(function (h) { return h.cell !== cell; })) return 'các lỗ không cùng một shelf';
    if (holes.some(function (h) { return h.depth !== 0; })) return 'chỉ chừa lỗ ở lớp ngoài';
    if (!geometryRaw.cells[cell]) return 'shelf tutorial không có trong khung';
    if (params.shareLayers && params.lanePalettes) return 'đang bật dùng chung item giữa các lớp';
    var layerBoxH = v3LayerBoxSizes(params.boxSizes || [3], params.layerBoxSizes);
    var box = v3BlockPlan(v3Geometry(geometryRaw.cells), layerBoxH, params.boxSizes || [3]).boxAt(0);
    // Box 2: khối có lỗ tự chừa thêm 1 ô trống nếu số món còn lại lẻ (genV3), nên số lỗ nào cũng được.
    if (box !== 2 && holes.length % box !== 0) return 'box ' + box + ' ở lớp ngoài cần số ô tắt chia hết cho ' + box;
    return null;
}

function genV3(params, geometryRaw) {
    var SeededRandom = Registry.require('SeededRandom').SeededRandom;
    var idsArg = params.ids !== undefined ? params.ids : 30;
    var depthValues = params.depth && params.depth.length ? params.depth : [3];
    var aabFrac = params.aab && params.aab.length ? params.aab : [0.7, 0.5, 0.4];
    var alpha = params.alpha !== undefined ? params.alpha : 0.6;
    var minBoxes = params.minBoxes !== undefined ? params.minBoxes : 2;
    var maxBoxes = params.maxBoxes !== undefined ? params.maxBoxes : 6;
    var starters = params.starters !== undefined ? params.starters : 4;
    var paletteList = params.palette && params.palette.length ? params.palette : null;
    var seed = params.seed !== undefined ? params.seed : 1;

    var fracAt = function (d) { return aabFrac[Math.min(d, aabFrac.length - 1)]; };

    var cells = geometryRaw.cells;
    var G = v3Geometry(cells);
    var LANES = G.laneCount;
    var lenOf = function (lane) { return G.laneLens[lane]; };   // số shelf (slot) của băng chuyền
    var SIZES = params.boxSizes || [3];
    var layerBox = v3LayerBoxSizes(SIZES, params.layerBoxSizes);
    var blockPlan = v3BlockPlan(G, layerBox, SIZES);
    var boxAt = blockPlan.boxAt;

    // Lỗ tutorial (spec 11.3): ô ở lớp ngoài của một shelf không lấp; khối chứa shelf đó ít hơn holes/box bộ.
    var holes = params.holes || [];
    var holeLane = -1, holeLaneSlot = -1;
    if (holes.length) {
        var fitWhy = v3HolesFit(params, geometryRaw, holes);
        if (fitWhy) {
            var eHole = new Error('Bám pha không chừa được lỗ tutorial: ' + fitWhy + '.');
            eHole.fatal = true;
            throw eHole;
        }
        holeLane = G.laneOf(cells[holes[0].cell]);
        holeLaneSlot = G.slotOf(cells[holes[0].cell]);
    }
    var isHoleBlock = function (lane, d) { return lane === holeLane && d === 0; };
    var tutHoles = function (lane, d) { return isHoleBlock(lane, d) ? holes.length : 0; };
    // Ô trống tự chừa (v3BlockPlan): box 2 trên khối còn số món lẻ thì chừa 1 ô, tính cả lỗ tutorial của khối.
    var autoHoles = function (lane, d) {
        return boxAt(d) === 2 ? (ITEMS_PER_LAYER * lenOf(lane) - tutHoles(lane, d)) % 2 : 0;
    };
    var perAt = function (lane, d) { return ITEMS_PER_LAYER * lenOf(lane) / boxAt(d); };   // số bộ (box) của khối khi không có ô trống
    var setsIn = function (lane, d) { return (ITEMS_PER_LAYER * lenOf(lane) - tutHoles(lane, d) - autoHoles(lane, d)) / boxAt(d); };

    // Đầu vào sai thì seed nào cũng hỏng như nhau — báo ngay, trước vòng retry.
    var boxWhy = v3BoxFitAll(G, layerBox, SIZES);
    if (boxWhy) throw new Error(boxWhy);
    if (depthValues.some(function (d) { return !(Math.floor(d) === d && d >= 1); })) {
        throw new Error('"Số lớp mỗi băng chuyền" cần các số nguyên >= 1, cách nhau bằng dấu phẩy.');
    }
    if (aabFrac.some(function (f) { return !(f >= 0 && f <= 1); })) {
        throw new Error('"Tỉ lệ cặp theo lớp" cần các số 0..1, cách nhau bằng dấu phẩy.');
    }

    var depthOfLane = Array.from({ length: LANES }, function (_, l) { return depthValues[Math.min(l, depthValues.length - 1)]; });
    var shareWhy = v3ShareLayersError(params.shareLayers, params.lanePalettes, layerBox, Math.max.apply(null, depthOfLane));
    if (shareWhy) {
        var eShare = new Error(shareWhy);
        eShare.fatal = true;
        throw eShare;
    }
    var totalSlots = depthOfLane.reduce(function (sum, n, lane) {
        for (var d = 0; d < n; d++) sum += lenOf(lane) * ITEMS_PER_LAYER - tutHoles(lane, d) - autoHoles(lane, d);
        return sum;
    }, 0);
    var totalGroups = depthOfLane.reduce(function (sum, n, lane) {
        for (var d = 0; d < n; d++) sum += setsIn(lane, d);
        return sum;
    }, 0);

    if (idsArg * minBoxes > totalGroups) {
        throw new Error(idsArg + ' item × tối thiểu ' + minBoxes + ' hộp = ' + (idsArg * minBoxes) + ' > '
            + totalGroups + ' hộp của cả board. Hãy giảm số item hoặc "Box/item tối thiểu".');
    }
    if (paletteList) {
        var layersUsed = Math.max.apply(null, depthOfLane);
        var palSum = paletteList.reduce(function (a, b) { return a + b; }, 0);
        if (paletteList.length !== layersUsed || palSum !== idsArg
            || paletteList.some(function (k) { return !(Math.floor(k) === k && k >= 1); })) {
            throw new Error('"Chia item theo lớp" cần đúng ' + layersUsed + ' số nguyên >= 1 (mỗi lớp một số,'
                + ' lớp ngoài trước) có tổng bằng ' + idsArg + ' item. Đang khai: ' + paletteList.join(',')
                + ' (tổng ' + palSum + ').');
        }
    }

    // Khoá dải item theo băng chuyền. Kiểm tra một lần ở đây, TRƯỚC vòng retry —
    // lỗi cấu hình là tất định, thử lại 60 lần chỉ tốn thời gian.
    if (params.lanePalettes && params.palette && params.palette.length) {
        var eBoth = new Error('Không dùng đồng thời "bảng item theo lớp" và "khoá dải item theo hàng/cột"'
            + ' — khoá theo hàng tự quyết số item mỗi lớp.');
        eBoth.fatal = true;
        throw eBoth;
    }
    // Tỉ lệ cặp không dựng được cấu trúc -> tất định, chặn trước vòng retry.
    for (var lp = 0; lp < LANES; lp++) {
        var lenP = lenOf(lp);
        for (var dp = 0; dp < depthOfLane[lp]; dp++) {
            var wantP = Math.round(lenP * fracAt(dp));
            if (autoHoles(lp, dp) || isHoleBlock(lp, dp)) continue; // khối có ô trống: build tự thử các số cặp giải được
            if (!v3BlockPossible(lenP, wantP, boxAt(dp))) {
                var ePair = new Error(boxAt(dp) === 3
                    ? 'Tỉ lệ cặp ở lớp ' + (dp + 1) + ' cho ra ' + wantP + ' cặp trên'
                        + ' băng chuyền ' + lenP + ' shelf. Đúng 1 cặp thì không xếp vừa khít được khi'
                        + ' số shelf chia hết cho 3 — không seed nào cứu được. Hãy dùng tỉ lệ >= '
                        + (1.5 / lenP).toFixed(2) + ' (ra >= 2 cặp) hoặc <= '
                        + (0.49 / lenP).toFixed(2) + ' (ra 0 cặp).'
                    : v3PairIssueText(dp + 1, fracAt(dp), lenP, wantP, boxAt(dp)));
                ePair.fatal = true;
                throw ePair;
            }
        }
    }

    var laneIds = v3LaneIds(params.lanePalettes, G, idsArg, depthOfLane, minBoxes, maxBoxes, params.shareLayers, params.idOffset, layerBox);

    // Mở màn miễn phí: N item đầu có nguyên một bộ nằm ở LỚP MẶT và TRỌN TRONG MÀN HÌNH
    // lúc t=0 -> người chơi bấm vài phát là xong box, không phải đào, occupancy không nhúc nhích.
    // (CostRiskEvaluator.computeDigCost trả risk 0 / cost 0 khi maxDepth === 0.)
    // Mặc định 0 = tắt -> nhánh cũ không lệch một byte.
    var freeStarters = Math.max(0, Math.floor(params.freeStarters || 0));
    if (freeStarters > 0) {
        if (starters < freeStarters) starters = freeStarters;
        // Trần: mỗi lane đếm các DÃY slot liên tiếp nhìn thấy được lúc t=0 (vòng tròn); bộ gọn
        // nhất (bộ có cặp) chiếm max(1, N-1) slot kề nhau. Đây là chặn trên, không phải điều kiện đủ.
        var span = Math.max(1, boxAt(0) - 1);
        var capFree = 0;
        for (var Lf = 0; Lf < LANES; Lf++) {
            var lenF = lenOf(Lf);
            var vis = [];
            for (var sf = 0; sf < lenF; sf++) vis.push(visibleAt(sf, Lf, 0));
            if (vis.every(function (v) { return v; })) { capFree += Math.floor(lenF / span); continue; }
            var run = 0;
            for (var sf2 = 0; sf2 < lenF * 2; sf2++) {
                if (vis[sf2 % lenF] && sf2 < lenF + run) { run++; }
                else { capFree += Math.floor(run / span); run = 0; }
            }
            capFree += Math.floor(run / span);
        }
        if (freeStarters > capFree) {
            var eFree = new Error('Xin ' + freeStarters + ' box mở màn miễn phí nhưng khung chỉ có tối đa '
                + capFree + ' bộ nằm trọn trong màn hình lúc t=0 ở lớp mặt. Hãy giảm còn <= ' + capFree
                + ', giảm độ giãn cột, hoặc dùng khung nhiều ' + (G.axis === 'h' ? 'hàng' : 'cột') + ' hơn.');
            eFree.fatal = true;
            throw eFree;
        }
    }

    var maxDepthOfFrame = Math.max.apply(null, depthOfLane);

    var circDist = function (lane, a, b) {
        var n = lenOf(lane);
        var d = Math.abs(a - b) % n;
        return Math.min(d, n - d);
    };
    // Slot quay vòng trong băng chuyền. Băng chuyền đứng yên cũng quay vòng: mọi shelf của nó luôn nằm trong màn
    // (v3Geometry đã chặn shelf đứng yên ngoài màn), nên bộ trải từ slot cuối sang slot đầu vẫn bấm được ngay.
    var wrap = function (lane, c) { var n = lenOf(lane); return ((c % n) + n) % n; };

    function visibleAt(slot, lane, offset) {
        var dir = G.dirOfLane[lane];
        if (dir === 0) return G.staticVisibleOf[lane][slot];
        if (!G.crossVisible[lane]) return false;
        var span = G.loopSpanOf[lane];
        var p = G.slotPosOf[lane][slot] + dir * offset;
        if (span > 0) {
            if (dir > 0) {
                while (p >= G.limitPos) p -= span;
            } else {
                while (p <= G.limitNeg) p += span;
            }
        }
        return Math.abs(p) <= G.visibleHalf;
    }

    function coverageOf(slotsArr) {
        if (slotsArr.length === 0) return 0;
        var hit = 0;
        for (var p = 0; p < V3_PHASES; p++) {
            var offset = (p / V3_PHASES) * G.loopSpan;
            for (var si = 0; si < slotsArr.length; si++) {
                if (visibleAt(slotsArr[si].anchorSlot, slotsArr[si].lane, offset)) { hit++; break; }
            }
        }
        return hit / V3_PHASES;
    }

    function splitGroups(total, n, cap) {
        // Cả hai lỗi dưới đây đều TẤT ĐỊNH: chúng chỉ phụ thuộc số item / số băng chuyền /
        // số lớp, không phụ thuộc seed. Không gắn fatal thì vòng retry thử lại y hệt 60 lần
        // rồi mới chịu thua — người dùng ngồi chờ cả phút để nhận một lỗi cấu hình.
        var fatal = function (msg) { var e = new Error(msg); e.fatal = true; throw e; };
        var laneWord = G.axis === 'h' ? 'ngang' : 'dọc';
        var slotWord = G.axis === 'h' ? 'cột' : 'hàng';

        if (n * minBoxes > total) {
            fatal(n + ' item × tối thiểu ' + minBoxes + ' hộp = ' + (n * minBoxes)
                + ' hộp > ' + total + ' hộp có ở lớp này. Hãy giảm số item, giảm "box/item tối thiểu",'
                + ' hoặc tăng số ' + slotWord + '.');
        }
        if (n * cap < total) {
            // Trần thực tế = min(trần bạn đặt, số băng chuyền ở depth này) vì mỗi item chỉ
            // được 1 bộ trên mỗi băng chuyền. Khung dọc thường ít lane nên rất dễ chạm trần.
            var needHere = Math.ceil(total / cap);
            var needAll = needHere * maxDepthOfFrame;
            var capNote = cap < maxBoxes
                ? ' (trần bạn đặt là ' + maxBoxes + ', nhưng bị hạ xuống ' + cap
                  + ' vì khung chỉ có ' + cap + ' băng chuyền ' + laneWord + ')'
                : '';
            fatal(n + ' item × trần ' + cap + ' hộp = ' + (n * cap) + ' hộp < ' + total
                + ' hộp cần lấp ở lớp này' + capNote + '.'
                + ' Mỗi item chỉ được 1 hộp trên mỗi băng chuyền, nên lớp này cần >= ' + needHere
                + ' item, và cả board cần >= ' + needAll + ' item (' + maxDepthOfFrame + ' lớp × '
                + needHere + ').'
                + ' Với ' + idsArg + ' item đang khai thì cách thoát là: tăng lên ' + needAll + ' item;'
                + ' hoặc giảm còn ' + Math.max(1, Math.floor(idsArg / needHere)) + ' lớp;'
                + ' hoặc giảm còn ' + Math.max(1, Math.floor(idsArg / maxDepthOfFrame)) + ' '
                + slotWord + ' mỗi băng chuyền.'
                + ' Thêm băng chuyền KHÔNG giúp — nó tăng cả trần lẫn số hộp cần lấp.');
        }
        var weights = Array.from({ length: n }, function (_, i) { return 1 / Math.pow(i + 1, alpha); });
        var sumW = weights.reduce(function (a, b) { return a + b; }, 0);
        var extra = total - n * minBoxes;
        var out = weights.map(function (w) { return Math.min(cap, minBoxes + Math.floor((extra * w) / sumW)); });
        var left = total - out.reduce(function (a, b) { return a + b; }, 0);
        var cursor = 0;
        var guard = 0;
        while (left !== 0 && guard++ < 100000) {
            if (left > 0 && out[cursor] < cap) {
                out[cursor]++;
                left--;
            } else if (left < 0 && out[cursor] > minBoxes) {
                out[cursor]--;
                left++;
            }
            cursor = (cursor + 1) % n;
        }
        if (left !== 0) throw new Error('không chia được ' + total + ' bộ cho ' + n + ' id trong [' + minBoxes + ',' + cap + ']');
        return out;
    }

    function solveBlock(lane, depth, pairSlots, rng) {
        var LANE_LEN = lenOf(lane);
        var wrapB = function (c) { return wrap(lane, c); };
        var capacity = new Array(LANE_LEN).fill(ITEMS_PER_LAYER);
        pairSlots.forEach(function (c) { capacity[c] = 1; });
        var sCount = LANE_LEN - pairSlots.length;

        var shuffle = function (arr) {
            for (var i = arr.length - 1; i > 0; i--) {
                var j = Math.floor(rng.next() * (i + 1));
                var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
            }
            return arr;
        };

        var result = [];
        var pairOrder = shuffle(pairSlots.slice());

        function dfs(step) {
            if (step < pairOrder.length) {
                var c = pairOrder[step];
                var options = shuffle([wrapB(c - 1), wrapB(c + 1)]);
                for (var oi = 0; oi < options.length; oi++) {
                    var s = options[oi];
                    if (capacity[s] <= 0) continue;
                    capacity[s]--;
                    result.push({ lane: lane, depth: depth, type: 'P', anchorSlot: c, pairSlot: c, singleSlots: [s], id: -1 });
                    if (dfs(step + 1)) return true;
                    result.pop();
                    capacity[s]++;
                }
                return false;
            }
            var sIndex = step - pairOrder.length;
            if (sIndex >= sCount) {
                return capacity.every(function (cc) { return cc === 0; });
            }
            var starts = shuffle(Array.from({ length: LANE_LEN }, function (_, i) { return i; }));
            for (var ti = 0; ti < starts.length; ti++) {
                var t = starts[ti];
                var trio = [t, wrapB(t + 1), wrapB(t + 2)];
                if (trio.some(function (cc) { return capacity[cc] <= 0; })) continue;
                trio.forEach(function (cc) { capacity[cc]--; });
                result.push({ lane: lane, depth: depth, type: 'S', anchorSlot: wrapB(t + 1), pairSlot: -1, singleSlots: trio, id: -1 });
                if (dfs(step + 1)) return true;
                result.pop();
                trio.forEach(function (cc) { capacity[cc]++; });
            }
            return false;
        }

        return dfs(0) ? result : null;
    }

    /** Box N món (N != 3): cùng hình dạng dữ liệu với solveBlock, giải bằng v3SolveBlockN. */
    function solveBlockN(lane, depth, pairSlots, rng, capInit) {
        var box = boxAt(depth);
        var shuffleN = function (arr) {
            for (var i = arr.length - 1; i > 0; i--) {
                var j = Math.floor(rng.next() * (i + 1));
                var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
            }
            return arr;
        };
        var pick = function (n) { return Math.floor(rng.next() * n); };
        var sol = v3SolveBlockN(lenOf(lane), box, pairSlots, shuffleN, pick, 200000, capInit);
        if (!sol) return null;
        var out = sol.pairs.map(function (p) {
            return { lane: lane, depth: depth, type: 'P', anchorSlot: p.c, pairSlot: p.c, singleSlots: p.singles, id: -1 };
        });
        var half = Math.floor((box - 1) / 2);
        sol.starts.forEach(function (count, t) {
            for (var k = 0; k < count; k++) {
                var win = [];
                for (var i = 0; i < box; i++) win.push(wrap(lane, t + i));
                out.push({ lane: lane, depth: depth, type: 'S', anchorSlot: wrap(lane, t + half), pairSlot: -1, singleSlots: win, id: -1 });
            }
        });
        return out;
    }

    function build(seedEff) {
        var rng = new SeededRandom(seedEff);
        var shuffle = function (arr) {
            for (var i = arr.length - 1; i > 0; i--) {
                var j = Math.floor(rng.next() * (i + 1));
                var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
            }
            return arr;
        };

        // 1. Cấu trúc từng khối
        var laneWord = G.axis === 'h' ? 'hàng ' : 'cột ';
        var groups = [];
        var autoHoleAt = new Map(); // 'lane:depth:slot' -> số ô trống tự chừa ở slot đó
        for (var lane = 0; lane < LANES; lane++) {
            var LANE_LEN = lenOf(lane);
            for (var depth = 0; depth < depthOfLane[lane]; depth++) {
                var wantPairs = Math.round(LANE_LEN * fracAt(depth));
                var solved = null;
                var nAuto = autoHoles(lane, depth);
                if (isHoleBlock(lane, depth) || nAuto) {
                    // Khối có lỗ (chỉ box != 3): không đặt cặp ở slot có lỗ, slot đó chứa 3 − số lỗ món.
                    // Ô trống tự chừa nằm ở một slot ngẫu nhiên khác slot lỗ tutorial (băng chuyền 1 shelf: chính slot đó).
                    var capHole = new Array(LANE_LEN).fill(ITEMS_PER_LAYER);
                    var tutSlot = isHoleBlock(lane, depth) ? holeLaneSlot : -1;
                    if (tutSlot >= 0) capHole[tutSlot] -= holes.length;
                    var autoSlot = -1;
                    if (nAuto) {
                        var autoChoices = Array.from({ length: LANE_LEN }, function (_, i) { return i; }).filter(function (i) { return i !== tutSlot; });
                        autoSlot = autoChoices.length ? autoChoices[Math.floor(rng.next() * autoChoices.length)] : tutSlot;
                        capHole[autoSlot] -= nAuto;
                        autoHoleAt.set(lane + ':' + depth + ':' + autoSlot, nAuto);
                    }
                    var freeSlots = Array.from({ length: LANE_LEN }, function (_, i) { return i; }).filter(function (i) {
                        return LANE_LEN === 1 || (i !== tutSlot && i !== autoSlot);
                    });
                    // Số cặp mong muốn có thể không giải được khi có lỗ (vd box 2 trên vòng chẵn: ô cặp + ô lỗ
                    // phải chia đều chẵn/lẻ), nên thử dần các số cặp gần nhất.
                    var pairCounts = [wantPairs];
                    for (var dlt = 1; dlt < LANE_LEN; dlt++) pairCounts.push(wantPairs - dlt, wantPairs + dlt);
                    pairCounts = pairCounts.filter(function (k) { return k >= 0 && k <= Math.max(1, LANE_LEN - 1); }); // 1 shelf: chỉ có thể 1 cặp
                    for (var pc = 0; pc < pairCounts.length && !solved; pc++) {
                        for (var attemptH = 0; attemptH < 60 && !solved; attemptH++) {
                            solved = solveBlockN(lane, depth, shuffle(freeSlots.slice()).slice(0, pairCounts[pc]), rng, capHole);
                        }
                    }
                    if (!solved) throw new Error('không giải được khối có ô trống (' + laneWord + lane + ' lớp ' + (depth + 1) + ')');
                    groups.push.apply(groups, solved);
                    continue;
                }
                // Box N != 3: chỉ bốc trong các cách đặt ô cặp đã biết là giải được.
                var layouts = boxAt(depth) === 3 ? null : v3PairLayouts(LANE_LEN, wantPairs, boxAt(depth));
                for (var attempt = 0; attempt < 60 && !solved; attempt++) {
                    if (boxAt(depth) === 3) {
                        var pairSlots = shuffle(Array.from({ length: LANE_LEN }, function (_, i) { return i; })).slice(0, wantPairs);
                        solved = solveBlock(lane, depth, pairSlots, rng);
                    } else {
                        var pairSlotsN = layouts && layouts.length
                            ? layouts[Math.floor(rng.next() * layouts.length)].slice()
                            : shuffle(Array.from({ length: LANE_LEN }, function (_, i) { return i; })).slice(0, wantPairs);
                        solved = solveBlockN(lane, depth, pairSlotsN, rng);
                    }
                }
                if (!solved) throw new Error('không giải được khối ' + laneWord + lane + ' depth ' + depth + ' với ' + wantPairs + ' cặp (băng chuyền chỉ có ' + LANE_LEN + ' shelf)');
                groups.push.apply(groups, solved);
            }
        }
        if (groups.length !== totalGroups) {
            throw new Error('cấu trúc ra ' + groups.length + ' bộ, cần ' + totalGroups);
        }

        // 2. Bảng item theo depth
        var depthsUsed = Array.from(new Set(groups.map(function (g) { return g.depth; }))).sort(function (a, b) { return a - b; });
        var groupsAtDepth = new Map();
        depthsUsed.forEach(function (d) { groupsAtDepth.set(d, groups.filter(function (g) { return g.depth === d; }).length); });

        var boxesPerId = new Map();
        var depthOfId = new Map();
        // Chỉ nhánh dùng chung item mới có item trải nhiều lớp; key 'id:depth' -> số bộ ở lớp đó.
        var boxesAtDepth = null;
        var idPool;

        if (laneIds && laneIds.shareLayers) {
            // 2c. Dùng chung item giữa các lớp của một lane: chia số bộ cho từng item trên cả
            // lane, rồi xếp các bộ thành dãy theo item và chia vòng tròn qua các lớp ->
            // mỗi lớp nhận đúng perAt(0) bộ (mọi lớp cùng kích cỡ box), mỗi item dàn đều qua các lớp (v3SharedLaneRange).
            // depthOfId = lớp nông nhất của item — starter và mở màn miễn phí chọn theo lớp này.
            boxesAtDepth = new Map();
            idPool = [];
            for (var Ls = 0; Ls < LANES; Ls++) {
                var idsS = shuffle(laneIds.listOf[Ls].slice());
                var blocksS = depthOfLane[Ls];
                var capS = v3SharedLaneRange(lenOf(Ls), blocksS, minBoxes, maxBoxes, boxAt(0)).cap;
                var sharesS = splitGroups(blocksS * perAt(Ls, 0), idsS.length, capS);
                var pos = 0;
                for (var qS = 0; qS < idsS.length; qS++) {
                    var idS = idsS[qS];
                    boxesPerId.set(idS, sharesS[qS]);
                    for (var bS = 0; bS < sharesS[qS]; bS++, pos++) {
                        var kS = idS + ':' + (pos % blocksS);
                        boxesAtDepth.set(kS, (boxesAtDepth.get(kS) || 0) + 1);
                        if (!depthOfId.has(idS) || pos % blocksS < depthOfId.get(idS)) depthOfId.set(idS, pos % blocksS);
                    }
                    idPool.push(idS);
                }
            }
        } else if (laneIds) {
            // 2b. Khoá item theo băng chuyền: chia theo từng khối (lane, depth) thay vì
            // theo depth toàn cục. Một item vẫn sống ở đúng một lớp — giữ nguyên tinh thần
            // v3 (bóc một lớp của một hàng = xong nguyên loạt box, không phải đào).
            idPool = [];
            for (var Lb = 0; Lb < LANES; Lb++) {
                var idsL = shuffle(laneIds.listOf[Lb].slice());
                var blocksL = depthOfLane[Lb];
                var kPerBlock = spreadIds(idsL.length, laneIds.kMin.slice(0, blocksL), laneIds.kMax.slice(0, blocksL));
                var curL = 0;
                for (var dL = 0; dL < blocksL; dL++) {
                    // Cap = số bộ của khối chứ không phải số lane: item bị ghim vào một lane nên
                    // bất biến "mỗi item chỉ 1 bộ trên mỗi băng chuyền" của nhánh mặc định
                    // không còn áp dụng — cả minBoxes bộ đều nằm trong lane này.
                    var sharesL = splitGroups(setsIn(Lb, dL), kPerBlock[dL], Math.min(maxBoxes, setsIn(Lb, dL)));
                    for (var qL = 0; qL < kPerBlock[dL]; qL++) {
                        var idL = idsL[curL++];
                        boxesPerId.set(idL, sharesL[qL]);
                        depthOfId.set(idL, dL);
                        idPool.push(idL);
                    }
                }
            }
        } else {

        var paletteSize = new Map();
        if (paletteList && paletteList.reduce(function (a, b) { return a + b; }, 0) !== idsArg) {
            throw new Error('palette tổng ' + paletteList.reduce(function (a, b) { return a + b; }, 0) + ' != ' + idsArg + ' id');
        }
        var assignedIds = 0;
        depthsUsed.forEach(function (d, i) {
            var k = paletteList
                ? paletteList[Math.min(i, paletteList.length - 1)]
                : (i === depthsUsed.length - 1
                    ? idsArg - assignedIds
                    : Math.round((idsArg * groupsAtDepth.get(d)) / totalGroups));
            paletteSize.set(d, k);
            assignedIds += k;
        });
        depthsUsed.forEach(function (d) {
            var k = paletteSize.get(d);
            var eP;
            if (k < 1) {
                eP = new Error('Lớp ' + (d + 1) + ' không được chia item nào — hãy tăng số item hoặc giảm số lớp.');
                eP.fatal = true;
                throw eP;
            }
            if (k * minBoxes > groupsAtDepth.get(d)) {
                eP = new Error('Lớp ' + (d + 1) + ': ' + k + ' item × tối thiểu ' + minBoxes + ' hộp = '
                    + (k * minBoxes) + ' > ' + groupsAtDepth.get(d) + ' hộp có ở lớp đó.');
                eP.fatal = true;
                throw eP;
            }
        });

        idPool = shuffle(Array.from({ length: idsArg }, function (_, i) { return i + 1; }));
        var cursor = 0;
        for (var di = 0; di < depthsUsed.length; di++) {
            var d4 = depthsUsed[di];
            var k4 = paletteSize.get(d4);
            var lanesHere = new Set(groups.filter(function (g) { return g.depth === d4; }).map(function (g) { return g.lane; })).size;
            var shares = splitGroups(groupsAtDepth.get(d4), k4, Math.min(maxBoxes, lanesHere));
            for (var i4 = 0; i4 < k4; i4++) {
                var idAssign = idPool[cursor++];
                boxesPerId.set(idAssign, shares[i4]);
                depthOfId.set(idAssign, d4);
            }
        }

        } // hết nhánh mặc định

        // 3. Starter: id ở depth 0 có ít bộ nhất, ép 1 bộ vào slot giữa màn hình
        var starterSorted = idPool
            .filter(function (id) { return depthOfId.get(id) === depthsUsed[0]; })
            .sort(function (a, b) { return boxesPerId.get(a) - boxesPerId.get(b) || rng.next() - 0.5; });
        var starterIds;
        if (laneIds) {
            // Khoá item -> mỗi item thuộc đúng một lane. Lấy "ít bộ nhất toàn cục" sẽ dồn cả
            // N starter vào một lane, mà lane đó chỉ có vài bộ nằm trọn trong màn lúc t=0
            // -> pre-pass hỏng ở hầu hết seed. Xoay vòng qua các lane thay vào đó.
            var byLane = new Map();
            starterSorted.forEach(function (id) {
                var Ls = laneIds.laneOfId.get(id);
                if (!byLane.has(Ls)) byLane.set(Ls, []);
                byLane.get(Ls).push(id);
            });
            var lanesArr = Array.from(byLane.keys());
            starterIds = [];
            for (var round = 0; round < Math.max.apply(null, G.laneLens) * depthsUsed.length + 1; round++) {
                var took = false;
                for (var li = 0; li < lanesArr.length && starterIds.length < starters; li++) {
                    var queue = byLane.get(lanesArr[li]);
                    if (queue.length > round) { starterIds.push(queue[round]); took = true; }
                }
                if (!took || starterIds.length >= starters) break;
            }
        } else {
            starterIds = starterSorted.slice(0, starters);
        }

        // 4. Gán id vào bộ
        var chosenById = new Map();
        idPool.forEach(function (id) { chosenById.set(id, []); });

        /**
         * Gán item cho MỘT khối (lane, depth) đã bị khoá dải item.
         *
         * Nhánh mặc định duyệt theo ITEM rồi đi tìm bộ, vì nó có 5–6 item cho mỗi khối nên
         * kiểu gì cũng còn chỗ. Khối bị khoá item chỉ có kMin (>= 3) item cho LANE_LEN bộ,
         * mà mỗi slot thường đòi 3 single khác item — duyệt theo item sẽ để item cuối hết
         * sạch chỗ hợp lệ và mọi seed đều hỏng.
         *
         * Nên ở đây lật lại: duyệt theo BỘ, mỗi bộ chọn một item hợp lệ, và luôn xử lý bộ
         * BÍ NHẤT trước (ít item hợp lệ nhất) — đúng bài tô màu đồ thị kinh điển, tránh
         * được thế cờ tàn cụt đường mà không cần quay lui.
         */
        function assignBlockLocked(depth, lane, blockGroups, wantIds) {
            var remain = new Map();
            wantIds.forEach(function (id) { remain.set(id, (remain.get(id) || 0) + 1); });

            var legalFor = function (g) {
                var out = [];
                remain.forEach(function (n, id) { if (n > 0 && layerFree(g, id)) out.push(id); });
                return out;
            };

            for (;;) {
                var todo = blockGroups.filter(function (g) { return g.id < 0; });
                if (todo.length === 0) break;

                // Bộ bí nhất trước
                var pickG = null, pickOpts = null;
                for (var ti = 0; ti < todo.length; ti++) {
                    var opts = legalFor(todo[ti]);
                    if (pickOpts === null || opts.length < pickOpts.length) {
                        pickG = todo[ti]; pickOpts = opts;
                        if (opts.length <= 1) break;
                    }
                }
                if (!pickOpts.length) {
                    throw new Error('depth ' + depth + ' ' + (G.axis === 'h' ? 'hàng ' : 'cột ') + lane
                        + ': không còn item hợp lệ cho bộ ở slot ' + pickG.anchorSlot);
                }

                // Trong các item hợp lệ: bộ mở màn ưu tiên vùng giữa màn, rồi item còn nhiều
                // bộ nhất (đặt sớm cho đỡ bí), rồi độ phủ màn hình.
                var isCenter = G.centerSlotsOf[pickG.lane].indexOf(pickG.anchorSlot) >= 0;
                var pickId = null, pickScore = -Infinity;
                for (var oi = 0; oi < pickOpts.length; oi++) {
                    var idC = pickOpts[oi];
                    var listC = chosenById.get(idC);
                    var starterBonus = (starterIds.indexOf(idC) >= 0 && listC.length === 0 && isCenter) ? 1000 : 0;
                    var score = starterBonus + remain.get(idC) * 120
                        + coverageOf(listC.concat([pickG])) * 100 + rng.next();
                    if (score > pickScore) { pickScore = score; pickId = idC; }
                }

                pickG.id = pickId;
                layerTake(pickG, pickId);
                chosenById.get(pickId).push(pickG);
                remain.set(pickId, remain.get(pickId) - 1);
            }
        }

        // Một layer (lane,depth,slot) có đúng 3 món. Slot pair chứa cặp + 1 single, slot
        // thường chứa 3 single từ 3 bộ khác nhau. Hai bộ CÙNG ITEM chạm cùng một slot sẽ
        // tạo AAA hoặc cặp không cạnh nhau -> pass kiểm tra cuối loại cả board.
        // Nhánh mặc định có 5–6 item mỗi khối nên xác suất thấp và nó vẫn mù như cũ; nhánh
        // khoá item chỉ có kMin item mỗi khối nên gần như seed nào cũng dính, phải chặn.
        // ponytail: chỉ chặn ở nhánh khoá item — bật cho nhánh mặc định thì phải chạy lại
        // parity byte-identical với sim-verify/gen-level-v3.ts.
        var layerIdsSeen = new Map();
        var slotsOfGroup = function (g) {
            return g.type === 'P' ? [g.pairSlot].concat(g.singleSlots) : g.singleSlots;
        };
        var layerFree = function (g, id) {
            return slotsOfGroup(g).every(function (sl) {
                var set = layerIdsSeen.get(g.lane + ':' + g.depth + ':' + sl);
                return !set || !set.has(id);
            });
        };
        var layerTake = function (g, id) {
            slotsOfGroup(g).forEach(function (sl) {
                var k = g.lane + ':' + g.depth + ':' + sl;
                var set = layerIdsSeen.get(k);
                if (!set) { set = new Set(); layerIdsSeen.set(k, set); }
                set.add(id);
            });
        };

        // 4b. Mở màn miễn phí — chạy TRƯỚC vòng gán chính để nó chọn được chỗ đẹp nhất.
        // Kiểm từng slot chứ không tin vào tính liền kề: bộ wrap [n-1, 0, 1] liền nhau
        // TRÊN BĂNG nhưng bị xẻ đôi hai mép màn hình lúc t=0.
        if (freeStarters > 0) {
            var slotsVisibleAtStart = function (g) {
                return g.depth === 0 && slotsOfGroup(g).every(function (sl) { return visibleAt(sl, g.lane, 0); });
            };
            var freeIds = starterIds.slice(0, freeStarters);
            for (var fi = 0; fi < freeIds.length; fi++) {
                var idF = freeIds[fi];
                var laneF = laneIds ? laneIds.laneOfId.get(idF) : -1;
                var candsF = groups.filter(function (g) {
                    return g.id < 0 && g.depth === depthOfId.get(idF) && slotsVisibleAtStart(g)
                        && (laneF < 0 || g.lane === laneF) && layerFree(g, idF);
                });
                if (!candsF.length) {
                    throw new Error('không tìm được bộ mở màn miễn phí cho item ' + idF);
                }
                // Gần tâm màn nhất: xét slot XA NHẤT của bộ, không chỉ anchor.
                var bestF = null, bestFKey = Infinity;
                for (var ci = 0; ci < candsF.length; ci++) {
                    var gF = candsF[ci];
                    var far = 0;
                    slotsOfGroup(gF).forEach(function (sl) { far = Math.max(far, Math.abs(G.slotPosOf[gF.lane][sl])); });
                    var keyF = far + rng.next();
                    if (keyF < bestFKey) { bestFKey = keyF; bestF = gF; }
                }
                bestF.id = idF;
                layerTake(bestF, idF);
                chosenById.get(idF).push(bestF);
            }
        }

        for (var di2 = 0; di2 < depthsUsed.length; di2++) {
            var d5 = depthsUsed[di2];
            var lanesList = shuffle(Array.from(new Set(groups.filter(function (g) { return g.depth === d5; }).map(function (g) { return g.lane; }))));
            // Băng chuyền dài khác nhau: băng chuyền nhiều bộ chọn item trước (mỗi item tối đa 1 bộ mỗi băng chuyền,
            // để sau thì item còn hộp có thể ít hơn số bộ). Khung đều giữ nguyên thứ tự cũ.
            if (G.laneLen === null) {
                var openOf = function (l) { return groups.filter(function (g) { return g.depth === d5 && g.lane === l && g.id < 0; }).length; };
                lanesList = lanesList.map(function (l) { return { l: l, n: openOf(l) }; })
                    .sort(function (a, b) { return b.n - a.n; }).map(function (x) { return x.l; });
            }
            var need = new Map();
            if (boxesAtDepth) {
                idPool.filter(function (id) { return boxesAtDepth.has(id + ':' + d5); })
                    .forEach(function (id) {
                        var placedHere = chosenById.get(id).filter(function (g) { return g.depth === d5; }).length;
                        need.set(id, boxesAtDepth.get(id + ':' + d5) - placedHere);
                    });
            } else {
                idPool.filter(function (id) { return depthOfId.get(id) === d5; })
                    .forEach(function (id) { need.set(id, boxesPerId.get(id) - chosenById.get(id).length); });
            }
            var perLane = new Map();

            for (var ri = 0; ri < lanesList.length; ri++) {
                var laneA = lanesList[ri];
                var slotCount = groups.filter(function (g) { return g.depth === d5 && g.lane === laneA && g.id < 0; }).length;
                var ranked;
                if (laneIds) {
                    // Chỉ item của ĐÚNG lane này, lặp lại theo số hộp còn thiếu. Một id xuất
                    // hiện nhiều lần là bình thường ở đây — vòng đặt chỗ bên dưới sẽ tự rải
                    // các bộ ra xa nhau vì coverageOf chấm điểm cả bộ đã đặt.
                    ranked = [];
                    laneIds.listOf[laneA]
                        .filter(function (id) { return need.has(id) && need.get(id) > 0; })
                        .sort(function (a, b) { return need.get(b) - need.get(a) || rng.next() - 0.5; })
                        .forEach(function (id) {
                            for (var q = need.get(id); q > 0; q--) ranked.push(id);
                        });
                } else {
                    var placedInLane = new Set();
                    groups.forEach(function (g) {
                        if (g.depth === d5 && g.lane === laneA && g.id > 0) placedInLane.add(g.id);
                    });
                    ranked = Array.from(need.entries())
                        .filter(function (e) { return e[1] > 0 && !placedInLane.has(e[0]); })
                        .sort(function (a, b) { return b[1] - a[1] || rng.next() - 0.5; })
                        .slice(0, slotCount)
                        .map(function (e) { return e[0]; });
                }
                if (ranked.length !== slotCount) {
                    throw new Error('depth ' + d5 + ' ' + (G.axis === 'h' ? 'hàng ' : 'cột ') + laneA + ': chỉ có ' + ranked.length + ' id cho ' + slotCount + ' bộ');
                }
                ranked.forEach(function (id) { need.set(id, need.get(id) - 1); });
                perLane.set(laneA, ranked);
            }
            var leftover = false;
            need.forEach(function (nLeft) { if (nLeft !== 0) leftover = true; });
            if (leftover) {
                throw new Error('depth ' + d5 + ': chia theo băng chuyền còn dư');
            }

            for (var ri2 = 0; ri2 < lanesList.length; ri2++) {
                var laneB = lanesList[ri2];
                var slotsOfLane = groups.filter(function (g) { return g.depth === d5 && g.lane === laneB && g.id < 0; });

                if (laneIds) {
                    assignBlockLocked(d5, laneB, slotsOfLane, perLane.get(laneB));
                    continue;
                }

                var idsSorted = perLane.get(laneB).slice().sort(function (a, b) {
                    var sa = starterIds.indexOf(a) >= 0 ? 0 : 1;
                    var sb = starterIds.indexOf(b) >= 0 ? 0 : 1;
                    return sa - sb || boxesPerId.get(a) - boxesPerId.get(b) || rng.next() - 0.5;
                });
                for (var ii = 0; ii < idsSorted.length; ii++) {
                    var idB = idsSorted[ii];
                    var chosenList = chosenById.get(idB);
                    var openSlots = slotsOfLane.filter(function (g) { return g.id < 0; });
                    var wantCenter = starterIds.indexOf(idB) >= 0 && chosenList.length === 0;
                    var centerSlots = openSlots.filter(function (g) { return G.centerSlotsOf[g.lane].indexOf(g.anchorSlot) >= 0; });
                    var pool = wantCenter
                        ? (centerSlots.length > 0 ? centerSlots : openSlots)
                        : openSlots;
                    var best = pool[0];
                    var bestScore = -Infinity;
                    for (var pi = 0; pi < pool.length; pi++) {
                        var g5 = pool[pi];
                        var score = coverageOf(chosenList.concat([g5])) * 100 + rng.next();
                        if (score > bestScore) {
                            bestScore = score;
                            best = g5;
                        }
                    }
                    if (!best) throw new Error('depth ' + d5 + ' ' + (G.axis === 'h' ? 'hàng ' : 'cột ') + laneB + ': hết chỗ cho id ' + idB);
                    best.id = idB;
                    chosenList.push(best);
                }
            }
        }
        if (groups.some(function (g) { return g.id < 0; })) {
            throw new Error('còn ' + groups.filter(function (g) { return g.id < 0; }).length + ' bộ chưa gán id');
        }

        // 5. Đổ món vào từng layer
        var layersMap = new Map();
        var layerKey = function (lane, depth, slot) { return lane + ':' + depth + ':' + slot; };
        groups.forEach(function (g) {
            if (g.type === 'P') {
                var keyP = layerKey(g.lane, g.depth, g.pairSlot);
                var layerP = layersMap.get(keyP) || { pairId: -1, singles: [] };
                layerP.pairId = g.id;
                layersMap.set(keyP, layerP);
            }
            g.singleSlots.forEach(function (slot) {
                var keyS = layerKey(g.lane, g.depth, slot);
                var layerS = layersMap.get(keyS) || { pairId: -1, singles: [] };
                layerS.singles.push(g.id);
                layersMap.set(keyS, layerS);
            });
        });

        return { groups: groups, boxesPerId: boxesPerId, depthOfId: depthOfId, starterIds: starterIds, layers: layersMap, autoHoleAt: autoHoleAt };
    }

    // Chạy + retry
    var result = null;
    var seedUsed = seed;
    var lastError = '';
    var lastFatal = false;
    for (var attempt2 = 0; attempt2 < 60 && !result; attempt2++) {
        seedUsed = seed + attempt2 * 7919;
        try {
            result = build(seedUsed);
        } catch (e) {
            lastError = e.message;
            lastFatal = !!e.fatal;
            result = null;
            // Lỗi cấu hình là tất định: seed khác cũng hỏng y hệt, thử lại 60 lần vô ích.
            if (e.fatal) break;
        }
    }
    if (!result) {
        // Lỗi tất định đã break ngay lần thử đầu; nói "sau 60 lần thử" là sai sự thật.
        throw new Error(lastFatal
            ? lastError
            : 'Không sinh được board sau 60 lần thử. Lỗi cuối: ' + lastError);
    }

    // Dựng items (cặp luôn cạnh nhau)
    var rngOut = new SeededRandom(seedUsed + 13);
    var itemsOf = new Map();
    result.layers.forEach(function (layer, key) {
        var items;
        var nAutoOut = result.autoHoleAt.get(key) || 0;
        if (layer.pairId >= 0 && !layer.singles.length) {
            items = [layer.pairId, layer.pairId]; // băng chuyền 1 shelf: 1 cặp + 1 ô trống
        } else if (layer.pairId >= 0) {
            items = rngOut.next() < 0.5
                ? [layer.pairId, layer.pairId, layer.singles[0]]
                : [layer.singles[0], layer.pairId, layer.pairId];
        } else {
            items = layer.singles.slice();
            for (var i = items.length - 1; i > 0; i--) {
                var j = Math.floor(rngOut.next() * (i + 1));
                var tmp = items[i]; items[i] = items[j]; items[j] = tmp;
            }
        }
        if (nAutoOut) {
            for (var ah = 0; ah < nAutoOut; ah++) {
                if (rngOut.next() < 0.5) items.unshift(0); else items.push(0);
            }
        }
        if (holes.length && key === holeLane + ':0:' + holeLaneSlot) {
            var placed = [], k = 0;
            for (var pos = 0; pos < ITEMS_PER_LAYER; pos++) {
                placed.push(holes.some(function (h) { return h.slot === pos; }) ? 0 : items[k++]);
            }
            items = placed;
        }
        itemsOf.set(key, items);
    });

    // Kiểm tra
    var problems = [];
    var countById = new Map();
    itemsOf.forEach(function (items, key) {
        if (items.length !== ITEMS_PER_LAYER) problems.push('layer ' + key + ' có ' + items.length + ' món');
        new Set(items).forEach(function (id) {
            if (id === 0) return;   // ô lỗ tutorial
            var pos = items.map(function (x, i) { return x === id ? i : -1; }).filter(function (i) { return i >= 0; });
            if (pos.length >= 3) problems.push('layer ' + key + ' có 3 id ' + id + ' giống nhau');
            else if (pos.length === 2 && Math.abs(pos[0] - pos[1]) !== 1) problems.push('layer ' + key + ': cặp id ' + id + ' không cạnh nhau');
        });
        items.forEach(function (id) { if (id) countById.set(id, (countById.get(id) || 0) + 1); });
    });
    for (var idv = 1; idv <= idsArg; idv++) {
        var cnt = countById.get(idv) || 0;
        var boxV = boxAt(result.depthOfId.get(idv));
        if (cnt === 0) problems.push('id ' + idv + ' không xuất hiện');
        else if (cnt % boxV !== 0) problems.push('id ' + idv + ' có ' + cnt + ' món, không là bội của box ' + boxV);
        else if (cnt !== result.boxesPerId.get(idv) * boxV) problems.push('id ' + idv + ': ' + cnt + ' món != ' + result.boxesPerId.get(idv) + ' box');
    }
    var totalPlaced = Array.from(countById.values()).reduce(function (a, b) { return a + b; }, 0);
    if (totalPlaced !== totalSlots) problems.push('tổng món ' + totalPlaced + ' != ' + totalSlots);
    if (problems.length > 0) {
        throw new Error('Kiểm tra thất bại: ' + Array.from(new Set(problems)).slice(0, 10).join('; '));
    }

    // Xuất level JSON
    var outCells = cells.map(function (cell) {
        var lane = G.laneOf(cell);
        var slot = G.slotOf(cell);
        var itemsLayer = [];
        for (var d = 0; d < depthOfLane[lane]; d++) {
            itemsLayer.push({ items: itemsOf.get(lane + ':' + d + ':' + slot) });
        }
        return {
            posX: cell.posX,
            posY: cell.posY,
            cellType: cell.cellType,
            moveType: cell.moveType,
            speed: cell.speed,
            locked: cell.locked !== undefined ? cell.locked : 0,
            itemsLayer: itemsLayer,
        };
    });
    var levelJson = {
        numberCellLock: 0,
        maxUniqueColors: idsArg,
        cells: outCells,
        boxSizes: SIZES,
    };

    // Báo cáo
    var counts = Array.from(countById.values()).sort(function (a, b) { return b - a; });
    // Bộ box N món trải tối đa N slot: xa nhất max(1, N-2) slot tính từ slot neo.
    var local = result.groups.filter(function (g) {
        var slotsG = g.type === 'P' ? [g.pairSlot].concat(g.singleSlots) : g.singleSlots;
        var localReach = Math.max(1, boxAt(g.depth) - 2);
        return slotsG.every(function (c) { return circDist(g.lane, c, g.anchorSlot) <= localReach; });
    }).length;
    var coverages = [];
    for (var idcov = 1; idcov <= idsArg; idcov++) {
        var gs = result.groups.filter(function (g) { return g.id === idcov; });
        if (gs.length === 0) continue;
        coverages.push({ id: idcov, cov: coverageOf(gs) });
    }
    var avgCov = coverages.reduce(function (a, b) { return a + b.cov; }, 0) / coverages.length;
    var worst = coverages.slice().sort(function (a, b) { return a.cov - b.cov; }).slice(0, 3);
    // Tính lại từ mảng groups cuối cùng (không echo lại pre-pass) để nó là một assertion thật.
    var freeStarterReport = [];
    if (freeStarters > 0) {
        result.starterIds.slice(0, freeStarters).forEach(function (id) {
            var gs = result.groups.filter(function (g) { return g.id === id; });
            var okG = null;
            gs.forEach(function (g) {
                var sl = g.type === 'P' ? [g.pairSlot].concat(g.singleSlots) : g.singleSlots;
                if (g.depth === 0 && sl.every(function (x) { return visibleAt(x, g.lane, 0); })) okG = { g: g, slots: sl };
            });
            freeStarterReport.push({
                id: id,
                lane: okG ? okG.g.lane : -1,
                depth: okG ? okG.g.depth : -1,
                slots: okG ? okG.slots : [],
                okAtT0: !!okG,
            });
        });
    }
    var depth0Ids = Array.from(new Set(result.groups.filter(function (g) { return g.depth === 0; }).map(function (g) { return g.id; })));
    var covDepth0List = depth0Ids.map(function (id) {
        return coverageOf(result.groups.filter(function (g) { return g.id === id && g.depth === 0; }));
    });
    var covDepth0 = covDepth0List.reduce(function (a, b) { return a + b; }, 0) / Math.max(1, covDepth0List.length);
    var perDepthReport = [];
    var depthsSorted = Array.from(new Set(result.groups.map(function (g) { return g.depth; }))).sort(function (a, b) { return a - b; });
    depthsSorted.forEach(function (d) {
        var gsD = result.groups.filter(function (g) { return g.depth === d; });
        var pairs = gsD.filter(function (g) { return g.type === 'P'; }).length;
        var palette = Array.from(new Set(gsD.map(function (g) { return g.id; })));
        perDepthReport.push({ depth: d, groups: gsD.length, pairs: pairs, palette: palette.sort(function (a, b) { return a - b; }) });
    });

    return {
        levelJson: levelJson,
        seedUsed: seedUsed,
        report: {
            axis: G.axis,
            lanes: LANES,
            laneLen: G.laneLen,
            laneLens: G.laneLens,
            depthOfLane: depthOfLane,
            hiddenLanes: G.crossVisible.filter(function (v) { return !v; }).length,
            totalSlots: totalSlots,
            totalGroups: totalGroups,
            counts: counts,
            boxSizes: SIZES,
            layerBoxSizes: Array.from({ length: maxDepthOfFrame }, function (_, d) { return boxAt(d); }),
            starterIds: result.starterIds,
            freeStarters: freeStarterReport,
            lanePalettes: laneIds ? laneIds.listOf.map(function (l) { return { from: l[0], to: l[l.length - 1] }; }) : null,
            local: local,
            avgCov: avgCov,
            covDepth0: covDepth0,
            worst: worst,
            perDepth: perDepthReport,
        },
    };
}

// ═══════════════════════════ Smoke test (sau khi ghi đè module) ═══════════════════════════

function smokeTest() {
    var scenario = {
        enabled: true,
        name: 'smoke',
        seed: 42,
        rescueTriggerAt: 4,
        rescueBudget: -1,
        allowLose: false,
        phases: [{ until: 1, slotBand: [0, 2], rescue: 'auto' }],
    };
    var cellsArr = [];
    var ids = [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6];
    for (var s = 0; s < 6; s++) {
        cellsArr.push({
            posX: -15 + s * 6, posY: 0, cellType: 3, moveType: 2, speed: SHELF_SPEED,
            itemsLayer: [{ items: [ids[s * 3], ids[s * 3 + 1], ids[s * 3 + 2]] }],
        });
    }
    var level = levelFromJson({ cells: cellsArr });
    var r = runScenario(level, scenario, 42, { patient: true });
    if (r.outcome !== 'WIN' && r.outcome !== 'LOSE' && r.outcome !== 'STALL') {
        throw new Error('Sim trả kết cục lạ: ' + r.outcome);
    }
    return r.outcome;
}

/**
 * Sinh board của một job trong lượt sinh (worker 'sweep'), kèm lỗ tutorial (spec 11.3): Rải theo dải hàng
 * chừa lỗ khi bộ sinh chia được số món cho số ô còn lại; Bám pha chừa khi v3HolesFit cho phép; không thì sinh như cũ và ghi chú.
 * Trả { levelJson, seedUsed, profile, report, notes }.
 */
function generateSweepBoard(msg, job) {
    var tut = msg.boardOptions && msg.boardOptions.tutorial;
    var holes = tut ? tutorialHoles(tut) : [];
    var notes = [];
    var gen;
    // Kho id: msg.idCounts = các số item được phép, msg.idPool = { min, max }. Mỗi board bốc số item rồi bốc id theo seed
    // board; không có thì số item theo params và dời id bằng idBase như cũ.
    var counts = msg.idCounts && msg.idCounts.length ? msg.idCounts : null;
    var idRng = counts ? new (Registry.require('SeededRandom').SeededRandom)((job.seed ^ 0x2545f491) >>> 0) : null;
    var nItems = counts ? counts[idRng.nextInt(0, counts.length - 1)] : null;
    if (job.gen === 'v3') {
        var p3 = Object.assign({}, msg.paramsV3, { seed: job.seed }, nItems ? { ids: nItems } : {});
        var why = holes.length ? v3HolesFit(p3, msg.templateRaw, holes) : null;
        var g3w = null;
        if (holes.length && !why) {
            try { g3w = genV3(Object.assign({}, p3, { holes: holes }), msg.templateRaw); } catch (e) { why = e.message; }
        }
        if (why) notes.push('Bám pha không chừa được lỗ tutorial (' + why + '), đã bỏ trọn bộ.');
        if (!g3w) g3w = genV3(p3, msg.templateRaw);
        gen = { levelJson: g3w.levelJson, seedUsed: g3w.seedUsed, profile: null, report: g3w.report };
    } else {
        var p1 = nItems ? Object.assign({}, msg.paramsV1, { ids: nItems }) : msg.paramsV1;
        // Đo trên 3000 lượt: useVisibility không tạo khác biệt (92,7% khi tắt
        // so với 93,1% khi bật — trong sai số), vì visibilityProfile trả về tỉ lệ
        // thời gian chứ không giữ pha, nên với băng chuyền ngang mọi shelf cùng
        // một giá trị và vòng sort suy biến thành random. Mặc định tắt cho nhẹ.
        var p1Gen = {
            shelves: p1.shelves, layers: p1.layers, ids: p1.ids, copies: p1.copies, aab: p1.aab,
            boxSizes: p1.boxSizes,
            seed: job.seed,
            allowImbalance: p1.allowImbalance || job.gen === 'spread' || job.gen === 'vis',
            useVisibility: p1.useVisibility || job.gen === 'vis',
            geometryRaw: msg.templateRaw,
            lanePalettes: p1.lanePalettes || null,
            paletteAxis: p1.paletteAxis || 'h',
        };
        // Lỗ dùng khi bộ sinh chia được số món cho số ô còn lại (vd 135 − 1 = 134 với box 2); không được
        // (vd 324 − 2 với box 3, hoặc box 2+3 mà món tăng theo bước 3) thì sinh kín, ô tắt được bỏ trọn bộ sau.
        var g1 = null;
        if (holes.length) {
            try { g1 = genV1(Object.assign({ holes: holes }, p1Gen)); } catch (e1) {
                notes.push('Rải theo dải hàng không chừa được lỗ tutorial (' + e1.message.replace(/[.\s]+$/, '') + '), đã bỏ trọn bộ.');
            }
        }
        if (!g1) g1 = genV1(p1Gen);
        var levelJson1 = applyBoardToTemplate(msg.templateRaw, g1.board, p1.ids, p1.layers, p1.boxSizes);
        gen = { levelJson: levelJson1, seedUsed: g1.seedUsed, profile: g1.profile, report: null };
    }
    if (counts) {
        var poolSize = msg.idPool.max - msg.idPool.min + 1;
        if (nItems > poolSize) {
            mapLevelIds(gen.levelJson, pickPoolIdsReuse(gen.levelJson, msg.idPool, idRng));
            notes.push(nItems + ' item trên kho ' + poolSize + ' id (id ' + msg.idPool.min + '–' + msg.idPool.max + '): dùng lại id ở lớp khác.');
        } else {
            mapLevelIds(gen.levelJson, pickPoolIds(msg.idPool, nItems, idRng));
        }
        if (nItems <= poolSize && (counts.length > 1 || nItems < poolSize)) notes.push(nItems + ' item (bốc từ kho id ' + msg.idPool.min + '–' + msg.idPool.max + ')');
    } else {
        shiftLevelIds(gen.levelJson, msg.idBase);
    }
    gen.levelJson.maxBoxes = msg.levelMaxBoxes;
    if (msg.warmupBoxes) gen.levelJson.warmupBoxes = msg.warmupBoxes;
    gen.notes = notes;
    return gen;
}

/**
 * Bước chỉnh cường độ vắt lớp sau một vòng: chỉ cửa sổ 'wave'. occ = TB windowOcc của hai kiểu chơi;
 * dưới band thì +0.15, vượt band (hoặc kịch bản WIN mà có lượt thua) thì -0.15. Kẹp [0, 1], làm tròn 2 số lẻ.
 */
function nextIntensities(plan, intensities, fitPatient, fitGreedy, expect) {
    var fits = [fitPatient, fitGreedy];
    var losing = expect === 'WIN' && fits.some(function (f) { return f.loseRate > 0; });
    // CAREFUL: Cẩn thận thua quá ngưỡng thì ưu tiên làm mọi sóng nhẹ đi, trước cả việc sóng chưa đủ cao.
    if (expect === 'CAREFUL' && !fitPatient.criteria.filter(function (c) { return c.key === 'outcome'; })[0].pass) {
        return plan.windows.map(function (w, wi) {
            var x = intensities[wi];
            return w.kind === 'wave' ? Math.round(Math.max(0, x - 0.15) * 100) / 100 : x;
        });
    }
    // MIXED: tỉ lệ thắng ngoài khoảng thì chỉnh mọi sóng cùng chiều — thắng nhiều thì sóng mạnh hơn, thua nhiều thì nhẹ đi.
    var range = expect === 'MIXED' ? fitPatient.criteria.filter(function (c) { return c.key === 'outcome'; })[0].threshold : null;
    var avgWin = range ? avgOf(fits.map(function (f) { return f.winRate; })) : 0;
    if (range && (avgWin > range[1] || avgWin < range[0])) {
        var step = avgWin > range[1] ? 0.15 : -0.15;
        return plan.windows.map(function (w, wi) {
            var x = intensities[wi];
            return w.kind === 'wave' ? Math.round(Math.min(1, Math.max(0, x + step)) * 100) / 100 : x;
        });
    }
    return plan.windows.map(function (w, wi) {
        var x = intensities[wi];
        if (w.kind !== 'wave') return x;
        var vals = [];
        fits.forEach(function (f) { if (typeof f.windowOcc[wi] === 'number') vals.push(f.windowOcc[wi]); });
        if (!vals.length) return x;
        var occ = avgOf(vals);
        if (occ < w.band[0]) x += 0.15;
        else if (occ > w.band[1] || losing) x -= 0.15;
        return Math.round(Math.min(1, Math.max(0, x)) * 100) / 100;
    });
}

/**
 * Vòng dò board nhắm một kịch bản (worker 'target'): mỗi vòng sinh msg.boards board v3, nắn theo pha, chạy
 * msg.seeds × {patient, greedy}, chấm, rồi chỉnh cường độ vắt lớp từ board tốt nhất của vòng. Dừng khi đạt cả hai
 * kiểu chơi hoặc hết msg.maxRounds (mặc định 8). Tất định theo msg.baseSeed.
 * msg như 'sweep' (templateRaw, paramsV3, boardOptions, idBase, levelMaxBoxes) cộng scenario { name, raw, expect },
 * seeds, boards, maxRounds, baseSeed, easyBoxes. boardOptions null/undefined = không áp tuỳ chọn board.
 * onProgress({ done, total, label, partial }): partial = best tới lúc đó, chỉ có ở cuối mỗi vòng.
 * Trả { best, history, passed, rounds }.
 */
/**
 * Bước dò riskSlack từng cửa sổ sóng (chỉ kịch bản CAREFUL); slacks khớp chỉ số plan.windows.
 * Cẩn thận thua quá ngưỡng: sóng có lượt Cẩn thận thua trong đó (tới +0,05 sau cửa sổ) nới ít đi 1.
 * Cẩn thận đạt mà thiếu sóng: sóng nào < 80% lượt chạm mức sóng thì nới thêm 1 (tối đa 3).
 * Trả mảng mới; không đổi gì thì trả đúng mảng cũ.
 */
function nextSlack(slacks, fitPatient, expect, plan) {
    if (expect !== 'CAREFUL') return slacks;
    var crit = function (key) { return fitPatient.criteria.filter(function (c) { return c.key === key; })[0]; };
    var next = slacks.slice(), changed = false;
    plan.windows.forEach(function (w, wi) {
        if (w.kind !== 'wave') return;
        if (!crit('outcome').pass) {
            var lost = fitPatient.loseEnds.some(function (e) { return e >= w.from && e < w.to + 0.05; });
            if (lost && next[wi] > 0) { next[wi]--; changed = true; }
        } else if (!crit('waves').pass && fitPatient.windowHit[wi] !== null && fitPatient.windowHit[wi] < 0.8 && next[wi] < 3) {
            next[wi]++; changed = true;
        }
    });
    return changed ? next : slacks;
}

/** Kịch bản kèm riskSlack từng pha theo slacks (chỉ số plan.windows); không nới gì thì trả đúng raw gốc. */
function withRiskSlacks(raw, plan, slacks) {
    if (!slacks.some(function (x) { return x > 0; })) return raw;
    var from = 0;
    var phases = raw.phases.map(function (ph) {
        var mid = (from + ph.until) / 2;
        from = ph.until;
        var wi = plan.windows.findIndex(function (w) { return mid >= w.from && mid < w.to; });
        var copy = Object.assign({}, ph);
        if (wi >= 0 && slacks[wi] > 0) copy.riskSlack = slacks[wi]; else delete copy.riskSlack;
        return copy;
    });
    return Object.assign({}, raw, { phases: phases });
}

function runTargetSearch(msg, onProgress) {
    var plan = scenarioPhasePlan(msg.scenario.raw);
    var expect = msg.scenario.expect;
    var maxRounds = msg.maxRounds || 8;
    var perBoard = msg.seeds.length * 2;
    var total = maxRounds * msg.boards * perBoard;
    var tut = msg.boardOptions && msg.boardOptions.tutorial;
    var protect = tut ? [0, 1, 2].map(function (s) { return { cell: tut.cell, depth: 0, slot: s }; }) : [];
    var intensities = initialIntensities(plan);
    var slacks = plan.windows.map(function () { return 0; }); // riskSlack từng cửa sổ đang dò (0 = kịch bản gốc)
    var history = [];
    var best = null;
    var done = 0;

    for (var i = 0; i < maxRounds; i++) {
        var bestOfRound = null;
        var raw = withRiskSlacks(msg.scenario.raw, plan, slacks);
        for (var k = 0; k < msg.boards; k++) {
            var seed = msg.baseSeed + i * msg.boards + k;
            var gen = generateSweepBoard(msg, { gen: msg.gen || 'v3', seed: seed });
            var shaped = shapeBoardForPhases(gen.levelJson, plan, intensities, seed, protect);
            var levelJson = shaped.levelJson;
            if (msg.boardOptions) {
                var applied = applyBoardOptions(levelJson, msg.boardOptions, gen.seedUsed);
                if (applied.error) throw new Error('Board seed ' + seed + ': ' + applied.error);
                levelJson = applied.levelJson;
            }
            var level = levelFromJson(levelJson);
            level.tutorialBoxes = tutorialBoxesOf(levelJson);
            var fitness = {}, chart = {};
            ['patient', 'greedy'].forEach(function (mode) {
                var results = msg.seeds.map(function (s) {
                    return runScenario(level, raw, s, { patient: mode === 'patient', easyBoxes: msg.easyBoxes });
                });
                fitness[mode] = scenarioFitness(results, raw, expect, mode);
                chart[mode] = fineSeriesOf(results);
                chart[mode].loseRuns = [];
                results.forEach(function (r, ri) {
                    if (r.outcome === 'LOSE') chart[mode].loseRuns.push({ seed: msg.seeds[ri], endProgress: r.endProgress });
                });
            });
            done += perBoard;
            var cand = {
                levelJson: levelJson, boardSeed: seed, round: i, intensities: intensities.slice(), scenarioRaw: raw, riskSlacks: slacks.slice(),
                report: shaped.report, fitness: fitness, chart: chart,
                notes: gen.notes.concat(applied ? applied.notes : []),
            };
            if (!bestOfRound || compareTargetBoards(cand, bestOfRound) < 0) bestOfRound = cand;
            if (!best || compareTargetBoards(cand, best) < 0) best = cand;
            if (onProgress) onProgress({ done: done, total: total, label: 'Vòng ' + (i + 1) + '/' + maxRounds + ' · board ' + (k + 1) + '/' + msg.boards });
        }
        history.push({
            round: i, intensities: intensities.slice(), riskSlacks: slacks.slice(),
            bestOfRound: { boardSeed: bestOfRound.boardSeed, patientPass: bestOfRound.fitness.patient.pass, greedyPass: bestOfRound.fitness.greedy.pass },
        });
        if (onProgress) onProgress({ done: done, total: total, label: 'Xong vòng ' + (i + 1) + '/' + maxRounds, partial: best });
        if (best.fitness.patient.pass && best.fitness.greedy.pass) break;
        var next = nextSlack(slacks, bestOfRound.fitness.patient, expect, plan);
        // Thiếu sóng: nới và vùi sâu hơn cùng vòng. Vừa giảm nới vì Cẩn thận thua thì giữ cường độ một vòng.
        var eased = next !== slacks && next.some(function (x, wi) { return x < slacks[wi]; });
        if (!eased) intensities = nextIntensities(plan, intensities, bestOfRound.fitness.patient, bestOfRound.fitness.greedy, expect);
        slacks = next;
    }
    return { best: best, history: history, passed: best.fitness.patient.pass && best.fitness.greedy.pass, rounds: history.length };
}

// ═══════════════════════════ Worker mode ═══════════════════════════

var IS_WORKER = typeof importScripts === 'function' && typeof document === 'undefined';

if (IS_WORKER) {
    self.onmessage = function (e) {
        var msg = e.data;
        try {
            Registry.clearAllOverrides();
            setViewport(msg.viewport);
            setTotalSlots(msg.totalSlots);
            setShelfSpeed(msg.shelfSpeed, msg.maxSpeedMultiplier);
            if (msg.overrides) {
                Object.keys(msg.overrides).forEach(function (name) {
                    Registry.setOverride(name, msg.overrides[name].code, msg.overrides[name].fileName, msg.overrides[name].loadedAt);
                });
            }
            if (msg.task === 'battery') {
                var level = levelFromJson(msg.levelRaw);
                level.tutorialBoxes = resolveTutorialBoxes(msg.levelRaw, msg.tutorial, msg.tutorialId || 0).boxes;
                var battery = runBattery(level, msg.scenarios, msg.options, function (done, total, label) {
                    self.postMessage({ type: 'progress', done: done, total: total, label: label });
                });
                self.postMessage({ type: 'result', payload: { battery: battery, analyze: analyzeLevel(msg.levelRaw) } });
            }
            else if (msg.task === 'sweep') {
                // msg.jobs: [{ gen: 'v3'|'spread', seed }] — chế độ So sánh gửi job của
                // cả 2 cách, tất cả chấm chung một bảng xếp hạng.
                // 'vis'/'v1' là tên cũ, vẫn nhận để không phá payload đã lưu.
                var jobs = msg.jobs;
                var boards = [];
                var per = msg.scenarios.length * msg.options.modes.length * (1 + msg.options.seeds.length);
                var total = jobs.length * per;
                jobs.forEach(function (job, bi) {
                    var gen = generateSweepBoard(msg, job);
                    var applied = applyBoardOptions(gen.levelJson, msg.boardOptions, gen.seedUsed);
                    if (applied.error) throw new Error('Board seed ' + job.seed + ': ' + applied.error);
                    if (gen.report && applied.levelJson !== gen.levelJson) gen.report.beforeBoardOptions = true;
                    gen.levelJson = applied.levelJson;
                    var levelData = levelFromJson(gen.levelJson);
                    levelData.tutorialBoxes = tutorialBoxesOf(gen.levelJson);
                    var battery = runBattery(levelData, msg.scenarios, msg.options, function (done, tot, label) {
                        self.postMessage({ type: 'progress', done: bi * per + done, total: total, label: job.gen + ' · seed ' + job.seed + ' · ' + label });
                    });
                    boards.push({
                        generator: job.gen,
                        boardSeed: job.seed,
                        seedUsed: gen.seedUsed,
                        levelJson: gen.levelJson,
                        analyze: analyzeLevel(gen.levelJson),
                        profile: gen.profile,
                        report: gen.report,
                        battery: battery,
                        boardOptions: { tutorialId: applied.tutorialId, achieved: applied.achieved, notes: gen.notes.concat(applied.notes) },
                    });
                });
                boards.sort(rankCompare);
                self.postMessage({ type: 'result', payload: { boards: boards } });
            }
            else if (msg.task === 'target') {
                var found = runTargetSearch(msg, function (p) {
                    self.postMessage({ type: 'progress', done: p.done, total: p.total, label: p.label, partial: p.partial });
                });
                self.postMessage({ type: 'result', payload: found });
            }
        } catch (err) {
            self.postMessage({ type: 'error', message: (err && err.message) || String(err) });
        }
    };
}

// ═══════════════════════════ Exports ═══════════════════════════

global.LevelTool = {
    SNAPSHOT: SNAPSHOT,
    Registry: Registry,
    FIXED_SEEDS: FIXED_SEEDS,
    levelFromJson: levelFromJson,
    analyzeLevel: analyzeLevel,
    runScenario: runScenario,
    fineBucketOf: fineBucketOf,
    fineSeriesOf: fineSeriesOf,
    scenarioPhasePlan: scenarioPhasePlan,
    initialIntensities: initialIntensities,
    shapeBoardForPhases: shapeBoardForPhases,
    scenarioFitness: scenarioFitness,
    compareTargetBoards: compareTargetBoards,
    diagnoseTarget: diagnoseTarget,
    runBattery: runBattery,
    scoreBattery: scoreBattery,
    rankCompare: rankCompare,
    computeVerdicts: computeVerdicts,
    formatScenarioReport: formatScenarioReport,
    genV1: genV1,
    genV3: genV3,
    applyBoardToTemplate: applyBoardToTemplate,
    buildCustomFrame: buildCustomFrame,
    shiftLevelIds: shiftLevelIds,
    mapLevelIds: mapLevelIds,
    pickPoolIds: pickPoolIds,
    setViewport: setViewport,
    getViewport: getViewport,
    setTotalSlots: setTotalSlots,
    setShelfSpeed: setShelfSpeed,
    setCarefulWaitDig: setCarefulWaitDig,
    scenarioWinRate: scenarioWinRate,
    scenarioCarefulWin: scenarioCarefulWin,
    scenarioFromCurve: scenarioFromCurve,
    nextSlack: nextSlack,
    withRiskSlacks: withRiskSlacks,
    planWaveHits: planWaveHits,
    viewportFromCounts: viewportFromCounts,
    measureViewport: measureViewport,
    v3Feasibility: v3Feasibility,
    v3SharedLaneRange: v3SharedLaneRange,
    v3LaneCheck: v3LaneCheck,
    v3BoxFitReason: v3BoxFitReason,
    v3BlockPlan: v3BlockPlan,
    v3Geometry: v3Geometry,
    v3LayerBoxSizes: v3LayerBoxSizes,
    v3HolesFit: v3HolesFit,
    levelBoxSizes: levelBoxSizes,
    parseTutorialSpec: parseTutorialSpec,
    resolveTutorialBoxes: resolveTutorialBoxes,
    gameShelfOrder: gameShelfOrder,
    slotKey: slotKey,
    levelTutorialSpec: levelTutorialSpec,
    formatTutorialSpec: formatTutorialSpec,
    tutorialBoxesOf: tutorialBoxesOf,
    tutorialProtectedKeys: tutorialProtectedKeys,
    validateBoard: validateBoard,
    simulationRecord: simulationRecord,
    setEmpty: setEmpty,
    swapSlots: swapSlots,
    setItemId: setItemId,
    applyTutorial: applyTutorial,
    tutorialHoles: tutorialHoles,
    v1CopiesFit: v1CopiesFit,
    applyEmptyPercent: applyEmptyPercent,
    applyBoardOptions: applyBoardOptions,
    suggestOpeningBoxes: suggestOpeningBoxes,
    generateSweepBoard: generateSweepBoard,
    nextIntensities: nextIntensities,
    pickPoolIdsReuse: pickPoolIdsReuse,
    runTargetSearch: runTargetSearch,
    framePreview: framePreview,
    smokeTest: smokeTest,
};

})(typeof self !== 'undefined' ? self : globalThis);
