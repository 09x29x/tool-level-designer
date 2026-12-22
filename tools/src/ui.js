/* UI của Level Designer — chạy trên main thread, giao việc nặng cho Web Worker. */
(function () {
'use strict';

var T = window.LevelTool;
var MODULE_NAMES = ['CostRiskEvaluator', 'ScenarioSteering', 'ScenarioTypes', 'SeededRandom'];
var LS_OVERRIDES = 'ldtool.overrides.v1';
var LS_SCENARIOS = 'ldtool.scenarios.v1';
var LS_FRAMES = 'ldtool.frames.v1';
var LS_PICKED = 'ldtool.picked-frame.v1';
// Đo 2026-11-02 (khung 6x6, box 3, 9 kịch bản × 30 seed): Bám pha 4–5 lớp vẫn giữ kịch bản thắng,
// Rải theo dải hàng hỏng từ 4 lớp (giữ trần 3). Từ 6 lớp chưa đo.
var V3_MAX_LAYERS = 8;       // Bám pha chặn trên mức này
var V3_MEASURED_LAYERS = 6;  // đã đo director tới mức này; cao hơn chỉ cảnh báo

/** Cảnh báo khi vượt số lớp đã đo; '' nếu không vượt. */
function layersNote(n) {
    return n > V3_MEASURED_LAYERS
        ? n + ' lớp: chưa đo director với quá ' + V3_MEASURED_LAYERS + ' lớp, và chưa xem game hiển thị chồng lớp cao như vậy — chạy Kiểm tra level và thử trong editor trước khi chốt.'
        : '';
}

// ═════════════════ State ═════════════════

var presetScenarios = JSON.parse(document.getElementById('data-scenarios').textContent);
var templates = JSON.parse(document.getElementById('data-templates').textContent);
/** Tên hai khung nhúng sẵn — không lưu lại và không cho xoá. */
var BUILTIN_FRAMES = Object.keys(templates);

/** scenarios: [{ fileName, text, enabled, expect, custom }] */
var scenarios = [];
var testLevel = null;      // { name, json }
var lastTestSim = null;    // { run, tutorial } của lần chạy thử gần nhất ở thẻ Kiểm tra level
var testEditor = null;     // trình sửa của thẻ Kiểm tra level
var testHadTutorial = false; // level đang kiểm tra có trường tutorial (để xoá ô Box tutorial khi bỏ tutorial)
var lastSweep = null;      // { boards, scenarioPayload, modes }
var lastBattery = null;
var activeWorker = null;
var engineText = document.getElementById('engine-js').textContent;

function parseCfg(rawObj) {
    try {
        return T.Registry.require('ScenarioTypes').parseScenarioConfig(rawObj);
    } catch (e) {
        return null;
    }
}

function defaultExpect(name) {
    return name.indexOf('_lose') >= 0 ? 'LOSE' : 'WIN';
}

/**
 * Kết cục cần đạt khi chấm: kịch bản có winRate (thắng thua ngẫu nhiên) là 'MIXED', có carefulWin (người chơi cẩn thận
 * thắng, hấp tấp được thua) là 'CAREFUL', còn lại theo ô WIN/LOSE.
 */
function effectiveExpect(sc) {
    var raw = null;
    try { raw = JSON.parse(sc.text); } catch (e) { /* JSON hỏng: theo ô WIN/LOSE */ }
    if (raw && T.scenarioWinRate(raw)) return 'MIXED';
    return raw && T.scenarioCarefulWin(raw) ? 'CAREFUL' : sc.expect;
}

/** Nhãn kết cục cho người đọc: "thắng", "thua", "thắng 40–60%". */
function expectLabel(sc) {
    if (effectiveExpect(sc) === 'MIXED') {
        var w = T.scenarioWinRate(JSON.parse(sc.text));
        return 'thắng ' + Math.round(w[0] * 100) + '–' + Math.round(w[1] * 100) + '%';
    }
    if (effectiveExpect(sc) === 'CAREFUL') {
        return 'cẩn thận thắng ≥ ' + Math.round(T.scenarioCarefulWin(JSON.parse(sc.text)) * 100) + '%';
    }
    return sc.expect === 'WIN' ? 'thắng' : 'thua';
}

function scenarioMeta(sc) {
    var raw = null;
    try { raw = JSON.parse(sc.text); } catch (e) { /* handled ở validate */ }
    var cfg = raw ? parseCfg(raw) : null;
    var calm = false, tension = false;
    if (cfg && sc.expect === 'WIN') {
        calm = cfg.phases.every(function (p) { return p.slotBand[1] <= 1; });
        tension = cfg.phases.some(function (p) { return p.slotBand[1] >= 3; });
    }
    return { raw: raw, cfg: cfg, calm: calm, tension: tension };
}

function initScenarios() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(LS_SCENARIOS) || 'null'); } catch (e) { saved = null; }
    if (saved && Array.isArray(saved) && saved.length) {
        scenarios = saved;
        // bản mẫu lưu từ trước khi có loseAt / pushTarget / steerLoseAt / winRate: bù key còn thiếu từ bản mẫu,
        // để tool chạy giống file kịch bản trong game (key đã có thì giữ, coi như người dùng đã chỉnh)
        scenarios.forEach(function (s) {
            var preset = presetScenarios[s.fileName];
            if (s.custom || !preset) return;
            try {
                var raw = JSON.parse(s.text);
                var changed = false;
                ['loseAt', 'pushTarget', 'steerLoseAt', 'winRate'].forEach(function (k) {
                    if (preset[k] !== undefined && raw[k] === undefined) { raw[k] = preset[k]; changed = true; }
                });
                if (changed) s.text = JSON.stringify(raw, null, 2);
            } catch (e) { /* JSON hỏng: để nguyên, validate báo */ }
        });
        // kịch bản mẫu mới thêm vào codebase mà bản lưu chưa có
        Object.keys(presetScenarios).forEach(function (name) {
            if (!scenarios.some(function (s) { return s.fileName === name; })) {
                scenarios.push({ fileName: name, text: JSON.stringify(presetScenarios[name], null, 2), enabled: true, expect: defaultExpect(name), custom: false });
            }
        });
    } else {
        scenarios = Object.keys(presetScenarios).map(function (name) {
            return { fileName: name, text: JSON.stringify(presetScenarios[name], null, 2), enabled: true, expect: defaultExpect(name), custom: false };
        });
    }
}

/**
 * Khung tự tạo và khung thả vào trước đây mất sạch khi tải lại trang (chỉ kịch bản và
 * code override được lưu). Nay lưu vào localStorage; hai khung nhúng sẵn thì không lưu
 * vì chúng đã đi kèm file build và phải luôn theo bản mới nhất trong repo.
 */
function initFrames() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(LS_FRAMES) || 'null'); } catch (e) { saved = null; }
    if (saved && typeof saved === 'object') {
        Object.keys(saved).forEach(function (name) {
            if (BUILTIN_FRAMES.indexOf(name) >= 0) return;          // bản trong repo luôn thắng
            if (saved[name] && Array.isArray(saved[name].cells)) templates[name] = saved[name];
        });
    }
}

function saveFrames() {
    var mine = {};
    Object.keys(templates).forEach(function (name) {
        if (BUILTIN_FRAMES.indexOf(name) < 0) mine[name] = templates[name];
    });
    try { localStorage.setItem(LS_FRAMES, JSON.stringify(mine)); } catch (e) { /* đầy quota thì thôi */ }
}

function savePickedFrame() {
    try { localStorage.setItem(LS_PICKED, $('gen-template').value || ''); } catch (e) { /* ignore */ }
}

function saveScenarios() {
    try { localStorage.setItem(LS_SCENARIOS, JSON.stringify(scenarios)); } catch (e) { /* đầy quota thì thôi */ }
}

/** Tải một chuỗi xuống thành file. Dùng chung cho nút tải level và xuất kịch bản. */
function downloadBlob(fileName, text, mime) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime || 'application/json' }));
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(a.href);
}

function initOverrides() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(LS_OVERRIDES) || 'null'); } catch (e) { saved = null; }
    if (saved) {
        Object.keys(saved).forEach(function (name) {
            if (MODULE_NAMES.indexOf(name) >= 0) {
                T.Registry.setOverride(name, saved[name].code, saved[name].fileName, saved[name].loadedAt);
            }
        });
    }
}

function saveOverrides() {
    try { localStorage.setItem(LS_OVERRIDES, JSON.stringify(T.Registry.overrides)); } catch (e) { /* ignore */ }
}

// ═════════════════ Tiện ích DOM ═════════════════

function $(id) { return document.getElementById(id); }
function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function el(html) {
    var div = document.createElement('div');
    div.innerHTML = html.trim();
    return div.firstChild;
}
function setStatus(id, text, cls) {
    var node = $(id);
    node.textContent = text || '';
    node.className = 'statusline' + (cls ? ' ' + cls : '');
}

/** Bật/tắt trạng thái "đang chạy" cho một cụm nút chạy/dừng/tiến độ. */
function setRunning(prefix, running) {
    $(prefix + '-run').disabled = running;
    $(prefix + '-run').classList.toggle('loading', running);
    $(prefix + '-cancel').disabled = !running;
    $(prefix + '-progress-wrap').classList.toggle('on', running);
}

// ═════════════════ Tooltip ═════════════════
// Mọi phần tử có [data-tip] (kể cả phần tử sinh sau) đều hiện chú giải khi rê chuột.

var tipEl = $('tooltip');
var tipTarget = null;
var tipTimer = null;

function showTip(target) {
    tipEl.textContent = target.getAttribute('data-tip');
    tipEl.classList.add('show');
    var r = target.getBoundingClientRect();
    var tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
    var left = Math.min(Math.max(8, r.left), window.innerWidth - tw - 8);
    var top = r.bottom + 9;
    if (top + th > window.innerHeight - 8) top = r.top - th - 9;
    tipEl.style.left = left + 'px';
    tipEl.style.top = top + 'px';
}

function hideTip() {
    tipEl.classList.remove('show');
    tipTarget = null;
    clearTimeout(tipTimer);
}

document.addEventListener('mouseover', function (e) {
    var t = e.target.closest ? e.target.closest('[data-tip]') : null;
    if (t === tipTarget) return;
    clearTimeout(tipTimer);
    if (!t) { hideTip(); return; }
    tipTarget = t;
    tipTimer = setTimeout(function () { if (tipTarget === t) showTip(t); }, 170);
});
window.addEventListener('scroll', hideTip, true);
document.addEventListener('click', hideTip);

// ═════════════════ Thẻ (tab) ═════════════════

document.querySelectorAll('nav.tabs button').forEach(function (btn) {
    btn.addEventListener('click', function () {
        document.querySelectorAll('nav.tabs button').forEach(function (b) { b.classList.remove('active'); });
        document.querySelectorAll('section.tab').forEach(function (s) { s.classList.remove('active'); });
        btn.classList.add('active');
        $('tab-' + btn.dataset.tab).classList.add('active');
    });
});

// ═════════════════ Thanh trạng thái đầu trang ═════════════════

function renderStamp() {
    $('stamp-date').textContent = T.SNAPSHOT.date;
    var n = Object.keys(T.Registry.overrides).length;
    var chip = $('stamp-override');
    chip.textContent = n > 0 ? ('Đã thay ' + n + ' module') : 'Dùng nguyên bản code nhúng';
    chip.classList.toggle('warned', n > 0);
    chip.setAttribute('data-tip', n > 0
        ? 'Một phần code mô phỏng đã được thay bằng file thả vào ở thẻ Code game — tool đang chạy code mới, không phải bản nhúng gốc.'
        : 'Tool đang chạy đúng bản code nhúng sẵn. Khi code game thay đổi, thả file .ts mới vào thẻ Code game.');
}

// ═════════════════ Khung level ═════════════════

function describeTemplate(raw) {
    var cells = raw.cells || [];
    var xs = new Set(), ys = new Set(), layerCounts = new Set(), moveTypes = new Set();
    cells.forEach(function (c) { xs.add(c.posX); ys.add(c.posY); layerCounts.add((c.itemsLayer || []).length); moveTypes.add(c.moveType); });
    var layers = Array.from(layerCounts);
    var mtNames = { 0: 'đứng yên', 1: 'rơi', 2: 'sang phải', 3: 'sang trái', 4: 'đi lên', 5: 'đi xuống' };
    var mtList = Array.from(moveTypes).sort();
    var moveText = mtList.map(function (mt) { return mtNames[mt] || ('moveType ' + mt); }).join(' + ');
    // v3 cần mọi shelf trôi cùng một trục: ngang (2/3) hoặc dọc (4/5); shelf đứng yên (0/1) đi kèm trục đó,
    // khung toàn shelf đứng yên coi là ngang. Băng chuyền được dài khác nhau.
    var anyH = mtList.some(function (mt) { return mt === 2 || mt === 3; });
    var anyV = mtList.some(function (mt) { return mt === 4 || mt === 5; });
    var v3Axis = anyH && anyV ? null : anyV ? 'v' : 'h';
    return {
        shelves: cells.length,
        cols: xs.size,
        rows: ys.size,
        fullGrid: cells.length === xs.size * ys.size,
        layers: layers.length === 1 ? layers[0] : null,
        layersText: layers.join('/'),
        moveText: moveText,
        v3Axis: v3Axis,
    };
}

function renderTemplateSelect() {
    var sel = $('gen-template');
    var current = sel.value;
    sel.innerHTML = '';
    Object.keys(templates).forEach(function (name) {
        var opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        sel.appendChild(opt);
    });
    if (current && templates[current]) sel.value = current;
    updateTemplateInfo();

    var sel2 = $('test-embedded');
    sel2.innerHTML = '';
    // Khung tự tạo chưa có món (toàn ô 0) — chơi thử nó không có nghĩa gì.
    Object.keys(templates).filter(function (name) {
        return (templates[name].cells || []).some(function (c) {
            return (c.itemsLayer || []).some(function (l) { return (l.items || []).some(function (id) { return id; }); });
        });
    }).forEach(function (name) {
        var opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        sel2.appendChild(opt);
    });
}

// ═════════════════ Tầm nhìn (bước 3) ═════════════════
// Khai theo SỐ CELL nhìn thấy, không theo pixel canvas: mỗi level một số hàng/cột/shelf
// khác nhau nên pixel không nói lên điều gì cho người thiết kế level.
// Engine vẫn chạy trên nửa tầm nhìn (halfX/halfY); viewportFromCounts lo phần quy đổi,
// và nó đọc VỊ TRÍ THẬT của khung vì trục đứng yên chỉ nhảy theo bậc.

/** Scale node Level trong GamePortrait.scene — chỉ dùng để quy đổi ngược ra px cho dễ đối chiếu. */
var LEVEL_NODE_SCALE = 0.7;

function currentFrameRaw() {
    var name = $('gen-template').value;
    return (name && templates[name]) ? templates[name] : null;
}

function readViewportCounts() {
    var cols = Math.max(1, Math.round(Number($('vp-cols').value) || 1));
    var rows = Math.max(1, Math.round(Number($('vp-rows').value) || 1));
    var cells = Math.max(1, Math.round(Number($('vp-cells').value) || 1));
    return { cols: cols, rows: rows, cells: cells };
}

/** Nửa tầm nhìn gửi cho engine/worker. cols/rows là số đạt được, chỉ để hiển thị. */
function readViewport() {
    var c = readViewportCounts();
    var vp = T.viewportFromCounts({
        cols: c.cols, rows: c.rows,
        spacingX: Number($('tpl-spacing-x').value) || 6,
        spacingY: Number($('tpl-spacing-y').value) || 4,
        scale: LEVEL_NODE_SCALE,
    }, currentFrameRaw());
    return { halfX: vp.halfX, halfY: vp.halfY, scale: LEVEL_NODE_SCALE, cols: vp.achievedCols, rows: vp.achievedRows };
}

function syncViewport() {
    var c = readViewportCounts();
    var frameRaw = currentFrameRaw();
    var vp = T.viewportFromCounts({
        cols: c.cols, rows: c.rows,
        spacingX: Number($('tpl-spacing-x').value) || 6,
        spacingY: Number($('tpl-spacing-y').value) || 4,
        scale: LEVEL_NODE_SCALE,
    }, frameRaw);
    T.setViewport({ halfX: vp.halfX, halfY: vp.halfY, scale: LEVEL_NODE_SCALE });

    var v = T.getViewport();
    $('vp-info').innerHTML = 'Nửa tầm nhìn <b>±' + v.halfX.toFixed(0) + 'px</b> ngang · <b>±'
        + v.halfY.toFixed(0) + 'px</b> dọc — tương đương canvas <b>'
        + Math.round(v.canvasW) + ' × ' + Math.round(v.canvasH) + 'px</b> ở scale '
        + LEVEL_NODE_SCALE + ' (GamePortrait.scene đang là 1080 × 1920).';

    var msgs = [];
    // "2, 4 hoặc 6" chứ không "2 / 4 / 6" — dấu gạch chéo đọc thành "2 trên 4".
    var orList = function (arr) {
        return arr.length > 1 ? arr.slice(0, -1).join(', ') + ' hoặc ' + arr[arr.length - 1] : arr.join('');
    };
    if (vp.achievedRows !== c.rows) {
        msgs.push('Hàng: khung này chỉ đạt được ' + orList(vp.rowChoices || [])
            + ' hàng (hàng đứng yên nên số hàng nhảy theo bậc) — đã hạ ' + c.rows
            + ' xuống ' + vp.achievedRows + '.');
    }
    if (vp.achievedCols !== c.cols) {
        msgs.push('Cột: khung này chỉ đạt được ' + orList(vp.colChoices || [])
            + ' cột (cột đứng yên nên số cột nhảy theo bậc) — đã hạ ' + c.cols + ' xuống ' + vp.achievedCols + '.');
    }

    if (frameRaw) {
        var m = T.measureViewport(frameRaw);
        var cellTxt = m.cellsMin === m.cellsMax ? String(m.cellsMax) : (m.cellsMin + '–' + m.cellsMax);
        var khuat = m.totalCells ? (1 - m.cellsAvg / m.totalCells) : 0;
        $('vp-info').innerHTML += '<br>Đo trên khung đang chọn: thấy <b>' + m.colsMax + ' cột</b> × <b>'
            + m.rowsMax + ' hàng</b>, <b>' + cellTxt + ' shelf</b> cùng lúc'
            + ' — khuất trung bình <b>' + (khuat * 100).toFixed(0) + '%</b> bàn'
            + ' (tổng ' + m.totalCells + ' shelf'
            + (m.deadCells ? ', <span style="color:var(--bad)">' + m.deadCells + ' shelf không bao giờ hiện</span>' : '')
            + ').';
        if (c.cells < m.cellsMin || c.cells > m.cellsMax) {
            msgs.push('Số shelf khai (' + c.cells + ') không khớp số đo được (' + cellTxt
                + '). Sửa lại ô "Số shelf nhìn thấy", hoặc chỉnh số hàng/cột cho khớp.');
        }
        if (m.deadCells > 0) {
            msgs.push(m.deadCells + '/' + m.totalCells + ' shelf nằm ngoài tầm nhìn vĩnh viễn —'
                + ' món trong đó không bao giờ bấm được, board sẽ kẹt. Hãy tăng số hàng/cột nhìn thấy'
                + ' hoặc giảm độ giãn ở bước 1.');
        }
    }
    setStatus('vp-status', msgs.join(' '), msgs.length ? 'warn' : '');
    renderFramePreview();
    renderLaneTable();
}

/** Điền ba ô theo hiện trạng khung — bắt đầu từ khung thay vì tự gõ mò. */
function measureIntoViewport() {
    var frameRaw = currentFrameRaw();
    if (!frameRaw) { setStatus('vp-status', 'Chưa chọn khung.', 'err'); return; }
    // Đo ở tầm nhìn rộng vô hạn trước để biết khung có bao nhiêu hàng/cột, rồi mới
    // đo lại ở tầm nhìn mặc định của scene để lấy con số thực tế người chơi thấy.
    T.setViewport({ canvasW: 1080, canvasH: 1920, scale: LEVEL_NODE_SCALE });
    var m = T.measureViewport(frameRaw);
    $('vp-cols').value = Math.max(1, m.colsMax);
    $('vp-rows').value = Math.max(1, m.rowsMax);
    $('vp-cells').value = Math.max(1, m.cellsMax);
    syncViewport();
}

$('vp-measure').addEventListener('click', measureIntoViewport);
['vp-cols', 'vp-rows', 'vp-cells'].forEach(function (id) {
    $(id).addEventListener('input', syncViewport);
});


// ═════════════════ Xem trước khung + tầm nhìn ═════════════════
// Toạ độ, wrap và "có thấy không" đều hỏi engine (framePreview) chứ không tự tính lại —
// tự tính thì bản vẽ sẽ trôi khỏi thứ mô phỏng thật sự chạy.

var PV = {
    W: 660, HMAX: 360,
    gutL: 26, gutB: 20,          // chỗ chừa cho mũi tên hướng chạy
    visFill: '#4f46e5', visStroke: '#3f37c9',
    offFill: '#cfd5e0', offStroke: '#b9c1d0',
    deadFill: '#f4b0a8', deadStroke: '#d92d20',
    vpFill: 'rgba(79,70,229,.10)', vpStroke: '#7261f0',
};

/** Khoảng cách nhỏ nhất giữa hai vạch khác nhau — suy từ khung, không từ ô nhập. */
function minGap(values) {
    var u = Array.from(new Set(values.map(function (v) { return Math.round(v * 1000) / 1000; })))
        .sort(function (a, b) { return a - b; });
    var g = Infinity;
    for (var i = 1; i < u.length; i++) g = Math.min(g, u[i] - u[i - 1]);
    return isFinite(g) && g > 0 ? g : 0;
}

/** Tỉ lệ và gốc toạ độ SVG cho một kết quả T.framePreview: { k, cw, ch, H, X, Y }. */
function previewLayout(p) {
    var cells = p.cells;
    var gapX = minGap(cells.map(function (c) { return c.baseX; })) || 450;
    var gapY = minGap(cells.map(function (c) { return c.baseY; })) || 320;
    var cw = gapX * 0.74, ch = gapY * 0.62;

    var maxX = Math.max(p.halfX, Math.max.apply(null, cells.map(function (c) { return Math.abs(c.baseX); })) + cw);
    var maxY = Math.max(p.halfY, Math.max.apply(null, cells.map(function (c) { return Math.abs(c.baseY); })) + ch);
    // Shelf trôi ra tới biên wrap, chừa chỗ để không bị cắt cụt khi kéo pha
    maxX = Math.max(maxX, Math.max.apply(null, cells.map(function (c) { return Math.abs(c.x); })) + cw);
    maxY = Math.max(maxY, Math.max.apply(null, cells.map(function (c) { return Math.abs(c.y); })) + ch);

    var plotW = PV.W - PV.gutL;
    var k = Math.min(plotW / (2 * maxX), (PV.HMAX - PV.gutB) / (2 * maxY));
    var H = Math.min(PV.HMAX, 2 * maxY * k + PV.gutB + 6);
    var cx = PV.gutL + plotW / 2;
    var cy = (H - PV.gutB) / 2 + 3;
    return {
        k: k, cw: cw, ch: ch, H: H,
        X: function (wx) { return cx + wx * k; },
        Y: function (wy) { return cy - wy * k; },   // trục Y của game hướng lên, SVG hướng xuống
    };
}

function renderFramePreview() {
    var host = $('vp-preview');
    var frameRaw = currentFrameRaw();
    if (!frameRaw) { host.innerHTML = '<div class="kv">Chưa chọn khung.</div>'; return; }

    var steps = 72;
    var phaseIdx = Math.max(0, Math.min(steps - 1, Math.round(Number($('vp-phase').value) || 0)));
    var p;
    try {
        p = T.framePreview(frameRaw, phaseIdx / steps);
    } catch (e) {
        host.innerHTML = '<div class="kv" style="color:var(--bad)">Không vẽ được: ' + esc(e.message) + '</div>';
        return;
    }

    var cells = p.cells;
    var L = previewLayout(p);
    var k = L.k, cw = L.cw, ch = L.ch, H = L.H, X = L.X, Y = L.Y;

    var out = [];

    // 1. Khung nhìn
    out.push('<rect x="' + X(-p.halfX).toFixed(1) + '" y="' + Y(p.halfY).toFixed(1)
        + '" width="' + (2 * p.halfX * k).toFixed(1) + '" height="' + (2 * p.halfY * k).toFixed(1)
        + '" fill="' + PV.vpFill + '" stroke="' + PV.vpStroke + '" stroke-width="1.5" stroke-dasharray="6,4" rx="4"/>');

    // 2. Shelf
    var nVis = 0, nDead = 0;
    cells.forEach(function (c) {
        var fill = PV.offFill, stroke = PV.offStroke, op = 0.85;
        if (c.neverVisible) { fill = PV.deadFill; stroke = PV.deadStroke; op = 1; nDead++; }
        else if (c.visible) { fill = PV.visFill; stroke = PV.visStroke; op = 1; nVis++; }
        out.push('<rect x="' + (X(c.x) - cw * k / 2).toFixed(1) + '" y="' + (Y(c.y) - ch * k / 2).toFixed(1)
            + '" width="' + (cw * k).toFixed(1) + '" height="' + (ch * k).toFixed(1)
            + '" rx="2.5" fill="' + fill + '" stroke="' + stroke + '" stroke-width="1" opacity="' + op + '"/>');
    });

    // 3. Mũi tên hướng chạy, một cái cho mỗi băng chuyền
    var axis = cells.length ? cells[0].axis : 'none';
    var glyph = { h1: '\u2192', hm1: '\u2190', v1: '\u2191', vm1: '\u2193', still: '\u00b7' };
    var lanes = new Map();
    cells.forEach(function (c) {
        var key = (c.axis === 'v') ? c.baseX : c.baseY;
        if (!lanes.has(key)) lanes.set(key, c);
    });
    lanes.forEach(function (c, key) {
        var ch2 = c.axis === 'h' ? (c.dir > 0 ? glyph.h1 : glyph.hm1)
            : (c.axis === 'v' ? (c.dir > 0 ? glyph.v1 : glyph.vm1) : glyph.still);
        var tx, ty;
        if (c.axis === 'v') { tx = X(key); ty = H - 5; }
        else { tx = PV.gutL / 2; ty = Y(key) + 4; }
        out.push('<text x="' + tx.toFixed(1) + '" y="' + ty.toFixed(1)
            + '" font-size="13" text-anchor="middle" fill="' + (c.axis === 'none' ? '#98a2b3' : '#5d6a82')
            + '">' + ch2 + '</text>');
    });

    host.innerHTML = '<svg viewBox="0 0 ' + PV.W + ' ' + H.toFixed(0) + '" width="' + PV.W
        + '" height="' + H.toFixed(0) + '">' + out.join('') + '</svg>'
        + '<div class="legend" style="margin-top:6px">'
        + '<span data-tip="Shelf đang nằm trong khung nhìn ở pha này — người chơi bấm được."><span class="k" style="background:' + PV.visFill + '"></span>Đang thấy</span>'
        + '<span data-tip="Shelf đang ở ngoài khung nhìn tại pha này, nhưng sẽ trôi vào."><span class="k" style="background:' + PV.offFill + '"></span>Ngoài màn</span>'
        + '<span data-tip="Shelf không bao giờ lọt vào khung nhìn ở bất kỳ pha nào — món trong đó không bấm được, board sẽ kẹt."><span class="k" style="background:' + PV.deadFill + '"></span>Không bao giờ thấy</span>'
        + '<span data-tip="Vùng người chơi nhìn thấy, suy từ số hàng/cột đã khai ở trên."><span class="k" style="background:' + PV.vpStroke + '"></span>Khung nhìn</span>'
        + '</div>';

    // Lane có chu vi wrap khác nhau -> quay vòng nhanh chậm khác nhau dù cùng tốc độ
    var spans = Array.from(new Set(cells.map(function (c) { return Math.round(c.loopSpan); })))
        .filter(function (v) { return v > 0; }).sort(function (a, b) { return a - b; });
    var spanTxt = spans.length > 1
        ? ' · chu vi wrap lệch nhau giữa các băng chuyền: ' + spans.join(' / ')
        : (spans.length ? ' · chu vi wrap ' + spans[0] : '');
    $('vp-phase-info').textContent = (phaseIdx + 1) + '/' + steps + ' · thấy ' + nVis + '/' + cells.length
        + ' shelf' + (nDead ? ' · chết ' + nDead : '') + spanTxt;
}

