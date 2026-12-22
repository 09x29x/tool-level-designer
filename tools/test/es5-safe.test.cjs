'use strict';
// Cocos build hạ code game xuống ES5 ở chế độ loose: `[...x]` thành `[].concat(x)`, nên spread / for-of
// trên Set, Map, iterator, chuỗi, arguments hỏng im lặng sau khi build dù chạy đúng khi test (ES2019).
// Test này chặn mọi chỗ như vậy trong assets/: lỗi TS2802 khi biên dịch ES5, cộng spread / for-of trên `any`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const H = require('./helpers.cjs');

const ts = require(process.env.TS_MODULE || 'typescript');
const ASSETS = path.join(H.PROJECT, 'assets');
const ES5_ITERATION_CODES = [2802, 2569, 2548, 2549];

function listTs(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) return listTs(p);
        return e.name.endsWith('.ts') && !e.name.endsWith('.d.ts') ? [p] : [];
    });
}

function createProgram() {
    const options = {
        target: ts.ScriptTarget.ES5, lib: ['lib.es2017.d.ts', 'lib.dom.d.ts'], noEmit: true,
        experimentalDecorators: true, skipLibCheck: true, moduleResolution: ts.ModuleResolutionKind.NodeJs,
    };
    // Có temp/ (Cocos sinh khi mở project) thì nạp kiểu 'cc' thật; không có thì 'cc' là any và lượt duyệt `any` bên dưới vẫn chặn.
    const cocosConfig = path.join(H.PROJECT, 'temp', 'tsconfig.cocos.json');
    if (fs.existsSync(cocosConfig)) {
        const parsed = ts.getParsedCommandLineOfConfigFile(path.join(H.PROJECT, 'tsconfig.json'), {}, {
            ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {},
        });
        Object.assign(options, { types: parsed.options.types, typeRoots: parsed.options.typeRoots, paths: parsed.options.paths, baseUrl: parsed.options.baseUrl });
    }
    return ts.createProgram(listTs(ASSETS), options);
}

function where(sf, node) {
    const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    return path.relative(H.PROJECT, sf.fileName) + ':' + (line + 1) + ':' + (character + 1);
}

test('code game an toàn khi Cocos hạ xuống ES5: không spread / for-of trên thứ không phải mảng', () => {
    const program = createProgram();
    const checker = program.getTypeChecker();
    const bad = [];
    for (const sf of program.getSourceFiles()) {
        if (!path.resolve(sf.fileName).startsWith(ASSETS)) continue;
        program.getSemanticDiagnostics(sf).filter((d) => ES5_ITERATION_CODES.includes(d.code)).forEach((d) => {
            const { line, character } = sf.getLineAndCharacterOfPosition(d.start);
            bad.push(path.relative(H.PROJECT, sf.fileName) + ':' + (line + 1) + ':' + (character + 1)
                + ' TS' + d.code + ' ' + ts.flattenDiagnosticMessageText(d.messageText, ' '));
        });
        const visit = (node) => {
            const iterated = ts.isSpreadElement(node) ? node.expression
                : ts.isForOfStatement(node) ? node.expression : null;
            if (iterated && (checker.getTypeAtLocation(iterated).flags & ts.TypeFlags.Any)) {
                bad.push(where(sf, iterated) + ' spread / for-of trên giá trị kiểu any — ép về mảng bằng Array.from(...) hoặc khai kiểu mảng');
            }
            ts.forEachChild(node, visit);
        };
        visit(sf);
    }
    assert.deepStrictEqual(bad, []);
});
