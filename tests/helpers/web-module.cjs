'use strict';

// 화면의 순수 모델(.ts)을 고치지 않고 그대로 실행해 보는 도우미. 상대 경로 import는 진짜 파일을 따라가고,
// 그 밖의 것(react, next …)은 부르는 쪽이 준 대역만 쓴다. 같은 realm에서 돌므로 deepEqual을 그대로 쓸 수 있다.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../../apps/web/node_modules/typescript');

const WEB = path.join(__dirname, '..', '..', 'apps/web');
const EVENT = 'app/console/events/[id]';

function find(base) {
  const file = [base, `${base}.ts`, `${base}.tsx`, `${base}.cjs`].find((name) => fs.existsSync(name) && fs.statSync(name).isFile());
  if (!file) throw new Error(`찾을 수 없는 모듈: ${base}`);
  return file;
}

/** apps/web 기준 경로의 모듈을 실행해 exports를 돌려준다. */
function loadWebModule(name, stubs = {}) {
  const loaded = new Map();
  const load = (file) => {
    if (file.endsWith('.cjs')) return require(file);
    if (loaded.has(file)) return loaded.get(file).exports;
    const module = { exports: {} };
    loaded.set(file, module);
    const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
    const need = (id) => {
      if (Object.hasOwn(stubs, id)) return stubs[id];
      if (!id.startsWith('.')) throw new Error(`${path.basename(file)}가 대역 없는 모듈을 부릅니다: ${id}`);
      return load(find(path.join(path.dirname(file), id)));
    };
    vm.runInThisContext(`(function (exports, require, module) {${js}\n})`, { filename: file })(module.exports, need, module);
    return module.exports;
  };
  return load(find(path.join(WEB, name)));
}

const readWeb = (name) => fs.readFileSync(path.join(WEB, name), 'utf8').replace(/\r\n/g, '\n');

module.exports = { WEB, EVENT, loadWebModule, readWeb };