$('vp-phase').addEventListener('input', renderFramePreview);

// ═════════════════ Bước 2: tutorial (bảng % ô trống ở bước 4) ═════════════════

/** Shelf tutorial (index cell của khung), mẫu lớp ngoài (bật = item tutorial; đặt sẵn = ô bật vào sẵn box tutorial) và ô tay chỉ. */
var boardOpts = { cell: null, on: [false, true, false], pre: [false, false, false], hand: 1 };

/** Ô bật mà không đặt sẵn: chỗ đặt được tay chỉ. */
function handSlotOk(s) { return boardOpts.on[s] && !boardOpts.pre[s]; }

/** Tutorial ở bước 2: { tutorial: cfg | null } hoặc { error }. */
function readTutorialOptions() {
    if (!$('bo-tut-on').checked) return { tutorial: null };
    if (boardOpts.cell === null) return { error: 'Chưa chọn shelf tutorial: bấm một shelf trên lưới.' };
    if (!boardOpts.on.some(Boolean)) return { error: 'Shelf tutorial cần ít nhất một ô có item tutorial.' };
    if (!handSlotOk(boardOpts.hand)) return { error: 'Shelf tutorial cần một ô "id" (không đặt sẵn) cho tay chỉ.' };
    var idText = $('bo-tut-id').value.trim();
    var id = idText === '' ? null : Number(idText);
    if (id !== null && !(Number.isInteger(id) && id >= 1)) return { error: 'Id tutorial phải là số nguyên ≥ 1, hoặc để trống để tool tự chọn.' };
    var S = readBoxSizes();
    var size = Number($('bo-tut-size').value);
    var maxPre = (size || S[S.length - 1]) - 1;
    var preSlots = boardOpts.pre.filter(Boolean).length;
    var pre = Number($('bo-tut-pre').value);
    if (!(Number.isInteger(pre) && pre >= 0 && preSlots + pre <= maxPre)) {
        return { error: 'Món đặt sẵn (' + preSlots + ' ô đặt sẵn + ' + $('bo-tut-pre').value + ' từ shelf khác) phải từ 0 đến ' + maxPre + ' (nhỏ hơn kích cỡ box tutorial).' };
    }
    return { tutorial: { cell: boardOpts.cell, on: boardOpts.on.slice(), pre: boardOpts.pre.slice(), hand: boardOpts.hand, id: id, boxSize: size, preplaced: pre } };
}

/** % ô trống ở bước 4: { emptyPct: number[] | null } hoặc { error }. */
function readEmptyPct() {
    var pct = [];
    var inputs = $('bo-empty').querySelectorAll('input');
    for (var d = 0; d < inputs.length; d++) {
        var v = Number(inputs[d].value);
        if (!(Number.isInteger(v) && v >= 0 && v <= 60)) return { error: 'Ô trống lớp ' + (d + 1) + ' phải là số nguyên từ 0 đến 60.' };
        pct.push(v);
    }
    return { emptyPct: pct.some(function (x) { return x > 0; }) ? pct : null };
}

/** Cấu hình cho worker: { tutorial, emptyPct } hoặc { error, step } (step = bước chứa lỗi). */
function readBoardOptions() {
    var t = readTutorialOptions();
    if (t.error) return { error: t.error, step: 2 };
    var e = readEmptyPct();
    if (e.error) return { error: e.error, step: 4 };
    return { tutorial: t.tutorial, emptyPct: e.emptyPct, opening: $('ez-opening').checked ? readEasyBoxes() : 0 };
}

/** Số lỗ tutorial (ô tắt của mẫu) khi bật tutorial; sức chứa ở bước 1 trừ số này. */
function tutorialHoleCount() {
    return $('bo-tut-on').checked ? boardOpts.on.filter(function (b) { return !b; }).length : 0;
}

/**
 * Sức chứa sau lỗ tutorial, cùng luật với generateSweepBoard (Rải theo dải hàng): chỉ trừ lỗ khi chia được số món
 * cho số ô còn lại (T.v1CopiesFit). Trả { slots, text }, vd text "135 ô − 1 ô tutorial = 134 món".
 */
function tutorialCapacity(full) {
    var h = tutorialHoleCount();
    if (!h) return { slots: full, text: full + ' ô' };
    var ids = readIdRange().count, copies = Number($('v1-copies').value), S = readBoxSizes();
    if (!isInt(copies, 1) || T.v1CopiesFit(ids, full, copies, S) || !T.v1CopiesFit(ids, full - h, copies, S)) {
        return { slots: full - h, text: full + ' ô − ' + h + ' ô tutorial = ' + (full - h) + ' món' };
    }
    return { slots: full, text: full + ' ô (không trừ ' + h + ' ô tutorial: không chia được số món cho ' + (full - h) + ' ô còn lại, tool sẽ bỏ trọn bộ)' };
}

/** Cập nhật các dòng sức chứa ở bước 1 và 4 khi bật/tắt tutorial hoặc đổi mẫu. */
function syncTutorialCapacity() {
    renderBoxInfo();
    updateV1Derived();
    renderDraftFeedback();
}

function renderBoardOptionsStatus() {
    var t = readTutorialOptions();
    var frame = currentFrameRaw();
    if (t.error) setStatus('bo-status', t.error, 'err');
    else if (t.tutorial && frame && !T.framePreview(frame, 0).cells[t.tutorial.cell].visible) {
        setStatus('bo-status', 'Cảnh báo: người chơi không thấy shelf tutorial lúc bắt đầu (shelf nằm ngoài tầm nhìn ở pha 0).', 'warn');
    } else if (t.tutorial) {
        setStatus('bo-status', 'Tutorial: shelf ' + T.gameShelfOrder(frame).indexOf(t.tutorial.cell) + ', mẫu ['
            + t.tutorial.on.map(function (b, s) { return t.tutorial.pre[s] ? 'đặt sẵn' : b ? 'id' : '0'; }).join(', ') + '] · Rải theo dải hàng: '
            + tutorialCapacity(describeTemplate(frame).shelves * (describeTemplate(frame).layers || 0) * 3).text, 'ok');
    } else setStatus('bo-status', '', '');
    var e = readEmptyPct();
    if (e.error) setStatus('bo-empty-status', e.error, 'err');
    else setStatus('bo-empty-status', e.emptyPct ? 'Ô trống: ' + e.emptyPct.map(function (p, d) { return 'lớp ' + (d + 1) + ' ' + p + '%'; }).join(' · ') : '', e.emptyPct ? 'ok' : '');
}

function renderBoardOptions() {
    var frame = currentFrameRaw();
    var tutOn = $('bo-tut-on').checked;
    var S = readBoxSizes();
    var sizeSel = $('bo-tut-size');
    var keepSize = sizeSel.value;
    sizeSel.innerHTML = '<option value="0">Tự chọn</option>' + S.map(function (s) { return '<option value="' + s + '">Box ' + s + '</option>'; }).join('');
    sizeSel.value = S.indexOf(Number(keepSize)) >= 0 ? keepSize : '0';
    $('bo-tut-pre').max = String(Math.max(0, (Number(sizeSel.value) || S[S.length - 1]) - 1 - boardOpts.pre.filter(Boolean).length));
    ['bo-tut-id', 'bo-tut-size', 'bo-tut-pre'].forEach(function (id) { $(id).disabled = !tutOn; });
    if (!frame) {
        $('bo-grid').innerHTML = '<div class="kv">Chưa chọn khung.</div>';
        $('bo-tut-slots').innerHTML = '';
        $('bo-empty').innerHTML = '';
        $('bo-empty').dataset.layers = '';
        renderBoardOptionsStatus();
        return;
    }
    if (boardOpts.cell !== null && boardOpts.cell >= frame.cells.length) boardOpts.cell = null;

    // Lưới shelf ở pha 0
    var p = T.framePreview(frame, 0);
    var L = previewLayout(p);
    var order = T.gameShelfOrder(frame);
    var out = ['<rect x="' + L.X(-p.halfX).toFixed(1) + '" y="' + L.Y(p.halfY).toFixed(1)
        + '" width="' + (2 * p.halfX * L.k).toFixed(1) + '" height="' + (2 * p.halfY * L.k).toFixed(1)
        + '" fill="' + PV.vpFill + '" stroke="' + PV.vpStroke + '" stroke-width="1.5" stroke-dasharray="6,4" rx="4"/>'];
    p.cells.forEach(function (c, i) {
        var picked = tutOn && i === boardOpts.cell;
        var fill = picked ? '#f59e0b' : (c.visible ? PV.visFill : PV.offFill);
        var stroke = picked ? '#b45309' : (c.visible ? PV.visStroke : PV.offStroke);
        out.push('<rect data-cell="' + i + '" x="' + (L.X(c.x) - L.cw * L.k / 2).toFixed(1) + '" y="' + (L.Y(c.y) - L.ch * L.k / 2).toFixed(1)
            + '" width="' + (L.cw * L.k).toFixed(1) + '" height="' + (L.ch * L.k).toFixed(1)
            + '" rx="2.5" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + (picked ? 2 : 1) + '"><title>Shelf '
            + order.indexOf(i) + ' (posX ' + frame.cells[i].posX + ', posY ' + frame.cells[i].posY + ')</title></rect>');
    });
    $('bo-grid').innerHTML = '<svg viewBox="0 0 ' + PV.W + ' ' + L.H.toFixed(0) + '" width="' + PV.W + '" height="' + L.H.toFixed(0) + '">' + out.join('') + '</svg>';
    $('bo-grid').querySelectorAll('rect[data-cell]').forEach(function (r) {
        r.addEventListener('click', function () {
            boardOpts.cell = Number(r.getAttribute('data-cell'));
            $('bo-tut-on').checked = true;
            renderBoardOptions();
            syncTutorialCapacity();
        });
    });

    // Ba ô lớp ngoài của shelf tutorial
    var slots = $('bo-tut-slots');
    if (!tutOn) slots.innerHTML = '';
    else if (boardOpts.cell === null) slots.innerHTML = '<div class="kv">Bấm một shelf trên lưới để chọn shelf tutorial.</div>';
    else {
        slots.innerHTML = '<div class="kv" style="padding-top:14px">Lớp ngoài của shelf ' + order.indexOf(boardOpts.cell) + ':</div>'
            + [0, 1, 2].map(function (s) {
                var on = boardOpts.on[s], pre = boardOpts.pre[s];
                return '<div style="text-align:center"><button type="button" class="bo-slot' + (pre ? ' pre' : on ? ' on' : '') + '" data-slot="' + s + '"'
                    + ' data-tip="Bấm để đổi: id → đặt sẵn → 0 → id. id = item tutorial; đặt sẵn = item tutorial nằm sẵn trong box tutorial lúc bắt đầu (lấy ra khỏi ô này); 0 = ô trống.">'
                    + (pre ? 'đặt sẵn' : on ? 'id' : '0') + '</button>'
                    + '<label class="kv" style="display:block; margin-top:3px"><input type="radio" name="bo-hand" value="' + s + '"'
                    + (handSlotOk(s) ? '' : ' disabled') + (boardOpts.hand === s ? ' checked' : '') + '> tay chỉ</label></div>';
            }).join('');
        slots.querySelectorAll('.bo-slot').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var s = Number(btn.dataset.slot);
                if (!boardOpts.on[s]) boardOpts.on[s] = true;
                else if (!boardOpts.pre[s]) boardOpts.pre[s] = true;
                else { boardOpts.on[s] = false; boardOpts.pre[s] = false; }
                if (!handSlotOk(boardOpts.hand)) {
                    var firstOk = [0, 1, 2].filter(handSlotOk)[0];
                    if (firstOk !== undefined) boardOpts.hand = firstOk;
                }
                renderBoardOptions();
                syncTutorialCapacity();
            });
        });
        slots.querySelectorAll('input[name="bo-hand"]').forEach(function (radio) {
            radio.addEventListener('change', function () { boardOpts.hand = Number(radio.value); renderBoardOptionsStatus(); });
        });
    }

    // Bảng % ô trống: chỉ dựng lại khi số lớp đổi, để không mất chữ đang gõ
    var layers = Math.max.apply(null, frame.cells.map(function (c) { return c.itemsLayer.length; }));
    var host = $('bo-empty');
    if (host.dataset.layers !== String(layers)) {
        var prev = Array.prototype.map.call(host.querySelectorAll('input'), function (i) { return i.value; });
        var rows = [];
        for (var d = 0; d < layers; d++) {
            rows.push('<div class="field"><label>Lớp ' + (d + 1) + (d === 0 ? ' (ngoài)' : '') + '</label>'
                + '<input type="number" id="bo-empty-' + d + '" min="0" max="60" step="1" value="' + (prev[d] || 0) + '" style="width:70px"> %</div>');
        }
        host.innerHTML = rows.join('');
        host.dataset.layers = String(layers);
        host.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', renderBoardOptionsStatus); });
    }
    renderBoardOptionsStatus();
}

$('bo-tut-on').addEventListener('change', function () { renderBoardOptions(); syncTutorialCapacity(); });
$('bo-tut-size').addEventListener('change', renderBoardOptions);
['bo-tut-id', 'bo-tut-pre'].forEach(function (id) { $(id).addEventListener('input', renderBoardOptionsStatus); });

/** Dòng mô tả tutorial và ô trống của một board đã sinh (bảng kết quả, trang chi tiết). */
function boardOptionsLines(b) {
    var bo = b.boardOptions || {};
    var lines = [];
    if (bo.tutorialId && b.levelJson.tutorial) {
        var cell = T.gameShelfOrder(b.levelJson)[b.levelJson.tutorial.tutShelfIndex];
        lines.push('Tutorial: item ' + bo.tutorialId + ', shelf ' + b.levelJson.tutorial.tutShelfIndex
            + ', mẫu [' + b.levelJson.cells[cell].itemsLayer[0].items.join(', ') + ']'
            + (b.levelJson.tutorial.tutorialBoxes || []).map(function (box) {
                return box.goods && box.goods.length ? ', đặt sẵn: ' + box.goods.map(function (r) { return 'shelf ' + r.shelfIndex + ' ô ' + r.goodsIndex; }).join(', ') : '';
            }).join(''));
    }
    if (bo.achieved) {
        lines.push('Ô trống: ' + bo.achieved.map(function (n, d) { return 'lớp ' + (d + 1) + ' ' + n + ' ô'; }).join(' · ')
            + (bo.notes && bo.notes.length ? ' (' + bo.notes.join('; ') + ')' : ''));
    }
    return lines;
}

/**
 * Chữ trong UI phải theo TRỤC của khung đang chọn.
 * v3 xếp bộ 3 vào các slot kề nhau trong cùng một BĂNG CHUYỀN: khung ngang thì băng
 * chuyền là hàng, khung dọc thì là cột. Nói cứng "cùng hàng" là sai với khung dọc.
 */
function syncAxisWording() {
    var name = $('gen-template').value;
    var d = (name && templates[name]) ? describeTemplate(templates[name]) : null;
    var axis = d && d.v3Axis ? d.v3Axis : null;       // 'h' | 'v' | null (khung v3 không nhận)
    var lane = axis === 'v' ? 'cột' : (axis === 'h' ? 'hàng' : 'hàng/cột');
    var slot = axis === 'v' ? 'hàng' : (axis === 'h' ? 'cột' : 'ô');

    $('gen-v3-desc').textContent = axis === null
        ? 'Không dùng được cho khung này: khung trộn shelf trôi ngang với shelf trôi dọc. Hãy tách khung hoặc dùng cách còn lại.'
        : 'Bộ 3 nằm cạnh nhau cùng một ' + lane + ' (các ' + slot
          + ' kề nhau), cùng một lớp, rải quanh vòng chạy nên lúc nào cũng gom được ngay.'
          + ' Mỗi ' + lane + ' trôi một hướng hoặc đứng yên, dài ngắn tuỳ ý; shelf đứng yên phải nằm trong màn.';

    $('gen-v1-name').textContent = axis === 'v' ? 'Rải theo dải cột' : 'Rải theo dải hàng';

    var tipV3 = $('gen-v3-desc').closest('label');
    if (tipV3) {
        tipV3.setAttribute('data-tip', 'Xếp đủ một box cùng loại vào các ' + slot + ' cạnh nhau trên cùng một '
            + lane + ', cùng một lớp, rải quanh vòng băng chuyền để lúc nào cũng có bộ trên màn. Người chơi ít phải'
            + ' đào bừa, kịch bản bám tốt nhất. Nên dùng cách này (số đo ở README).');
    }
}

function updateTemplateInfo() {
    var name = $('gen-template').value;
    // Tính ở đây chứ không ở renderTemplateSelect / handler change: chỉ hàm này chắc chắn
    // chạy SAU khi select đã nhận giá trị mới (nút "Tạo khung" gán value rồi mới gọi).
    $('tpl-delete').disabled = !name || BUILTIN_FRAMES.indexOf(name) >= 0;
    syncAxisWording();
    syncV3Feasible();
    renderBoardOptions();
    if (!name || !templates[name]) { $('gen-template-info').textContent = ''; return; }
    if (typeof syncViewport === 'function') { syncViewport(); }
    var d = describeTemplate(templates[name]);
    $('v3-depth').placeholder = d.layers ? 'theo khung (' + d.layers + ')' : 'khung lớp không đều — hãy khai';
    $('gen-template-info').innerHTML = '<b>' + d.shelves + '</b> shelf (' + d.cols + ' cột × ' + d.rows + ' hàng'
        + (d.fullGrid ? '' : ', <b>lưới lệch</b> — thiếu ' + (d.rows * d.cols - d.shelves) + ' ô (Bám pha vẫn nhận nếu mỗi băng chuyền hợp với kích cỡ box; không khoá dải id được)')
        + ') · <b>' + d.layersText + '</b> lớp mỗi shelf · hướng chạy: <b>' + d.moveText + '</b>';
    renderBoxInfo();
    updateV1Derived();
}

/** Dải id người dùng khai. Generator luôn sinh 1..count; idBase áp một lần lúc xuất. */
function readIdRange() {
    var min = Math.max(1, Math.round(Number($('tpl-id-min').value) || 1));
    var max = Math.max(min, Math.round(Number($('tpl-id-max').value) || min));
    $('tpl-id-min').value = min;
    $('tpl-id-max').value = max;
    return { min: min, max: max, count: max - min + 1 };
}

/** Ô "Số item": trống = tự động (null), "24" -> [24, 24], "20-26" -> [20, 26]; sai -> { error }. */
function readItemCountWant() {
    var s = $('tpl-id-count').value.trim();
    if (!s) return null;
    var m = /^(\d+)\s*(?:-\s*(\d+))?$/.exec(s);
    var lo = m ? Number(m[1]) : 0, hi = m ? Number(m[2] || m[1]) : 0;
    if (!m || lo < 1 || hi < lo) return { error: '"Số item" cần một số (vd 24) hoặc khoảng (vd 20-26), hoặc để trống = tự động.' };
    return [lo, hi];
}

/** Khoá dải id hoặc "Chia item theo lớp" quyết định số item, nên số item luôn bằng cả kho như trước. */
function itemCountFixed() {
    return $('tpl-idrange-on').checked || !!$('v3-palette').value.trim();
}

/**
 * Các số item mỗi board được bốc: trong ô "Số item", không quá cỡ kho, và fits(n) đúng. Ô trống = chỉ số lớn nhất
 * cách xếp nhận (kho id là trần, dùng nhiều id nhất có thể). Số item cố định thì chỉ [cỡ kho] (các kiểm cũ lo phần
 * còn lại). Ô trống mà không số nào ≤ kho chạy được thì lấy số nhỏ nhất > kho mà reuseFits(n) nhận (dùng lại id ở
 * lớp khác, chỉ Bám pha). Trả { counts, reuse? } hoặc { error }.
 */
function itemCounts(fits, reuseFits) {
    var pool = readIdRange().count;
    if (itemCountFixed()) return { counts: [pool] };
    var want = readItemCountWant();
    if (want && want.error) return want;
    var lo = want ? want[0] : 1, hi = Math.min(pool, want ? want[1] : pool);
    var counts = [];
    for (var n = lo; n <= hi; n++) if (fits(n)) counts.push(n);
    if (!counts.length && !want && reuseFits) {
        // ponytail: quét tới 8 lần kho; khung cần hơn thế thì báo lỗi như cũ.
        for (var m = pool + 1; m <= pool * 8; m++) if (reuseFits(m)) return { counts: [m], reuse: true };
    }
    if (!counts.length && !want && reuseFits) {
        return { error: 'Kho ' + pool + ' id quá nhỏ: kể cả dùng lại id ở lớp khác, vẫn có lớp cần nhiều item khác nhau hơn ' + pool
            + ' — mở rộng kho id, giảm số lớp, hoặc tăng "Box/item tối đa".' };
    }
    if (!counts.length) {
        return { error: 'Không có số item nào trong ' + lo + '–' + hi + ' (kho ' + pool + ' id' + (want && want[1] > pool ? ', ô Số item vượt cỡ kho' : '')
            + ') mà cách xếp nhận được — nới ô Số item, mở rộng kho id, hoặc đổi tham số cách xếp.' };
    }
    return { counts: want ? counts : counts.slice(-1) };
}

/** Bám pha dùng lại id được khi khung nhận số item đó và không lớp nào cần nhiều item hơn kho (pickPoolIdsReuse). */
function v3ReuseFits(fe, pool) {
    return fe.ok && fe.depthItems.every(function (k) { return k <= pool; });
}

/** "20–26 item", "24 item", hoặc kèm "(bỏ số không xếp được)" khi danh sách có lỗ. */
function itemCountsText(counts) {
    var lo = counts[0], hi = counts[counts.length - 1];
    return (lo === hi ? lo : lo + '–' + hi) + ' item' + (counts.length < hi - lo + 1 ? ' (bỏ các số cách xếp không nhận)' : '');
}

/** "Số slot mỗi box order" (bước 1): các kích cỡ đã tick, tăng dần. Ghi thành boxSizes của level. */
function readBoxSizes() {
    return [1, 2, 3].filter(function (s) { return $('tpl-box-' + s).checked; });
}

/** "Số box order tối đa" (bước 1): số nguyên >= 1, sai thì null. Ghi thành maxBoxes của level. */
function readLevelMaxBoxes() {
    var k = Number($('tpl-max-boxes').value);
    return Number.isInteger(k) && k >= 1 ? k : null;
}

/** "Số box 2 đầu game" (bước 1): số nguyên >= 0, ô ẩn (không trộn box 2) = 0, sai thì null. Ghi thành warmupBoxes của level. */
function readWarmupBoxes() {
    if ($('tpl-warmup-field').style.display === 'none') return 0;
    var n = Number($('tpl-warmup-boxes').value);
    return Number.isInteger(n) && n >= 0 ? n : null;
}

/** Kích cỡ box từng lớp của cách Bám pha: { sizes } hoặc { error }. */
function readV3LayerBox() {
    try { return { sizes: T.v3LayerBoxSizes(readBoxSizes(), parseNumList($('v3-layer-box').value)) }; }
    catch (e) { return { error: e.message }; }
}

/** Dòng giải thích dưới ô box order: luật data theo các kích cỡ đã tick + khung đang chọn có hợp với cách Bám pha không. */
function renderBoxInfo() {
    var S = readBoxSizes();
    var N = S[0];
    var K = readLevelMaxBoxes();
    var list = '"boxSizes": [' + S.join(', ') + ']';
    var info = N === 1
        ? 'Có box 1 nên số món mỗi item không bị ràng buộc. Ghi vào level thành ' + list + '.'
        : S.length === 1
            ? 'Mỗi item phải có số món là bội của ' + N + ' (' + N + ', ' + (2 * N) + ', ' + (3 * N)
                + '…). Ghi vào level thành ' + list + '.'
            : 'Mỗi item có số món là bội của ' + S.join(' hoặc ') + '. Ghi vào level thành ' + list + '.';
    var msgs = [];
    var cls = '';
    if (K === null) {
        msgs.push('"Số box order tối đa" cần số nguyên ≥ 1.');
        cls = 'err';
    } else {
        info += ' Tối đa ' + K + ' box order cùng lúc ("maxBoxes": ' + K + ').';
    }
    var W = readWarmupBoxes();
    if (W === null) {
        msgs.push('"Số box 2 đầu game" cần số nguyên ≥ 0.');
        cls = 'err';
    } else if (W > 0) {
        info += ' ' + W + ' box đầu game là box 2 ("warmupBoxes": ' + W + ').';
    }
    var frameRaw = currentFrameRaw();
    if (frameRaw) {
        var d = describeTemplate(frameRaw);
        var cap = tutorialCapacity(d.shelves * (d.layers || 0) * 3);
        if (d.layers && !T.Registry.require('ScenarioTypes').canSplit(cap.slots, S)) {
            msgs.push('Khung đang chọn có ' + cap.text + ', không chia hết cho ' + S.join(' hoặc ')
                + ' — không cách xếp nào để mọi item là bội của ' + S.join(' hoặc ') + '.');
            cls = 'err';
        } else if (tutorialHoleCount()) {
            info += ' Khung đang chọn: ' + cap.text + '.';
        }
        if (d.v3Axis && d.fullGrid) {
            var laneLen = d.v3Axis === 'v' ? d.rows : d.cols;
            var lw = d.v3Axis === 'v' ? 'cột' : 'hàng';
            var lb = readV3LayerBox();
            var why = null;
            (lb.sizes || []).forEach(function (s) { why = why || T.v3BoxFitReason(laneLen, s, lw, d.v3Axis === 'v' ? 'hàng' : 'cột'); });
            if (lb.error || why) {
                msgs.push(lb.error || 'Bám pha băng chuyền: ' + why);
                cls = cls || 'warn';
            } else {
                if (W > 0 && lb.sizes[0] !== 2) {
                    msgs.push('Có ' + W + ' box 2 đầu game nhưng "Box theo lớp" (bước 4) để lớp ngoài là box ' + lb.sizes[0]
                        + ' — cách Bám pha nên để lớp ngoài là box 2 (vd 2,3,3) để món của các box này nằm sẵn trên cùng.');
                    cls = cls || 'warn';
                }
                var uniq = lb.sizes.filter(function (s, i) { return lb.sizes.indexOf(s) === i; });
                // Số shelf lẻ: box 2 không chia hết số món mỗi lớp -> level trộn thì lớp đó dùng box 3, chỉ box 2 thì chừa 1 ô trống.
                var oddLane = laneLen % 2 === 1, has3 = uniq.indexOf(3) >= 0;
                info += ' Khung đang chọn: mỗi lớp của một ' + lw + ' có ' + (3 * laneLen) + ' món = '
                    + uniq.map(function (s) {
                        if (s === 2 && oddLane) return has3 ? 'box 3 thay cho box 2 (' + lw + ' có số shelf lẻ)' : ((3 * laneLen - 1) / 2) + ' box 2 + 1 ô trống';
                        return (3 * laneLen / s) + ' box' + (uniq.length > 1 ? ' ' + s : '');
                    }).join(' hoặc ')
                    + ' — cách Bám pha xếp được.';
            }
        }
    }
    $('tpl-box-info').textContent = info;
    setStatus('tpl-box-status', msgs.join(' '), cls);
}

function syncBoxSize() {
    var S = readBoxSizes();
    // "Món mỗi item (tối thiểu)" phải chia hết cho một kích cỡ đã tick -> đồng nhất thì ô nhập bước theo kích cỡ đó.
    $('v1-copies').min = S[0];
    $('v1-copies').step = S.length > 1 ? 1 : S[0];
    $('v3-layer-box-field').style.display = S.indexOf(2) >= 0 && S.indexOf(3) >= 0 ? '' : 'none';
    $('tpl-warmup-field').style.display = S.indexOf(2) >= 0 && S.length > 1 ? '' : 'none';
    renderBoxInfo();
    updateV1Derived();          // -> renderPaletteEditor -> syncV3Feasible
    renderDraftFeedback();
    renderBoardOptions();
}
[1, 2, 3].forEach(function (s) {
    $('tpl-box-' + s).addEventListener('change', function () {
        // Mọi chỗ đọc readBoxSizes()[0], nên không cho bỏ tick ô cuối cùng.
        if (!readBoxSizes().length) this.checked = true;
        syncBoxSize();
    });
});
$('tpl-max-boxes').addEventListener('input', renderBoxInfo);
$('tpl-warmup-boxes').addEventListener('input', renderBoxInfo);
$('v3-layer-box').addEventListener('input', syncBoxSize);

