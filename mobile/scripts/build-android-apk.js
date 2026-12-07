#!/usr/bin/env node
'use strict'

/**
 * Generate the Android project and build an installable release APK.
 *
 * Expo's managed workflow intentionally does not commit android/. This command
 * makes the required generation step part of the APK build, so callers do not
 * need to enter a directory that has not been created yet.
 *
 * Naming (user request 2026-10-10): the finished APK is copied to the repo
 * root as "HabitTracker-v<version>.apk" — a clean file name with no "-debug"
 * or Gradle boilerplate in it. The app itself is always installed on the phone
 * under the plain name "Habit Tracker": every variant now shares the same
 * launcher label (see plugins/with-standalone-release.js).
 *
 * Dependency preflight (build-failure report 2026-12-08):
 *   "Execution failed for task ':app:createBundleReleaseJsAndAssets'.
 *    Process 'command 'cmd'' finished with non-zero exit value 1"
 *   That task shells out to the Expo CLI (`export:embed`) through cmd.exe;
 *   when node_modules is stale — e.g. a dependency was added to
 *   mobile/package.json (expo-av in v1.4.0) but `npm install` was never run —
 *   Metro dies with "Unable to resolve module" and Windows only surfaces this
 *   bare exit code. The build now verifies every runtime dependency up front
 *   and repairs a stale node_modules with one `npm install` at the repo root
 *   instead of failing inside Gradle with a message that explains nothing.
 */

const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const mobileRoot = path.resolve(__dirname, '..')
const repoRoot = path.resolve(mobileRoot, '..')
const androidRoot = path.join(mobileRoot, 'android')
const wrapperName = process.platform === 'win32' ? 'gradlew.bat' : 'gradlew'
const wrapperPath = path.join(androidRoot, wrapperName)
const releaseApk = path.join(androidRoot, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')

/**
 * Read expo.version from mobile/app.json for the friendly output name.
 * Falls back to 'unknown' — never fails the build over a label.
 */
function readAppVersion() {
  try {
    const appJson = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'app.json'), 'utf8'))
    return appJson.expo && appJson.expo.version ? String(appJson.expo.version) : 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * Copy the built APK next to the repository root with a friendly name:
 *   HabitTracker-v1.1.0.apk
 * Returns the destination path, or null if the copy failed (a warning only —
 * the Gradle output still exists at releaseApk).
 */
function copyFriendlyApk(sourceApk = releaseApk, destDir = repoRoot, version = readAppVersion()) {
  const dest = path.join(destDir, `HabitTracker-v${version}.apk`)
  try {
    fs.copyFileSync(sourceApk, dest)
    return dest
  } catch (e) {
    console.warn(`[build-android-apk] could not copy the APK to ${dest}: ${e.message}`)
    return null
  }
}

/**
 * The node_modules directories Metro and the Gradle file both search:
 * the workspace-local one first, the hoisted monorepo root second
 * (mirrors mobile/metro.config.js resolver.nodeModulesPaths).
 */
function moduleSearchPaths() {
  return [path.join(mobileRoot, 'node_modules'), path.join(repoRoot, 'node_modules')]
}

/**
 * Every package the prebuild + bundle steps must be able to load:
 * all mobile/package.json dependencies plus the two hoisted tools the
 * generated android/app/build.gradle resolves through node itself
 * (@expo/cli via expo, hermes-compiler via react-native).
 */
function requiredRuntimeModules() {
  const pkg = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'package.json'), 'utf8'))
  const names = Object.keys(pkg.dependencies || {})
  names.push('@expo/cli', 'hermes-compiler')
  return names
}

/**
 * Pure check: which of `names` cannot be found under any of `searchPaths`?
 * A package is present when its directory exists in any search path —
 * the same resolution Metro needs to bundle it. Scoped packages map to
 * their nested directory (@scope/pkg -> @scope/pkg).
 */
function findMissingModules(names, searchPaths) {
  const missing = []
  for (const name of names) {
    const present = searchPaths.some((searchPath) =>
      fs.existsSync(path.join(searchPath, ...name.split('/')))
    )
    if (!present) missing.push(name)
  }
  return missing
}

/**
 * Preflight the build: if node_modules is stale, run ONE `npm install` at
 * the repo root and re-check. Returns true when every required package is
 * resolvable; false otherwise (with a precise message on stdout).
 */
