const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const vm = require('node:vm');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { createCoverageMap } = require('istanbul-lib-coverage');
const { createInstrumenter } = require('istanbul-lib-instrument');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const sourceName = 'game.ts';
const runtimePath = path.join(root, 'game.js');
const source = fs.readFileSync(path.join(root, sourceName), 'utf8');
const scratch = process.env.PEGLIGHT_COVERAGE_DIR;
const compilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, strict: true };
const emit = code => ts.transpileModule(code, { fileName: sourceName, compilerOptions }).outputText;
const instrumenter = createInstrumenter({
  esModules: false, parserPlugins: ['typescript'], compact: false,
  coverageGlobalScope: 'globalThis', coverageGlobalScopeFunc: false,
});
const instrumented = emit(instrumenter.instrumentSync(source, sourceName));

if (scratch) {
  const originalRead = fs.readFileSync;
  const originalRun = vm.runInContext;
  const coverage = {};
  fs.readFileSync = function (file, encoding) {
    const name = file instanceof URL ? fileURLToPath(file) : file;
    if (typeof name === 'string' && path.resolve(name) === runtimePath && encoding === 'utf8') {
      return instrumented;
    }
    return Reflect.apply(originalRead, this, arguments);
  };
  vm.runInContext = function (code, context) {
    if (code === instrumented) context.__coverage__ = coverage;
    return Reflect.apply(originalRun, this, arguments);
  };
  process.on('exit', () => fs.writeFileSync(path.join(scratch, process.pid + '.json'), JSON.stringify(coverage)));
} else {
  if (emit(source) !== fs.readFileSync(runtimePath, 'utf8')) {
    throw new Error('game.js differs from the pinned TypeScript emit of game.ts.');
  }
  const tests = fs.readdirSync(path.join(root, 'tests'))
    .filter(name => !name.startsWith('.') && name.includes('test'))
    .map(name => path.join('tests', name));
  if (!tests.length) throw new Error('No tests found.');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'peglight-coverage-'));
  try {
    const result = spawnSync(process.execPath, ['--require', __filename, '--test', ...tests], {
      cwd: root, stdio: 'inherit', env: { ...process.env, PEGLIGHT_COVERAGE_DIR: out },
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('Tests did not pass.');
    const map = createCoverageMap({ [sourceName]: instrumenter.lastFileCoverage() });
    let observed = false;
    for (const f of fs.readdirSync(out)) {
      const raw = JSON.parse(fs.readFileSync(path.join(out, f), 'utf8'));
      for (const name of Object.keys(raw)) {
        if (name !== sourceName) throw new Error('Unexpected source: ' + name);
        observed = true;
      }
      map.merge(raw);
    }
    if (!observed) throw new Error('No authored source counters observed.');
    const summary = map.getCoverageSummary();
    for (const kind of ['lines', 'branches']) {
      const { covered, total } = summary[kind];
      console.log(`game.ts ${kind}: ${covered}/${total} (${(100 * covered / total).toFixed(2)}%)`);
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}