/** Game chỉ nạp 30 sprite goods trong GamePortrait.scene — quá số đó là item không có hình. */
var SPRITE_LIMIT = 30;

function updateIdRangeInfo() {
    var r = readIdRange();
    var warn = r.max > SPRITE_LIMIT
        ? ' <span style="color:var(--warn)">— game chỉ có ' + SPRITE_LIMIT + ' sprite goods (id 1–'
          + SPRITE_LIMIT + '), id lớn hơn sẽ không có hình</span>'
        : '';
    var want = readItemCountWant();
    var countTxt = itemCountFixed() ? ' · số item = cả kho (đang khoá dải id hoặc chia item theo lớp)'
        : want && want.error ? ' · <span style="color:var(--bad)">' + esc(want.error) + '</span>'
            : want ? ' · mỗi board ' + (want[0] === want[1] ? want[0] : want[0] + '–' + want[1]) + ' item'
                : ' · số item tự động theo cách xếp';
    $('tpl-id-info').innerHTML = 'Kho <b>' + r.count + '</b> id (' + r.min + '–' + r.max + ', id 0 = ô trống)' + countTxt + warn;
    updateV1Derived();
    renderPaletteEditor();
    if (typeof renderDraftFeedback === 'function') renderDraftFeedback();
}

['tpl-id-min', 'tpl-id-max', 'tpl-id-count'].forEach(function (id) {
    $(id).addEventListener('input', function () {
        updateIdRangeInfo();
        syncV3Feasible();
    });
});

function updateV1Derived() {
    var name = $('gen-template').value;
    if (!name || !templates[name]) return;
    var d = describeTemplate(templates[name]);
    var ids = readIdRange().count;
    var copies = Number($('v1-copies').value);
    var S = readBoxSizes();
    var N = S[0];
    var rules = T.Registry.require('ScenarioTypes');
    var v1Cap = tutorialCapacity(d.shelves * (d.layers || 0) * 3);
    var slots = v1Cap.slots;
    var warns = [];
    // Luật data là luật ĐÚNG-SAI: số món mỗi item phải chia hết cho một kích cỡ box, lẻ ra thì có box không bao giờ xong.
    // Còn ">= 3 box" là khuyến nghị của docs 02 mà đo lại không tái hiện được -> chỉ nhắc.
    if (!rules.isValidItemCount(copies, S)) warns.push('số món tối thiểu phải là bội của ' + S.join(' hoặc ') + ' (số món mỗi box)');
    if (copies < N) warns.push('mỗi item cần ít nhất ' + N + ' món (1 box)');
    if (!rules.canSplit(slots, S)) warns.push('bàn có ' + slots + ' ô, không chia hết cho box ' + S.join(' hoặc ') + ' món');
    if ((d.layers || 0) >= 4) warns.push('Rải theo dải hàng chỉ chạy tối đa 3 lớp — khung 4 lớp trở lên hãy dùng Bám pha băng chuyền');
    var capText = 'Sức chứa: ' + (tutorialHoleCount() ? esc(v1Cap.text) : '<b>' + slots + '</b> món');
    if (!itemCountFixed()) {
        var ic = warns.length ? null : itemCounts(function (n) { return T.v1CopiesFit(n, slots, copies, S) === null; });
        $('v1-derived').innerHTML = capText + ' · tối thiểu ' + copies + ' món mỗi item → ' + (warns.length || ic.error
            ? '<span style="color:var(--bad)">' + esc(warns.length ? warns.join('; ') : ic.error) + '</span>'
            : '<span style="color:var(--good)">mỗi board bốc ' + itemCountsText(ic.counts) + ' từ kho ' + ids + ' id</span>');
        renderPaletteEditor();
        return;
    }
    if (ids * copies > slots) warns.push('không đủ chỗ: ' + ids + '×' + copies + ' > ' + slots + ' ô');
    // allocateCopies cho mỗi item tối đa gấp đôi số món tối thiểu.
    else if (copies >= N && ids * copies * 2 < slots) {
        warns.push('quá ít item: mỗi item nhận tối đa ' + (copies * 2) + ' món (gấp đôi tối thiểu), nên ' + ids
            + ' item chỉ lấp được ' + (ids * copies * 2) + '/' + slots + ' ô — cần >= '
            + Math.ceil(slots / (copies * 2)) + ' item hoặc tăng số món tối thiểu');
    }
    var extra = slots - ids * copies;
    var soft = (copies < 3 * N && copies >= N && rules.isValidItemCount(copies, S))
        ? ' <span style="color:var(--warn)">(dưới 3 box = ' + (3 * N) + ' món mỗi item, mức docs 02 khuyên — đo lại không thấy hỏng, nhưng nên chạy đủ seed trước khi chốt)</span>'
        : '';
    var ok = warns.length === 0 && extra >= 0 && rules.canSplit(extra, S);
    var note = ok
        ? (extra === 0
            ? '<span style="color:var(--good)">vừa khít, mỗi item ' + copies + ' món</span>'
            : '<span style="color:var(--good)">đủ chỗ — một số item sẽ nhiều hơn ' + copies + ' món một chút</span>')
        : '<span style="color:var(--bad)">' + warns.join('; ') + '</span>';
    $('v1-derived').innerHTML = capText + ' · ' + ids + ' item × tối thiểu ' + copies + ' → ' + note + soft;
    renderPaletteEditor();
}

$('v1-copies').addEventListener('input', function () {
    updateV1Derived();
    renderDraftFeedback();
});
$('v3-min').addEventListener('input', function () { renderDraftFeedback(); });
$('gen-template').addEventListener('change', function () {
    savePickedFrame();
    updateTemplateInfo();
});

$('tpl-delete').addEventListener('click', function () {
    var name = $('gen-template').value;
    if (!name || BUILTIN_FRAMES.indexOf(name) >= 0) return;
    if (!confirm('Xoá khung "' + name + '"?')) return;
    delete templates[name];
    saveFrames();
    $('gen-template').value = BUILTIN_FRAMES[0];
    savePickedFrame();
    renderTemplateSelect();
    setStatus('tpl-status', 'Đã xoá khung ' + name + '.', 'ok');
});

function genVersion() {
    return document.querySelector('input[name=genver]:checked').value; // 'v3' | 'spread' | 'both'
}

function syncGenPanels() {
    var v = genVersion();
    $('gen-params-v3').style.display = (v === 'v3' || v === 'both') ? '' : 'none';
    $('gen-params-v1').style.display = (v === 'spread' || v === 'both') ? '' : 'none';
    $('ez-note').textContent = (v === 'spread' || v === 'both')
        ? 'Cách "Rải theo dải hàng" không ép box mở màn — với cách đó, "Box mở màn miễn phí" chỉ dùng để chấm cột "N box".'
        : '';
    if (typeof syncV3Feasible === 'function') syncV3Feasible();
}
document.querySelectorAll('input[name=genver]').forEach(function (r) {
    r.addEventListener('change', function () {
        syncGenPanels();
        if (typeof renderDraftFeedback === 'function') renderDraftFeedback();
    });
});
// "Bám pha băng chuyền" là mặc định nên panel tham số của nó phải hiện ngay lúc mở tool.
syncGenPanels();

function setupTemplateDrop() {
    setupDropzone($('gen-template-drop'), function (files) {
        files.forEach(function (f) {
            try {
                var raw = JSON.parse(f.text);
                if (!Array.isArray(raw.cells)) throw new Error('thiếu mảng cells');
                templates[f.name] = raw;
                saveFrames();
                renderTemplateSelect();
                $('gen-template').value = f.name;
                savePickedFrame();
                updateTemplateInfo();
            } catch (e) {
                alert('File ' + f.name + ' không phải file level hợp lệ: ' + e.message);
            }
        });
    });
}

// ═════════════════ Tự tạo khung mới ═════════════════
// Một ô một hướng: khai theo hàng XOR theo cột. Cột cùng cách khai như hàng.

var rowDraft = [];
var colDraft = [];

var GRID_MIN = 1;
var GRID_MAX = 12;

function clampGrid(v, fallback) {
    var n = Math.round(Number(v));
    if (!isFinite(n) || n < GRID_MIN) n = fallback;
    return Math.max(GRID_MIN, Math.min(GRID_MAX, n));
}

/** Kích thước lưới đang khai (đọc từ 2 ô nhập, đã kẹp về 1..12). */
function gridSize() {
    var rows = clampGrid($('tpl-grid-rows').value, 6);
    var cols = clampGrid($('tpl-grid-cols').value, 6);
    $('tpl-grid-rows').value = rows;
    $('tpl-grid-cols').value = cols;
    return { rows: rows, cols: cols };
}

/** Số dòng cần cấu hình: khai theo hàng thì là số hàng, theo cột thì là số cột. */
function laneCountOf(grid, axis) {
    return axis === 'v' ? grid.cols : grid.rows;
}

/** Trần số cell của một dòng = cạnh còn lại của lưới. */
function laneCapOf(grid, axis) {
    return axis === 'v' ? grid.rows : grid.cols;
}

function defaultLane(axis, index, cap) {
    var cells = cap || 6;
    if (axis === 'v') return { cells: cells, move: index % 2 === 0 ? 'up' : 'down', align: 'center' };
    return { cells: cells, move: index % 2 === 0 ? 'right' : 'left', align: 'center' };
}

function copyLane(l) {
    return { cells: l.cells, move: l.move, align: l.align };
}

function currentAxis() {
    return $('tpl-axis-v').checked ? 'v' : 'h';
}

function activeDraft() {
    return currentAxis() === 'v' ? colDraft : rowDraft;
}

/** Trần số cell của lần đồng bộ trước, theo từng trục. */
var lastLaneCap = { h: null, v: null };

function resizeDraft(draft, n, axis, cap) {
    var prev = lastLaneCap[axis];
    while (draft.length < n) draft.push(defaultLane(axis, draft.length, cap));
    if (draft.length > n) draft.length = n;
    draft.forEach(function (lane) {
        var c = Math.round(Number(lane.cells) || 1);
        // Lane đang lấp đầy lưới thì lấp đầy theo lưới MỚI: con số cũ là mặc định
        // chứ không phải lựa chọn. Không có bước này thì khai 6 cột rồi đổi lên 9 sẽ
        // vẫn ra khung 6 cột — trông như ô nhập bị lờ.
        // Lane người dùng cố ý rút ngắn thì giữ nguyên, chỉ kẹp theo trần mới.
        if (prev !== null && c === prev) c = cap;
        lane.cells = Math.max(1, Math.min(cap, c));
    });
    lastLaneCap[axis] = cap;
}

/** Lưới là nguồn sự thật: số dòng và trần số cell đều suy ra từ cột × hàng. */
function syncFromGrid() {
    var grid = gridSize();
    var axis = currentAxis();
    resizeDraft(activeDraft(), laneCountOf(grid, axis), axis, laneCapOf(grid, axis));
    renderLaneTable();
}

function renderLaneTable() {
    var axis = currentAxis();
    var draft = activeDraft();
    var grid = gridSize();
    var cap = laneCapOf(grid, axis);
    var isCol = axis === 'v';
    var word = isCol ? 'Cột' : 'Hàng';
    $('tpl-grid-info').innerHTML = 'Lưới ' + grid.cols + ' cột × ' + grid.rows + ' hàng — đang khai '
        + laneCountOf(grid, axis) + (isCol ? ' cột' : ' hàng') + ', mỗi ' + (isCol ? 'cột' : 'hàng')
        + ' tối đa ' + cap + ' cell.';
    var hint = (isCol ? 'Cột 1 = trái cùng. Cả cột đi một hướng.' : 'Hàng 1 = dưới cùng. Cả hàng đi một hướng.')
        + ' Số cell 1..' + cap + ' — canh Giữa đối xứng quanh tâm màn hình (lệch nửa ô với ' + (isCol ? 'cột' : 'hàng')
        + ' khác chẵn lẻ số cell), canh ' + (isCol ? 'Dưới/Trên' : 'Trái/Phải') + ' bám vạch lưới.';
    var moves = isCol
        ? '<option value="up">Đi lên</option><option value="down">Đi xuống</option><option value="still">Đứng yên</option>'
        : '<option value="right">Sang phải</option><option value="left">Sang trái</option><option value="still">Đứng yên</option>';
    var aligns = isCol
        ? '<option value="center">Giữa</option><option value="start">Dưới</option><option value="end">Trên</option>'
        : '<option value="center">Giữa</option><option value="start">Trái</option><option value="end">Phải</option>';
    var rows = draft.map(function (lane, i) {
        return '<tr><td>' + word + ' ' + (i + 1) + '</td>'
            + '<td><input type="number" min="1" max="' + cap + '" data-lane="' + i + '" data-k="cells" value="' + lane.cells + '"></td>'
            + '<td><select data-lane="' + i + '" data-k="move">' + moves + '</select></td>'
            + '<td><select data-lane="' + i + '" data-k="align">' + aligns + '</select></td></tr>';
    }).join('');
    $('tpl-lane-table').innerHTML = '<div class="kv" style="margin-top:8px">' + hint + '</div>'
        + '<table class="lane-editor"><thead><tr><th></th><th>Số cell (tối đa ' + cap + ')</th><th>Hướng chạy</th><th>Canh</th></tr></thead><tbody>'
        + rows + '</tbody></table>';
    $('tpl-lane-table').querySelectorAll('[data-lane]').forEach(function (el) {
        var i = Number(el.getAttribute('data-lane'));
        var k = el.getAttribute('data-k');
        el.value = draft[i][k];
        el.addEventListener('change', function () {
            if (k !== 'cells') { draft[i][k] = el.value; renderDraftFeedback(); return; }
            var v = Math.max(1, Math.min(cap, Math.round(Number(el.value) || 1)));
            draft[i].cells = v;
            el.value = v;
            renderDraftFeedback();
        });
    });
    renderDraftFeedback();
}

/**
 * Sức chứa + cảnh báo tính trên BẢN NHÁP, hiện ngay khi gõ — thay vì phải bấm
 * "Tạo khung" rồi mới biết. Không có logic cảnh báo mới: dùng đúng danh sách
 * buildCustomFrame đã sinh, mà danh sách đó đọc tầm nhìn ở bước 3, nên đổi preset
 * tầm nhìn sẽ thấy cảnh báo đổi theo.
 */
/** Sàn số món mỗi item đang hiệu lực, theo cách xếp đang chọn. */
function effectiveMinItems() {
    var v = genVersion();
    var S = readBoxSizes();
    var lb = readV3LayerBox();
    var v3Items = Math.max(1, Math.floor(Number($('v3-min').value) || 1)) * (lb.error ? S[0] : Math.min.apply(null, lb.sizes));
    var v1Items = Math.max(S[0], Math.floor(Number($('v1-copies').value) || S[0]));
    if (v === 'v3') return v3Items;
    if (v === 'spread') return v1Items;
    return Math.min(v3Items, v1Items);
}

function renderDraftFeedback() {
    var spec = readFrameSpec();
    var draft = activeDraft();
    var shelves = draft.reduce(function (a, l) { return a + l.cells; }, 0);
    var draftCap = tutorialCapacity(shelves * spec.layers * 3);
    var slots = draftCap.slots;
    var r = readIdRange();
    // Sàn thật sự đang khai, không phải hằng số 9: bàn nhỏ cần đặt sàn thấp mới dùng
    // được nhiều item, và dòng sức chứa phải phản ánh điều đó.
    var minItems = effectiveMinItems();
    var need = r.count * minItems;
    var S = readBoxSizes();
    $('tpl-capacity').innerHTML = 'Sức chứa bản nháp: <b>' + shelves + '</b> shelf × ' + spec.layers
        + ' lớp × 3 = ' + (tutorialHoleCount() ? draftCap.text.replace(/= (\d+) món/, '= <b>$1</b> món') : '<b>' + slots + '</b> món')
        + ' · ' + r.count + ' item × tối thiểu ' + minItems + ' món = ' + need
        + ' → ' + (slots < need
            ? '<span style="color:var(--bad)">thiếu ' + (need - slots) + ' món</span>'
            : !T.Registry.require('ScenarioTypes').canSplit(slots, S)
                ? '<span style="color:var(--bad)">' + slots + ' món không chia hết cho box ' + S.join(' hoặc ') + ' món</span>'
                : '<span style="color:var(--good)">đủ chỗ</span> <span class="kv">(chỉ xét tổng số món — giới hạn riêng của cách xếp hiện ở bước 4 sau khi tạo khung)</span>');

    var msgs = [];
    try {
        msgs = T.buildCustomFrame(spec).warnings || [];
    } catch (e) {
        setStatus('tpl-status', e.message, 'err');
        return;
    }
    if (msgs.length) setStatus('tpl-status', msgs.join(' '), 'warn');
    else setStatus('tpl-status', '', '');
}

function readFrameSpec() {
    var layers = Math.round(Number($('tpl-layers').value) || 3);
    var axis = currentAxis();
    var grid = gridSize();
    var lanes = activeDraft().map(copyLane);
    return {
        rows: axis === 'h' ? lanes : [],
        cols: axis === 'v' ? lanes : [],
        gridRows: grid.rows,
        gridCols: grid.cols,
        span: laneCapOf(grid, axis),
        spacingX: Number($('tpl-spacing-x').value) || 6,
        spacingY: Number($('tpl-spacing-y').value) || 4,
        layers: layers,
        cellType: Number($('tpl-celltype').value),
    };
}

$('tpl-grid-rows').addEventListener('input', syncFromGrid);
$('tpl-grid-cols').addEventListener('input', syncFromGrid);
['tpl-spacing-x', 'tpl-spacing-y', 'tpl-layers'].forEach(function (id) {
    $(id).addEventListener('input', function () { syncViewport(); });
});
$('tpl-celltype').addEventListener('change', renderDraftFeedback);
$('tpl-axis-h').addEventListener('change', syncFromGrid);
$('tpl-axis-v').addEventListener('change', syncFromGrid);
$('tpl-build').addEventListener('click', function () {
    try {
        var spec = readFrameSpec();
        if (spec.layers > V3_MAX_LAYERS) {
            setStatus('tpl-status', 'Tối đa ' + V3_MAX_LAYERS + ' lớp. Tăng số cell nếu cần bàn to hơn.', 'err');
            return;
        }
        var built = T.buildCustomFrame(spec);
        var axis = currentAxis();
        var n = activeDraft().length;
        // Khớp quy ước sẵn có của repo: level-7x6 là 7 cột × 6 hàng.
        var name = 'khung-' + spec.gridCols + 'x' + spec.gridRows
            + (axis === 'v' ? '-cot' : '-hang') + '-' + built.shelves + 'shelf.json';
        templates[name] = built.levelJson;
        saveFrames();
        renderTemplateSelect();
        $('gen-template').value = name;
        savePickedFrame();
        updateTemplateInfo();
        var msg = 'Đã tạo ' + name + ' (lưới ' + spec.gridCols + '×' + spec.gridRows + ', khai '
            + n + (axis === 'v' ? ' cột' : ' hàng') + ', ' + built.shelves + ' shelf × ' + spec.layers + ' lớp).';
        var warns = built.warnings.concat(layersNote(spec.layers) || []);
        if (warns.length) {
            setStatus('tpl-status', msg + ' ' + warns.join(' '), 'warn');
        } else {
            setStatus('tpl-status', msg, 'ok');
        }
    } catch (e) {
        setStatus('tpl-status', e.message, 'err');
    }
});

/** "3, 3,2" -> [3,3,2]; null nếu có phần tử rỗng hoặc không phải số. */
function parseNumList(txt) {
    var parts = String(txt).split(',').map(function (s) { return s.trim(); });
    if (parts.some(function (s) { return s === '' || !isFinite(Number(s)); })) return null;
    return parts.map(Number);
}

function isInt(n, min) { return Math.floor(n) === n && n >= min; }

/**
 * Tham số của cách "Bám pha băng chuyền" — đọc và kiểm ở MỘT chỗ, dùng chung cho dòng kiểm
 * tra khả thi, bảng khoá dải id và nút chạy, để ba nơi không bao giờ hiểu khác nhau.
 * "Số lớp mỗi băng chuyền" bỏ trống = theo số lớp của khung đang chọn.
 * Trả { error } hoặc { depth, depthFromFrame, aab, alpha, minBoxes, maxBoxes, palette, layerBoxSizes }.
 */
function readV3Params() {
    var frameRaw = currentFrameRaw();
    var depthTxt = $('v3-depth').value.trim();
    var depth;
    if (!depthTxt) {
        var frameLayers = frameRaw ? describeTemplate(frameRaw).layers : null;
        if (!frameLayers) {
            return { error: 'Khung này có số lớp không đều giữa các shelf — hãy khai "Số lớp mỗi băng chuyền".' };
        }
        depth = [frameLayers];
    } else {
        depth = parseNumList(depthTxt);
        if (!depth || !depth.every(function (n) { return isInt(n, 1); })) {
            return { error: '"Số lớp mỗi băng chuyền" cần các số nguyên >= 1, cách nhau bằng dấu phẩy'
                + ' (vd 3 hoặc 3,3,2), hoặc bỏ trống để theo khung.' };
        }
    }
    if (depth.some(function (n) { return n > V3_MAX_LAYERS; })) {
        return { error: 'Bám pha chạy tối đa ' + V3_MAX_LAYERS + ' lớp.'
            + (depthTxt ? '' : ' Khung đang chọn có ' + depth[0] + ' lớp; khai "Số lớp mỗi băng chuyền" để dùng ít lớp hơn.') };
    }
    var aab = parseNumList($('v3-aab').value);
    if (!aab || !aab.every(function (f) { return f >= 0 && f <= 1; })) {
        return { error: '"Tỉ lệ cặp theo lớp" cần các số 0..1, cách nhau bằng dấu phẩy (vd 0.7,0.5,0.4).' };
    }
    var alphaTxt = $('v3-alpha').value.trim();
    var alpha = Number(alphaTxt);
    if (alphaTxt === '' || !(alpha >= 0)) return { error: '"Độ lệch item" cần một số >= 0 (0 = chia đều).' };
    var minBoxes = Number($('v3-min').value);
    var maxBoxes = Number($('v3-max').value);
    if (!isInt(minBoxes, 1)) return { error: '"Box/item tối thiểu" cần số nguyên >= 1.' };
    if (!isInt(maxBoxes, minBoxes)) {
        return { error: '"Box/item tối đa" cần số nguyên >= "Box/item tối thiểu" (' + minBoxes + ').' };
    }
    var palette = null;
    var palTxt = $('v3-palette').value.trim();
    if (palTxt) {
        var layersUsed = Math.max.apply(null, depth);
        palette = parseNumList(palTxt);
        if (!palette || palette.length !== layersUsed || !palette.every(function (k) { return isInt(k, 1); })) {
            return { error: '"Chia item theo lớp" cần đúng ' + layersUsed + ' số nguyên >= 1 (mỗi lớp một số,'
                + ' lớp ngoài trước), hoặc bỏ trống để tool tự chia.' };
        }
        var palSum = palette.reduce(function (a, b) { return a + b; }, 0);
        var idsNow = readIdRange().count;
        if (palSum !== idsNow) {
            return { error: '"Chia item theo lớp" có tổng ' + palSum + ' item nhưng dải id ở bước 1 có ' + idsNow + ' item.' };
        }
    }
    return { depth: depth, depthFromFrame: !depthTxt, aab: aab, alpha: alpha,
             minBoxes: minBoxes, maxBoxes: maxBoxes, palette: palette,
             layerBoxSizes: parseNumList($('v3-layer-box').value) };
}

/**
 * Số item MỘT băng chuyền nhận được, cùng công thức với v3LaneIds trong engine:
 *   một khối (lane, lớp) có per = 3 × laneLen / N bộ (N = số món mỗi box); slot thường cần 3 single
 *   khác item nên mỗi khối phải có >= 3 item; mỗi item cần >= minBoxes bộ -> kMax = floor(per / minBoxes)
 *   và bắt buộc kMax >= 3, tức laneLen >= N * minBoxes.
 * share = các lớp dùng chung item -> engine tự tính (T.v3SharedLaneRange).
 * Chỉ gọi khi T.v3BoxFitReason đã cho qua (3 × laneLen chia hết cho N).
 * Trả { ok: true, lo, hi } hoặc { ok: false, reason }.
 */
function laneIdCapacity(laneLen, layers, minBoxes, maxBoxes, share, colWord, N) {
    var per = 3 * laneLen / N;
    if (share) {
        var sr = T.v3SharedLaneRange(laneLen, layers, minBoxes, maxBoxes, N);
        return sr.ok ? { ok: true, lo: sr.lo, hi: sr.hi }
            : { ok: false, reason: 'mỗi lớp cần >= 3 item và mỗi item ' + minBoxes + '–' + maxBoxes + ' box, nhưng '
                + laneLen + ' ' + colWord + ' × ' + layers + ' lớp (box ' + N + ' món) không thoả được cả hai' };
    }
    var kMax = Math.floor(per / minBoxes);
    if (kMax < 3) {
        return { ok: false, reason: 'mỗi lớp có ' + per + ' box, cần >= 3 item riêng và mỗi item >= ' + minBoxes
            + ' box, nên cần >= ' + (N * minBoxes) + ' ' + colWord + ' (đang có ' + laneLen + ')' };
    }
    var kMin = Math.max(3, Math.ceil(per / Math.min(maxBoxes, per)));
    if (kMin > kMax) {
        return { ok: false, reason: 'mỗi item ' + minBoxes + '–' + maxBoxes + ' box không chia khít ' + per + ' box của mỗi lớp' };
    }
    return { ok: true, lo: layers * kMin, hi: layers * kMax };
}

/** Chỉ ra ĐÚNG ô cần chỉnh khi một băng chuyền khai `got` item nằm ngoài sức chứa. */
function laneFixHint(got, laneLen, layers, minB, maxB, share, N) {
    var per = 3 * laneLen / N;
    var total = per * layers;
    if (got < 3) return 'mỗi lớp cần >= 3 item khác nhau';
    if (share) {
        var needMax = Math.ceil(total / got);
        if (needMax > layers * Math.floor(laneLen / N)) {
            return 'không đạt được: mỗi lớp chỉ chứa tối đa ' + Math.floor(laneLen / N) + ' box của một item, nên cần nhiều item hơn';
        }
        if (needMax > maxB) return 'tăng "Box/item tối đa" lên >= ' + needMax + ' (đang ' + maxB + ')';
        var needMin = Math.floor(total / got);
        return needMin >= 1 ? 'giảm "Box/item tối thiểu" xuống <= ' + needMin + ' (đang ' + minB + ')' : 'quá nhiều item';
    }
    var perLo = Math.floor(got / layers), perHi = Math.ceil(got / layers);
    if (perLo < 3) {
        var needMaxS = Math.ceil(total / got);
        return 'vì chưa bật "Dùng chung item giữa các lớp", mỗi item chỉ được nằm ở MỘT lớp, mà mỗi lớp cần'
            + ' ít nhất 3 item khác nhau (một ô shelf có 3 món lẻ phải khác item), nên ' + layers + ' lớp cần ít nhất '
            + (3 * layers) + ' item. Muốn dùng ' + got + ' item: tick ô "Dùng chung item giữa các lớp trong cùng hàng / cột"'
            + ' ngay cạnh ô khoá dải'
            + (needMaxS > maxB ? ', rồi tăng "Box/item tối đa" (bước 4) lên >= ' + needMaxS + ' (đang ' + maxB + ')' : '');
    }
    if (perLo < Math.max(3, Math.ceil(per / Math.min(maxB, per)))) {
        return 'tăng "Box/item tối đa" lên >= ' + Math.ceil(per / perLo) + ' (đang ' + maxB + ')';
    }
    var okMin = Math.floor(per / perHi);
    return okMin >= 1 ? 'giảm "Box/item tối thiểu" xuống <= ' + okMin + ' (đang ' + minB + ')' : 'quá nhiều item';
}

