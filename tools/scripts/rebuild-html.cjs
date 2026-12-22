'use strict';
// Ghép tools/src thành tools/level-designer.html giống tools/build.mjs, nhưng lấy khung mẫu từ chính
// level-designer.html hiện có (assets/Datas/New không có trên nhánh này; sửa build.mjs nằm ngoài phạm vi).
//   node tools/scripts/rebuild-html.cjs          ghi lại level-designer.html
//   node tools/scripts/rebuild-html.cjs --check  chỉ kiểm, lệch thì exit 1
const fs = require('fs');
const path = require('path');

const TOOLS = path.resolve(__dirname, '..');
const SRC = path.join(TOOLS, 'src');
const OUT = path.join(TOOLS, 'level-designer.html');

const current = fs.readFileSync(OUT, 'utf8');
const templates = /<script type="application\/json" id="data-templates">([\s\S]*?)<\/script>/.exec(current)[1];
const scenarios = {};
for (const name of fs.readdirSync(path.join(SRC, 'scenarios')).sort()) {
    if (name.endsWith('.json')) scenarios[name] = JSON.parse(fs.readFileSync(path.join(SRC, 'scenarios', name), 'utf8'));
}
// "</script>" trong chuỗi JS/JSON sẽ đóng thẻ script sớm — bắt buộc escape.
const safe = (s) => s.replace(/<\/script>/gi, '<\\/script>');
const out = fs.readFileSync(path.join(SRC, 'shell.html'), 'utf8')
    .replace('__SCENARIOS__', () => safe(JSON.stringify(scenarios)))
    .replace('__TEMPLATES__', () => templates)
    .replace('__ENGINE__', () => '\n' + safe(fs.readFileSync(path.join(SRC, 'engine.js'), 'utf8').trim()) + '\n')
    .replace('__UI__', () => '\n' + safe(fs.readFileSync(path.join(SRC, 'ui.js'), 'utf8').trim()) + '\n')
    // Repo dùng core.autocrlf=true: bản checkout là CRLF, --check so với bản đó nên bản ghép phải toàn CRLF.
    .replace(/\r?\n/g, '\r\n');

if (process.argv.includes('--check')) {
    if (out !== current) {
        console.error('tools/level-designer.html đã cũ — chạy: node tools/scripts/rebuild-html.cjs');
        process.exit(1);
    }
    console.log('tools/level-designer.html khớp tools/src');
} else {
    fs.writeFileSync(OUT, out);
    console.log('Đã ghép tools/level-designer.html (' + Object.keys(scenarios).length + ' kịch bản)');
    const sync = require('./sync-scenarios.cjs');
    sync.report(sync.syncScenarios(false), false);
}
