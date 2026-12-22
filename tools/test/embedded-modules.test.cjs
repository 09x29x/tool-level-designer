'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawnSync } = require('child_process');
const H = require('./helpers.cjs');

test('engine.js nhúng đúng bản transpile của các module .ts hiện tại', () => {
    const r = spawnSync(process.execPath, [path.join(H.PROJECT, 'tools/scripts/embed-modules.cjs'), '--check'],
        { cwd: H.PROJECT, encoding: 'utf8', env: process.env });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
});