function renderPaletteEditor() {
    var wrap = $('tpl-idrange-wrap');
    var on = $('tpl-idrange-on').checked;
    wrap.style.display = on ? '' : 'none';
    $('tpl-idrange-share-chip').style.display = on ? '' : 'none';
    if (!on) { setStatus('tpl-idrange-status', '', ''); syncV3Feasible(); return; }

    var frameRaw = currentFrameRaw();
    var d = frameRaw ? describeTemplate(frameRaw) : null;
    if (!d || !d.v3Axis || !d.fullGrid) {
        wrap.innerHTML = '';
        wrap.removeAttribute('data-key');
        setStatus('tpl-idrange-status', !d ? 'Chọn khung trước.'
            : 'Khoá dải id chỉ chạy với cách "Bám pha băng chuyền", mà khung này không nhận cách đó'
              + ' (cần lưới đầy và mọi shelf trôi cùng một trục).', 'err');
        syncV3Feasible();
        return;
    }
    var share = $('tpl-idrange-share').checked;
    var axis = d.v3Axis;
    var n = axis === 'v' ? d.cols : d.rows;
    var laneLen = axis === 'v' ? d.rows : d.cols;
    var word = axis === 'v' ? 'Cột' : 'Hàng';
    var lw = word.toLowerCase();
    var colWord = axis === 'v' ? 'hàng' : 'cột';

    // Chỉ dựng lại bảng khi số dòng hoặc trục đổi — dựng lại lúc đang gõ sẽ cướp focus khỏi ô nhập.
    var key = n + ':' + axis;
    if (wrap.getAttribute('data-key') !== key) {
        var html = '<table class="lane-editor"><thead><tr><th></th><th>id từ</th><th>đến</th>'
            + '<th data-tip="Khoảng số loại món mà dòng này chứa được với số lớp và số box mỗi loại đang đặt. Dải id của dòng phải nằm trong khoảng này.">Sức chứa <span class="q">?</span></th>'
            + '</tr></thead><tbody>';
        for (var i = 0; i < n; i++) {
            var oldFrom = document.getElementById('pal-from-' + i);
            var oldTo = document.getElementById('pal-to-' + i);
            html += '<tr><td>' + word + ' ' + (i + 1) + '</td>'
                + '<td><input type="number" id="pal-from-' + i + '" min="1" value="' + (oldFrom ? oldFrom.value : '') + '"></td>'
                + '<td><input type="number" id="pal-to-' + i + '" min="1" value="' + (oldTo ? oldTo.value : '') + '"></td>'
                + '<td class="num" id="pal-cap-' + i + '"></td></tr>';
        }
        wrap.innerHTML = html + '</tbody></table>';
        wrap.setAttribute('data-key', key);
        wrap.querySelectorAll('input').forEach(function (el) { el.addEventListener('input', renderPaletteEditor); });
    }

    var p = readV3Params();
    var r = readIdRange();
    var lb = readV3LayerBox();
    var boxWhy = lb.error || null;
    (lb.sizes || []).forEach(function (s) { boxWhy = boxWhy || T.v3BoxFitReason(laneLen, s, lw, colWord); });
    if (!boxWhy && laneLen % 2 === 1 && lb.sizes.indexOf(2) >= 0 && lb.sizes.indexOf(3) < 0) {
        boxWhy = 'Khoá dải id chưa hỗ trợ box 2 trên ' + lw + ' có số shelf lẻ (mỗi lớp phải chừa 1 ô trống).';
    }
    // Cột Sức chứa và gợi ý tính tay theo một kích cỡ box; các lớp khác kích cỡ thì chỉ hỏi v3LaneCheck.
    var mixedLayers = !boxWhy && lb.sizes.some(function (s) { return s !== lb.sizes[0]; });
    var N = boxWhy ? 0 : lb.sizes[0];
    var firstErr = null, filled = 0, sumLo = 0, sumHi = 0;
    var infos = [];
    for (var j = 0; j < n; j++) {
        var cell = document.getElementById('pal-cap-' + j);
        var fv = document.getElementById('pal-from-' + j).value;
        var tv = document.getElementById('pal-to-' + j).value;
        var got = (fv !== '' && tv !== '') ? Number(tv) - Number(fv) + 1 : null;
        if (got !== null) filled++;
        if (p.error || boxWhy || mixedLayers) { cell.textContent = '—'; cell.className = 'num'; continue; }
        var blocks = p.depth[Math.min(j, p.depth.length - 1)];
        var info = laneIdCapacity(laneLen, blocks, p.minBoxes, p.maxBoxes, share, colWord, N);
        var txt, bad = false;
        if (!info.ok) {
            txt = 'không chứa được';
            bad = true;
            if (!firstErr) {
                firstErr = word + ' ' + (j + 1) + ' không khoá dải được: ' + info.reason + '.'
                    + (share ? '' : ' Thử bật "Dùng chung item giữa các lớp".');
            }
        } else {
            infos.push(info);
            sumLo += info.lo;
            sumHi += info.hi;
            var range = info.lo === info.hi ? 'đúng ' + info.lo : info.lo + '–' + info.hi;
            txt = range + ' item';
            if (got !== null && (got < info.lo || got > info.hi)) {
                bad = true;
                txt = 'khai ' + got + ' · cần ' + txt;
                if (!firstErr) {
                    firstErr = word + ' ' + (j + 1) + ' đang khai ' + got + ' item, nhưng với cài đặt hiện tại mỗi ' + lw
                        + ' phải có ' + range + ' item — '
                        + laneFixHint(got, laneLen, blocks, p.minBoxes, p.maxBoxes, share, N) + '.';
                }
            }
        }
        cell.textContent = txt;
        cell.className = 'num' + (bad ? ' bad' : '');
    }

    if (p.error) setStatus('tpl-idrange-status', p.error, 'err');
    else if (boxWhy) setStatus('tpl-idrange-status', boxWhy, 'err');
    else if (firstErr) setStatus('tpl-idrange-status', firstErr, 'err');
    else if (filled === n || mixedLayers) {
        var why = T.v3LaneCheck(frameRaw, { lanePalettes: gatherLanePalettes(), ids: r.count, depth: p.depth,
            minBoxes: p.minBoxes, maxBoxes: p.maxBoxes, shareLayers: share, idOffset: r.min - 1,
            boxSizes: readBoxSizes(), layerBoxSizes: p.layerBoxSizes });
        setStatus('tpl-idrange-status', why || ('Khoá dải hợp lệ: mỗi ' + lw + ' chỉ dùng đúng dải đã khai'
            + (share ? ', các lớp trong ' + lw + ' dùng chung item.' : ', mỗi item nằm gọn trong một lớp.')), why ? 'err' : 'ok');
    } else if (r.count < sumLo || r.count > sumHi) {
        setStatus('tpl-idrange-status', 'Dải id có ' + r.count + ' item, nhưng với cài đặt hiện tại ' + n + ' ' + lw
            + ' cần tổng cộng ' + sumLo + '–' + sumHi + ' item — '
            + laneFixHint(Math.floor(r.count / n), laneLen, p.depth[0], p.minBoxes, p.maxBoxes, share, N)
            + '. Hoặc chỉnh lại dải id ở trên.', 'warn');
    } else {
        // Gợi ý một cách chia: mỗi dòng lấy mức sàn rồi rải phần dư vòng tròn.
        var counts = infos.map(function (x) { return x.lo; });
        for (var left = r.count - sumLo, k = 0; left > 0; k = (k + 1) % n) {
            if (counts[k] < infos[k].hi) { counts[k]++; left--; }
        }
        var start = r.min;
        var parts = counts.map(function (c, idx) {
            var s = word + ' ' + (idx + 1) + ': ' + start + '–' + (start + c - 1);
            start += c;
            return s;
        });
        setStatus('tpl-idrange-status', 'Các dải phải phủ kín ' + r.min + '–' + r.max + ' và không chồng nhau.'
            + ' Gợi ý: ' + parts.join(' · ') + '.', 'ok');
    }
    syncV3Feasible();
}

function gatherLanePalettes() {
    if (!$('tpl-idrange-on').checked) return null;
    var name = $('gen-template').value;
    if (!name || !templates[name]) return null;
    var d = describeTemplate(templates[name]);
    var axis = d.v3Axis === 'v' ? 'v' : 'h';
    var n = axis === 'v' ? d.cols : d.rows;
    var base = readIdRange().min - 1;   // người dùng gõ id tuyệt đối, engine làm việc trên 1..N
    var list = [];
    var any = false;
    for (var i = 0; i < n; i++) {
        var fromNode = document.getElementById('pal-from-' + i);
        var toNode = document.getElementById('pal-to-' + i);
        var a = fromNode ? Number(fromNode.value) : 0;
        var b = toNode ? Number(toNode.value) : 0;
        if (a >= 1 && b >= 1) { list.push({ from: a - base, to: b - base }); any = true; }
        else list.push(null);
    }
    return any ? list : null;
}

$('tpl-idrange-on').addEventListener('change', renderPaletteEditor);
$('tpl-idrange-share').addEventListener('change', renderPaletteEditor);
// renderPaletteEditor tự gọi syncV3Feasible, nên một listener phủ cả bảng khoá dải lẫn dòng kiểm tra.
['v3-min', 'v3-max', 'v3-depth', 'v3-aab', 'v3-alpha', 'v3-palette'].forEach(function (id) {
    $(id).addEventListener('input', renderPaletteEditor);
});
syncFromGrid();

// ═════════════════ Vùng thả file dùng chung ═════════════════

function setupDropzone(zone, onFiles) {
    ['dragenter', 'dragover'].forEach(function (ev) {
        zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
        zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove('over'); });
    });
    zone.addEventListener('drop', function (e) {
        var files = Array.from(e.dataTransfer.files);
        var out = [];
        var left = files.length;
        if (!left) return;
        files.forEach(function (file) {
            var reader = new FileReader();
            reader.onload = function () {
                out.push({ name: file.name, text: String(reader.result) });
                if (--left === 0) onFiles(out);
            };
            reader.onerror = function () { if (--left === 0) onFiles(out); };
            reader.readAsText(file);
        });
    });
}

// ═════════════════ Chọn kịch bản (chip bật/tắt, dùng chung 2 thẻ) ═════════════════

function scenarioTip(sc, meta) {
    if (!meta.cfg) return 'Nội dung JSON không hợp lệ hoặc đang tắt (enabled=false) — sửa ở thẻ Kịch bản.';
    var phases = meta.cfg.phases.map(function (p) {
        return 'đến ' + Math.round(p.until * 100) + '%: giữ ' + p.slotBand[0] + '–' + p.slotBand[1] + ' slot'
            + (p.boxSizes ? ', box ' + p.boxSizes.join('+') : '')
            + (p.rescue === 'auto' ? ', có tự cứu' : '') + (p.allowLose ? ', cho phép thua' : '');
    }).join(' · ');
    return 'Cần ' + expectLabel(sc) + ' · ' + meta.cfg.phases.length + ' giai đoạn: ' + phases
        + (meta.tension ? ' — màn dồn nhịp (có lúc đẩy lên 3 slot trở lên)' : '')
        + (meta.calm ? ' — màn nhẹ nhàng (luôn giữ tối đa 1 slot)' : '');
}

function renderScenarioPicks(containerId, prefix) {
    var box = $(containerId);
    box.innerHTML = '';
    if (containerId === 'gen-scenario-picks') renderTargetScenarioSelect();
    scenarios.forEach(function (sc, i) {
        var meta = scenarioMeta(sc);
        var valid = !!meta.cfg;
        var idAttr = prefix + '-sc-' + i;
        var dot = valid ? (effectiveExpect(sc) === 'LOSE' ? 'd-lose' : 'd-win') : 'd-err';
        var node = el('<label class="chip-check" data-tip="' + esc(scenarioTip(sc, meta)) + '">'
            + '<input type="checkbox" id="' + idAttr + '" ' + (sc.enabled && valid ? 'checked' : '') + (valid ? '' : ' disabled') + '>'
            + '<span class="c"><span class="d ' + dot + '"></span>' + esc(sc.fileName)
            + (valid ? '' : ' — lỗi') + '</span></label>');
        node.querySelector('input').addEventListener('change', function (e) {
            sc.enabled = e.target.checked;
            saveScenarios();
            renderScenarioPicks(containerId === 'gen-scenario-picks' ? 'test-scenario-picks' : 'gen-scenario-picks',
                prefix === 'gen' ? 'test' : 'gen');
        });
        box.appendChild(node);
    });
}

function gatherScenarioPayload() {
    var list = [];
    scenarios.forEach(function (sc) {
        if (!sc.enabled) return;
        var meta = scenarioMeta(sc);
        if (!meta.cfg) return;
        list.push({ name: sc.fileName, raw: meta.raw, expect: effectiveExpect(sc), calm: meta.calm, tension: meta.tension });
    });
    return list;
}

// ═════════════════ Worker ═════════════════

function startWorker(message, onProgress, onResult, onError) {
    stopWorker();
    var blob = new Blob([engineText], { type: 'application/javascript' });
    var url = URL.createObjectURL(blob);
    var worker = new Worker(url);
    activeWorker = { worker: worker, url: url };
    worker.onmessage = function (e) {
        var msg = e.data;
        if (msg.type === 'progress') onProgress(msg);
        else if (msg.type === 'result') { stopWorker(); onResult(msg.payload); }
        else if (msg.type === 'error') { stopWorker(); onError(msg.message); }
    };
    worker.onerror = function (e) { stopWorker(); onError(e.message || 'Worker gặp lỗi'); };
    message.overrides = T.Registry.overrides;
    // Một điểm chèn duy nhất, phủ cả job 'battery' lẫn 'sweep': worker luôn nhận tầm nhìn
    // hiện hành thay vì hằng số biên dịch sẵn — trừ khi job tự mang tầm nhìn (level ghi sẵn).
    message.viewport = message.viewport || readViewport();
    message.totalSlots = readTotalSlots();
    var sp = readShelfSpeed();
    message.shelfSpeed = sp.shelfSpeed;
    message.maxSpeedMultiplier = sp.maxSpeedMultiplier;
    worker.postMessage(message);
}

/** "Số free slot" (bước 3): số nguyên >= 1, sai thì 5. */
function readTotalSlots() {
    var n = Number($('vp-slots').value);
    return Number.isInteger(n) && n >= 1 ? n : 5;
}

/** "Tốc độ shelf" (> 0, sai thì 50) và "Hệ số tăng tốc cuối màn" (>= 1, sai thì 5) ở bước 3. */
function readShelfSpeed() {
    var v = Number($('vp-speed').value), m = Number($('vp-speedmul').value);
    return { shelfSpeed: isFinite(v) && v > 0 ? v : 50, maxSpeedMultiplier: isFinite(m) && m >= 1 ? m : 5 };
}

/** Thông số của một lần chạy mô phỏng, ghi vào level lúc tải (levelForDownload). */
function readSimRun() {
    var sp = readShelfSpeed();
    return { slots: readTotalSlots(), shelfSpeed: sp.shelfSpeed, maxSpeedMultiplier: sp.maxSpeedMultiplier };
}

function stopWorker() {
    if (activeWorker) {
        activeWorker.worker.terminate();
        URL.revokeObjectURL(activeWorker.url);
        activeWorker = null;
    }
}

function parseSeeds(text) {
    // Bỏ phần tử rỗng trước khi đổi số: Number('') = 0, nên "1,2," từng lén thêm seed 0.
    var seeds = String(text).split(',').map(function (s) { return s.trim(); })
        .filter(function (s) { return s !== '' && isFinite(Number(s)); }).map(Number);
    return seeds.length ? seeds : T.FIXED_SEEDS.slice();
}

// ═════════════════ Biểu đồ ═════════════════

var CHART = {
    avg: '#0e9373',
    peak: '#d97706',
    band: 'rgba(79,70,229,0.08)',
    area: 'rgba(14,147,115,0.07)',
    grid: '#eef1f6',
    label: '#98a2b3',
    death: '#d92d20',
    phase: '#dfe4ee',
    easy: 'rgba(14,147,115,0.13)',
    easyLine: '#0e9373',
    size1: '#0ea5e9',
    size2: '#7c3aed',
    size3: '#94a3b8',
};

/** sizeHist (level trộn): { 1|2|3: số box hiện ở từng đoạn 2% } — vẽ thêm dải cột chồng dưới trục x. */
function chartSVG(cfg, base, loseRuns, easyStart, sizeHist) {
    var baseH = 150, W = 560, H = baseH + (sizeHist ? 30 : 0), padL = 22, padB = 16, padT = 6, padR = 6;
    var iw = W - padL - padR, ih = baseH - padT - padB;
    var slots = readTotalSlots();
    var types = T.Registry.require('ScenarioTypes');
    if (cfg && types.scaleScenarioToSlots) cfg = types.scaleScenarioToSlots(cfg, slots);
    var x = function (p) { return padL + p * iw; };
    var y = function (v) { return padT + (1 - v / slots) * ih; };
    var parts = [];

    // Vùng thiết kế của từng giai đoạn
    if (cfg) {
        var prev = 0;
        cfg.phases.forEach(function (ph) {
            var y1 = y(ph.slotBand[1]), y0 = y(ph.slotBand[0]);
            parts.push('<rect x="' + x(prev).toFixed(1) + '" y="' + y1.toFixed(1) + '" width="' + ((ph.until - prev) * iw).toFixed(1) + '" height="' + Math.max(2, y0 - y1).toFixed(1) + '" fill="' + CHART.band + '"/>');
            parts.push('<line x1="' + x(ph.until).toFixed(1) + '" y1="' + padT + '" x2="' + x(ph.until).toFixed(1) + '" y2="' + (padT + ih) + '" stroke="' + CHART.phase + '" stroke-width="1"/>');
            if (ph.boxSizes) {
                parts.push('<text x="' + (x(prev) + 3).toFixed(1) + '" y="' + (padT + 9) + '" fill="' + CHART.label + '" font-size="9">box ' + ph.boxSizes.join('+') + '</text>');
            }
            prev = ph.until;
        });
    }
    // Cổng mở màn dễ: cho thấy đúng cái mà điểm số đang ép
    if (easyStart) {
        var ex = x(Math.min(1, easyStart.untilProgress));
        var ey = y(easyStart.maxOcc);
        parts.push('<rect x="' + padL + '" y="' + ey.toFixed(1) + '" width="' + (ex - padL).toFixed(1)
            + '" height="' + (y(0) - ey).toFixed(1) + '" fill="' + CHART.easy + '"/>');
        parts.push('<line x1="' + padL + '" y1="' + ey.toFixed(1) + '" x2="' + ex.toFixed(1) + '" y2="' + ey.toFixed(1)
            + '" stroke="' + CHART.easyLine + '" stroke-width="1.5" stroke-dasharray="2,2"/>');
    }

    // Lưới ngang 0..số free slot
    for (var v = 0; v <= slots; v++) {
        parts.push('<line x1="' + padL + '" y1="' + y(v).toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y(v).toFixed(1) + '" stroke="' + CHART.grid + '" stroke-width="1"/>');
        parts.push('<text x="' + (padL - 5) + '" y="' + (y(v) + 3).toFixed(1) + '" fill="' + CHART.label + '" font-size="9" text-anchor="end">' + v + '</text>');
    }
    [0, 0.5, 1].forEach(function (p) {
        parts.push('<text x="' + x(p).toFixed(1) + '" y="' + (baseH - 3) + '" fill="' + CHART.label + '" font-size="9" text-anchor="middle">' + (p * 100) + '%</text>');
    });

    function ptsOf(buckets) {
        var pts = [];
        buckets.forEach(function (val, i) {
            if (val === null || val === undefined) return;
            pts.push([x((i + 0.5) / buckets.length), y(Math.min(slots, val))]);
        });
        return pts;
    }
    function lineOf(pts, color, dash) {
        if (pts.length < 2) return '';
        var str = pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
        return '<polyline points="' + str + '" fill="none" stroke="' + color + '" stroke-width="2"' + (dash ? ' stroke-dasharray="5,3"' : '') + '/>';
    }

    var avgPts = ptsOf(base.avgFine);
    // Tô nhạt phần dưới đường trung bình
    if (avgPts.length >= 2) {
        var area = avgPts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); });
        area.push(avgPts[avgPts.length - 1][0].toFixed(1) + ',' + y(0).toFixed(1));
        area.push(avgPts[0][0].toFixed(1) + ',' + y(0).toFixed(1));
        parts.push('<polygon points="' + area.join(' ') + '" fill="' + CHART.area + '"/>');
    }
    parts.push(lineOf(ptsOf(base.maxFine), CHART.peak, true));
    parts.push(lineOf(avgPts, CHART.avg, false));

    // Vạch đánh dấu các lượt bị thua
    (loseRuns || []).forEach(function (r) {
        parts.push('<line x1="' + x(r.endProgress).toFixed(1) + '" y1="' + padT + '" x2="' + x(r.endProgress).toFixed(1) + '" y2="' + (padT + ih) + '" stroke="' + CHART.death + '" stroke-width="1.5" opacity="0.8"/>');
    });

    // Kích cỡ hiện: các kích cỡ có ít nhất một box trong 50 đoạn.
    var shown = sizeHist ? [1, 2, 3].filter(function (s) { return sizeHist[s].some(function (n) { return n > 0; }); }) : [];
    var sizesAt = function (i) { return shown.map(function (s) { return sizeHist[s][i] + ' box ' + s; }).join(', '); };

    // Đọc số bằng cách rê chuột: mỗi đoạn 2% một vùng trong suốt mang <title> của
    // trình duyệt. Không JS, không listener — trước đây chỉ nhìn được hình, không đọc được số.
    for (var b = 0; b < 50; b++) {
        var av = base.avgFine[b];
        var mx = base.maxFine[b];
        var txt = (b * 2) + '–' + (b * 2 + 2) + '%: '
            + (av === null || av === undefined ? 'không có lượt nào'
                : 'TB ' + av.toFixed(1) + ' · đỉnh TB ' + mx.toFixed(1) + (shown.length ? ', ' + sizesAt(b) : ''));
        parts.push('<rect x="' + x(b / 50).toFixed(1) + '" y="' + padT + '" width="' + (iw / 50).toFixed(1)
            + '" height="' + ih + '" fill="transparent"><title>' + esc(txt) + '</title></rect>');
    }

    // Dải kích cỡ box dưới trục x: mỗi đoạn một cột chồng box 1 / box 2 / box 3 từ dưới lên.
    if (sizeHist) {
        var sy = baseH + 4, sh = 22;
        var totals = [];
        for (var t = 0; t < 50; t++) totals.push(shown.reduce(function (a, s) { return a + sizeHist[s][t]; }, 0));
        var peakTotal = Math.max.apply(null, totals);
        parts.push('<line x1="' + padL + '" y1="' + (sy + sh) + '" x2="' + (W - padR) + '" y2="' + (sy + sh) + '" stroke="' + CHART.grid + '" stroke-width="1"/>');
        for (var c = 0; c < 50; c++) {
            var top = sy + sh;
            var col = '';
            shown.forEach(function (s) {
                var h = peakTotal ? sizeHist[s][c] / peakTotal * sh : 0;
                if (h <= 0) return;
                top -= h;
                col += '<rect x="' + x(c / 50).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + Math.max(1, iw / 50 - 1).toFixed(1)
                    + '" height="' + h.toFixed(1) + '" fill="' + CHART['size' + s] + '"/>';
            });
            parts.push('<g>' + col + '<rect x="' + x(c / 50).toFixed(1) + '" y="' + sy + '" width="' + (iw / 50).toFixed(1)
                + '" height="' + sh + '" fill="transparent"><title>' + esc((c * 2) + '–' + (c * 2 + 2) + '%: ' + sizesAt(c)) + '</title></rect></g>');
        }
    }

    return '<svg class="chart" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' + parts.join('') + '</svg>';
}

// ═════════════════ Hiển thị kết quả chơi thử ═════════════════

function pillOf(level) {
    var map = { pass: 'pass', fail: 'fail', warn: 'warn', info: 'info' };
    return map[level] || 'info';
}

function fmtOutcomes(outcomes) {
    return Object.keys(outcomes).map(function (k) { return k + '×' + outcomes[k]; }).join(' · ');
}

function scoreSummaryHTML(score, boxSizes) {
    var lo = boxSizes[0];
    var hi = boxSizes[boxSizes.length - 1];
    var range = function (a, b) { return a === b ? String(a) : a + '–' + b; };
    return '<div class="kv" style="margin-bottom:12px; display:flex; gap:16px; flex-wrap:wrap">'
        + '<span data-tip="Số lượt chơi thử ra đúng kết cục mà kịch bản yêu cầu, trên tổng số lượt. Màn cần thắng phải WIN, màn cần thua phải LOSE. Đây là tiêu chí xếp hạng quan trọng nhất.">Đúng kịch bản: <b>' + score.correct + '/' + score.total + '</b></span>'
        + '<span data-tip="Số lượt mà màn nhẹ nhàng (luôn giữ tối đa 1 slot) lại để slot đầy đến 4/5. Phải bằng 0 — màn dễ mà suýt thua nghĩa là board có điểm kẹt.">Màn dễ bị căng: <b>' + score.easyTouch4 + '</b></span>'
        + '<span data-tip="Số lượt mà màn dồn nhịp thật sự đẩy slot lên 4/5. Càng cao càng đúng chất nghẹt thở — miễn là cuối cùng vẫn thắng.">Màn căng đủ độ: <b>' + score.tensionTouch4 + (score.tensionMax ? '/' + score.tensionMax : '') + '</b></span>'
        + '<span data-tip="Số lần bấm trung bình để hoàn thành box đầu tiên (chế độ nhìn qua màn hình). ' + (lo === hi ? lo + '.0' : range(lo, hi)) + ' là hoàn hảo (box ' + range(lo, hi) + ' món) — không bấm thừa lần nào.">Bấm xong box đầu: <b>' + score.box1.toFixed(1) + '</b></span>'
        + '<span data-tip="Số lần bấm trung bình để hoàn thành ' + score.easyBoxes + ' box đầu (chế độ nhìn qua màn hình). ' + range(score.easyBoxes * lo, score.easyBoxes * hi) + ' là hoàn hảo (' + score.easyBoxes + ' box × ' + range(lo, hi) + ' món) — không bấm thừa lần nào.">Bấm xong ' + score.easyBoxes + ' box: <b>' + score.boxN.toFixed(1) + '</b></span>'
        + '<span data-tip="Tổng số giây máy phải đứng chờ shelf trôi vào màn hình. Càng thấp, nhịp chơi càng mượt.">Chờ băng chuyền: <b>' + score.wait.toFixed(0) + 's</b></span>'
        + '<span data-tip="Số lát 10% tiến độ còn dưới 2 item để chọn. Càng thấp đạo diễn càng còn lựa chọn.">Hết lựa chọn: <b>' + (score.thinBuckets || 0) + '</b></span>'
        + '<span data-tip="Số lát thiếu item dễ hoặc item hơi khó. Càng thấp càng tốt.">Dải item hẹp: <b>' + (score.rangeGaps || 0) + '</b></span>'
        + '<span data-tip="Độ đầy ô lệch vùng kịch bản muốn. Gần 0 là bám đúng.">Lệch kịch bản: <b>' + (score.bandRmse != null ? score.bandRmse.toFixed(2) : '-') + '</b></span>'
        + '</div>';
}

