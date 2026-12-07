const fs = require('fs')
const path = require('path')

const mobileRoot = path.join(__dirname, '..')
const repoRoot = path.join(mobileRoot, '..')

describe('Android APK build command', () => {
  test('APK build generates native Android output before invoking Gradle', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'package.json'), 'utf8'))
    const script = fs.readFileSync(path.join(mobileRoot, 'scripts', 'build-android-apk.js'), 'utf8')

    expect(pkg.scripts['build:apk']).toBe('node scripts/build-android-apk.js')
    expect(script).toContain("['scripts/expo-prebuild-safe.js']")
    expect(script).toContain("['assembleRelease']")
    expect(script).toContain("'app-release.apk'")
  })

  test('APK build names the finished file cleanly - no DEBUG anywhere (2026-10-10)', () => {
    const { readAppVersion, copyFriendlyApk } = require('../scripts/build-android-apk')

    // version comes straight from app.json (single source of truth)
    const appJson = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'app.json'), 'utf8'))
    expect(readAppVersion()).toBe(appJson.expo.version)

    // the friendly name has no "debug" in it at all
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'apk-name-'))
    try {
      const fakeApk = path.join(tmp, 'app-release.apk')
      fs.writeFileSync(fakeApk, 'not-a-real-apk')
      const dest = copyFriendlyApk(fakeApk, tmp, '9.9.9')
      expect(dest).toBe(path.join(tmp, 'HabitTracker-v9.9.9.apk'))
      expect(path.basename(dest)).not.toMatch(/debug/i)
      expect(fs.existsSync(dest)).toBe(true)

      // a failed copy warns but never throws (the Gradle output still exists)
      const missing = path.join(tmp, 'nope.apk')
      expect(copyFriendlyApk(missing, tmp, '9.9.9')).toBeNull()
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('root-level commands forward Android prebuild and APK builds to mobile', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
    expect(pkg.scripts['android:prebuild']).toBe('npm run prebuild --workspace @habit-tracker/mobile')
    expect(pkg.scripts['android:apk']).toBe('npm run build:apk --workspace @habit-tracker/mobile')
  })

  test('dependency preflight covers every mobile dependency plus the Gradle-resolved tools', () => {
    const { requiredRuntimeModules } = require('../scripts/build-android-apk')

    const mobilePkg = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'package.json'), 'utf8'))
    const names = requiredRuntimeModules()

    // every mobile dependency is checked...
    for (const dep of Object.keys(mobilePkg.dependencies || {})) {
      expect(names).toContain(dep)
    }
    // ...plus the two hoisted tools android/app/build.gradle resolves through node
    expect(names).toContain('@expo/cli')
    expect(names).toContain('hermes-compiler')
    // and nothing duplicated
    expect(new Set(names).size).toBe(names.length)
  })

  test('findMissingModules detects stale node_modules (the 2026-12-08 build failure)', () => {
    const { findMissingModules } = require('../scripts/build-android-apk')
    const os = require('os')

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-'))
    try {
      // a node_modules with expo-av present but react-native missing
      const local = path.join(tmp, 'node_modules')
      fs.mkdirSync(path.join(local, 'expo-av'), { recursive: true })
      fs.mkdirSync(path.join(local, '@scope'), { recursive: true })
      fs.mkdirSync(path.join(local, '@scope', 'pkg'), { recursive: true })

      expect(findMissingModules(['expo-av', 'react-native'], [local])).toEqual(['react-native'])
      // scoped packages resolve through their nested directory
      expect(findMissingModules(['@scope/pkg'], [local])).toEqual([])
      // a second search path is consulted before declaring a package missing
      const second = path.join(tmp, 'root-node-modules')
      fs.mkdirSync(path.join(second, 'react-native'), { recursive: true })
      expect(findMissingModules(['react-native'], [local, second])).toEqual([])
      expect(findMissingModules(['nope'], [local, second])).toEqual(['nope'])
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('preflight passes on the real, freshly-installed monorepo', () => {
    const { findMissingModules, requiredRuntimeModules, moduleSearchPaths } =
      require('../scripts/build-android-apk')

    expect(moduleSearchPaths()).toEqual([
      path.join(mobileRoot, 'node_modules'),
      path.join(repoRoot, 'node_modules')
    ])
    expect(findMissingModules(requiredRuntimeModules(), moduleSearchPaths())).toEqual([])
  })
})
