const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const root = path.resolve(__dirname, '..')
const canonical = path.join(root, 'native/mwa')
const dependency = path.join(root, 'node_modules/@solana-mobile/mobile-wallet-adapter-protocol')
const javaRoot = path.join(dependency, 'android/src/main/java/com/solanamobile/mobilewalletadapter/reactnative')
const moduleFile = path.join(javaRoot, 'SolanaMobileWalletAdapterModule.kt')
const lockFile = path.join(canonical, 'protocol-3.0.2-patch.json')
const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'))
const hash = (data) => crypto.createHash('sha256').update(data).digest('hex')
if (JSON.parse(fs.readFileSync(path.join(dependency, 'package.json'), 'utf8')).version !== lock.version)
  throw Error('Review the MWA native correction before changing its pinned dependency version.')
let raw = fs.readFileSync(moduleFile)
if (hash(raw) === lock.originalSha256) {
  let source = raw.toString('utf8').replaceAll('\r\n', '\n')
  function replace(before, after) {
    if (source.split(before).length !== 2) throw Error('MWA source differs from the reviewed patch anchors.')
    source = source.replace(before, after)
  }
  replace('        private const val REQUEST_LOCAL_ASSOCIATION = 0\n', '')
  replace('    private var associationResultCallback: ((Int) -> Unit)? = null',
    '    // Skillsroom: callbacks and headless-task cleanup belong to one association.\n    private val associationResults = AssociationResultRegistry()\n    private var activeAssociationRequestCode: Int? = null')
  replace('                if (requestCode == REQUEST_LOCAL_ASSOCIATION)\n                    associationResultCallback?.invoke(resultCode)',
    '                associationResults.resolve(requestCode, resultCode)')
  replace('                associationResultCallback = { resultCode ->',
    '                val associationRequestCode = associationResults.register({ resultCode ->')
  replace('                    // stop the headless js task, regardless if the association was successful or not\n                    finishHeadlessTask(sessionTaskId)\n                }',
    '                }, { finishHeadlessTask(sessionTaskId) })\n                activeAssociationRequestCode = associationRequestCode')
  replace('                    startActivityForResult(intent, REQUEST_LOCAL_ASSOCIATION)',
    '                    startActivityForResult(intent, associationRequestCode)')
  replace('        associationResultCallback = null',
    '        associationResults.retire(activeAssociationRequestCode)\n        activeAssociationRequestCode = null')
  replace('Log.d(TAG, "startSession with config $config")', 'Log.d(TAG, "startSession")')
  replace('Log.d(TAG, "invoke `$method` with params $params")', 'Log.d(TAG, "invoke `$method`")')
  replace('Log.e(TAG, "Failed to invoke `$method` with params $params", e)', 'Log.e(TAG, "Failed to invoke `$method`", e)')
  raw = Buffer.from(source)
  if (process.argv.includes('--record-reviewed-patch')) {
    lock.patchedSha256 = hash(raw)
    fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n')
  }
  if (hash(raw) !== lock.patchedSha256) throw Error('MWA correction does not match its reviewed digest.')
  fs.writeFileSync(moduleFile, raw)
} else if (hash(raw) !== lock.patchedSha256) {
  throw Error('Unknown MWA native source; refusing to overwrite it.')
}
const registry = fs.readFileSync(path.join(canonical, 'AssociationResultRegistry.java'))
fs.writeFileSync(path.join(javaRoot, 'AssociationResultRegistry.java'), registry)
console.log('MWA per-association result routing and cleanup verified; payload logging disabled.')