function renderBattery(container, battery, scenarioPayload, modes, boxSizes) {
    var html = [];
    html.push(scoreSummaryHTML(battery.score, boxSizes));

    battery.scenarios.forEach(function (sc) {
        var payload = scenarioPayload.find(function (p) { return p.name === sc.name; });
        var cfg = payload ? parseCfg(payload.raw) : null;
        var chartMode = sc.modes.viewport ? 'viewport' : modes[0];
        var agg = sc.modes[chartMode];
        html.push('<div class="result-block">');
        html.push('<div class="rb-head"><span class="name">' + esc(sc.name) + '</span><span class="pill ' + (sc.expect === 'LOSE' ? 'warn' : 'info') + '">cần ' + (sc.winRate ? 'thắng ' + Math.round(sc.winRate[0] * 100) + '–' + Math.round(sc.winRate[1] * 100) + '%'
            : sc.carefulWin ? 'cẩn thận thắng ≥ ' + Math.round(sc.carefulWin * 100) + '%' : sc.expect) + '</span></div>');

        modes.forEach(function (mode) {
            var verdicts = T.computeVerdicts(sc, mode, payload ? payload.raw : null, battery.score ? battery.score.easyStart : null);
            var aggM = sc.modes[mode];
            html.push('<div class="verdicts"><span class="pill neutral" data-tip="Máy chỉ thấy phần board trên màn hình — sát trải nghiệm người chơi thật.">' + mode + '</span>'
                + '<span class="kv mono" style="align-self:center">' + fmtOutcomes(aggM.outcomes) + ' · suýt đầy slot: ' + aggM.touched4 + ' lượt'
                + (boxSizes.length > 1 ? ' · Dự phòng kích cỡ: ' + aggM.sizeFallbacks + ' lần' : '')
                + (aggM.warmupTotal ? ' · <span data-tip="Trong các box đầu game buộc là box 2 (cộng qua mọi lượt chạy), bao nhiêu box thật sự là box 2. Thiếu là do item lúc đó không tách được box 2.">box 2 đầu game: ' + aggM.warmupHit + '/' + aggM.warmupTotal + '</span>' : '') + '</span>');
            verdicts.forEach(function (v) {
                html.push('<span class="pill ' + pillOf(v.level) + '">' + esc(v.text) + '</span>');
            });
            html.push('</div>');
        });

        if (agg) {
            var loseRuns = agg.runs.filter(function (r) { return r.outcome === 'LOSE'; });
            var sizeHist = boxSizes.length > 1 ? agg.sizeHist : null;
            var sizeLegend = sizeHist ? [1, 2, 3].filter(function (s) { return sizeHist[s].some(function (n) { return n > 0; }); }).map(function (s) {
                return '<span data-tip="Dải dưới biểu đồ: số box order ' + s + ' slot hiện ra ở từng đoạn 2% tiến độ, cộng qua seed gốc và mọi seed.">'
                    + '<span class="k" style="background:' + CHART['size' + s] + '"></span>box ' + s + '</span>';
            }).join('') : '';
            html.push('<div class="chart-wrap"><div class="chart-title">Độ đầy slot theo tiến độ màn (' + chartMode + ', trung bình ' + agg.runs.length + ' seed)</div>');
            html.push(chartSVG(cfg, { avgFine: agg.fineAvg, maxFine: agg.finePeak }, loseRuns, battery.score ? battery.score.easyStart : null, sizeHist));
            html.push('<div class="legend">'
                + '<span data-tip="Mức đầy slot trung bình theo tiến độ màn, lấy trung bình qua mọi seed. Lượt đã thua không tính ở các đoạn sau đó."><span class="k" style="background:' + CHART.avg + '"></span>Trung bình</span>'
                + '<span data-tip="Mức đầy cao nhất mỗi lượt chạm tới trong từng đoạn 2% tiến độ, lấy trung bình qua mọi seed."><span class="k" style="background:' + CHART.peak + '"></span>Đỉnh TB</span>'
                + '<span data-tip="Dải độ đầy mà kịch bản muốn duy trì trong từng giai đoạn — đường thực tế nên nằm gọn trong vùng này."><span class="k" style="background:rgba(79,70,229,.45)"></span>Vùng thiết kế</span>'
                + '<span data-tip="Vị trí tiến độ mà một lượt chơi bị thua (slot đầy cả 5 ô)."><span class="k" style="background:' + CHART.death + '"></span>Điểm thua</span>'
                + (battery.score && battery.score.easyStart
                    ? '<span data-tip="Cửa sổ mở màn phải giữ êm: trong vùng này đỉnh độ đầy không được vượt trần. Board vượt trần bị tụt hạng."><span class="k" style="background:' + CHART.easy + '"></span>Vùng mở màn dễ</span>'
                    : '')
                + sizeLegend
                + '<span class="kv">Rê chuột lên biểu đồ để đọc số từng đoạn 2%.</span>'
                + '</div></div>');
        }

        modes.forEach(function (mode) {
            html.push('<details><summary>Báo cáo chi tiết [' + mode + '] — cùng định dạng với sim.ts</summary><pre class="report">' + esc(T.formatScenarioReport(sc, mode)) + '</pre></details>');
        });
        html.push('<details><summary>Nhật ký thả item (seed gốc)</summary><pre class="report">' + esc((agg ? agg.base.log : []).join('\n') || '(trống)') + '</pre></details>');
        html.push('</div>');
    });

    container.innerHTML = html.join('');
}

function renderAnalyze(container, an) {
    var rows = an.perDepth.map(function (d) {
        var pc = function (n) { return d.total ? Math.round(n / d.total * 100) : 0; };
        var aabWarn = d.depth === 0 && pc(d.AAB) < 60 ? ' <span class="pill warn">lớp ngoài nên ~70%</span>' : '';
        var aaaWarn = d.AAA > 0 ? ' <span class="pill fail">có cụm 3 cùng item</span>' : '';
        var label = 'lớp ' + (d.depth + 1) + (d.depth === 0 ? ' (ngoài cùng)' : '');
        return '<tr><td>' + label + '</td><td class="num">' + d.AAA + ' (' + pc(d.AAA) + '%)' + aaaWarn + '</td><td class="num">' + d.AAB + ' (' + pc(d.AAB) + '%)' + aabWarn + '</td><td class="num">' + d.ABC + ' (' + pc(d.ABC) + '%)</td></tr>';
    }).join('');
    var copiesText = an.minCopies === an.maxCopies
        ? 'mỗi item ' + an.minCopies + ' món'
        : 'mỗi item ' + an.minCopies + '–' + an.maxCopies + ' món';
    var sizesText = '[' + an.boxSizes.join(', ') + ']';
    var minBox = an.boxSizes[0];
    var bad = an.badIds.length
        ? '<span class="pill fail">' + an.badIds.map(function (b) { return 'item ' + b.id + ' có ' + b.count + ' món'; }).join(', ') + ', không chia hết cho kích cỡ nào trong ' + sizesText + '</span>'
        : '<span class="pill pass">mọi item chia hết cho ít nhất một kích cỡ trong ' + sizesText + '</span>';
    if (an.minCopies < 3 * minBox) bad += ' <span class="pill warn">có item dưới 3 box (' + (3 * minBox) + ' món)</span>';
    if (an.perDepth.length > V3_MEASURED_LAYERS) bad += ' <span class="pill warn">' + an.perDepth.length + ' lớp — chưa đo quá ' + V3_MEASURED_LAYERS + ' lớp</span>';
    else if (an.perDepth.length >= 4) bad += ' <span class="pill warn">' + an.perDepth.length + ' lớp — chỉ board kiểu Bám pha chịu được</span>';
    container.innerHTML =
        '<div class="kv" style="display:flex; gap:14px; flex-wrap:wrap; align-items:center">'
        + '<span>' + an.shelves + ' shelf · ' + an.idCount + ' item · ' + an.totalItems + ' món · ' + copiesText + '</span>' + bad + '</div>'
        + '<table style="margin-top:8px; max-width:560px"><thead><tr><th></th>'
        + '<th data-tip="Lớp có 3 món cùng item — cụm rác giấu kín, người chơi đào ra là ôm trọn 3 món thừa. Phải bằng 0.">Cụm 3 (AAA)</th>'
        + '<th data-tip="Lớp có đúng một cặp món cùng item — mồi dễ nhìn cho người chơi. Lớp ngoài cùng nên đạt khoảng 70%.">Cặp (AAB)</th>'
        + '<th data-tip="Lớp gồm 3 item khác nhau hoàn toàn — trung tính, không phải mồi cũng không phải bẫy.">Trộn (ABC)</th>'
        + '</tr></thead><tbody>' + rows + '</tbody></table>';
}

// ═════════════════ Thẻ Tạo level ═════════════════

$('gen-seeds').value = T.FIXED_SEEDS.join(',');
$('test-seeds').value = T.FIXED_SEEDS.join(',');

// Số lô đã tạo với cùng bộ input. Nút "Tạo lô khác" chỉ tăng biến này rồi chạy lại:
// mọi input ở bước 1–4 giữ nguyên, chỉ seed dịch sang dải tiếp theo nên không lô nào
// trùng board với lô trước.
var rerollBatch = 0;
var lastRunSweep = 0;

/** % "Giữ êm tới". Engine chấm theo lát 10% (ceil) nên làm tròn LÊN bội số 10 ngay tại đây —
 *  25 nghĩa là kiểm tới 30%, và chữ báo cáo phải nói đúng 30%. */
function readEasyPct() {
    return Math.max(0, Math.min(100, Math.ceil((Number($('ez-progress').value) || 0) / 10) * 10));
}

/** Cổng "mở màn dễ" khai ở bước 5. Trần 5 = không bao giờ vượt (5 ô là thua) -> coi như tắt. */
function readEasyStart() {
    var pct = readEasyPct();
    var ceil = Math.max(0, Math.min(5, Math.round(Number($('ez-ceiling').value))));
    return (pct > 0 && ceil < 5) ? { untilProgress: pct / 100, maxOcc: ceil } : null;
}
$('ez-progress').addEventListener('change', function () { $('ez-progress').value = readEasyPct(); });

/** "Box mở màn miễn phí". 0 = không ép bộ mở màn; cột "N box" khi đó chấm N = 1. */
function readEasyBoxes() {
    return Math.max(0, Math.round(Number($('ez-boxes').value) || 0));
}

/**
 * Kiểm tra khả thi NGAY lúc nhập, thay vì để người dùng bấm "Tạo board" rồi chờ.
 * Dùng T.v3Feasibility — cùng số học với generator, đã đối chiếu 236 giá trị không lệch.
 */
/** Dòng kiểm của Bám pha, thêm câu về lỗ tutorial (chừa được hay sẽ bỏ trọn bộ). */
function syncV3Feasible() {
    syncV3FeasibleBase();
    var v = genVersion();
    var t = readTutorialOptions();
    var frame = currentFrameRaw();
    var p = readV3Params();
    if ((v !== 'v3' && v !== 'both') || !t.tutorial || !frame || p.error || readV3LayerBox().error) return;
    var holes = T.tutorialHoles(t.tutorial);
    if (!holes.length) return;
    var why = T.v3HolesFit({ boxSizes: readBoxSizes(), layerBoxSizes: p.layerBoxSizes, shareLayers: $('tpl-idrange-share').checked,
        lanePalettes: $('tpl-idrange-on').checked ? gatherLanePalettes() : null }, frame, holes);
    var host = $('v3-feasible');
    host.textContent += (host.textContent ? ' · ' : '') + (why
        ? 'Bám pha không chừa được lỗ tutorial (' + why + '), sẽ bỏ trọn bộ.'
        : 'Bám pha chừa ' + holes.length + ' lỗ tutorial.');
}

function syncV3FeasibleBase() {
    var v = genVersion();
    if (v !== 'v3' && v !== 'both') { setStatus('v3-feasible', '', ''); return; }
    var frameRaw = currentFrameRaw();
    if (!frameRaw) { setStatus('v3-feasible', '', ''); return; }

    var p = readV3Params();
    if (p.error) { setStatus('v3-feasible', p.error, 'err'); return; }
    var lb = readV3LayerBox();
    if (lb.error) { setStatus('v3-feasible', lb.error, 'err'); return; }
    var idRange = readIdRange();
    var ids = idRange.count;
    var S = readBoxSizes();
    var N = lb.sizes[0];
    // Gợi ý tính tay bên dưới giả định một kích cỡ box cho mọi lớp.
    var mixedLayers = lb.sizes.some(function (s) { return s !== N; });
    var fe = T.v3Feasibility(frameRaw, { ids: ids, minBoxes: p.minBoxes, maxBoxes: p.maxBoxes,
        depth: p.depth, aab: p.aab, palette: p.palette, boxSizes: S, layerBoxSizes: p.layerBoxSizes });

    if (fe.notV3 || fe.pairIssue || fe.boxIssue) { setStatus('v3-feasible', fe.reason, 'err'); return; }

    var laneWord = fe.axis === 'v' ? 'cột' : 'hàng';
    var slotWord = fe.axis === 'v' ? 'hàng' : 'cột';
    var layerNote = (mixedLayers ? 'Box ' + lb.sizes.join(',') + ' theo lớp · ' : 'Box ' + N + ' món · ')
        + (p.depthFromFrame ? 'số lớp theo khung: ' : 'số lớp khai riêng: ') + p.depth.join(',') + '. '
        + (Math.max.apply(null, p.depth) >= 4 ? 'Từ 4 lớp: mở màn dễ nóng hơn với người chơi hấp tấp và không nên bật'
            + ' "Dùng chung item giữa các lớp" — chạy Kiểm tra level trước khi chốt. ' : '');

    // Khoá dải id thay hẳn phép chia item theo lớp, nên số học của v3Feasibility không áp dụng:
    // hỏi đúng bộ kiểm tra khoá dải của generator.
    if ($('tpl-idrange-on').checked) {
        if (p.palette) {
            setStatus('v3-feasible', 'Không dùng đồng thời "Chia item theo lớp" và "Khoá dải id theo hàng/cột"'
                + ' — khoá theo hàng/cột tự quyết số item mỗi lớp. Hãy bỏ trống một trong hai.', 'err');
            return;
        }
        var lanePal = gatherLanePalettes();
        var why = lanePal
            ? T.v3LaneCheck(frameRaw, { lanePalettes: lanePal, ids: ids, depth: p.depth, minBoxes: p.minBoxes,
                maxBoxes: p.maxBoxes, shareLayers: $('tpl-idrange-share').checked, idOffset: idRange.min - 1,
                boxSizes: S, layerBoxSizes: p.layerBoxSizes })
            : 'chưa khai dải nào.';
        setStatus('v3-feasible', why
            ? 'Đang khoá dải id theo ' + laneWord + ' (bước 1): ' + why
            : layerNote + 'Đang khoá dải id theo ' + laneWord + ' — ' + ids + ' item chia đúng bảng ở bước 1, chạy được.',
            why ? 'err' : 'ok');
        return;
    }

    // Trần bị cắt xuống số băng chuyền là chỗ gây hiểu nhầm nhiều nhất: khai 4 mà chỉ có
    // 3 băng chuyền thì 4 không có tác dụng gì.
    var clampNote = fe.capClamped
        ? ' "Box/item tối đa" đang khai ' + p.maxBoxes + ' nhưng bị hạ xuống ' + fe.laneCount
          + ' vì khung chỉ có ' + fe.laneCount + ' ' + laneWord + ' — mỗi item chỉ được 1 hộp mỗi ' + laneWord + '.'
        : '';
    var rangeTxt = fe.minIds === null ? 'không nhận số item nào' : 'nhận ' + fe.minIds + '–' + fe.maxIds + ' item';

    if (!itemCountFixed() && fe.minIds !== null) {
        var v3Opts = function (n) {
            return T.v3Feasibility(frameRaw, { ids: n, minBoxes: p.minBoxes, maxBoxes: p.maxBoxes, depth: p.depth, aab: p.aab,
                boxSizes: S, layerBoxSizes: p.layerBoxSizes });
        };
        var ic = itemCounts(function (n) { return v3Opts(n).ok; }, genVersion() === 'v3' ? function (n) { return v3ReuseFits(v3Opts(n), ids); } : null);
        setStatus('v3-feasible', layerNote + 'Khung này ' + rangeTxt + ' với sàn ' + p.minBoxes + ' / trần ' + p.maxBoxes + ' hộp. '
            + (ic.error || (ic.reuse
                ? 'Kho ' + ids + ' id ít hơn số item khung cần: mỗi board dùng ' + ic.counts[0] + ' item, dùng lại id ở lớp khác (mọi id trong kho đều được dùng) — chạy được.'
                : 'Mỗi board bốc ' + itemCountsText(ic.counts) + ' từ kho ' + ids + ' id — chạy được.')) + clampNote,
            ic.error ? 'err' : (clampNote ? 'warn' : 'ok'));
        return;
    }

    if (fe.ok) {
        setStatus('v3-feasible', layerNote + 'Khung này ' + rangeTxt + ' với sàn ' + p.minBoxes + ' / trần '
            + p.maxBoxes + ' hộp' + (p.palette ? ' và cách chia item theo lớp đang khai' : '')
            + '. Đang khai ' + ids + ' item — chạy được.' + clampNote,
            clampNote ? 'warn' : 'ok');
        return;
    }

    var fixes = [];
    if (fe.minIds !== null && ids < fe.minIds) fixes.push('tăng dải id lên ' + fe.minIds + ' item');
    if (fe.maxIds !== null && ids > fe.maxIds) fixes.push('giảm dải id còn ' + fe.maxIds + ' item');
    if (fe.minIds === null || ids < fe.minIds) {
        // Mỗi gợi ý đều được thử lại bằng chính v3Feasibility — gợi ý suông từng khuyên những
        // cấu hình cũng hỏng nốt.
        var tryOpts = function (depth) {
            return { ids: ids, minBoxes: p.minBoxes, maxBoxes: p.maxBoxes, depth: depth, aab: p.aab, palette: p.palette,
                boxSizes: S, layerBoxSizes: p.layerBoxSizes };
        };
        // "Chia item theo lớp" gắn với số lớp hiện tại, nên chỉ gợi ý bớt lớp khi ô đó trống.
        for (var k = fe.maxDepth - 1; k >= 1 && !p.palette; k--) {
            if (T.v3Feasibility(frameRaw, tryOpts([k])).ok) {
                fixes.push('hoặc giảm "Số lớp mỗi băng chuyền" còn ' + k);
                break;
            }
        }
        var slotKey = fe.axis === 'v' ? 'posY' : 'posX';
        var slotKeys = Array.from(new Set(frameRaw.cells.map(function (c) { return c[slotKey]; })))
            .sort(function (a, b) { return a - b; });
        for (var s = slotKeys.length - 1; s >= 1; s--) {
            var sub = { cells: frameRaw.cells.filter(function (c) { return slotKeys.indexOf(c[slotKey]) < s; }) };
            if (T.v3Feasibility(sub, tryOpts(p.depth)).ok) {
                fixes.push('hoặc giảm còn ' + s + ' ' + slotWord + ' mỗi ' + laneWord);
                break;
            }
        }
        // Khung ít băng chuyền thì trần box/item bị hạ xuống số băng chuyền. Khoá dải + dùng chung
        // item bỏ được giới hạn đó vì mỗi item nằm gọn trong một hàng/cột.
        var per = Math.floor(ids / fe.laneCount);
        if (p.depth.length === 1 && per >= 3 && !p.palette && !mixedLayers && fe.laneLen !== null) {
            var needMax = Math.max(p.maxBoxes, Math.ceil(3 * fe.laneLen / N * p.depth[0] / per));
            var sr = T.v3SharedLaneRange(fe.laneLen, p.depth[0], p.minBoxes, needMax, N);
            if (sr.ok && per >= sr.lo && Math.ceil(ids / fe.laneCount) <= sr.hi) {
                fixes.push('hoặc bật "Khoá dải id theo từng ' + laneWord + '" + "Dùng chung item giữa các lớp" ở bước 1'
                    + (needMax > p.maxBoxes ? ' và đặt "Box/item tối đa" >= ' + needMax : ''));
            }
        }
    }
    setStatus('v3-feasible', 'Không sinh được board: ' + fe.reason
        + ' Khung này (' + fe.laneCount + ' ' + laneWord + ' × ' + (fe.laneLen !== null ? fe.laneLen : fe.laneLens.join('/')) + ' ' + slotWord + ' × '
        + fe.maxDepth + ' lớp = ' + fe.totalGroups + ' hộp) ' + rangeTxt + ', bạn đang khai ' + ids + '.'
        + (fixes.length ? ' Cách sửa: ' + fixes.join('; ').replace(/^hoặc /, '') + '.' : '')
        + clampNote, 'err');
}

/**
 * Đọc và kiểm đầu vào bước 1–5 của thẻ Tạo level (khung, "Số box order tối đa", tuỳ chọn board, cách sinh).
 * Báo lỗi lên statusId (mức err) và trả null; dùng chung cho "Tạo board & chấm điểm" và "Nhắm kịch bản".
 */
function readGenInputs(statusId) {
    var templateName = $('gen-template').value;
    var templateRaw = templates[templateName];
    if (!templateRaw) { setStatus(statusId, 'Chưa chọn khung level.', 'err'); return null; }
    var levelMaxBoxes = readLevelMaxBoxes();
    if (levelMaxBoxes === null) { setStatus(statusId, '"Số box order tối đa" ở bước 1 cần số nguyên ≥ 1.', 'err'); return null; }
    var warmupBoxes = readWarmupBoxes();
    if (warmupBoxes === null) { setStatus(statusId, '"Số box 2 đầu game" ở bước 1 cần số nguyên ≥ 0.', 'err'); return null; }
    var boardOptions = readBoardOptions();
    if (boardOptions.error) { setStatus(statusId, 'Bước ' + boardOptions.step + ': ' + boardOptions.error, 'err'); return null; }
    var generator = genVersion();
    var needSpread = generator === 'spread' || generator === 'both';
    var needV3 = generator === 'v3' || generator === 'both';
    var d = describeTemplate(templateRaw);
    var copies = Number($('v1-copies').value);
    var idRange = readIdRange();
    var ids = idRange.count;
    var easyBoxes = readEasyBoxes();
    var easyStart = readEasyStart();
    var paramsV1 = null, paramsV3 = null;
    var lowBoxNote = '';
    var lowCopiesNote = '';
    var lockOn = $('tpl-idrange-on').checked;
    var S = readBoxSizes();
    var N = S[0];

    // Luật data và >= N là ĐÚNG-SAI (một box ăn đúng số món của nó). ">= 3 box" chỉ là khuyến nghị
    // của docs 02, đo lại không tái hiện được, và nó chặn hết bàn nhỏ — hạ xuống cảnh báo.
    if (needSpread && (copies < N || !T.Registry.require('ScenarioTypes').isValidItemCount(copies, S))) {
        setStatus(statusId, 'Món mỗi item phải là bội của ' + S.join(' hoặc ') + ' và ít nhất ' + N + ' (một box ăn đúng '
            + S.join(' hoặc ') + ' món — "Số slot mỗi box order" ở bước 1). Số hiện tại: ' + copies + '.', 'err');
        return null;
    }
    if (needSpread && copies < 3 * N) {
        lowCopiesNote = 'Mỗi item chỉ bảo đảm ' + copies + ' món — dưới 3 box (' + (3 * N) + ' món) docs 02 khuyến nghị.'
            + ' Đo lại không thấy hỏng, nhưng hãy xem cột "Item chạm sàn" trước khi chốt board.';
    }
    // Khoá dải id chỉ chạy được trên "Bám pha băng chuyền". genV1 chia món cho item trước
    // khi biết item nằm hàng nào nên không lấp đầy từng hàng đúng dải được — nhánh đó chưa
    // bao giờ chạy được, chặn ở đây thay vì để nó cháy 20 seed.
    if (needSpread && lockOn) {
        setStatus(statusId, 'Đang bật "Khoá dải id theo từng hàng / cột" (bước 1), nhưng cách'
            + ' "Rải theo dải hàng" không hỗ trợ — nó chia số món cho từng item trước khi biết item đó'
            + ' nằm hàng nào. Hãy chọn "Bám pha băng chuyền", hoặc tắt khoá dải id.', 'err');
        return null;
    }
    if (needSpread) {
        if (!d.layers) { setStatus(statusId, 'Khung này có số lớp không đều giữa các shelf. Hãy tạo lại khung với cùng số lớp.', 'err'); return null; }
        if (d.layers >= 4) {
            setStatus(statusId, 'Khung đang chọn có ' + d.layers + ' lớp — cách "Rải theo dải hàng" từ 4 lớp phá hỏng đạo diễn.'
                + ' Hãy chọn "Bám pha băng chuyền" (chạy tới ' + V3_MAX_LAYERS + ' lớp) hoặc dùng khung 3 lớp.', 'err');
            return null;
        }
        var aabV1 = parseNumList($('v1-aab').value);
        if (!aabV1 || !aabV1.every(function (f) { return f >= 0 && f <= 1; })) {
            setStatus(statusId, '"Tỉ lệ cặp theo lớp" của cách "Rải theo dải hàng" cần các số 0..1, cách nhau bằng dấu phẩy.', 'err');
            return null;
        }
        paramsV1 = {
            shelves: d.shelves,
            layers: d.layers,
            ids: ids,
            copies: copies,
            aab: aabV1,
            boxSizes: S,
            allowImbalance: true,
            lanePalettes: gatherLanePalettes(),
            paletteAxis: d.v3Axis === 'v' ? 'v' : 'h',
        };
    }
    if (needV3) {
        if (!d.v3Axis) {
            setStatus(statusId, '“Bám pha băng chuyền” cần mọi shelf trôi cùng một trục — khung này trộn shelf trôi ngang với shelf trôi dọc. Hãy tách khung hoặc chọn “Rải theo dải hàng”.', 'err');
            return null;
        }
        var p3 = readV3Params();
        if (p3.error) { setStatus(statusId, p3.error, 'err'); return null; }
        var lb3 = readV3LayerBox();
        if (lb3.error) { setStatus(statusId, lb3.error, 'err'); return null; }
        // Trước đây chặn cứng minBoxes < 3 theo luật ">= 9 món/id" trong docs 02.
        // ĐO LẠI thì luật đó không tái hiện với cách xếp này (xem docs 04 mục 10.0v):
        // minBoxes 1/2/3 cho 99,0 / 99,3 / 99,7% — trong sai số. Chặn cứng lại có giá: nó đẩy
        // yêu cầu của khoá dải id lên laneLen >= 3*minBoxes = 9 cột. Nay chỉ cảnh báo.
        if (p3.minBoxes < 3) {
            lowBoxNote = 'Mỗi item chỉ bảo đảm ' + p3.minBoxes + ' hộp (' + (p3.minBoxes * Math.min.apply(null, lb3.sizes)) + ' món) — dưới mức'
                + ' 3 hộp mà docs 02 khuyến nghị. Đo lại thì không thấy khác biệt, nhưng hãy xem'
                + ' cột "item chạm sàn" trong bảng xếp hạng và chạy đủ seed trước khi chốt.';
        }
        var deepNote = layersNote(Math.max.apply(null, p3.depth));
        if (deepNote) lowBoxNote = (lowBoxNote ? lowBoxNote + ' ' : '') + deepNote;
        var lanePalettes = gatherLanePalettes();
        if (lockOn && !lanePalettes) {
            setStatus(statusId, 'Đang bật "Khoá dải id theo từng hàng / cột" nhưng chưa khai dải nào ở bước 1'
                + ' — hãy điền bảng, hoặc tắt khoá dải id.', 'err');
            return null;
        }
        paramsV3 = {
            ids: ids,
            depth: p3.depth,
            aab: p3.aab,
            alpha: p3.alpha,
            minBoxes: p3.minBoxes,
            maxBoxes: p3.maxBoxes,
            starters: Math.max(easyBoxes, 3),
            freeStarters: easyBoxes,
            lanePalettes: lanePalettes,
            shareLayers: $('tpl-idrange-share').checked,
            idOffset: idRange.min - 1,
            palette: p3.palette,
            boxSizes: S,
            layerBoxSizes: p3.layerBoxSizes,
        };
        if (paramsV3.lanePalettes && paramsV3.palette) {
            setStatus(statusId, 'Không dùng đồng thời "Chia item theo lớp" và "Khoá dải id theo hàng/cột"'
                + ' — khoá theo hàng tự quyết số item mỗi lớp. Hãy bỏ trống một trong hai.', 'err');
            return null;
        }
    }
    // Số item mỗi board: mọi cách xếp đang chọn phải nhận được số đó.
    var v1Slots = paramsV1 ? tutorialCapacity(d.shelves * d.layers * 3).slots : 0;
    var feV3 = function (n) {
        return T.v3Feasibility(templateRaw, { ids: n, minBoxes: paramsV3.minBoxes, maxBoxes: paramsV3.maxBoxes,
            depth: paramsV3.depth, aab: paramsV3.aab, boxSizes: S, layerBoxSizes: paramsV3.layerBoxSizes });
    };
    var ic = itemCounts(function (n) {
        return (!paramsV1 || T.v1CopiesFit(n, v1Slots, copies, S) === null) && (!paramsV3 || feV3(n).ok);
    }, paramsV3 && !paramsV1 ? function (n) { return v3ReuseFits(feV3(n), ids); } : null);
    if (ic.error) { setStatus(statusId, ic.error, 'err'); return null; }
    return {
        templateRaw: templateRaw, levelMaxBoxes: levelMaxBoxes, warmupBoxes: warmupBoxes, boardOptions: boardOptions,
        needSpread: needSpread, needV3: needV3, paramsV1: paramsV1, paramsV3: paramsV3,
        idRange: idRange, idCounts: ic.counts, easyBoxes: easyBoxes, easyStart: easyStart,
        lowBoxNote: lowBoxNote, lowCopiesNote: lowCopiesNote,
    };
}

