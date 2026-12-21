// Run after the frontend build. The resource compiler runs on the host.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import frontend from '../../frontend/package.json' with { type: 'json' };

const { version } = frontend;

const parts = version.split('.').map(Number);
if (!/^\d+\.\d+\.\d+$/.test(version) || parts.some(n => n > 65535)) {
  throw new Error(`Expected a numeric Windows version, got ${version}`);
}
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== `v${version}`) {
  throw new Error(`Release tag must be v${version}`);
}
const [Major, Minor, Patch] = parts;
const numeric = { Major, Minor, Patch, Build: 0 };
const resource = 'resource_windows_amd64.syso';
mkdirSync('build', { recursive: true });
writeFileSync('build/versioninfo.json', JSON.stringify({
  FixedFileInfo: { FileVersion: numeric, ProductVersion: numeric, FileOS: '040004', FileType: '01' },
  StringFileInfo: {
    CompanyName: 'andyxqq', ProductName: 'MQDesk', FileDescription: 'MQDesk MQTT Client',
    InternalName: 'MQDesk', OriginalFilename: 'MQDesk.exe', FileVersion: version, ProductVersion: version,
    Comments: process.env.GITHUB_SHA || '',
  },
  VarFileInfo: { Translation: { LangID: '0409', CharsetID: '04B0' } },
}));
try {
  execFileSync('go', ['run', 'github.com/josephspurrier/goversioninfo/cmd/goversioninfo@v1.7.0',
    '-64', '-arm=false', '-icon', 'packaging/windows/MQDesk.ico', '-manifest', 'packaging/windows/MQDesk.manifest',
    '-o', resource, 'build/versioninfo.json'], { stdio: 'inherit' });
  const key = process.env.MQDESK_UPDATE_PUBLIC_KEY || '';
  if ((key || process.env.GITHUB_REF_TYPE === 'tag') && !/^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(key)) {
    throw new Error('Set MQDESK_UPDATE_PUBLIC_KEY to a base64 DER Ed25519 public key');
  }
  execFileSync('go', ['build', '-trimpath', '-ldflags', `-s -w -H=windowsgui -X main.updatePublicKey=${key}`, '-o', 'build/MQDesk.exe', '.'], {
    stdio: 'inherit', env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
  });
} finally {
  rmSync(resource, { force: true });
}
