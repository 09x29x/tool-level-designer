'use strict';
// Nhúng 4 module thuần của game vào tools/src/engine.js bằng cách transpile file .ts (không chép tay).
//   node tools/scripts/embed-modules.cjs          ghi lại engine.js
//   node tools/scripts/embed-modules.cjs --check  chỉ kiểm, lệch thì exit 1
// Cần TS_MODULE trỏ tới typescript@5.5.4 (hoặc có sẵn package typescript).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const ts = require(process.env.TS_MODULE || 'typescript');

const PROJECT = path.resolve(__dirname, '..', '..');
const ENGINE = path.join(PROJECT, 'tools/src/engine.js');
const MODULES = [
    ['SeededRandom', 'Modules/SeededRandom.ts'],
    ['ScenarioTypes', 'Core/ScenarioTypes.ts'],
    ['ScenarioSteering', 'Core/ScenarioSteering.ts'],
    ['CostRiskEvaluator', 'Core/CostRiskEvaluator.ts'],
];
const BEGIN = '// ── BEGIN module nhúng (tools/scripts/embed-modules.cjs) ──';
const END = '// ── END module nhúng ──';

const sources = MODULES.map(([name, rel]) => [name, rel, fs.readFileSync(path.join(PROJECT, 'assets/Scripts', rel), 'utf8')]);
const hash = crypto.createHash('sha1').update(sources.map((s) => s[2]).join('\n')).digest('hex').slice(0, 10);

const current = fs.readFileSync(ENGINE, 'utf8');
const engine = current.replace(/\r\n/g, '\n');
const begin = engine.indexOf(BEGIN);
const end = engine.indexOf(END);
if (begin < 0 || end < begin) throw new Error('engine.js thiếu cặp marker BEGIN/END của module nhúng');

const oldSnapshot = /var SNAPSHOT = \{[\s\S]*?\n\};\n/.exec(engine)[0];
// Nguồn không đổi thì giữ nguyên ghi chú cũ, để --check không lệch theo ngày chạy hay nhánh đang đứng.
const snapshot = oldSnapshot.includes(hash) ? oldSnapshot
    : "var SNAPSHOT = {\n    date: '" + new Date().toISOString().slice(0, 10) + "',\n    note: 'Transpile tự động từ assets/Scripts ("
        + MODULES.map((m) => m[1]).join(', ') + ') bằng tools/scripts/embed-modules.cjs, nhánh '
        + execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: PROJECT, encoding: 'utf8' }).trim()
        + ', nguồn ' + hash + "',\n};\n";

const blocks = sources.map(([name, rel, src]) => {
    const js = ts.transpileModule(src, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, newLine: ts.NewLineKind.LineFeed,
    } }).outputText;
    const body = js.trimEnd().split('\n').map((l) => (l ? '    ' + l : l)).join('\n');
    return '// ── ' + name + ' (' + rel + ') ──\n\nRegistry.define(\'' + name + '\', function (exports, require) {\n' + body + '\n});\n';
});

const next = (engine.slice(0, begin) + BEGIN + '\n\n' + blocks.join('\n') + '\n' + engine.slice(end))
    .replace(oldSnapshot, () => snapshot)
    .replace(/\n/g, '\r\n');

if (process.argv.includes('--check')) {
    if (next !== current) {
        console.error('engine.js lệch với các module .ts hiện tại — chạy: node tools/scripts/embed-modules.cjs');
        process.exit(1);
    }
    console.log('engine.js khớp module .ts (nguồn ' + hash + ')');
} else {
    fs.writeFileSync(ENGINE, next);
    console.log('Đã nhúng ' + MODULES.length + ' module vào tools/src/engine.js (nguồn ' + hash + ')');
}