function runSweep(batch, quick) {
    var inputs = readGenInputs('gen-status');
    if (!inputs) return;
    var templateRaw = inputs.templateRaw, levelMaxBoxes = inputs.levelMaxBoxes, boardOptions = inputs.boardOptions;
    var needSpread = inputs.needSpread, needV3 = inputs.needV3, paramsV1 = inputs.paramsV1, paramsV3 = inputs.paramsV3;
    var idRange = inputs.idRange, easyBoxes = inputs.easyBoxes, easyStart = inputs.easyStart;
    var lowBoxNote = inputs.lowBoxNote, lowCopiesNote = inputs.lowCopiesNote;
    var scenarioPayload = gatherScenarioPayload();
    if (!scenarioPayload.length) { setStatus('gen-status', 'Chưa chọn kịch bản nào.', 'err'); return; }
    var modes = ['viewport'];

    // Thử nhanh: 1 board × 1 kịch bản × 1 seed.
    // Không mô hình hoá gì thêm — vẫn là sim thật, chỉ cắt số lượt xuống ~1/300.
    if (quick) {
        scenarioPayload = scenarioPayload.slice(0, 1);
    }

    var sweep = quick ? 1 : Math.max(1, Number($('gen-sweep').value) || 1);
    lastRunSweep = sweep;
    // Lô 0 dùng đúng seed người dùng khai; lô n dùng dải seed tiếp theo, không chồng lô cũ.
    var shift = batch * sweep;
    var v1Base = Number($('v1-seed').value) + shift;
    var v3Base = Number($('v3-seed').value) + shift;
    var jobs = [];
    for (var i = 0; i < sweep; i++) {
        if (needSpread) jobs.push({ gen: 'spread', seed: v1Base + i });
        if (needV3) jobs.push({ gen: 'v3', seed: v3Base + i });
    }

    setRunning('gen', true);
    $('gen-reroll').disabled = true;
    $('gen-results-card').style.display = 'none';
    var batchNote = batch > 0
        ? 'Lô #' + (batch + 1) + ' (seed ' + (needV3 ? v3Base : v1Base) + '–' + ((needV3 ? v3Base : v1Base) + sweep - 1) + ')'
        : '';
    setStatus('gen-status', 'Đang chạy...' + (batchNote ? ' ' + batchNote : ''));

    // Chụp một lần: sim dùng đúng tầm nhìn này, và nó được ghi vào level để thẻ Kiểm tra
    // level chạy lại y như lúc tạo, kể cả khi bước 3 đã đổi hoặc đang chọn khung khác.
    var viewport = readViewport();
    var sweepRun = readSimRun(); // free slot và tốc độ shelf của lần chạy này, ghi vào level lúc tải
    var sweepOptions = {
        seeds: quick ? parseSeeds($('gen-seeds').value).slice(0, 1) : parseSeeds($('gen-seeds').value),
        modes: modes,
        patient: $('gen-player').value !== 'greedy',
        easyBoxes: Math.max(1, easyBoxes), easyStart: easyStart,
    };
    startWorker(
        {
            task: 'sweep',
            viewport: viewport,
            jobs: jobs,
            idBase: idRange.min,
            idPool: { min: idRange.min, max: idRange.max },
            idCounts: inputs.idCounts,
            levelMaxBoxes: levelMaxBoxes,
            warmupBoxes: inputs.warmupBoxes,
            boardOptions: boardOptions,
            paramsV1: paramsV1,
            paramsV3: paramsV3,
            templateRaw: templateRaw,
            scenarios: scenarioPayload,
            options: sweepOptions,
        },
        function (p) {
            $('gen-progress').style.width = (p.done / p.total * 100).toFixed(1) + '%';
            setStatus('gen-status', p.label + ' (' + p.done + '/' + p.total + ')');
        },
        function (payload) {
            setRunning('gen', false);
            $('gen-reroll').disabled = false;
            rerollBatch = batch;
            payload.boards.forEach(function (b) { b.levelJson.viewport = viewport; });
            if (quick) {
                var qs = payload.boards[0].battery.score;
                var qsc = payload.boards[0].battery.scenarios[0];
                var qrun = qsc.modes.viewport.runs[0];
                setStatus('gen-status', 'Thử nhanh (1 board · ' + qsc.name + ' · seed ' + qrun.seed + '): '
                    + qrun.outcome + ' @' + (qrun.endProgress * 100).toFixed(0) + '% · '
                    + 'chờ ' + qs.wait.toFixed(0) + 's · tap bừa ' + qrun.forcedJunk
                    + ' · bấm xong box đầu ' + qs.box1.toFixed(1)
                    + '. Đây là số ĐO THẬT trên một lượt, không phải ước lượng — chạy đủ để có thống kê.',
                    qs.wait > 120 ? 'warn' : 'ok');
            } else {
                setStatus('gen-status', 'Xong — đã chấm điểm ' + payload.boards.length + ' board, board tốt nhất xếp trên cùng.'
                    + (batch > 0 ? ' ' + batchNote + '.' : '')
                    + (lowBoxNote ? ' ' + lowBoxNote : '')
                    + (lowCopiesNote ? ' ' + lowCopiesNote : ''),
                    (lowBoxNote || lowCopiesNote) ? 'warn' : 'ok');
            }
            lastSweep = { boards: payload.boards, scenarioPayload: scenarioPayload, modes: modes, batch: batch, options: sweepOptions, run: sweepRun };
            $('gen-reroll-note').textContent = batch > 0
                ? 'Đang xem lô #' + (batch + 1) + ' — cùng input, seed ' + (needV3 ? v3Base : v1Base) + '–' + ((needV3 ? v3Base : v1Base) + sweep - 1) + '. Chưa đạt thì bấm “Tạo lô khác”.'
                : 'Lô đầu (seed ' + (needV3 ? v3Base : v1Base) + '–' + ((needV3 ? v3Base : v1Base) + sweep - 1) + '). Chưa đạt thì bấm “Tạo lô khác” — mọi input giữ nguyên, chỉ seed đổi.';
            renderSweepResults();
        },
        function (message) {
            setRunning('gen', false);
            $('gen-reroll').disabled = rerollBatch === 0 && !lastSweep;
            setStatus('gen-status', 'Lỗi: ' + message, 'err');
        }
    );
}

$('gen-run').addEventListener('click', function () {
    rerollBatch = 0;
    runSweep(0);
});

function rerollSweep() {
    runSweep(rerollBatch + 1);
}
$('gen-reroll').addEventListener('click', rerollSweep);
$('gen-quick').addEventListener('click', function () { runSweep(0, true); });
$('gen-reroll-2').addEventListener('click', rerollSweep);

$('gen-cancel').addEventListener('click', function () {
    stopWorker();
    setRunning('gen', false);
    setStatus('gen-status', 'Đã dừng.');
});

// ═════════════════ Nhắm một kịch bản (thẻ Tạo level) ═════════════════

var lastTargetPartial = null;
var TARGET_CRITERIA = { outcome: 'Đúng kết cục', band: 'Trúng band', waves: 'Đủ sóng', loseAt: 'Mốc thua' };

function targetScenario() {
    var sel = $('target-scenario');
    return sel.value === '' ? null : scenarios[Number(sel.value)];
}

/** Đổ mọi kịch bản hợp lệ vào dropdown, giữ lựa chọn cũ (theo tên file) nếu còn. */
function renderTargetScenarioSelect() {
    var sel = $('target-scenario');
    // Nhớ theo tên file (data-name), không theo chỉ số: xoá/đổi thứ tự kịch bản làm chỉ số trỏ sang kịch bản khác.
    var keepName = sel.getAttribute('data-name');
    sel.innerHTML = '';
    scenarios.forEach(function (sc, i) {
        if (!scenarioMeta(sc).cfg) return;
        var opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = sc.fileName + ' (' + expectLabel(sc) + ')';
        // Chưa chọn lần nào thì mặc định multi_waves: kịch bản mặc định của game.
        if (sc.fileName === (keepName || 'multi_waves.json')) opt.selected = true;
        sel.appendChild(opt);
    });
    rememberTargetScenario();
    renderTargetWarn();
}

function rememberTargetScenario() {
    var sc = targetScenario();
    $('target-scenario').setAttribute('data-name', sc ? sc.fileName : '');
}

function renderTargetWarn() {
    var sc = targetScenario();
    var msgs = [];
    if (sc) {
        var meta = scenarioMeta(sc);
        if (meta.cfg.pushTarget !== 'projected') {
            msgs.push('Kịch bản này chưa bật "Nhắm sóng theo độ đầy thật" (thẻ Kịch bản) — sóng có thể không thành hình.');
        }
        var plan = T.scenarioPhasePlan(meta.raw);
        if (plan && plan.windows.every(function (w) { return w.kind === 'calm'; })) msgs.push('Kịch bản không có pha sóng — board chỉ được chấm, không nắn.');
        if ((effectiveExpect(sc) === 'WIN' || effectiveExpect(sc) === 'CAREFUL') && (meta.raw.allowLose || (meta.raw.phases || []).some(function (p) { return p.allowLose; }))) {
            msgs.push('Kịch bản có pha allowLose nhưng kết cục cần WIN — director được phép đẩy tới thua nên khó đạt 95% thắng.');
        }
    }
    setStatus('target-warn', msgs.join(' '), msgs.length ? 'warn' : '');
}
$('target-scenario').addEventListener('change', function () { rememberTargetScenario(); renderTargetWarn(); });

function targetPct(v) { return (v * 100).toFixed(0) + '%'; }

/** Ô giá trị đo / ngưỡng của một chỉ tiêu. loseAt càng nhỏ càng tốt (lệch so với mốc thua của kịch bản). */
function targetCell(c) {
    var pill = '<span class="pill ' + (c.pass ? 'pass' : 'fail') + '">' + (c.pass ? 'Đạt' : 'Trượt') + '</span> ';
    if (c.key === 'loseAt') {
        var got = isFinite(c.value) ? 'lệch ' + (c.value * 100).toFixed(1) + '% tiến độ' : 'không có lượt thua';
        return pill + got + ' / ≤ ' + (c.threshold * 100).toFixed(0) + '%';
    }
    if (c.key === 'outcome' && c.info) {
        return '<span class="pill info">Chỉ ghi</span> thắng ' + targetPct(c.winRate) + ' (được thua)';
    }
    if (c.key === 'outcome' && Array.isArray(c.threshold)) {
        return pill + 'thắng ' + targetPct(c.winRate) + ' / cần ' + targetPct(c.threshold[0]) + '–' + targetPct(c.threshold[1]);
    }
    return pill + targetPct(c.value) + ' / ≥ ' + targetPct(c.threshold);
}

