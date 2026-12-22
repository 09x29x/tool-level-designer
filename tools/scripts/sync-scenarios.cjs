'use strict';
// Đồng bộ kịch bản: tools/src/scenarios là bản chuẩn, chép đè sang assets/Datas/Scenarios (game đọc ở đó).
// File chỉ có ở assets thì không xoá, chỉ báo (có thể là kịch bản riêng của game, xoá là mất data).
//   node tools/scripts/sync-scenarios.cjs           chép
//   node tools/scripts/sync-scenarios.cjs --check   chỉ kiểm, lệch thì exit 1
// build.mjs và rebuild-html.cjs gọi hàm này mỗi lần ghép tool.
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const SRC = path.join(PROJECT, 'tools/src/scenarios');
const DST = path.join(PROJECT, 'assets/Datas/Scenarios');

/** Trả { changed: tên file đã (hoặc cần) chép, extra: file .json chỉ có ở assets }. check = true thì không ghi. */
function syncScenarios(check) {
    const names = fs.readdirSync(SRC).filter((f) => f.endsWith('.json')).sort();
    const changed = [];
    for (const name of names) {
        const text = fs.readFileSync(path.join(SRC, name));
        JSON.parse(text.toString('utf8')); // JSON hỏng thì dừng ngay, không chép rác sang game
        const dst = path.join(DST, name);
        if (fs.existsSync(dst) && fs.readFileSync(dst).equals(text)) continue;
        changed.push(name);
        if (!check) fs.writeFileSync(dst, text);
    }
    const extra = fs.readdirSync(DST).filter((f) => f.endsWith('.json') && !names.includes(f)).sort();
    return { changed, extra };
}

function report(r, check) {
    if (r.changed.length) console.log((check ? '  kịch bản lệch assets: ' : '  đã chép kịch bản sang assets/Datas/Scenarios: ') + r.changed.join(', '));
    if (r.extra.length) console.warn('  kịch bản chỉ có ở assets/Datas/Scenarios (không xoá): ' + r.extra.join(', '));
}

module.exports = { syncScenarios, report };

if (require.main === module) {
    const check = process.argv.includes('--check');
    const r = syncScenarios(check);
    report(r, check);
    if (check && r.changed.length) process.exit(1);
    if (!r.changed.length) console.log('  kịch bản tools/src/scenarios và assets/Datas/Scenarios đã khớp');
}
