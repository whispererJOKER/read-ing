// Reproducible Read I.N.G Android build:
//   npm run build  ->  cap sync android  ->  gradlew assembleRelease|assembleDebug  ->  copy APK to release/
//
// Usage:
//   node scripts/build-android.mjs            # release if android/keystore.properties exists, otherwise debug
//   node scripts/build-android.mjs --debug    # force debug build
//   node scripts/build-android.mjs --release  # force release build (fails without signing config)
//   node scripts/build-android.mjs --skip-build  # reuse existing dist/ (no vite build)
//   node scripts/build-android.mjs --skip-sync   # reuse existing android assets
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const args = new Set(process.argv.slice(2));

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';
const releaseApkName = `Read-ING-Android-v${version}.apk`;

// --- Local Android toolchain defaults (temporary tool dirs, never committed) ---
const DEFAULT_JDK = 'C:\\Users\\guan0\\AppData\\Local\\Temp\\opencode\\jdk21\\jdk-21.0.13.1+2';
const DEFAULT_SDK = 'C:\\Users\\guan0\\AppData\\Local\\Temp\\opencode\\android-sdk';
const env = { ...process.env };
if (!env.JAVA_HOME && fs.existsSync(DEFAULT_JDK)) env.JAVA_HOME = DEFAULT_JDK;
if (!env.ANDROID_HOME && fs.existsSync(DEFAULT_SDK)) env.ANDROID_HOME = DEFAULT_SDK;
if (env.ANDROID_HOME && !env.ANDROID_SDK_ROOT) env.ANDROID_SDK_ROOT = env.ANDROID_HOME;
if (env.JAVA_HOME) env.Path = `${path.join(env.JAVA_HOME, 'bin')};${env.Path || env.PATH || ''}`;
if (env.ANDROID_HOME) env.Path = `${path.join(env.ANDROID_HOME, 'platform-tools')};${env.Path}`;
env.Path = `${path.join(root, '.tools', 'node')};${env.Path || ''}`;

function run(label, command, cmdArgs, cwd) {
  console.log(`\n[build-android] ${label}: ${command} ${cmdArgs.join(' ')}`);
  const started = Date.now();
  const result = spawnSync(command, cmdArgs, { cwd, env, stdio: 'inherit', shell: isWin });
  if (result.status !== 0) {
    console.error(`[build-android] FAILED (${label}) with exit code ${result.status}`);
    process.exit(result.status || 1);
  }
  console.log(`[build-android] ${label} done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
}

function sha256(file) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}

const hasKeystore = fs.existsSync(path.join(root, 'android', 'keystore.properties'));
const wantRelease = args.has('--release') || (!args.has('--debug') && hasKeystore);
const variant = wantRelease ? 'Release' : 'Debug';
const variantLower = variant.toLowerCase();

// 1) Web build
if (!args.has('--skip-build')) {
  run('web build', isWin ? 'npm.cmd' : 'npm', ['run', 'build'], root);
}

// 2) Sync into Android project
if (!args.has('--skip-sync')) {
  run('cap sync android', isWin ? 'npx.cmd' : 'npx', ['cap', 'sync', 'android'], root);
}

// 3) Gradle
const androidDir = path.join(root, 'android');
const localProps = path.join(androidDir, 'local.properties');
if (!fs.existsSync(localProps) && env.ANDROID_HOME) {
  const escaped = env.ANDROID_HOME.replace(/\\/g, '\\\\').replace(/:/g, '\\:');
  fs.writeFileSync(localProps, `sdk.dir=${escaped}\n`, 'utf8');
  console.log('[build-android] wrote android/local.properties');
}
// Prefer the local extracted Gradle 8.11.1 in the temp toolchain when present (offline-friendly),
// otherwise fall back to the project's Gradle wrapper.
const LOCAL_GRADLE = 'C:\\Users\\guan0\\AppData\\Local\\Temp\\opencode\\gradle\\gradle-8.11.1\\bin\\gradle.bat';
const useLocalGradle = isWin && !args.has('--wrapper') && fs.existsSync(LOCAL_GRADLE);
const gradleCmd = useLocalGradle ? LOCAL_GRADLE : isWin ? 'gradlew.bat' : './gradlew';
run(`gradle assemble${variant}`, gradleCmd, [`assemble${variant}`, '--no-daemon'], androidDir);

// 4) Collect + verify artifacts
const candidateApks = [
  path.join(androidDir, 'app', 'build', 'outputs', 'apk', variantLower, `app-${variantLower}.apk`),
  path.join(androidDir, 'app', 'build', 'outputs', 'apk', variantLower, 'app-universal-release.apk'),
];
const apkSrc = candidateApks.find((p) => fs.existsSync(p));
if (!apkSrc) {
  console.error('[build-android] APK not found in expected Gradle output paths:', candidateApks);
  process.exit(1);
}

const releaseDir = path.join(root, 'release');
fs.mkdirSync(releaseDir, { recursive: true });
const apkDest = path.join(releaseDir, releaseApkName);
fs.copyFileSync(apkSrc, apkDest);

const size = fs.statSync(apkDest).size;
const hash = sha256(apkDest);
fs.writeFileSync(path.join(releaseDir, `${path.basename(releaseApkName, '.apk')}.apk.sha256`), `${hash}  ${path.basename(apkDest)}\n`, 'utf8');

const distIndex = path.join(root, 'dist', 'index.html');
const info = {
  app: 'Read I.N.G',
  appId: 'com.readest.reader',
  version,
  variant,
  signed: wantRelease && hasKeystore,
  builtAt: new Date().toISOString(),
  apk: path.relative(root, apkDest).replace(/\\/g, '/'),
  apkSource: path.relative(root, apkSrc).replace(/\\/g, '/'),
  sizeBytes: size,
  sizeMB: Number((size / 1024 / 1024).toFixed(2)),
  sha256: hash,
  distIndexSha256: fs.existsSync(distIndex) ? sha256(distIndex) : null,
};
fs.writeFileSync(path.join(releaseDir, 'build-info.json'), `${JSON.stringify(info, null, 2)}\n`, 'utf8');

console.log('\n[build-android] SUCCESS');
console.log(`  APK     : ${apkDest}`);
console.log(`  Size    : ${info.sizeMB} MB (${size} bytes)`);
console.log(`  SHA-256 : ${hash}`);
console.log(`  Variant : ${variant}${info.signed ? ' (signed)' : ''}`);
console.log(`  Source  : ${apkSrc}`);