/** meta = { passed, rounds, partial, name, raw, expect }: name/raw là tên và nội dung kịch bản (cho tên file và biểu đồ). */
function renderTargetResult(container, best, meta) {
    var cfg = parseCfg(meta.raw);
    var plan = T.scenarioPhasePlan(meta.raw);
    var passed = best.fitness.patient.pass && best.fitness.greedy.pass;
    var title = meta.partial
        ? 'Board tốt nhất tới lúc dừng (vòng ' + (best.round + 1) + ') — ' + (passed ? 'đã đạt mọi chỉ tiêu' : 'chưa đạt mọi chỉ tiêu')
        : (meta.passed ? 'Đạt mọi chỉ tiêu sau ' + meta.rounds + ' vòng'
            : 'Chưa đạt sau ' + meta.rounds + ' vòng — đây là board gần đạt nhất');
    var html = ['<div style="margin-top:14px; font-weight:600; color:var(' + (passed ? '--good' : '--bad') + ')">' + esc(title) + '</div>'];

    var keys = best.fitness.patient.criteria.map(function (c) { return c.key; });
    var byKey = function (fit, k) { return fit.criteria.filter(function (c) { return c.key === k; })[0]; };
    html.push('<table style="margin-top:10px"><thead><tr><th>Chỉ tiêu</th><th>Cẩn thận</th><th>Hấp tấp</th></tr></thead><tbody>');
    keys.forEach(function (k) {
        var p = byKey(best.fitness.patient, k), g = byKey(best.fitness.greedy, k);
        html.push('<tr><td>' + TARGET_CRITERIA[k] + '</td><td>' + (p ? targetCell(p) : '—') + '</td><td>' + (g ? targetCell(g) : '—') + '</td></tr>');
    });
    html.push('</tbody></table>');

    var diag = T.diagnoseTarget(best, meta.raw, meta.expect);
    if (diag.length) {
        html.push('<div style="margin-top:12px; font-weight:600">Vì sao trượt và nên thử gì</div><ul style="margin:6px 0 0 18px; padding:0">');
        diag.forEach(function (d) {
            html.push('<li style="margin-bottom:6px"><b>' + TARGET_CRITERIA[d.key] + ':</b> ' + esc(d.why)
                + '<ul style="margin:2px 0 0 16px; padding:0">' + d.fixes.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul></li>');
        });
        html.push('</ul>');
    }

    [['patient', 'Cẩn thận'], ['greedy', 'Hấp tấp']].forEach(function (m) {
        var ch = best.chart[m[0]];
        html.push('<div class="chart-wrap"><div class="chart-title">Độ đầy slot theo tiến độ màn — ' + m[1] + '</div>'
            + chartSVG(cfg, { avgFine: ch.fineAvg, maxFine: ch.finePeak }, ch.loseRuns, null, null)
            + '<div class="legend"><span><span class="k" style="background:' + CHART.avg + '"></span>Trung bình</span>'
            + '<span><span class="k" style="background:' + CHART.peak + '"></span>Đỉnh TB</span>'
            + '<span><span class="k" style="background:rgba(79,70,229,.45)"></span>Vùng thiết kế</span></div></div>');
    });

    // best.intensities[i] ứng với plan.windows[i]; chỉ pha sóng có cường độ đáng nói.
    var waveNo = 0, label = {}, inten = [];
    plan.windows.forEach(function (w, i) {
        if (w.kind === 'wave') {
            waveNo++;
            label[i] = 'sóng ' + waveNo;
            inten.push(label[i] + ' = ' + (best.intensities[i] || 0).toFixed(2)
                + (best.riskSlacks && best.riskSlacks[i] ? ' (nới lọc an toàn ' + best.riskSlacks[i] + ')' : ''));
        } else if (w.kind === 'lose') label[i] = 'pha thua';
    });
    html.push('<div class="kv" style="margin-top:8px">Cường độ cuối: ' + (inten.length ? inten.join(', ') : 'không có pha sóng')
        + ' · seed board ' + best.boardSeed + '</div>');

    var notes = (best.notes || []).slice();
    if (best.report.skipped) notes.push('Có ' + best.report.skipped + ' bộ bị bỏ qua vì không nắn được.');
    best.report.unshapedWindows.forEach(function (wi) {
        var name = label[wi] || ('pha ' + (wi + 1));
        notes.push(name.charAt(0).toUpperCase() + name.slice(1) + ' chỉ rơi vào lớp cuối, không vắt được — trông vào director.');
    });
    if (notes.length) html.push('<div class="kv" style="margin-top:6px; color:var(--warn)">' + notes.map(esc).join('<br>') + '</div>');

    html.push('<div class="row" style="margin-top:12px"><button class="btn btn-primary" id="target-download" style="padding:7px 16px">Tải level</button></div>');
    container.innerHTML = html.join('');
    $('target-download').addEventListener('click', function () {
        downloadBlob('level-' + meta.name.replace(/\.json$/i, '') + '-seed' + best.boardSeed + '.json',
            JSON.stringify(levelForDownload(best.levelJson, meta.raw, targetCtx.run), null, 2));
    });
}

/**
 * Bản level để tải về: kèm kịch bản director (trường scenario; raw rỗng thì bỏ trường), tốc độ shelf và thông số
 * đã dùng khi mô phỏng (trường simulation) để game tự so với scene. run = readSimRun() của lần chạy mô phỏng.
 * Trường nào sim lấy mặc định vì level chưa có (maxBoxes = 4, tốc độ của bước 3) thì ghi đúng số đó vào level,
 * để game không tự lấy số của scene.
 */
function levelForDownload(levelJson, raw, run, tutorial) {
    var out = JSON.parse(JSON.stringify(levelJson));
    if (raw) out.scenario = raw; else delete out.scenario;
    if (out.maxBoxes === undefined) out.maxBoxes = 4;
    if (out.shelfSpeed === undefined) out.shelfSpeed = run.shelfSpeed;
    if (out.maxSpeedMultiplier === undefined) out.maxSpeedMultiplier = run.maxSpeedMultiplier;
    out.simulation = T.simulationRecord(out, run.slots, tutorial);
    return out;
}

var targetCtx = null; // { name, raw, viewport } của lần chạy gần nhất, để vẽ board dở dang khi bấm Dừng

/**
 * Các bản level của cùng input (nút Tạo bản khác): [{ best, passed, rounds, ctx }]. Bản thứ v dời seed board đi
 * v × TARGET_ROUNDS × số board, nên dải seed các bản không chồng nhau. Tạo level thì danh sách bắt đầu lại.
 */
var TARGET_ROUNDS = 8;
var targetVersions = [];
var shownVersion = -1;

function renderTargetVersions() {
    var host = $('target-versions');
    host.innerHTML = targetVersions.length < 2 ? '' : targetVersions.map(function (v, i) {
        return '<button type="button" class="btn ' + (i === shownVersion ? 'btn-primary' : 'btn-ghost') + '" data-v="' + i + '" style="padding:5px 12px"'
            + ' data-tip="Xem và tải bản này.">Bản ' + (i + 1) + ' · ' + (v.passed ? 'đạt' : 'chưa đạt') + ' · seed board ' + v.best.boardSeed + '</button>';
    }).join('');
    Array.prototype.forEach.call(host.querySelectorAll('[data-v]'), function (b) {
        b.addEventListener('click', function () { showTargetVersion(Number(b.getAttribute('data-v'))); });
    });
}

function showTargetVersion(i) {
    var v = targetVersions[i];
    shownVersion = i;
    targetCtx = v.ctx; // nút Tải level của bản đang xem đọc kịch bản, tầm nhìn, tốc độ của chính bản đó
    showTargetBest(v.best, v.passed, v.rounds, false);
    renderTargetVersions();
}

function showTargetBest(best, passed, rounds, partial) {
    best.levelJson.viewport = targetCtx.viewport; // như luồng sinh cũ: thẻ Kiểm tra level chạy lại đúng tầm nhìn
    // best.scenarioRaw: kịch bản đã dò (riskSlack từng pha) — tải level và chẩn đoán dùng đúng bản này.
    renderTargetResult($('target-results'), best, { passed: passed, rounds: rounds, partial: partial, name: targetCtx.name, raw: best.scenarioRaw || targetCtx.raw, expect: targetCtx.expect });
}

/** more = true: thêm một bản vào danh sách (Tạo bản khác); false: bắt đầu danh sách mới (Tạo level). */
function runTarget(more) {
    if (genVersion() === 'both') {
        setStatus('target-status', 'Tạo level cần một cách xếp — chọn "Bám pha băng chuyền" hoặc "Rải theo dải hàng" ở bước 4.', 'err');
        return;
    }
    var inputs = readGenInputs('target-status');
    if (!inputs) return;
    var sc = targetScenario();
    if (!sc) { setStatus('target-status', 'Chưa chọn kịch bản nào.', 'err'); return; }
    var meta = scenarioMeta(sc);
    var viewport = readViewport();
    if (!more) { targetVersions = []; shownVersion = -1; renderTargetVersions(); }
    var version = targetVersions.length;
    var boards = Number($('gen-sweep').value) || 5;
    var label = 'Bản ' + (version + 1) + ': ';
    targetCtx = { name: sc.fileName, raw: meta.raw, viewport: viewport, expect: effectiveExpect(sc), run: readSimRun() };
    lastTargetPartial = null;
    $('target-results').innerHTML = '';
    setRunning('target', true);
    $('target-more').disabled = true;
    $('target-progress').style.width = '0%';
    setStatus('target-status', 'Đang chạy...');
    startWorker(
        {
            task: 'target',
            viewport: viewport,
            templateRaw: inputs.templateRaw,
            gen: genVersion(),
            paramsV3: inputs.paramsV3,
            paramsV1: inputs.paramsV1,
            boardOptions: inputs.boardOptions,
            idBase: inputs.idRange.min,
            idPool: { min: inputs.idRange.min, max: inputs.idRange.max },
            idCounts: inputs.idCounts,
            levelMaxBoxes: inputs.levelMaxBoxes,
            warmupBoxes: inputs.warmupBoxes,
            scenario: { name: sc.fileName, raw: meta.raw, expect: effectiveExpect(sc) },
            seeds: parseSeeds($('gen-seeds').value),
            boards: boards,
            maxRounds: TARGET_ROUNDS,
            baseSeed: Number($('v3-seed').value) + version * TARGET_ROUNDS * boards,
            easyBoxes: inputs.easyBoxes,
        },
        function (p) {
            $('target-progress').style.width = (p.done / p.total * 100).toFixed(1) + '%';
            setStatus('target-status', label + p.label + ' (' + p.done + '/' + p.total + ')');
            if (p.partial) lastTargetPartial = p.partial;
        },
        function (payload) {
            setRunning('target', false);
            lastTargetPartial = null;
            targetVersions.push({ best: payload.best, passed: payload.passed, rounds: payload.rounds, ctx: targetCtx });
            showTargetVersion(targetVersions.length - 1);
            $('target-more').disabled = false;
            setStatus('target-status', label + (payload.passed
                ? 'xong — đạt mọi chỉ tiêu sau ' + payload.rounds + ' vòng.'
                : 'xong — chưa đạt sau ' + payload.rounds + ' vòng, đang hiện board gần đạt nhất.'), payload.passed ? 'ok' : 'warn');
        },
        function (message) {
            setRunning('target', false);
            $('target-more').disabled = targetVersions.length === 0;
            setStatus('target-status', 'Lỗi: ' + message, 'err');
        }
    );
}

// ═════════════════ Kiểm tra trước khi tạo level ═════════════════
// Gom mọi lỗi và cảnh báo của bước 1–5 về một bảng ngay trên nút Tạo level. Lỗi chặn lấy từ đúng hàm runTarget
// dùng (readGenInputs, chạy với dòng trạng thái ẩn); lỗi và cảnh báo khác lấy từ dòng trạng thái của từng bước,
// vốn đã ghi cách sửa. Mỗi dòng có nút đưa tới chỗ cần sửa.

var CHECK_SOURCES = [
    ['tpl-status', 1], ['tpl-idrange-status', 1], ['tpl-box-status', 1], ['bo-status', 2],
    ['vp-status', 3], ['v3-feasible', 4], ['bo-empty-status', 4], ['target-warn', 5],
];

/** [{ level: 'err'|'warn', step, text, anchor }] của trạng thái hiện tại. */
function collectTargetChecks() {
    var out = [];
    if (genVersion() === 'both') {
        out.push({ level: 'err', step: 4, text: 'Tạo level cần một cách xếp. Sửa: chọn "Bám pha băng chuyền" hoặc "Rải theo dải hàng" ở bước 4.', anchor: 'v3-feasible' });
    } else if (!readGenInputs('target-check-probe')) {
        out.push({ level: 'err', step: null, text: $('target-check-probe').textContent, anchor: null });
    }
    if (!targetScenario()) out.push({ level: 'err', step: 5, text: 'Chưa chọn kịch bản. Sửa: chọn ở ô Kịch bản cần nhắm, hoặc thêm kịch bản ở thẻ Kịch bản.', anchor: 'target-scenario' });
    CHECK_SOURCES.forEach(function (src) {
        var node = $(src[0]);
        var level = node.classList.contains('err') ? 'err' : (node.classList.contains('warn') ? 'warn' : null);
        var text = node.textContent.trim();
        if (!level || !text) return;
        if (out.some(function (o) { return o.text === text; })) return; // lỗi chặn trùng dòng trạng thái của bước
        out.push({ level: level, step: src[1], text: text, anchor: src[0] });
    });
    // Lỗi chặn từ readGenInputs thường là chính lỗi một bước đã báo (câu chữ khác): bước nào đã báo lỗi thì bỏ dòng này,
    // giữ dòng của bước vì có nút Đi tới.
    if (out.some(function (o) { return o.level === 'err' && o.anchor && o.anchor !== 'target-scenario'; })) {
        out = out.filter(function (o) { return o.anchor !== null; });
    }
    // Lỗi chặn từ readGenInputs có dạng "Bước N: …" thì lấy số bước; không thì để trống.
    out.forEach(function (o) {
        var m = o.step === null && /^Bước (\d)/.exec(o.text);
        if (m) o.step = Number(m[1]);
    });
    return out;
}

function renderTargetCheck() {
    var items = collectTargetChecks();
    var errs = items.filter(function (o) { return o.level === 'err'; }).length;
    var warns = items.length - errs;
    var head = errs
        ? '<b style="color:var(--bad)">Chưa tạo được level: ' + errs + ' lỗi cần sửa' + (warns ? ', ' + warns + ' cảnh báo' : '') + '</b>'
        : (warns ? '<b style="color:var(--warn)">Tạo được level, có ' + warns + ' cảnh báo nên xem</b>'
            : '<b style="color:var(--good)">Sẵn sàng tạo level</b>');
    var rows = items.map(function (o, i) {
        return '<li style="margin:4px 0"><span class="pill ' + (o.level === 'err' ? 'fail' : 'warn') + '">' + (o.level === 'err' ? 'Lỗi' : 'Cảnh báo') + '</span> '
            + (o.step ? '<b>Bước ' + o.step + ':</b> ' : '') + esc(o.text.replace(/^Bước \d:\s*/, ''))
            + (o.anchor ? ' <button type="button" class="btn btn-ghost" data-goto="' + i + '" style="padding:2px 10px; font-size:12px">Đi tới</button>' : '')
            + '</li>';
    }).join('');
    // Còn lỗi thì khoá nút Tạo level ngay (không đợi bấm mới báo); đang chạy thì setRunning giữ nút.
    if (!$('target-run').classList.contains('loading')) $('target-run').disabled = errs > 0;
    var host = $('target-check');
    host.innerHTML = head + (rows ? '<ul style="margin:6px 0 0 0; padding-left:0; list-style:none">' + rows + '</ul>' : '');
    Array.prototype.forEach.call(host.querySelectorAll('[data-goto]'), function (b) {
        b.addEventListener('click', function () {
            var node = $(items[Number(b.getAttribute('data-goto'))].anchor);
            var card = node.closest('.card') || node;
            node.scrollIntoView({ block: 'center' });
            card.style.outline = '2px solid var(--warn)';
            setTimeout(function () { card.style.outline = ''; }, 1500);
        });
    });
}

// Các ô khác cập nhật dòng trạng thái trong handler của chúng; kiểm sau đó một nhịp và gom nhiều lần gõ thành một.
var targetCheckTimer = null;
function scheduleTargetCheck() {
    clearTimeout(targetCheckTimer);
    targetCheckTimer = setTimeout(renderTargetCheck, 250);
}
['input', 'change', 'click'].forEach(function (ev) { $('tab-generate').addEventListener(ev, scheduleTargetCheck); });

$('target-run').addEventListener('click', function () { runTarget(false); });

// Chế độ cơ bản (P3): ẩn các ô .adv; nhớ lựa chọn trong trình duyệt.
(function () {
    var box = $('basic-mode');
    try { box.checked = localStorage.getItem('ld-basic-mode') === '1'; } catch (e) { /* không có storage: mặc định tắt */ }
    var apply = function () {
        document.body.classList.toggle('basic', box.checked);
        try { localStorage.setItem('ld-basic-mode', box.checked ? '1' : '0'); } catch (e) { /* bỏ qua */ }
    };
    box.addEventListener('change', apply);
    apply();
})();
$('target-more').addEventListener('click', function () { runTarget(true); });

$('target-cancel').addEventListener('click', function () {
    stopWorker();
    setRunning('target', false);
    $('target-more').disabled = targetVersions.length === 0;
    if (lastTargetPartial) {
        showTargetBest(lastTargetPartial, false, 0, true);
        setStatus('target-status', 'Đã dừng — đang hiện board tốt nhất tới lúc dừng.');
    } else {
        setStatus('target-status', 'Đã dừng.');
    }
});

function genTag(gen) {
    // 'vis'/'v1' là tên cũ, còn xuất hiện nếu người dùng mở lại payload cũ.
    var color = gen === 'v3' ? 'blue' : 'green';
    var label = gen === 'v3' ? 'bám pha' : (gen === 'spread' ? 'dải hàng' : gen);
    return '<span class="tag ' + color + '">' + label + '</span>';
}

function renderSweepResults() {
    $('gen-results-card').style.display = '';
    var boards = lastSweep.boards;
    var headBoxN = boards.length ? boards[0].battery.score.easyBoxes : 3;
    var rows = boards.map(function (b, i) {
        var s = b.battery.score;
        var aab0 = b.analyze.perDepth.length ? Math.round(b.analyze.perDepth[0].AAB / Math.max(1, b.analyze.perDepth[0].total) * 100) : 0;
        // Bao nhiêu item chỉ có đúng sàn hộp — tín hiệu thật, thay cho việc chặn ô nhập.
        var cntById = {};
        b.levelJson.cells.forEach(function (c) {
            c.itemsLayer.forEach(function (L) {
                L.items.forEach(function (id) { if (id) cntById[id] = (cntById[id] || 0) + 1; });
            });
        });
        var allCnt = Object.keys(cntById).map(function (k) { return cntById[k]; });
        var floorCnt = allCnt.length ? Math.min.apply(null, allCnt) : 0;
        var atFloor = allCnt.filter(function (x) { return x === floorCnt; }).length;
        var boxN = T.levelBoxSizes(b.levelJson)[0];
        return '<tr class="selectable" data-i="' + i + '">'
            + '<td class="num">' + (i === 0 ? '<span class="tag violet" style="margin-right:6px">TOP</span>' : '') + 'seed ' + b.boardSeed + (b.seedUsed !== b.boardSeed ? ' <span class="kv">(thay thế: ' + b.seedUsed + ')</span>' : '')
            + boardOptionsLines(b).map(function (line) { return '<div class="kv">' + esc(line) + '</div>'; }).join('') + '</td>'
            + '<td>' + genTag(b.generator) + '</td>'
            + '<td class="num"><b>' + s.correct + '/' + s.total + '</b></td>'
            + '<td class="num">' + s.easyTouch4 + '</td>'
            + '<td class="num">' + s.tensionTouch4 + (s.tensionMax ? '/' + s.tensionMax : '') + '</td>'
            + '<td class="num">' + (s.thinBuckets || 0) + '</td>'
            + '<td class="num">' + (s.rangeGaps || 0) + '</td>'
            + '<td class="num">' + (s.bandRmse != null ? s.bandRmse.toFixed(2) : '-') + '</td>'
            + '<td class="num' + ((s.easyBreach || 0) > 0 ? ' bad' : '') + '">' + (s.easyBreach || 0) + '</td>'
            + '<td class="num">' + s.boxN.toFixed(1) + '</td>'
            + '<td class="num">' + s.wait.toFixed(0) + '</td>'
            + '<td class="num">' + aab0 + '%</td>'
            + '<td class="num' + (floorCnt < boxN ? ' bad' : (floorCnt < 3 * boxN ? ' soft' : '')) + '">' + atFloor + '×' + floorCnt + '</td>'
            + '</tr>';
    }).join('');
    $('gen-ranking').innerHTML = '<table><thead><tr>'
        + '<th data-tip="Seed dùng để tạo board.">Board</th>'
        + '<th>Cách xếp</th>'
        + '<th data-tip="Số lượt ra đúng kết cục kịch bản.">Đạt</th>'
        + '<th data-tip="Màn nhẹ mà suýt đầy slot — phải bằng 0.">Màn dễ</th>'
        + '<th data-tip="Màn khó thật sự chạm 4/5 slot.">Màn căng</th>'
        + '<th data-tip="Số lát còn dưới 2 item để chọn. Càng thấp càng tốt.">Hết lựa chọn</th>'
        + '<th data-tip="Số lát thiếu item dễ hoặc item hơi khó.">Dải hẹp</th>'
        + '<th data-tip="Độ đầy ô lệch vùng kịch bản. Gần 0 là tốt.">Lệch kịch bản</th>'
        + '<th data-tip="Số lát trong cửa sổ mở màn có đỉnh độ đầy vượt trần đã đặt. Phải bằng 0.">Vỡ mở màn</th>'
        + '<th data-tip="Số lần bấm để xong N box đầu (N = ô &quot;box mở màn&quot;).">' + headBoxN + ' box</th>'
        + '<th>Chờ (s)</th>'
        + '<th>Cặp lớp ngoài</th>'
        + '<th data-tip="Số loại chỉ có ít món nhất và số món đó, vd &quot;6×6&quot; = 6 loại chỉ có 6 món. Loại ít món ít ảnh hưởng tới độ khó (đã đo). Vàng: dưới 3 box; đỏ: dưới 1 box — đỏ thì nên xem lại.">Item chạm sàn</th>'
        + '</tr></thead><tbody>' + rows + '</tbody></table>';
    $('gen-ranking').querySelectorAll('tr.selectable').forEach(function (tr) {
        tr.addEventListener('click', function () {
            $('gen-ranking').querySelectorAll('tr').forEach(function (t) { t.classList.remove('selected'); });
            tr.classList.add('selected');
            renderBoardDetail(Number(tr.dataset.i));
        });
    });
    var first = $('gen-ranking').querySelector('tr.selectable');
    if (first) { first.classList.add('selected'); renderBoardDetail(0); }
}

function renderBoardDetail(index) {
    var b = lastSweep.boards[index];
    var container = $('gen-detail');
    container.innerHTML = '';

    var head = el('<div class="row" style="align-items:center; margin-bottom:10px">'
        + '<h3 style="margin:0">Board seed ' + b.boardSeed + '</h3>' + genTag(b.generator)
        + (b.seedUsed !== b.boardSeed ? '<span class="kv">seed thay thế: ' + b.seedUsed + '</span>' : '')
        + '<div class="flexspace"></div>'
        + '<label class="kv" style="display:flex; align-items:center; gap:6px" data-tip="Kịch bản ghi vào trường scenario của file level. Game dùng kịch bản này thay cho localScenario của scene, nên chọn đúng kịch bản board vừa đạt. Không gắn = game dùng kịch bản của scene.">Gắn kịch bản'
        + '<select class="bd-scenario"><option value="">Không gắn</option>'
        + lastSweep.scenarioPayload.map(function (sc, i) { return '<option value="' + i + '">' + esc(sc.name) + '</option>'; }).join('')
        + '</select></label>'
        + '<button class="btn btn-ghost bd-edit" style="padding:7px 16px" data-tip="Mở trình sửa: đặt 0 (bỏ trọn bộ), đổi chỗ, đặt id, chọn món tay chỉ và box tutorial.">Sửa board</button>'
        + '<button class="btn btn-primary bd-download" style="padding:7px 16px" data-tip="Tải file level .json của board này — đúng định dạng của tool level, dùng được ngay trong game.">'
        + '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>'
        + 'Tải file level</button></div>');
    var downloadBtn = head.querySelector('.bd-download');
    var scenarioSel = head.querySelector('.bd-scenario');
    // Chỉ một kịch bản thì gắn sẵn; nhiều kịch bản thì để người dùng chọn, tránh gắn nhầm.
    if (lastSweep.scenarioPayload.length === 1) scenarioSel.value = '0';
    downloadBtn.addEventListener('click', function () {
        var d = describeTemplate(b.levelJson);
        var sc = scenarioSel.value === '' ? null : lastSweep.scenarioPayload[Number(scenarioSel.value)];
        downloadBlob('level-' + d.cols + 'x' + d.rows + '-' + b.generator + '-seed' + b.seedUsed + '.json',
            JSON.stringify(levelForDownload(b.levelJson, sc && sc.raw, lastSweep.run), null, 2));
    });
    container.appendChild(head);
    var optLines = boardOptionsLines(b);
    if (optLines.length) container.appendChild(el('<div class="kv" style="margin:8px 0">' + optLines.map(esc).join('<br>') + '</div>'));

    var editedNote = el('<div class="row" style="align-items:center; margin:8px 0; display:none">'
        + '<span class="kv" style="color:var(--warn)">Board đã sửa — điểm và biểu đồ bên dưới là của bản trước khi sửa.</span>'
        + '<button type="button" class="btn btn-ghost bd-rerun" style="padding:4px 12px">Chạy thử lại</button><span class="kv bd-rerun-status"></span></div>');
    var rerunBtn = editedNote.querySelector('.bd-rerun');
    var editorHost = el('<div class="params-panel" style="margin:8px 0; display:none"></div>');
    container.appendChild(editedNote);
    container.appendChild(editorHost);
    var syncEdited = function () {
        var bad = T.validateBoard(b.levelJson).length > 0;
        downloadBtn.disabled = bad;
        rerunBtn.disabled = bad;
        editedNote.style.display = b.edited ? '' : 'none';
    };
    head.querySelector('.bd-edit').addEventListener('click', function () {
        b.editorOpen = !b.editorOpen;
        renderBoardDetail(index);
    });
    if (b.editorOpen) {
        editorHost.style.display = '';
        mountBoardEditor(editorHost, b.levelJson, function () {
            b.edited = true;
            renderAnalyze(anDiv, T.analyzeLevel(b.levelJson));
            syncEdited();
        });
    }
    rerunBtn.addEventListener('click', function () {
        var tut = T.levelTutorialSpec(b.levelJson);
        rerunBtn.disabled = true;
        startWorker(
            {
                task: 'battery', levelRaw: b.levelJson, tutorial: tut.spec || [], tutorialId: tut.tutorialId,
                viewport: fileViewport(b.levelJson), scenarios: lastSweep.scenarioPayload, options: lastSweep.options,
            },
            function (p) { editedNote.querySelector('.bd-rerun-status').textContent = p.label + ' (' + p.done + '/' + p.total + ')'; },
            function (payload) {
                b.battery = payload.battery;
                b.analyze = payload.analyze;
                b.edited = false;
                renderBoardDetail(index);
            },
            function (message) { editedNote.querySelector('.bd-rerun-status').textContent = 'Lỗi: ' + message; rerunBtn.disabled = false; }
        );
    });

    var anDiv = document.createElement('div');
    anDiv.style.margin = '10px 0';
    renderAnalyze(anDiv, b.edited ? T.analyzeLevel(b.levelJson) : b.analyze);
    container.appendChild(anDiv);
    syncEdited();

    if (b.report) {
        var rep = b.report;
        var laneWord = rep.axis === 'v' ? 'cột' : 'hàng';
        container.appendChild(el('<div class="kv" style="margin:8px 0" data-tip="Số liệu của cách Bám pha. Nguyên bộ cạnh nhau: bộ trôi vào màn là gom được ngay. Độ phủ màn hình: khả năng lúc nào cũng thấy đủ một bộ của mỗi loại. Càng cao người chơi càng ít phải chờ.">Bám pha · khung '
            + (rep.axis === 'v' ? 'dọc' : 'ngang') + ' ' + rep.lanes + ' băng chuyền × ' + (rep.laneLen !== null && rep.laneLen !== undefined ? rep.laneLen : (rep.laneLens || []).join('/')) + ' shelf: '
            + rep.totalGroups + ' bộ · nguyên bộ nằm cạnh nhau: ' + rep.local + '/' + rep.totalGroups
            + ' (' + Math.round(rep.local / rep.totalGroups * 100) + '%) · độ phủ màn hình trung bình: ' + (rep.avgCov * 100).toFixed(0) + '%'
            + ' (lớp ngoài: ' + (rep.covDepth0 * 100).toFixed(0) + '%) · thấp nhất: '
            + rep.worst.map(function (w) { return 'item ' + w.id + ' ' + (w.cov * 100).toFixed(0) + '%'; }).join(', ')
            + ' · bộ mở màn: ' + rep.starterIds.join(', ')
            + (rep.beforeBoardOptions ? ' (tính trước khi áp tutorial và ô trống)' : '') + '</div>'));
        // Băng chuyền khuất vĩnh viễn vẫn có thể cho độ phủ cao (item nào cũng có bộ ở
        // băng chuyền khác), nhưng món nằm trong đó thì không bao giờ nhặt được.
        if (rep.hiddenLanes > 0) {
            container.appendChild(el('<div class="kv" style="margin:8px 0; color:var(--bad)">Cảnh báo: '
                + rep.hiddenLanes + '/' + rep.lanes + ' ' + laneWord + ' nằm ngoài bề ngang màn hình nên không bao giờ hiện ra — món trong đó không thể nhặt, board này sẽ kẹt dù độ phủ trông vẫn cao. Hãy giảm số ' + laneWord + ' hoặc giảm độ giãn cột khi tạo khung.</div>'));
        }
    }

    var batDiv = document.createElement('div');
    renderBattery(batDiv, b.battery, lastSweep.scenarioPayload, lastSweep.modes, T.levelBoxSizes(b.levelJson));
    container.appendChild(batDiv);
}

// ═════════════════ Trình sửa board ═════════════════

function idColor(id) { return 'hsl(' + ((id * 47) % 360) + ', 65%, 78%)'; }

/**
 * Trình sửa board (spec 7.4): lưới shelf, các lớp của shelf đang chọn, menu từng ô, hoàn tác theo nhóm,
 * bảng tutorial và dải lỗi validateBoard. Sửa ngay trên raw (giữ nguyên object), gọi onChange(raw) sau
 * mỗi thao tác. Trả { refresh, problems }.
 */
function mountBoardEditor(container, raw, onChange) {
    var state = { cell: null, menu: null, swapFrom: null, undo: [], groups: [], msg: '' };
    container.innerHTML = '<div class="preview-wrap be-grid"></div><div class="be-layers"></div><div class="be-menu row"></div>'
        + '<div class="be-tut kv" style="margin-top:8px"></div>'
        + '<div class="row" style="margin-top:8px; align-items:center"><button type="button" class="btn btn-ghost be-undo">Hoàn tác</button>'
        + '<span class="kv be-msg"></span></div><div class="statusline be-problems"></div>';
    var q = function (sel) { return container.querySelector(sel); };
    var at = function (p) { return raw.cells[p.cell].itemsLayer[p.depth].items[p.slot]; };
    var clone = function () { return JSON.parse(JSON.stringify(raw)); };

    function replaceRaw(next) {
        Object.keys(raw).forEach(function (key) { delete raw[key]; });
        Object.assign(raw, next);
    }
    function apply(next, group) {
        state.undo.push(JSON.stringify(raw));
        replaceRaw(next);
        if (group) state.groups.push(group);
        state.menu = null;
        state.msg = '';
        onChange(raw);
        render();
    }
    function fail(msg) { state.msg = msg; state.menu = null; render(); }
    /** Nhóm "Đặt 0" chứa ô p mà mọi ô của nhóm vẫn còn trống. */
    function groupAt(p) {
        var key = T.slotKey(p);
        for (var i = state.groups.length - 1; i >= 0; i--) {
            var g = state.groups[i];
            if (g.some(function (e) { return T.slotKey(e.pos) === key; }) && g.every(function (e) { return !at(e.pos); })) return g;
        }
        return null;
    }
    function tutorialRefs() { return raw.tutorial && Array.isArray(raw.tutorial.tutorialBoxes) ? raw.tutorial.tutorialBoxes : []; }
    // File làm tay có thể thiếu goods/boxSize hoặc có box sai định dạng: đọc mềm, chuẩn hoá khi sửa.
    function goodsOf(box) { return box && Array.isArray(box.goods) ? box.goods : []; }
    function boxSizeOf(box) { return box && typeof box.boxSize === 'number' ? box.boxSize : 0; }
    function editableBox(next, i) {
        var b = next.tutorial.tutorialBoxes[i];
        next.tutorial.tutorialBoxes[i] = { goods: goodsOf(b), boxSize: boxSizeOf(b) };
        return next.tutorial.tutorialBoxes[i];
    }

    function onSlot(p) {
        if (state.swapFrom) {
            var a = state.swapFrom;
            state.swapFrom = null;
            var sw = T.swapSlots(raw, a, p);
            return sw.error ? fail(sw.error) : apply(sw.raw);
        }
        if (!at(p)) {
            var g = groupAt(p);
            if (g) {
                var next = clone();
                g.forEach(function (e) { next.cells[e.pos.cell].itemsLayer[e.pos.depth].items[e.pos.slot] = e.id; });
                return apply(next);
            }
        }
        state.menu = p;
        render();
    }

    function menuActions(p) {
        var v = at(p);
        var order = T.gameShelfOrder(raw);
        var ref = { shelfIndex: order.indexOf(p.cell), goodsIndex: p.slot };
        var sameRef = function (r) { return r.shelfIndex === ref.shelfIndex && r.goodsIndex === ref.goodsIndex; };
        var acts = [];
        if (v) acts.push(['Đặt 0', function () {
            var r = T.setEmpty(raw, p, T.tutorialProtectedKeys(raw));
            return r.error ? fail(r.error) : apply(r.raw, r.removed.map(function (q2) { return { pos: q2, id: v }; }));
        }]);
        acts.push(['Đổi chỗ', function () { state.swapFrom = p; state.menu = null; state.msg = 'Bấm ô thứ hai (shelf nào cũng được) để đổi chỗ.'; render(); }]);
        acts.push(['Đặt id…', function () {
            var s = prompt('Id mới cho ô này (số nguyên ≥ 1):', v || '');
            if (s === null) return;
            var r = T.setItemId(raw, p, Number(s));
            return r.error ? fail(r.error) : apply(r.raw);
        }]);
        if (p.depth === 0 && v) {
            acts.push(['Làm món tay chỉ', function () {
                var next = clone();
                var boxes = next.tutorial && Array.isArray(next.tutorial.tutorialBoxes) ? next.tutorial.tutorialBoxes : [];
                next.tutorial = { tutShelfIndex: ref.shelfIndex, indexTutGoods: p.slot, tutorialBoxes: boxes };
                apply(next);
            }]);
            tutorialRefs().forEach(function (box, i) {
                if (goodsOf(box).some(sameRef)) return;
                acts.push(['Thêm vào box tutorial ' + (i + 1), function () {
                    var next = clone();
                    editableBox(next, i).goods.push(ref);
                    apply(next);
                }]);
            });
        }
        if (tutorialRefs().some(function (box) { return goodsOf(box).some(sameRef); })) {
            acts.push(['Bỏ khỏi box tutorial', function () {
                var next = clone();
                next.tutorial.tutorialBoxes.forEach(function (box, i) {
                    var e = editableBox(next, i);
                    e.goods = e.goods.filter(function (r) { return !sameRef(r); });
                });
                apply(next);
            }]);
        }
        return acts;
    }

    function renderTutorialPanel(order) {
        var host = q('.be-tut');
        if (!raw.tutorial) {
            host.innerHTML = 'Chưa có tutorial. Chọn một món ở lớp ngoài rồi bấm "Làm món tay chỉ".';
            return;
        }
        var t = raw.tutorial;
        var handCell = order[t.tutShelfIndex];
        var handId = handCell === undefined ? 0 : at({ cell: handCell, depth: 0, slot: t.indexTutGoods });
        var html = '<b>Tutorial</b>: tay chỉ shelf ' + t.tutShelfIndex + ' ô ' + t.indexTutGoods + ' (item ' + (handId || 'trống') + ')';
        tutorialRefs().forEach(function (box, i) {
            html += '<div style="margin-top:4px">Box tutorial ' + (i + 1) + ': kích cỡ <select data-box="' + i + '">'
                + [0, 1, 2, 3].map(function (s) { return '<option value="' + s + '"' + (boxSizeOf(box) === s ? ' selected' : '') + '>' + (s || 'tự chọn') + '</option>'; }).join('')
                + '</select> · món đặt sẵn: ' + (goodsOf(box).length ? goodsOf(box).map(function (r, j) {
                    return 'shelf ' + r.shelfIndex + ' ô ' + r.goodsIndex + ' <button type="button" class="btn btn-ghost be-unref" data-box="' + i + '" data-ref="' + j + '" style="padding:1px 6px">bỏ</button>';
                }).join(', ') : 'không có') + '</div>';
        });
        html += '<div class="row" style="margin-top:6px"><button type="button" class="btn btn-ghost be-addbox">Thêm box tutorial</button>'
            + '<button type="button" class="btn btn-ghost danger be-deltut">Bỏ tutorial</button></div>';
        host.innerHTML = html;
        host.querySelectorAll('select[data-box]').forEach(function (sel) {
            sel.addEventListener('change', function () {
                var next = clone();
                editableBox(next, Number(sel.dataset.box)).boxSize = Number(sel.value);
                apply(next);
            });
        });
        host.querySelectorAll('.be-unref').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var next = clone();
                editableBox(next, Number(btn.dataset.box)).goods.splice(Number(btn.dataset.ref), 1);
                apply(next);
            });
        });
        q('.be-addbox').addEventListener('click', function () {
            var next = clone();
            next.tutorial.tutorialBoxes = (Array.isArray(next.tutorial.tutorialBoxes) ? next.tutorial.tutorialBoxes : []).concat([{ goods: [], boxSize: 0 }]);
            apply(next);
        });
        q('.be-deltut').addEventListener('click', function () {
            var next = clone();
            delete next.tutorial;
            apply(next);
        });
    }

    function render() {
        var order = T.gameShelfOrder(raw);
        var p = T.framePreview(raw, 0);
        var L = previewLayout(p);
        var tutCell = raw.tutorial ? order[raw.tutorial.tutShelfIndex] : -1;
        var rects = p.cells.map(function (c, i) {
            var picked = i === state.cell;
            var fill = picked ? '#f59e0b' : (c.visible ? PV.visFill : PV.offFill);
            var stroke = i === tutCell ? '#b45309' : (c.visible ? PV.visStroke : PV.offStroke);
            return '<rect data-cell="' + i + '" x="' + (L.X(c.x) - L.cw * L.k / 2).toFixed(1) + '" y="' + (L.Y(c.y) - L.ch * L.k / 2).toFixed(1)
                + '" width="' + (L.cw * L.k).toFixed(1) + '" height="' + (L.ch * L.k).toFixed(1) + '" rx="2.5" fill="' + fill
                + '" stroke="' + stroke + '" stroke-width="' + (i === tutCell ? 2.5 : 1) + '" style="cursor:pointer"><title>Shelf '
                + order.indexOf(i) + ' (posX ' + raw.cells[i].posX + ', posY ' + raw.cells[i].posY + ')</title></rect>';
        }).join('');
        q('.be-grid').innerHTML = '<svg viewBox="0 0 ' + PV.W + ' ' + L.H.toFixed(0) + '" width="' + PV.W + '" height="' + L.H.toFixed(0) + '">' + rects + '</svg>';
        q('.be-grid').querySelectorAll('rect[data-cell]').forEach(function (r) {
            r.addEventListener('click', function () { state.cell = Number(r.getAttribute('data-cell')); state.menu = null; render(); });
        });

        var layersHost = q('.be-layers');
        if (state.cell === null) layersHost.innerHTML = '<div class="kv">Bấm một shelf trên lưới để xem và sửa các lớp của nó.</div>';
        else {
            var prot = new Set(T.tutorialProtectedKeys(raw));
            layersHost.innerHTML = '<div class="kv" style="margin:6px 0">Shelf ' + order.indexOf(state.cell) + ' (posX ' + raw.cells[state.cell].posX
                + ', posY ' + raw.cells[state.cell].posY + '), lớp ngoài trên cùng:</div>'
                + raw.cells[state.cell].itemsLayer.map(function (layer, d) {
                    return '<div class="row" style="align-items:center; margin-bottom:4px"><span class="kv" style="width:52px">Lớp ' + (d + 1) + '</span>'
                        + layer.items.map(function (v, s) {
                            var pos = { cell: state.cell, depth: d, slot: s };
                            var key = T.slotKey(pos);
                            var cls = 'be-slot' + (prot.has(key) ? ' prot' : '') + (state.swapFrom && T.slotKey(state.swapFrom) === key ? ' swap' : '')
                                + (state.menu && T.slotKey(state.menu) === key ? ' sel' : '');
                            return '<button type="button" class="' + cls + '" data-d="' + d + '" data-s="' + s + '"'
                                + (v ? ' style="background:' + idColor(v) + '"' : '') + '>' + (v || '·') + '</button>';
                        }).join('') + '</div>';
                }).join('');
            layersHost.querySelectorAll('.be-slot').forEach(function (btn) {
                btn.addEventListener('click', function () { onSlot({ cell: state.cell, depth: Number(btn.dataset.d), slot: Number(btn.dataset.s) }); });
            });
        }

        var menuHost = q('.be-menu');
        menuHost.innerHTML = '';
        if (state.menu) {
            menuActions(state.menu).forEach(function (a) {
                var btn = el('<button type="button" class="btn btn-ghost" style="padding:4px 10px">' + esc(a[0]) + '</button>');
                btn.addEventListener('click', a[1]);
                menuHost.appendChild(btn);
            });
        }
        renderTutorialPanel(order);
        var probs = T.validateBoard(raw);
        q('.be-problems').className = 'statusline be-problems ' + (probs.length ? 'err' : 'ok');
        q('.be-problems').innerHTML = probs.length ? probs.map(esc).join('<br>') : 'Board hợp lệ.';
        q('.be-undo').disabled = !state.undo.length;
        q('.be-msg').textContent = state.msg;
    }

    q('.be-undo').addEventListener('click', function () {
        if (!state.undo.length) return;
        replaceRaw(JSON.parse(state.undo.pop()));
        state.menu = null;
        state.swapFrom = null;
        state.msg = '';
        onChange(raw);
        render();
    });
    render();
    return { refresh: render, problems: function () { return T.validateBoard(raw); } };
}

// ═════════════════ Thẻ Kiểm tra level ═════════════════

/** Tầm nhìn tool ghi vào level lúc tạo (game không đọc field này). Thiếu/hỏng = null. */
function fileViewport(json) {
    var v = json.viewport;
    return (v && Number(v.halfX) > 0 && Number(v.halfY) > 0) ? v : null;
}

function setTestLevel(name, json) {
    json = JSON.parse(JSON.stringify(json));      // trình sửa sửa ngay trên object này; khung mẫu dùng chung phải giữ nguyên
    testLevel = { name: name, json: json };
    lastTestSim = null;
    var d = describeTemplate(json);
    var vp = fileViewport(json);
    var an = T.analyzeLevel(json);
    var sizesText = json.boxSizes === undefined && json.boxSize === undefined
        ? 'file không ghi, game coi là [3]'
        : (an.boxSizes.length === 1 ? 'đồng nhất ' + an.boxSizes[0] : 'trộn ' + an.boxSizes.join('+'));
    var maxBoxesText = an.maxBoxes !== null
        ? '<b>' + an.maxBoxes + '</b>'
        : (json.maxBoxes === undefined ? 'file không ghi' : 'ghi sai') + ': game dùng mọi vị trí box của scene, tool chạy với 4';
    $('test-level-info').innerHTML = 'Đang kiểm tra: <b>' + esc(name) + '</b> — ' + d.shelves + ' shelf (' + d.cols + '×' + d.rows + '), ' + d.layersText + ' lớp, box <b>' + sizesText + '</b>'
        + (vp
            ? ', tầm nhìn <b>' + (vp.cols || '?') + ' cột × ' + (vp.rows || '?') + ' hàng</b> (ghi trong file)'
            : '<br>File không ghi tầm nhìn — chế độ nhìn qua màn hình dùng bước 3 của thẻ Tạo level, tính theo khung đang chọn bên đó.')
        + '<br>Số box order tối đa: ' + maxBoxesText
        + (an.warmupBoxes ? ' · <b>' + an.warmupBoxes + '</b> box 2 đầu game' : '')
        + an.boxSizeWarnings.concat(an.maxBoxWarnings, an.warmupWarnings, T.levelTutorialSpec(json).warnings).map(function (w) {
            return '<br><span style="color:var(--warn)">' + esc(w) + '</span>';
        }).join('');
    // Ô Box tutorial theo file mới: chuỗi của file trước trỏ vào shelf của file trước.
    var tut = T.levelTutorialSpec(json);
    $('test-tutorial').value = tut.spec ? T.formatTutorialSpec(tut.spec) : '';
    $('test-warmup-boxes').value = typeof json.warmupBoxes === 'number' ? json.warmupBoxes : 0;
    $('test-opening').value = Array.isArray(json.openingBoxes)
        ? json.openingBoxes.map(function (b) { return (b && b.id) + '/' + (b && b.size); }).join(', ') : '';
    renderOpeningInfo();
    testHadTutorial = !!json.tutorial;
    var anDiv = $('test-analyze');
    renderAnalyze(anDiv, an);
    renderTutorialInfo();
    $('test-editor').style.display = '';
    testEditor = mountBoardEditor($('test-editor'), json, onTestLevelEdited);
    syncTestEdits();
}

