'use strict';

// scripts/deploy/deploy.sh guards (docs/DEPLOY.md "테스트 서버와 운영 서버").
// Runs the real script against a throwaway git repository with a local
// "origin", in --dry-run mode: no Docker, no network, no server touched.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'deploy', 'deploy.sh');
const bash = spawnSync('bash', ['-c', 'echo ok'], { encoding: 'utf8' });
const skip = bash.status === 0 ? false : 'bash is not available';

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eventouch-deploy-'));
  const origin = path.join(root, 'origin.git');
  const repo = path.join(root, 'repo');
  const home = path.join(root, 'home');
  fs.mkdirSync(home);
  git(root, 'init', '-q', '--bare', origin);
  git(root, 'init', '-q', '-b', 'main', repo);
  git(repo, 'config', 'user.email', 'ci@example.invalid');
  git(repo, 'config', 'user.name', 'ci');
  git(repo, 'config', 'core.autocrlf', 'false');
  fs.mkdirSync(path.join(repo, 'scripts', 'deploy'), { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(repo, 'scripts', 'deploy', 'deploy.sh'));
  fs.writeFileSync(path.join(repo, 'docker-compose.yml'), 'services: {}\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'main');
  const mainSha = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'checkout', '-q', '-b', 'develop');
  fs.writeFileSync(path.join(repo, 'feature.txt'), 'develop only\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'develop');
  const developSha = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'remote', 'add', 'origin', origin);
  git(repo, 'push', '-q', 'origin', 'main', 'develop');
  git(repo, 'fetch', '-q', 'origin');
  const envFile = path.join(home, 'test.env');
  fs.writeFileSync(envFile, 'HOST_PORT=127.0.0.1:8777\nPOSTGRES_PASSWORD=x\nADMIN_EMAIL=a@example.invalid\nADMIN_PASSWORD=y\n');
  return { root, repo, home, envFile, mainSha, developSha };
}

function deploy(fx, args) {
  const r = spawnSync('bash', ['scripts/deploy/deploy.sh', ...args, '--no-fetch'], {
    cwd: fx.repo,
    encoding: 'utf8',
    env: { ...process.env, HOME: fx.home, EVENTOUCH_STATE_DIR: path.join(fx.home, 'state') },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

test('deploy.sh refuses an unknown target', { skip }, () => {
  const fx = fixture();
  const r = deploy(fx, ['staging', '--env-file', fx.envFile, '--dry-run']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /test 또는 production/);
});

test('production needs an explicit confirmation and never skips the backup', { skip }, () => {
  const fx = fixture();
  let r = deploy(fx, ['production', '--env-file', fx.envFile, '--ref', fx.mainSha, '--dry-run']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /--confirm-production/);
  r = deploy(fx, ['production', '--confirm-production', '--skip-backup', '--env-file', fx.envFile, '--ref', fx.mainSha, '--dry-run']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /--skip-backup/);
});

test('production only deploys commits already merged into origin/main', { skip }, () => {
  const fx = fixture();
  const r = deploy(fx, ['production', '--confirm-production', '--env-file', fx.envFile, '--ref', fx.developSha, '--dry-run']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /origin\/main 에 합쳐진 커밋만/);
});

test('the secrets file must live outside the repository and carry the required values', { skip }, () => {
  const fx = fixture();
  const inside = path.join(fx.repo, 'test.env');
  fs.copyFileSync(fx.envFile, inside);
  let r = deploy(fx, ['test', '--env-file', inside, '--dry-run']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /저장소 안에 두지 마세요/);
  const partial = path.join(fx.home, 'partial.env');
  fs.writeFileSync(partial, 'ADMIN_EMAIL=a@example.invalid\nADMIN_PASSWORD=y\n');
  r = deploy(fx, ['test', '--env-file', partial, '--dry-run']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /POSTGRES_PASSWORD/);
});

test('a server checkout with uncommitted changes is not deployed over', { skip }, () => {
  const fx = fixture();
  fs.writeFileSync(path.join(fx.repo, 'docker-compose.yml'), 'services: {edited: {}}\n');
  const r = deploy(fx, ['test', '--env-file', fx.envFile, '--dry-run']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /커밋되지 않은 변경/);
});

test('test deploys replace only the app services of their own compose project', { skip }, () => {
  const fx = fixture();
  const r = deploy(fx, ['test', '--env-file', fx.envFile, '--dry-run']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /-p eventouch-test/);
  assert.match(r.out, /up -d --no-deps --wait --wait-timeout 300 eventouch web/);
  assert.match(r.out, new RegExp(`checkout --quiet --detach ${fx.developSha}`));
  assert.doesNotMatch(r.out, /\bdown\b|volume rm|-v\b.*down|reset --hard/);
});

test('production dry-run targets the production project at the main commit', { skip }, () => {
  const fx = fixture();
  const r = deploy(fx, ['production', '--confirm-production', '--env-file', fx.envFile, '--dry-run']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /-p eventouch-prod/);
  assert.match(r.out, new RegExp(`checkout --quiet --detach ${fx.mainSha}`));
});

test('the script never contains a volume-destroying compose command', () => {
  const source = fs.readFileSync(SCRIPT, 'utf8');
  const code = source.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
  assert.doesNotMatch(code, /compose[^\n]*\bdown\b/);
  assert.doesNotMatch(code, /volume\s+(rm|prune)/);
  assert.doesNotMatch(code, /reset\s+--hard/);
});
