import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const desktopDir = resolve(import.meta.dirname, '..');
const rootEnv = resolve(desktopDir, '../../.env');
const baseConfigPath = resolve(desktopDir, 'src-tauri/tauri.conf.json');
const releaseConfigPath = resolve(desktopDir, 'src-tauri/tauri.release.conf.json');

// Next.js와 같은 루트 .env를 읽어, 웹 번들과 CSP가 같은 공개 origin을 사용하게 한다.
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

function requiredHttpsOrigin(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name}이 필요하다. 데스크톱 배포본에는 API 주소가 빌드 시 포함된다.`);
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error(`${name}은 운영 배포에서 https URL이어야 한다.`);
  return url.origin;
}

function optionalCollabOrigin() {
  const value = process.env.NEXT_PUBLIC_COLLAB_URL;
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'wss:') throw new Error('NEXT_PUBLIC_COLLAB_URL은 운영 배포에서 wss URL이어야 한다.');
  return url.origin;
}

/** 실시간 서버는 https 주소로 받고, WebSocket만 쓰므로 CSP에는 같은 호스트의 wss 출처를 연다. */
function optionalRealtimeOrigin() {
  const value = process.env.NEXT_PUBLIC_REALTIME_URL;
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error('NEXT_PUBLIC_REALTIME_URL은 운영 배포에서 https URL이어야 한다.');
  return `wss://${url.host}`;
}

const apiOrigin = requiredHttpsOrigin('NEXT_PUBLIC_API_URL');
const collabOrigin = optionalCollabOrigin();
const realtimeOrigin = optionalRealtimeOrigin();
const config = JSON.parse(readFileSync(baseConfigPath, 'utf8'));
const connectSources = ["'self'", apiOrigin, ...(collabOrigin ? [collabOrigin] : []), ...(realtimeOrigin ? [realtimeOrigin] : [])];
config.app.security.csp = [
  "default-src 'self'",
  `connect-src ${connectSources.join(' ')}`,
  "img-src 'self' asset: data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
].join('; ');

// 업데이트 패키지(.app.tar.gz, .sig)는 서명 개인키가 있을 때만 만든다.
// 키가 없는 로컬 빌드도 설치 파일은 만들 수 있게 하고, 릴리스 CI는 키를 반드시 넣는다.
config.bundle.createUpdaterArtifacts = Boolean(process.env.TAURI_SIGNING_PRIVATE_KEY);
if (!config.bundle.createUpdaterArtifacts) {
  console.warn('TAURI_SIGNING_PRIVATE_KEY가 없어 자동 업데이트용 파일을 만들지 않는다.');
}

writeFileSync(releaseConfigPath, `${JSON.stringify(config, null, 2)}\n`);

const tauri = process.platform === 'win32' ? 'tauri.cmd' : 'tauri';
// pnpm은 `pnpm run build -- --target …`의 구분자 `--`도 전달한다.
// 이를 제거하지 않으면 Tauri가 뒤의 target 옵션을 일반 인자로 취급한다.
const tauriArgs = process.argv.slice(2).filter((arg) => arg !== '--');
const result = spawnSync(tauri, ['build', '--config', 'src-tauri/tauri.release.conf.json', ...tauriArgs], {
  cwd: desktopDir,
  stdio: 'inherit',
  // Node 22+는 보안 패치로 shell 없이 .cmd를 spawn하면 EINVAL을 던진다.
  shell: process.platform === 'win32',
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