function onTestLevelEdited(raw) {
    var tut = T.levelTutorialSpec(raw);
    if (raw.tutorial && tut.spec) $('test-tutorial').value = T.formatTutorialSpec(tut.spec);
    else if (testHadTutorial && !raw.tutorial) $('test-tutorial').value = '';
    testHadTutorial = !!raw.tutorial;
    renderAnalyze($('test-analyze'), T.analyzeLevel(raw));
    renderTutorialInfo();
    syncTestEdits();
}

/** Board còn lỗi validateBoard thì khoá chạy thử và tải file. */
function syncTestEdits() {
    var bad = !testLevel || T.validateBoard(testLevel.json).length > 0;
    $('test-run').disabled = bad;
    $('test-download').disabled = bad;
}

function renderTutorialInfo() {
    var info = $('test-tutorial-info');
    var config = T.parseTutorialSpec($('test-tutorial').value);
    if (!config) {
        info.innerHTML = '<span style="color:var(--bad)">Sai cú pháp — mỗi món ghi shelf:ô, các món cách nhau dấu phẩy, các box cách nhau dấu chấm phẩy; thêm /1, /2 hoặc /3 sau một box để chọn kích cỡ.</span>';
        return;
    }
    if (!testLevel || !config.length) {
        info.innerHTML = '';
        return;
    }
    var res = T.resolveTutorialBoxes(testLevel.json, config, T.levelTutorialSpec(testLevel.json).tutorialId);
    info.innerHTML = res.boxes.map(function (b) {
        var where = b.refs.map(function (r, i) {
            var c = testLevel.json.cells[b.cells[i]];
            return 'shelf ' + r.shelf + ' ô ' + r.goods + ' (posX ' + c.posX + ', posY ' + c.posY + ')';
        }).join(', ');
        return 'Box tutorial ' + (b.position + 1) + ': item <b>' + b.id + '</b>, đặt sẵn ' + b.cells.length + '/' + b.size + ' món — ' + esc(where);
    }).concat(res.problems.map(function (p) {
        return '<span style="color:var(--warn)">' + esc(p) + '</span>';
    })).join('<br>');
}

$('test-tutorial').addEventListener('input', function () {
    var spec = T.parseTutorialSpec($('test-tutorial').value);
    if (spec && testLevel && testLevel.json.tutorial) {
        testLevel.json.tutorial.tutorialBoxes = spec.map(function (b) {
            return { goods: b.refs.map(function (r) { return { shelfIndex: r.shelf, goodsIndex: r.goods }; }), boxSize: b.boxSize };
        });
        if (testEditor) testEditor.refresh();
        syncTestEdits();
    }
    renderTutorialInfo();
});

$('test-warmup-boxes').addEventListener('input', function () {
    if (!testLevel) return;
    var n = Number(this.value);
    if (!Number.isInteger(n) || n < 0) return;
    if (n) testLevel.json.warmupBoxes = n;
    else delete testLevel.json.warmupBoxes;
});

/** "11/3, 25/2" -> [{ id: 11, size: 3 }, { id: 25, size: 2 }]; trống -> []; sai cú pháp -> null. */
function parseOpeningText(txt) {
    var s = String(txt).trim();
    if (!s) return [];
    var out = [];
    var ok = s.split(',').every(function (part) {
        var m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(part);
        if (m) out.push({ id: Number(m[1]), size: Number(m[2]) });
        return !!m;
    });
    return ok ? out : null;
}

function renderOpeningInfo() {
    var info = $('test-opening-info');
    var list = parseOpeningText($('test-opening').value);
    if (list === null) { info.innerHTML = '<span style="color:var(--bad)">Sai cú pháp — mỗi box ghi id/kích cỡ, cách nhau dấu phẩy.</span>'; return; }
    if (!testLevel || !list.length) { info.innerHTML = ''; return; }
    var types = T.Registry.require('ScenarioTypes');
    if (!types.parseLevelOpeningBoxes) { info.innerHTML = '<span style="color:var(--warn)">ScenarioTypes.ts đang nạp ở thẻ Code game chưa có openingBoxes.</span>'; return; }
    var parsed = types.parseLevelOpeningBoxes({ openingBoxes: list }, T.analyzeLevel(testLevel.json).boxSizes);
    info.innerHTML = parsed.warnings.map(function (w) { return '<span style="color:var(--warn)">' + esc(w) + '</span>'; }).join('<br>');
}

$('test-opening').addEventListener('input', function () {
    var list = parseOpeningText(this.value);
    if (testLevel && list) {
        if (list.length) testLevel.json.openingBoxes = list;
        else delete testLevel.json.openingBoxes;
    }
    renderOpeningInfo();
});

$('test-download').addEventListener('click', function () {
    if (!testLevel) return;
    // Chưa chạy thử thì không có thông số mô phỏng để ghi: giữ nguyên trường simulation của file (nếu có).
    var out = lastTestSim ? levelForDownload(testLevel.json, testLevel.json.scenario, lastTestSim.run, lastTestSim.tutorial) : testLevel.json;
    downloadBlob(testLevel.name.replace(/\.json$/i, '') + '-sua.json', JSON.stringify(out, null, 2));
});

setupDropzone($('test-drop'), function (files) {
    var f = files[0];
    try {
        var raw = JSON.parse(f.text);
        if (!Array.isArray(raw.cells)) throw new Error('thiếu mảng cells');
        setTestLevel(f.name, raw);
    } catch (e) {
        alert('File không phải file level hợp lệ: ' + e.message);
    }
});

$('test-load-embedded').addEventListener('click', function () {
    var name = $('test-embedded').value;
    if (name && templates[name]) setTestLevel(name, templates[name]);
});

$('test-run').addEventListener('click', function () {
    if (!testLevel) return;
    var scenarioPayload = gatherScenarioPayload();
    if (!scenarioPayload.length) { setStatus('test-status', 'Chưa chọn kịch bản nào.', 'err'); return; }
    var modes = ['viewport'];
    var tutorial = T.parseTutorialSpec($('test-tutorial').value);
    if (!tutorial) { setStatus('test-status', 'Ô box tutorial sai cú pháp.', 'err'); return; }

    var testSim = {
        run: readSimRun(),
        tutorial: testLevel.json.tutorial !== undefined
            || T.resolveTutorialBoxes(testLevel.json, tutorial, T.levelTutorialSpec(testLevel.json).tutorialId).boxes.length > 0,
    };
    setRunning('test', true);
    $('test-results-card').style.display = 'none';
    setStatus('test-status', 'Đang chạy...');

    startWorker(
        {
            task: 'battery',
            levelRaw: testLevel.json,
            tutorial: tutorial,
            tutorialId: T.levelTutorialSpec(testLevel.json).tutorialId,
            viewport: fileViewport(testLevel.json),
            scenarios: scenarioPayload,
            options: {
                seeds: parseSeeds($('test-seeds').value), modes: modes,
                patient: $('test-player').value !== 'greedy',
                // Tiêu chí "mở màn dễ" là tiêu chí chấm, không phải tham số sinh board,
                // nên thẻ này dùng chung giá trị khai ở thẻ Tạo level (bước 5).
                easyBoxes: Math.max(1, readEasyBoxes()),
                easyStart: readEasyStart(),
            },
        },
        function (p) {
            $('test-progress').style.width = (p.done / p.total * 100).toFixed(1) + '%';
            setStatus('test-status', p.label + ' (' + p.done + '/' + p.total + ')');
        },
        function (payload) {
            setRunning('test', false);
            syncTestEdits();
            setStatus('test-status', 'Xong.', 'ok');
            lastTestSim = testSim;
            lastBattery = { battery: payload.battery, scenarioPayload: scenarioPayload, modes: modes };
            $('test-results-card').style.display = '';
            renderBattery($('test-results'), payload.battery, scenarioPayload, modes, T.levelBoxSizes(testLevel.json));
        },
        function (message) {
            setRunning('test', false);
            syncTestEdits();
            setStatus('test-status', 'Lỗi: ' + message, 'err');
        }
    );
});

$('test-cancel').addEventListener('click', function () {
    stopWorker();
    setRunning('test', false);
    syncTestEdits();
    setStatus('test-status', 'Đã dừng.');
});

// ═════════════════ Thẻ Kịch bản ═════════════════

/** Gán (hoặc xoá, nếu value === undefined) một trường của kịch bản rồi ghi lại JSON. JSON sai cú pháp thì bỏ qua. */
function setScenarioField(sc, key, value) {
    var obj;
    try { obj = JSON.parse(sc.text); } catch (e) { return; }
    if (!obj || typeof obj !== 'object') return;
    if (value === undefined) delete obj[key]; else obj[key] = value;
    sc.text = JSON.stringify(obj, null, 2);
    saveScenarios();
}

function refreshScenarioViews() {
    renderScenarioList();
    renderScenarioPicks('gen-scenario-picks', 'gen');
    renderScenarioPicks('test-scenario-picks', 'test');
}

var PUSH_REMINDER = 'Sửa ở đây chỉ lưu trong trình duyệt. Muốn game dùng: bấm Xuất kịch bản đang bật, chép file vào tools/src/scenarios rồi build (build tự chép sang assets/Datas/Scenarios), hoặc tải level từ tool (level mang theo kịch bản). Kịch bản thắng bật cờ này có thể thua ~0–10% lượt.';

function renderScenarioList() {
    var list = $('scenario-list');
    list.innerHTML = '';
    scenarios.forEach(function (sc, i) {
        var meta = scenarioMeta(sc);
        var wr = meta.raw ? T.scenarioWinRate(meta.raw) : null;
        var summary;
        if (meta.cfg) {
            summary = meta.cfg.phases.map(function (p) {
                return 'đến ' + Math.round(p.until * 100) + '%: ' + p.slotBand[0] + '–' + p.slotBand[1] + ' slot' + (p.boxSizes ? ', box ' + p.boxSizes.join('+') : '') + (p.rescue === 'auto' ? ' +tự cứu' : '') + (p.allowLose ? ' +cho thua' : '');
            }).join('  ·  ');
            if (meta.cfg.pushTarget === 'projected') summary += '  ·  +nhắm sóng thật';
            if (meta.cfg.loseAt !== undefined) summary += '  ·  thua ở ' + Math.round(meta.cfg.loseAt * 100) + '%' + (meta.cfg.steerLoseAt ? ' (chặn thua sớm)' : '');
            if (meta.cfg.slots !== undefined && meta.cfg.slots !== 5) summary += '  ·  viết cho ' + meta.cfg.slots + ' slot';
            if (wr) summary += '  ·  cần thắng ' + Math.round(wr[0] * 100) + '–' + Math.round(wr[1] * 100) + '% lượt';
        } else {
            summary = 'Nội dung JSON không hợp lệ hoặc đang tắt (enabled=false)';
        }
        var card = el('<div class="card scenario-card">'
            + '<div class="head">'
            + '<span class="name">' + esc(sc.fileName) + '</span>'
            + (sc.custom ? '<span class="pill info">thêm ngoài</span>' : '<span class="pill pass">kịch bản mẫu</span>')
            + '<span class="pill ' + (meta.cfg ? 'pass' : 'fail') + '">' + (meta.cfg ? 'hợp lệ' : 'lỗi') + '</span>'
            + '<div class="flexspace"></div>'
            + '<label class="kv" data-tip="Director đẩy sóng theo độ đầy khay thật thay vì đỉnh dự phòng (trường pushTarget). Bật thì sóng rõ hơn hẳn, đổi lại kịch bản thắng có thể thua vài lượt. Nên bật (mọi kịch bản mẫu đều bật)."><input type="checkbox" data-role="push"' + (meta.cfg && meta.cfg.pushTarget === 'projected' ? ' checked' : '') + (meta.cfg ? '' : ' disabled') + '> Nhắm sóng theo độ đầy thật</label>'
            + '<label class="kv" data-tip="Mốc tiến độ màn (1–99%) mà kịch bản thua muốn người chơi thua. Để trống nếu không đặt.">Mốc thua <input type="number" data-role="loseat" min="1" max="99" step="1" style="width:64px"' + (meta.cfg && meta.cfg.loseAt !== undefined ? ' value="' + Math.round(meta.cfg.loseAt * 100) + '"' : '') + (meta.cfg ? '' : ' disabled') + '> %</label>'
            + '<label class="kv" data-tip="Trước Mốc thua director vẫn giữ an toàn, từ mốc mới cho thua (trường steerLoseAt). Người chơi thua sát mốc thay vì sớm hơn. Bật cho mọi kịch bản có Mốc thua."><input type="checkbox" data-role="steerlose"' + (meta.cfg && meta.cfg.steerLoseAt ? ' checked' : '') + (meta.cfg && meta.cfg.loseAt !== undefined ? '' : ' disabled') + '> Chặn thua trước mốc</label>'
            + '<label class="kv" data-tip="Số free slot mà các band của kịch bản được viết cho (trường slots, để trống = 5). Scene có số slot khác thì band và rescueTriggerAt được quy đổi theo tỉ lệ.">Viết cho <input type="number" data-role="slots" min="1" max="20" step="1" style="width:56px" placeholder="5"' + (meta.cfg && meta.cfg.slots !== undefined && meta.cfg.slots !== 5 ? ' value="' + meta.cfg.slots + '"' : '') + (meta.cfg ? '' : ' disabled') + '> slot</label>'
            + '<label class="kv" data-tip="Khoảng tỉ lệ thắng mong muốn, vd 40-60 (trường winRate, chỉ tool đọc). Dùng cho kịch bản cho thua ở các sóng để thắng thua ngẫu nhiên. Để trống để chấm theo Kết cục cần đạt.">Tỉ lệ thắng <input type="text" data-role="winrate" placeholder="vd 40-60" style="width:70px"' + (wr ? ' value="' + Math.round(wr[0] * 100) + '-' + Math.round(wr[1] * 100) + '"' : '') + (meta.cfg ? '' : ' disabled') + '> %</label>'
            + '<label class="kv" data-tip="Kết cục màn này phải đạt khi chấm: WIN hoặc LOSE (tool đoán theo tên file, _lose là thua). Kịch bản có Tỉ lệ thắng hoặc carefulWin thì ô này không dùng.">Kết cục cần đạt:</label> <select data-role="expect"' + (wr ? ' disabled' : '') + '><option value="WIN"' + (sc.expect === 'WIN' ? ' selected' : '') + '>WIN</option><option value="LOSE"' + (sc.expect === 'LOSE' ? ' selected' : '') + '>LOSE</option></select>'
            + (sc.custom ? '<button class="btn btn-ghost danger" style="padding:6px 14px" data-role="del">Xoá</button>' : '')
            + '</div>'
            + '<div class="kv mono small" style="margin:6px 0" data-tip="Tóm tắt các giai đoạn: mốc tiến độ, dải slot muốn giữ; +tự cứu nghĩa là hệ thống tự gỡ khi sắp đầy, +cho thua nghĩa là giai đoạn này được phép để thua.">' + esc(summary) + '</div>'
            + '<details><summary>Sửa nội dung JSON</summary><textarea rows="12" spellcheck="false">' + esc(sc.text) + '</textarea><div class="statusline" data-role="err"></div></details>'
            + '</div>');
        card.querySelector('textarea').addEventListener('input', function (e) {
            sc.text = e.target.value;
            var errNode = card.querySelector('[data-role=err]');
            try {
                var raw = JSON.parse(sc.text);
                var cfg = parseCfg(raw);
                if (!cfg) { errNode.textContent = 'JSON đọc được nhưng parseScenarioConfig từ chối — kiểm tra enabled và phases.'; errNode.className = 'statusline err'; }
                else { errNode.textContent = 'Hợp lệ: ' + cfg.phases.length + ' giai đoạn.'; errNode.className = 'statusline ok'; }
            } catch (err) {
                errNode.textContent = 'JSON sai cú pháp: ' + err.message;
                errNode.className = 'statusline err';
            }
            saveScenarios();
            renderScenarioPicks('gen-scenario-picks', 'gen');
            renderScenarioPicks('test-scenario-picks', 'test');
        });
        card.querySelector('[data-role=push]').addEventListener('change', function (e) {
            var on = e.target.checked;
            setScenarioField(sc, 'pushTarget', on ? 'projected' : undefined);
            refreshScenarioViews();
            if (on && scenarioMeta(sc).raw) { // JSON sai cú pháp thì không ghi được, không nhắc. Nhắc ngay trên thẻ vừa vẽ lại; ô báo lỗi nằm trong <details> nên mở ra cho thấy
                var fresh = $('scenario-list').children[i];
                var note = fresh.querySelector('[data-role=err]');
                note.textContent = PUSH_REMINDER;
                note.className = 'statusline warn';
                fresh.querySelector('details').open = true;
            }
        });
        card.querySelector('[data-role=loseat]').addEventListener('change', function (e) {
            var s = e.target.value.trim(), n = Number(s);
            if (s === '') setScenarioField(sc, 'loseAt', undefined);
            else if (n >= 1 && n <= 99) setScenarioField(sc, 'loseAt', n / 100);
            refreshScenarioViews(); // nhập ngoài 1–99 thì không ghi, vẽ lại trả ô về giá trị cũ
        });
        card.querySelector('[data-role=steerlose]').addEventListener('change', function (e) {
            setScenarioField(sc, 'steerLoseAt', e.target.checked ? true : undefined);
            refreshScenarioViews();
        });
        card.querySelector('[data-role=slots]').addEventListener('change', function (e) {
            var s = e.target.value.trim(), n = Number(s);
            if (s === '' || n === 5) setScenarioField(sc, 'slots', undefined);
            else if (Number.isInteger(n) && n >= 1) setScenarioField(sc, 'slots', n);
            refreshScenarioViews();
        });
        card.querySelector('[data-role=winrate]').addEventListener('change', function (e) {
            var m = /^\s*(\d{1,3})\s*[-–]\s*(\d{1,3})\s*$/.exec(e.target.value);
            if (e.target.value.trim() === '') setScenarioField(sc, 'winRate', undefined);
            else if (m && Number(m[1]) <= Number(m[2]) && Number(m[2]) <= 100) setScenarioField(sc, 'winRate', [Number(m[1]) / 100, Number(m[2]) / 100]);
            refreshScenarioViews(); // sai cú pháp thì không ghi, vẽ lại trả ô về giá trị cũ
            renderTargetScenarioSelect();
        });
        card.querySelector('[data-role=expect]').addEventListener('change', function (e) {
            sc.expect = e.target.value;
            saveScenarios();
            renderScenarioPicks('gen-scenario-picks', 'gen');
            renderScenarioPicks('test-scenario-picks', 'test');
        });
        var delBtn = card.querySelector('[data-role=del]');
        if (delBtn) {
            delBtn.addEventListener('click', function () {
                scenarios.splice(i, 1);
                saveScenarios();
                renderScenarioList();
                renderScenarioPicks('gen-scenario-picks', 'gen');
                renderScenarioPicks('test-scenario-picks', 'test');
            });
        }
        list.appendChild(card);
    });
}

// Kịch bản từ đường cong độ khó (P3): dịch bằng T.scenarioFromCurve rồi thêm như kịch bản tự tạo.
$('curve-add').addEventListener('click', function () {
    var name = 'curve_' + (scenarios.filter(function (s) { return s.custom; }).length + 1) + '.json';
    var raw;
    try { raw = T.scenarioFromCurve($('curve-text').value, name.replace('.json', '')); } catch (e) {
        setStatus('curve-status', e.message, 'err');
        return;
    }
    scenarios.push({ fileName: name, text: JSON.stringify(raw, null, 2), enabled: true, expect: raw.carefulWin ? 'WIN' : 'LOSE', custom: true });
    saveScenarios();
    renderScenarioList();
    renderScenarioPicks('gen-scenario-picks', 'gen');
    renderScenarioPicks('test-scenario-picks', 'test');
    setStatus('curve-status', 'Đã thêm ' + name + ' (' + raw.phases.length + ' pha).', 'ok');
});

$('scenario-add').addEventListener('click', function () {
    var name = 'custom_' + (scenarios.filter(function (s) { return s.custom; }).length + 1) + '.json';
    scenarios.push({
        fileName: name,
        text: JSON.stringify({
            enabled: true, name: name.replace('.json', ''), seed: 12345,
            rescueTriggerAt: 4, rescueBudget: 2, allowLose: false,
            phases: [
                { until: 0.3, slotBand: [0, 1], rescue: 'off' },
                { until: 0.7, slotBand: [2, 3], rescue: 'off' },
                { until: 1.0, slotBand: [0, 2], rescue: 'auto' },
            ],
        }, null, 2),
        enabled: true, expect: 'WIN', custom: true,
    });
    saveScenarios();
    renderScenarioList();
    renderScenarioPicks('gen-scenario-picks', 'gen');
    renderScenarioPicks('test-scenario-picks', 'test');
});

// Xuất từng kịch bản thành .json rời — chép ngược về tools/src/scenarios/ được ngay.
$('scenario-export').addEventListener('click', function () {
    var picked = scenarios.filter(function (s) { return s.enabled; });
    if (!picked.length) { alert('Chưa bật kịch bản nào để xuất.'); return; }
    picked.forEach(function (s) { downloadBlob(s.fileName, s.text); });
});

$('scenario-reset').addEventListener('click', function () {
    scenarios = scenarios.filter(function (s) { return s.custom; });
    Object.keys(presetScenarios).forEach(function (name) {
        scenarios.unshift({ fileName: name, text: JSON.stringify(presetScenarios[name], null, 2), enabled: true, expect: defaultExpect(name), custom: false });
    });
    saveScenarios();
    renderScenarioList();
    renderScenarioPicks('gen-scenario-picks', 'gen');
    renderScenarioPicks('test-scenario-picks', 'test');
});

setupDropzone($('scenario-drop'), function (files) {
    files.forEach(function (f) {
        try {
            JSON.parse(f.text);
        } catch (e) {
            alert('File ' + f.name + ' không phải JSON: ' + e.message);
            return;
        }
        var existing = scenarios.find(function (s) { return s.fileName === f.name; });
        if (existing) {
            existing.text = f.text;
        } else {
            scenarios.push({ fileName: f.name, text: f.text, enabled: true, expect: defaultExpect(f.name), custom: true });
        }
    });
    saveScenarios();
    renderScenarioList();
    renderScenarioPicks('gen-scenario-picks', 'gen');
    renderScenarioPicks('test-scenario-picks', 'test');
});

// ═════════════════ Thẻ Code game ═════════════════

function renderModuleTable() {
    var tbody = $('module-table');
    tbody.innerHTML = '';
    MODULE_NAMES.forEach(function (name) {
        var ov = T.Registry.overrides[name];
        // <tr> phải được parse trong ngữ cảnh bảng, nếu đưa vào div sẽ bị trình duyệt loại bỏ
        var holder = document.createElement('tbody');
        holder.innerHTML = '<tr><td>' + name + '.ts</td><td>'
            + (ov
                ? '<span class="pill warn">đã thay</span> <span class="kv">' + esc(ov.fileName) + ' · ' + esc((ov.loadedAt || '').replace('T', ' ').slice(0, 19)) + '</span>'
                : '<span class="pill pass">bản gốc</span> <span class="kv">nhúng ngày ' + T.SNAPSHOT.date + '</span>')
            + '</td><td>' + (ov ? '<button class="btn btn-ghost danger" style="padding:5px 12px; font-size:12px">Gỡ, dùng bản gốc</button>' : '') + '</td></tr>';
        var row = holder.firstElementChild;
        var btn = row.querySelector('button');
        if (btn) {
            btn.addEventListener('click', function () {
                T.Registry.clearOverride(name);
                saveOverrides();
                renderModuleTable();
                renderStamp();
                setStatus('code-status', 'Đã gỡ bản thay thế của ' + name + ' — quay về bản gốc.', 'ok');
            });
        }
        tbody.appendChild(row);
    });
}

var tsLoadPromise = null;
function ensureTsCompiler() {
    if (window.ts && window.ts.transpileModule) return Promise.resolve(window.ts);
    if (tsLoadPromise) return tsLoadPromise;
    var urls = [
        'https://cdn.jsdelivr.net/npm/typescript@5.5.4/lib/typescript.js',
        'https://unpkg.com/typescript@5.5.4/lib/typescript.js',
    ];
    tsLoadPromise = new Promise(function (resolve, reject) {
        var tryNext = function (i) {
            if (i >= urls.length) {
                tsLoadPromise = null;
                reject(new Error('Không tải được trình dịch TypeScript — lần đầu cần có mạng. Có thể thả file .js đã dịch sẵn thay thế.'));
                return;
            }
            var s = document.createElement('script');
            s.src = urls[i];
            s.onload = function () {
                if (window.ts && window.ts.transpileModule) resolve(window.ts);
                else tryNext(i + 1);
            };
            s.onerror = function () { tryNext(i + 1); };
            document.head.appendChild(s);
        };
        tryNext(0);
    });
    return tsLoadPromise;
}

setupDropzone($('code-drop'), function (files) {
    var jobs = files.map(function (f) {
        var base = f.name.replace(/\.(ts|js)$/, '');
        if (MODULE_NAMES.indexOf(base) < 0) {
            return Promise.resolve({ name: f.name, ok: false, msg: 'không thuộc 4 module hỗ trợ (' + MODULE_NAMES.join(', ') + ')' });
        }
        if (/\.js$/.test(f.name)) {
            return Promise.resolve({ name: base, ok: true, code: f.text, fileName: f.name });
        }
        return ensureTsCompiler().then(function (ts) {
            var out = ts.transpileModule(f.text, {
                compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
            });
            return { name: base, ok: true, code: out.outputText, fileName: f.name };
        }).catch(function (e) {
            return { name: f.name, ok: false, msg: e.message };
        });
    });

    Promise.all(jobs).then(function (results) {
        var msgs = [];
        var applied = [];
        results.forEach(function (r) {
            if (!r.ok) { msgs.push(r.name + ': ' + r.msg); return; }
            T.Registry.setOverride(r.name, r.code, r.fileName);
            applied.push(r.name);
        });
        if (applied.length) {
            try {
                var outcome = T.smokeTest();
                saveOverrides();
                msgs.unshift('Đã nhận: ' + applied.join(', ') + ' (chạy thử nhanh: ' + outcome + ').');
                setStatus('code-status', msgs.join(' | '), 'ok');
            } catch (e) {
                applied.forEach(function (n) { T.Registry.clearOverride(n); });
                setStatus('code-status', 'Code mới làm mô phỏng gãy (' + e.message + ') — đã hoàn tác về bản cũ.', 'err');
            }
        } else {
            setStatus('code-status', msgs.join(' | ') || 'Không có file hợp lệ.', 'err');
        }
        renderModuleTable();
        renderStamp();
    });
});

// ═════════════════ Khởi động ═════════════════

initOverrides();
initScenarios();
initFrames();
renderStamp();
renderTemplateSelect();
(function restorePickedFrame() {
    var want = null;
    try { want = localStorage.getItem(LS_PICKED); } catch (e) { want = null; }
    if (want && templates[want]) {
        $('gen-template').value = want;
        updateTemplateInfo();
    }
})();
setupTemplateDrop();
renderScenarioPicks('gen-scenario-picks', 'gen');
renderScenarioPicks('test-scenario-picks', 'test');
renderScenarioList();
renderModuleTable();
syncViewport();
updateIdRangeInfo();
syncAxisWording();
syncBoxSize();
renderTargetCheck();

})();
