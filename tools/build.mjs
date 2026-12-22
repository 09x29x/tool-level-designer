/**
 * Ghép nguồn trong tools/src thành tools/level-designer.html
 * (mở được trực tiếp bằng trình duyệt, không cần server).
 *
 *   node tools/build.mjs
 *
 * Kịch bản mẫu: tools/src/scenarios/ là bản chuẩn. Mỗi lần build chép đè sang assets/Datas/Scenarios
 * (tools/scripts/sync-scenarios.cjs) để game luôn chạy đúng kịch bản tool đã mô phỏng.
 * Khung mẫu lấy từ assets/Datas/New/level-6x6.json và level-7x6.json.
 */
import { readFileSync, writeFileSync, readdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..');
const src = join(here, 'src');

const shell = readFileSync(join(src, 'shell.html'), 'utf8');
const engine = readFileSync(join(src, 'engine.js'), 'utf8');
const ui = readFileSync(join(src, 'ui.js'), 'utf8');

const scenarios = {};
for (const name of readdirSync(join(src, 'scenarios')).sort()) {
    if (!name.endsWith('.json')) continue;
    scenarios[name] = JSON.parse(readFileSync(join(src, 'scenarios', name), 'utf8'));
}
const sync = createRequire(import.meta.url)('./scripts/sync-scenarios.cjs');

const templates = {};
for (const name of ['level-6x6.json', 'level-7x6.json']) {
    templates[name] = JSON.parse(readFileSync(join(repo, 'assets/Datas/New', name), 'utf8'));
}

// "</script>" trong chuỗi JS/JSON sẽ đóng thẻ script sớm — bắt buộc escape.
const safe = (s) => s.replace(/<\/script>/gi, '<\\/script>');

const required = ['__SCENARIOS__', '__TEMPLATES__', '__ENGINE__', '__UI__'];
for (const token of required) {
    if (!shell.includes(token)) {
        throw new Error('shell.html thiếu placeholder ' + token);
    }
}

const out = shell
    .replace('__SCENARIOS__', () => safe(JSON.stringify(scenarios)))
    .replace('__TEMPLATES__', () => safe(JSON.stringify(templates)))
    .replace('__ENGINE__', () => '\n' + safe(engine.trim()) + '\n')
    .replace('__UI__', () => '\n' + safe(ui.trim()) + '\n');

writeFileSync(join(here, 'level-designer.html'), out);
console.log('Đã ghép tools/level-designer.html');
console.log('  kịch bản (tools/src/scenarios): ' + Object.keys(scenarios).join(', '));
sync.report(sync.syncScenarios(false), false);
console.log('  khung: ' + Object.keys(templates).join(', '));
console.log('  engine ' + engine.length + ' ký tự, ui ' + ui.length + ' ký tự');
