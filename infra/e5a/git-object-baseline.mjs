// Package-free E5A fallback for environments that deny Git process creation.
// Writes standard loose Git objects and a v2 index. No historical repository access.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const git = path.join(root, '.git');
const sha1 = b => crypto.createHash('sha1').update(b).digest('hex');
const deny = p => /(^|\/)(node_modules|build|dist|coverage|\.expo|\.gradle|\.cxx|\.git|private)(\/|$)/i.test(p) || /(^|\/)\.env[^/]*$/i.test(p) || /\.(apk|aab|log|dump|backup|keystore|jks|key|pem|pfx|p12)$/i.test(p) || /(^|\/)(reward-wallet|.*payer.*|.*keypair.*|credentials|google-services)\.json$/i.test(p) || p.startsWith('evidence/e5a/db-backups/');
async function put(relative, bytes) {
  const target = path.resolve(git, relative);
  if (!target.startsWith(path.resolve(git) + path.sep)) throw new Error('Git path escaped canonical repository');
  await fs.mkdir(path.dirname(target), {recursive:true});
  await fs.writeFile(target, bytes);
}
async function object(type, bytes) {
  const raw = Buffer.concat([Buffer.from(type + ' ' + bytes.length + '\0'), bytes]);
  const oid = sha1(raw);
  await put('objects/' + oid.slice(0,2) + '/' + oid.slice(2), zlib.deflateSync(raw));
  return oid;
}
async function paths() {
  const included = new Set();
  for (const [label, dir] of [['E0','mobile'],['A1','api']]) {
    const m = JSON.parse(await fs.readFile(path.join(root,'evidence/e5a/SOURCE-MANIFESTS',label+'-included-source.json'),'utf8'));
    for (const f of m.files) included.add(dir+'/'+f.path);
  }
  async function visit(dir) {
    for (const e of await fs.readdir(path.join(root,dir),{withFileTypes:true})) {
      const p = dir ? dir+'/'+e.name : e.name;
      if (deny(p)) continue;
      if (e.isSymbolicLink()) throw new Error('Unexpected symlink: '+p);
      if (e.isDirectory()) await visit(p); else if(e.isFile()) included.add(p);
    }
  }
  for(const d of ['docs','evidence','infra','operator','packages']) await visit(d);
  for(const p of ['README.md','.gitignore','.gitattributes','ARCHITECTURE-CENSUS-E5.md']) included.add(p);
  const result = [...included].sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b)));
  if(result.some(deny)) throw new Error('A staged path violates the secret/generated boundary');
  return result;
}
function indexEntry(p, oid, stat) {
  const name = Buffer.from(p);
  const length = Math.ceil((62+name.length+1)/8)*8;
  const b=Buffer.alloc(length);
  for(const [at,ms] of [[0,stat.ctimeMs],[8,stat.mtimeMs]]) {
    b.writeUInt32BE(Math.floor(ms/1000)>>>0,at);
    b.writeUInt32BE(Math.floor((ms%1000)*1e6)>>>0,at+4);
  }
  b.writeUInt32BE(Number(stat.dev)>>>0,16); b.writeUInt32BE(Number(stat.ino)>>>0,20);
  b.writeUInt32BE(p.endsWith('/gradlew')?0o100755:0o100644,24);
  b.writeUInt32BE(Number(stat.uid)||0,28); b.writeUInt32BE(Number(stat.gid)||0,32);
  b.writeUInt32BE(stat.size>>>0,36); Buffer.from(oid,'hex').copy(b,40);
  b.writeUInt16BE(Math.min(name.length,0xfff),60);name.copy(b,62);return b;
}
export async function createSnapshot({author,message,initialize=false,parentExpected=null}) {
  if(!author?.name || !author?.email || /[\r\n<>]/.test(author.name+author.email)) throw new Error('Usable existing Git identity required');
  if(initialize) {
    try {await fs.stat(git);throw new Error('Refusing to initialize over existing .git');}catch(e){if(e.code!=='ENOENT')throw e;}
    await fs.mkdir(git);
    await put('config','[core]\n\trepositoryformatversion = 0\n\tfilemode = false\n\tbare = false\n\tlogallrefupdates = true\n\tignorecase = true\n');
    await put('HEAD','ref: refs/heads/main\n');
    await put('description','Skillsroom Surge canonical championship baseline\n');
    await put('info/exclude','# Local DB backups, secrets and binary evidence are excluded by root .gitignore.\n');
    await fs.mkdir(path.join(git,'hooks'));
  } else {
    const current=(await fs.readFile(path.join(git,'refs/heads/main'),'utf8')).trim();
    if(current!==parentExpected)throw new Error('Canonical HEAD changed; refusing to overwrite');
  }
  const files=await paths(); const records=[];const entries=[];const trie={};
  for(const p of files) {
    const b=await fs.readFile(path.join(root,p));const stat=await fs.stat(path.join(root,p));
    const oid=await object('blob',b); const mode=p.endsWith('/gradlew')?'100755':'100644';
    records.push({path:p,oid,mode,size:b.length});entries.push(indexEntry(p,oid,stat));
    const parts=p.split('/');let dir=trie;for(const segment of parts.slice(0,-1))dir=dir[segment]??= {};
    dir[parts.at(-1)]={oid,mode};
  }
  async function tree(dir) {
    const rows=Object.entries(dir).map(([name,v])=>({name,v,sort:Buffer.from(name+(v.oid?'':'/'))})).sort((a,b)=>Buffer.compare(a.sort,b.sort));
    const bytes=[];for(const {name,v} of rows){const oid=v.oid||await tree(v);const mode=v.mode||'40000';bytes.push(Buffer.from(mode+' '+name+'\0'),Buffer.from(oid,'hex'));}
    return object('tree',Buffer.concat(bytes));
  }
  const treeOid=await tree(trie);
  const timestamp=Math.floor(Date.now()/1000);const who=author.name+' <'+author.email+'> '+timestamp+' +0000';
  const content='tree '+treeOid+'\n'+(parentExpected?'parent '+parentExpected+'\n':'')+'author '+who+'\ncommitter '+who+'\n\n'+message+'\n';
  const commit=await object('commit',Buffer.from(content));
  const header=Buffer.alloc(12);header.write('DIRC');header.writeUInt32BE(2,4);header.writeUInt32BE(entries.length,8);
  const body=Buffer.concat([header,...entries]);await put('index',Buffer.concat([body,Buffer.from(sha1(body),'hex')]));
  await put('refs/heads/main',commit+'\n');
  const log=(parentExpected||'0'.repeat(40))+' '+commit+' '+who+'\t'+(parentExpected?'commit: ':'commit (initial): ')+message+'\n';
  for(const p of ['logs/HEAD','logs/refs/heads/main']) {const prior=await fs.readFile(path.join(git,p)).catch(()=>Buffer.alloc(0));await put(p,Buffer.concat([prior,Buffer.from(log)]));}
  return {commit,tree:treeOid,files:records.length,message};
}
export async function verifyRepository() {
  async function read(oid) {
    const raw=zlib.inflateSync(await fs.readFile(path.join(git,'objects',oid.slice(0,2),oid.slice(2))));
    if(sha1(raw)!==oid)throw new Error('Git object hash mismatch');
    const end=raw.indexOf(0);const [type,size]=raw.subarray(0,end).toString().split(' ');const bytes=raw.subarray(end+1);
    if(bytes.length!==Number(size))throw new Error('Git object size mismatch');return {type,bytes};
  }
  const head=(await fs.readFile(path.join(git,'refs/heads/main'),'utf8')).trim();const commit=await read(head);
  if(commit.type!=='commit')throw new Error('HEAD is not a commit');
  const tree=commit.bytes.toString().match(/^tree ([0-9a-f]{40})\n/)[1];const rows=[];
  async function visit(oid,prefix='') {
    const obj=await read(oid);if(obj.type!=='tree')throw new Error('Invalid tree');
    let at=0;while(at<obj.bytes.length){const sp=obj.bytes.indexOf(32,at),nul=obj.bytes.indexOf(0,sp);const mode=obj.bytes.subarray(at,sp).toString();const name=obj.bytes.subarray(sp+1,nul).toString();const id=obj.bytes.subarray(nul+1,nul+21).toString('hex');at=nul+21;
      if(mode==='40000')await visit(id,prefix+name+'/');else{const blob=await read(id);if(blob.type!=='blob')throw new Error('Invalid blob');const p=prefix+name;const disk=await fs.readFile(path.join(root,p));if(!disk.equals(blob.bytes))throw new Error('Working tree differs: '+p);rows.push({path:p,oid:id,mode});}
    }
  }
  await visit(tree);rows.sort((a,b)=>Buffer.compare(Buffer.from(a.path),Buffer.from(b.path)));
  const index=await fs.readFile(path.join(git,'index'));if(index.subarray(0,4).toString()!=='DIRC'||index.readUInt32BE(4)!==2||sha1(index.subarray(0,-20))!==index.subarray(-20).toString('hex'))throw new Error('Invalid Git index');
  const count=index.readUInt32BE(8);if(count!==rows.length)throw new Error('Index/tree count mismatch');let at=12;
  for(const row of rows){const nul=index.indexOf(0,at+62);const name=index.subarray(at+62,nul).toString();const oid=index.subarray(at+40,at+60).toString('hex');if(name!==row.path||oid!==row.oid||index.readUInt32BE(at+24)!==parseInt(row.mode,8))throw new Error('Index/tree entry mismatch');at+=Math.ceil((nul-at+1)/8)*8;}
  if(at!==index.length-20)throw new Error('Index trailing bytes');
  return {head,tree,files:rows.length,objectHashes:'verified',indexChecksum:'verified',indexTreeEquality:true,workingTreeEquality:true,cliVerification:'UNAVAILABLE_EPERM'};
}