function ensureDependencies() {
  let missing = findMissingModules(requiredRuntimeModules(), moduleSearchPaths())
  if (missing.length === 0) return true

  console.log(
    `[build-android-apk] node_modules is missing ${missing.length} package(s) the build needs:`
  )
  for (const name of missing) console.log(`[build-android-apk]   - ${name}`)
  console.log('[build-android-apk] running npm install at the repo root to repair it...')
  const installStatus = run('npm', ['install', '--no-audit', '--no-fund'], {
    cwd: repoRoot,
    shell: process.platform === 'win32'
  })
  if (installStatus !== 0) {
    console.error('[build-android-apk] npm install failed — resolve the errors above and re-run.')
    return false
  }

  missing = findMissingModules(requiredRuntimeModules(), moduleSearchPaths())
  if (missing.length === 0) {
    console.log('[build-android-apk] node_modules repaired — continuing the build.')
    return true
  }
  console.error(
    '[build-android-apk] packages still missing after npm install: ' +
      missing.join(', ') +
      '\n[build-android-apk] the install is likely broken — from the repo root delete ' +
      'node_modules and install fresh: npm install   (npm ci restores the exact lockfile)'
  )
  return false
}

function run(command, args, options) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options })
  if (result.error) {
    console.error(`[build-android-apk] failed to start ${command}: ${result.error.message}`)
    return 1
  }
  return result.status === 0 ? 0 : (result.status || 1)
}

/**
 * Point the user at the REAL error whenever Gradle fails. A Gradle summary
 * like "Process 'command 'cmd'' finished with non-zero exit value 1" says
 * nothing: the actual failure text (a Metro resolve error, a syntax error,
 * an out-of-memory) is printed by node ABOVE the Gradle summary. Without
 * this hint the report we get is the four-line summary and nothing else
 * (build-failure report 2026-12-08).
 */
function printGradleFailureHints() {
  console.error('')
  console.error('[build-android-apk] Gradle failed. Reading the report:')
  console.error('[build-android-apk]   1. Scroll up: the real error is the node/Expo output printed')
  console.error('[build-android-apk]      BEFORE the "FAILURE: Build failed" summary — Gradle only')
  console.error('[build-android-apk]      relays the exit code of the failing command.')
  console.error('[build-android-apk]   2. To reproduce the bundling step WITHOUT Gradle, run')
  console.error('[build-android-apk]      (from mobile/):  npm run bundle:check')
  console.error('[build-android-apk]   3. Typical causes of :app:createBundleReleaseJsAndAssets')
  console.error('[build-android-apk]      failing: node_modules out of sync with package.json')
  console.error('[build-android-apk]      (run: npm install, from the repo root) or a Metro error')
  console.error('[build-android-apk]      reported by the command in (2).')
  console.error('')
}

function main() {
  if (!ensureDependencies()) return 1

  console.log('[build-android-apk] generating mobile/android with Expo prebuild...')
  const prebuildStatus = run(process.execPath, ['scripts/expo-prebuild-safe.js'], { cwd: mobileRoot })
  if (prebuildStatus !== 0) return prebuildStatus

  if (!fs.existsSync(wrapperPath)) {
    console.error(`[build-android-apk] prebuild finished but ${wrapperName} was not generated at ${wrapperPath}`)
    return 1
  }

  console.log('[build-android-apk] assembling the release APK...')
  const assembleStatus = run(wrapperName, ['assembleRelease'], {
    cwd: androidRoot,
    shell: process.platform === 'win32'
  })
  if (assembleStatus !== 0) {
    printGradleFailureHints()
    return assembleStatus
  }

  if (!fs.existsSync(releaseApk)) {
    console.error(`[build-android-apk] Gradle completed but no APK was found at ${releaseApk}`)
    return 1
  }

  const friendlyApk = copyFriendlyApk()
  console.log(`[build-android-apk] APK ready: ${releaseApk}`)
  if (friendlyApk) {
    console.log(`[build-android-apk] clean-named copy for sharing/installing: ${friendlyApk}`)
  }
  return 0
}

if (require.main === module) process.exitCode = main()

module.exports = {
  androidRoot,
  wrapperName,
  wrapperPath,
  releaseApk,
  repoRoot,
  mobileRoot,
  readAppVersion,
  copyFriendlyApk,
  moduleSearchPaths,
  requiredRuntimeModules,
  findMissingModules,
  ensureDependencies,
  printGradleFailureHints,
  main
}
