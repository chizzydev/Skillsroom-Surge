import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import ts from 'typescript'
import {resultProofPayload} from '../src/features/surge/result-proof.ts'
const image={evidence_type:'screenshot',mime_type:'image/png',url:'/api/evidence-files/evidence-v1_lab_user_11111111-1111-4111-8111-111111111111.png'}
const minimal=resultProofPayload('player',image,'','')
assert.equal('score_summary' in minimal,false)
assert.deepEqual(minimal.evidence,[{evidence_type:'screenshot',uri:image.url,title:'Result image proof'}])
assert.throws(()=>resultProofPayload('player',null,'','https://example.com'))
assert.throws(()=>resultProofPayload('player',{...image,evidence_type:'video',mime_type:'video/mp4'},'',''))
assert.equal(resultProofPayload('player',image,'2-1','https://example.com').evidence.length,2)
assert.throws(()=>resultProofPayload('player',image,'','file:///local'))
const calls=[],exports={},source=await readFile(new URL('../src/api/uploads.ts',import.meta.url),'utf8')
let uploads=0,currentToken='expired'
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,setTimeout,clearTimeout,require:name=>{
 if(name==='expo-file-system/legacy')return {FileSystemUploadType:{BINARY_CONTENT:0},createUploadTask:(url,uri,options)=>({cancelAsync:async()=>{},uploadAsync:async()=>{calls.push({url,uri,options});return ++uploads===1?{status:401,body:'{}'}:{status:200,body:'{}'}}})}
 if(name==='../config/env')return {env:{apiBaseUrl:'http://127.0.0.1:4100'}}
 if(name==='./session')return {getStoredTokens:async()=>({accessToken:currentToken})}
 if(name==='./client')return {ApiError:Error,sameSession:(a,b)=>['expired','renewed'].includes(a)&&['expired','renewed'].includes(b),refreshAccessToken:async()=>{calls.push('refresh');currentToken='renewed';return currentToken},apiRequest:async(route)=>{calls.push(route);return route==='/evidence/uploads'?{upload:{id:'11111111-1111-4111-8111-111111111111',upload_url:'/evidence/uploads/11111111-1111-4111-8111-111111111111/content'}}:{evidence:image}}}
 throw new Error(name)
}})
assert.equal((await exports.uploadEvidenceFile({context_type:'match_room',context_id:'lab',uri:'file:///proof.png',mime_type:'image/png'})).url,image.url)
const sent=calls.filter(x=>typeof x==='object');assert.equal(sent.length,2);assert.equal(sent[0].options.headers.Authorization,'Bearer expired');assert.equal(sent[1].options.headers.Authorization,'Bearer renewed');assert.equal(sent[1].options.headers['Content-Type'],'application/octet-stream')
console.log('RESULT_IMAGE_REQUIRED_SCORE_LINK_OPTIONAL=PASS')
console.log('EVIDENCE_BINARY_UPLOAD_AUTH_REFRESH=PASS')
