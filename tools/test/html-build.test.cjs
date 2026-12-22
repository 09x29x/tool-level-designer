'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const H = require('./helpers.cjs');

test('level-designer.html khớp bản ghép từ tools/src hiện tại', () => {
    const r = spawnSync(process.execPath, [path.join(H.PROJECT, 'tools/scripts/rebuild-html.cjs'), '--check'],
        { cwd: H.PROJECT, encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
});

test('engine.js và ui.js không lỗi cú pháp', () => {
    for (const file of ['engine.js', 'ui.js']) {
        new vm.Script(fs.readFileSync(path.join(H.PROJECT, 'tools/src', file), 'utf8'), { filename: file });
    }
});
