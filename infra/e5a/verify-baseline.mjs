import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const digest = b => crypto.createHash('sha256').update(b).digest('hex');
function safe(base, relative) {
  const resolved = path.resolve(base, relative);
  if (!resolved.startsWith(path.resolve(base) + path.sep)) throw new Error('Unsafe manifest path');
  return resolved;
}
export async function verifyBaseline({ compareHistorical = true } = {}) {
  const report = { sourceEquality: true, canonicalFiles: 0, donorFiles: 0, historicalCompared: compareHistorical, mismatches: [] };
  for (const [label, canonical] of [['E0', 'mobile'], ['A1', 'api'], ['M1', null]]) {
    const manifest = JSON.parse(await fs.readFile(path.join(root, 'evidence/e5a/SOURCE-MANIFESTS', label + '-included-source.json'), 'utf8'));
    for (const item of manifest.files) {
      const bases = canonical ? [path.join(root, canonical)] : [];
      if (compareHistorical) bases.push(manifest.root);
      for (const base of bases) {
        try {
          const bytes = await fs.readFile(safe(base, item.path));
          if (bytes.length !== item.size || digest(bytes) !== item.sha256) report.mismatches.push({ label, path: item.path, base });
        } catch { report.mismatches.push({ label, path: item.path, base, error: 'unreadable' }); }
      }
      if (canonical) report.canonicalFiles++; else report.donorFiles++;
    }
    if (canonical) {
      const copy = JSON.parse(await fs.readFile(path.join(root, 'evidence/e5a/SOURCE-MANIFESTS/canonical-' + canonical + '.json'), 'utf8'));
      if (JSON.stringify(copy.files) !== JSON.stringify(manifest.files)) report.mismatches.push({label,error:'source/canonical manifests differ'});
    }
  }
  const hashes = JSON.parse(await fs.readFile(path.join(root, 'evidence/e5a/SOURCE-MANIFESTS/MANIFEST-HASHES.json'), 'utf8'));
  for (const item of hashes.files) {
    const bytes = await fs.readFile(safe(root, item.path));
    if (digest(bytes) !== item.sha256 || bytes.length !== item.size) report.mismatches.push({ path: item.path, error: 'manifest hash mismatch' });
  }
  report.sourceEquality = report.mismatches.length === 0;
  if (!report.sourceEquality) throw new Error(JSON.stringify(report));
  return report;
}
console.log(JSON.stringify(await verifyBaseline(), null, 2));
