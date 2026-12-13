import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

export async function runContracts(state, mobile) {
  let checks = 0
  const check = (name, fn) => { fn(); checks++; console.log('PASS ' + name) }
  const read = relative => readFile(path.join(mobile, relative), 'utf8')
  const { launchWitness, transitionWitness: step, witnessTokens: tokens, readMetadata, extractWitnessSignature, WITNESS_MESSAGE, MESSAGE_ID } = state
  const key = '11111111111111111111111111111111'
  const digest = 'a'.repeat(64)
  let current = launchWitness(null, 'process-A')
  check('fresh launch has no PASS tokens', () => assert(tokens(current).every(t => t.endsWith('PENDING'))))
  check('sign and disconnect cannot skip connect', () => {
    assert.throws(() => step(current, { type: 'signed', signatureDigest: digest }))
    assert.throws(() => step(current, { type: 'disconnected' }))
  })
  current = step(current, { type: 'begin' })
  current = step(current, { type: 'connected', publicKey: key })
  check('connect alone cannot satisfy signing, disconnect or relaunch', () => {
    assert.deepEqual(tokens(current), ['E5B_CONNECT=PASS', 'E5B_SIGN=PENDING', 'E5B_DISCONNECT=PENDING', 'E5B_RELAUNCH=PENDING'])
    assert.throws(() => step(current, { type: 'disconnected' }))
    assert.throws(() => step(current, { type: 'signed', signatureDigest: '' }))
  })
  check('partial proof does not survive a cold launch', () => assert(tokens(launchWitness(current.metadata, 'process-B')).every(t => t.endsWith('PENDING'))))
  current = step(current, { type: 'signed', signatureDigest: digest })
  check('signing alone cannot satisfy relaunch', () => assert.equal(tokens(current)[3], 'E5B_RELAUNCH=PENDING'))
  current = step(current, { type: 'disconnected' })
  check('completion persists only public proof metadata', () => {
    assert.equal(current.publicKey, null)
    assert.equal(current.metadata.completion.messageId, MESSAGE_ID)
    assert.deepEqual(Object.keys(current.metadata.completion).sort(), ['messageId', 'processId', 'publicKeyPreview', 'session', 'signatureDigest'])
    assert.equal(tokens(current)[3], 'E5B_RELAUNCH=PENDING')
  })
  check('same process route remount or JS reload cannot count as relaunch', () => {
    const same = launchWitness(current.metadata, 'process-A')
    assert.equal(same.metadata.launchCount, 1)
    assert.equal(same.metadata.relaunchCount, 0)
    assert.equal(tokens(same)[3], 'E5B_RELAUNCH=PENDING')
  })
  current = launchWitness(JSON.parse(JSON.stringify(current.metadata)), 'process-B')
  check('subsequent Android process restores all exact PASS tokens', () => {
    assert.deepEqual(tokens(current), ['E5B_CONNECT=PASS', 'E5B_SIGN=PASS', 'E5B_DISCONNECT=PASS', 'E5B_RELAUNCH=PASS'])
    assert.equal(current.metadata.launchCount, 2)
    assert.equal(current.metadata.relaunchCount, 1)
    assert.equal(launchWitness(current.metadata, 'process-B').metadata.relaunchCount, 1)
  })
  check('new session resets previous proofs and completion', () => {
    const fresh = step(current, { type: 'begin' })
    assert(tokens(fresh).every(t => t.endsWith('PENDING')))
    assert.equal(fresh.metadata.completion, null)
    assert.equal(fresh.metadata.sessionCount, 2)
  })
  check('corrupt metadata fails closed and unknown fields are dropped', () => {
    assert.equal(readMetadata({ ...current.metadata, completion: { ...current.metadata.completion, signatureDigest: '' } }), null)
    assert.throws(() => launchWitness({ version: 1 }, 'process-C'))
    assert.throws(() => launchWitness(null, ''))
    assert(!('unexpected' in readMetadata({ ...current.metadata, unexpected: 'discard' })))
  })
  check('MWA payload must preserve exact message and 64-byte signature framing', () => {
    const message = new TextEncoder().encode(WITNESS_MESSAGE)
    const payload = new Uint8Array(message.length + 64)
    payload.set(message)
    // Framing fixture only: this is never treated as a valid signature.
    assert.equal(extractWitnessSignature(payload, message).length, 64)
        // Bare 64-byte signatures are accepted here; exact-message Ed25519 verification remains enforced by the caller and is regression-tested in e5b-sign-payload.mjs.
    payload[0] ^= 1
    assert.throws(() => extractWitnessSignature(payload, message))
  })

  const config = JSON.parse(await read('app.json')).expo
  const manifest = await read('android/app/src/main/AndroidManifest.xml')
  const defaultStrings = await read('android/app/src/main/res/values/strings.xml')
  const releaseStrings = await read('android/app/src/release/res/values/strings.xml')
  const releaseManifest = await read('android/app/src/release/AndroidManifest.xml')
  const network = await read('android/app/src/release/res/xml/e0_network_security_config.xml')
  const gradle = await read('android/app/build.gradle')
  const properties = await read('android/gradle.properties')
  const block = (text, start) => {
    const offset = text.indexOf(start)
    assert(offset >= 0, 'missing block ' + start)
    const begin = text.indexOf('{', offset)
    let depth = 1, end = begin + 1
    while (depth && end < text.length) { if (text[end] === '{') depth++; if (text[end] === '}') depth--; end++ }
    assert.equal(depth, 0)
    return text.slice(begin + 1, end - 1)
  }
  const builds = block(gradle, 'buildTypes')
  const release = block(builds, 'release')
  const signing = block(gradle, 'signingConfigs')
  check('canonical Expo and native Android identity', () => {
    assert.equal(config.name, 'Skillsroom Surge')
    assert.equal(config.scheme, 'skillsroom-surge')
    assert.equal(config.android.package, 'com.skillsroom.surge')
    assert.match(gradle, /namespace 'com.skillsroom.surge'/)
    assert.match(gradle, /applicationId 'com.skillsroom.surge'/)
    assert.match(block(builds, 'debug'), /applicationIdSuffix '.dev'/)
    assert.match(manifest, /android:scheme="@string\/surge_app_scheme"/)
    assert.match(defaultStrings, /name="surge_app_scheme"[^>]*>skillsroom-surge<\/string>/)
    assert.match(releaseStrings, /name="surge_app_scheme"[^>]*>skillsroom-surge-championship<\/string>/)
    assert(!manifest.includes('skillsroom-surge-e0'))
  })
  check('backup and release cleartext are disabled without domain exceptions', () => {
    assert.equal(config.android.allowBackup, false)
    assert.equal(config.android.usesCleartextTraffic, false)
    for (const text of [manifest, releaseManifest]) {
      assert.match(text, /android:allowBackup="false"/)
      assert.match(text, /android:usesCleartextTraffic="false"/)
    }
    assert.match(network, /base-config cleartextTrafficPermitted="false"/)
    assert(!/localhost|127\.0\.0\.1|domain-config|cleartextTrafficPermitted="true"/.test(network))
  })
  check('all four host signing variables are mandatory with a release task guard', () => {
    for (const variable of ['SURGE_RELEASE_STORE_FILE', 'SURGE_RELEASE_STORE_PASSWORD', 'SURGE_RELEASE_KEY_ALIAS', 'SURGE_RELEASE_KEY_PASSWORD']) assert(gradle.includes("System.getenv('" + variable + "')"))
    const guard = block(gradle, "tasks.register('validateSurgeReleaseSigning')")
    assert.match(guard, /value == null \|\| value.trim\(\).isEmpty\(\)/)
    assert.match(guard, /throw new GradleException/)
    assert.match(guard, /releaseStore.isFile\(\)/)
    assert.match(gradle, /task.name.toLowerCase\(java.util.Locale.ROOT\).contains\('release'\)/)
    assert.match(gradle, /task.dependsOn\(validateSurgeReleaseSigning\)/)
  })
  check('release has no debug keystore fallback; debug signing stays debug scoped', () => {
    assert.match(release, /signingConfig signingConfigs.release/)
    assert.match(release, /debuggable false/)
    assert(!/signingConfigs.debug|debug.keystore|androiddebugkey/.test(release))
    assert(!/debug.keystore|androiddebugkey/.test(block(signing, 'release')))
    assert.match(block(signing, 'debug'), /debug.keystore/)
    assert.match(gradle, /releaseStore.name.equalsIgnoreCase\('debug.keystore'\)/)
    assert.match(gradle, /keyAlias.equalsIgnoreCase\('androiddebugkey'\)/)
    assert.match(gradle, /bundleCommand = "export:embed"/)
    assert(!/^\s*debuggableVariants.*release/m.test(gradle))
  })
  check('E0 architecture flags remain enabled', () => {
    assert.match(properties, /^newArchEnabled=true$/m)
    assert.match(properties, /^hermesEnabled=true$/m)
  })
  const layout = await read('src/app/_layout.tsx')
  const shell = await read('src/features/surge/championship-shell.tsx')
  const awaitedWalletLayout = await read('src/app/(wallet)/_layout.tsx')
  const witnessRoute = await read('src/app/e5b-witness.tsx')
  const collectNormalRouteText = async relative => {
    const dirEntries = await readdir(path.join(mobile, relative), { withFileTypes: true })
    let text = ''
    for (const entry of dirEntries) {
      const child = path.join(relative, entry.name)
      if (entry.isDirectory()) text += await collectNormalRouteText(child)
      else if (/\.(?:ts|tsx|js|jsx)$/.test(entry.name) && child.replaceAll('\\', '/') !== 'src/app/e5b-witness.tsx') {
        text += '\n' + await read(child)
      }
    }
    return text
  }
  const normalNavigation = await collectNormalRouteText('src/app')
  check('normal navigation exposes only the hidden E5B route registration', () => {
    assert.match(witnessRoute, /WitnessScreen/)
    const hiddenRegistration = `<Stack.Screen name="e5b-witness" />`
    const hiddenRegistrationCount = normalNavigation.split(hiddenRegistration).length - 1
    assert.equal(hiddenRegistrationCount, 1)
    const normalWithoutHiddenRegistration = normalNavigation.replace(hiddenRegistration, '')
    assert(!/e5b-witness|WitnessScreen|ChampionshipShell/.test(normalWithoutHiddenRegistration))
    assert(!/headerRight|ClusterUiSelect/.test(awaitedWalletLayout))
    assert(!/href|router|e5b-witness|SurgeE0Screen/.test(shell))
    assert.match(layout, /AppProviders/)
  })
  const screen = await read('src/features/witness/witness-screen.tsx')
  const store = await read('src/features/witness/witness-store.ts')
  check('real MWA authorization, signature verification and deauthorization are awaited', () => {
    for (const pattern of [/await wallet.connect\(\)/, /await wallet.signMessages\(message\)/, /await verifySignature\(/, /await session.deauthorize\(/, /await wallet.disconnect\(\)/]) assert.match(screen, pattern)
    assert.match(screen, /accessibilityLabel=\{token\}/)
    assert(!/fetch\(|API_BASE|privateKey|seedPhrase/.test(screen + store))
    assert.match(store, /NativeModules.SurgeProcessSession/)
    assert.match(store, /JSON.stringify\(next.metadata\)/)
  })
  return { checks, result: 'PASS' }
}
