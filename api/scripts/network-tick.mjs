import process from 'node:process'
import console from 'node:console'
import { URL } from 'node:url'
import { writeFile } from 'node:fs/promises'

// Explicit one-shot isolated catch-up. No signer is loaded and no transaction is sent.
const target=new URL(process.env.DATABASE_URL??'http://unconfigured')
if(target.hostname!=='127.0.0.1'||target.port!=='55433'||!/^\/skillsroom_surge_e5(?:_dev|d_test_[a-z0-9_]+)$/.test(target.pathname)||process.env.SURGE_PAYOUT_ENABLED!=='false')throw new Error('Explicit isolated E5 database and disabled payouts are required')
const {dbPool}=await import('../src/config/db.ts')
try{
 const identity=(await dbPool.query("SELECT current_database() name,current_setting('data_directory') root")).rows[0]
 if(identity.name!==target.pathname.slice(1)||identity.root.replaceAll('\\','/').toLowerCase()!=='c:/users/hp/skillsroom-surge/infra/postgres-e5/data')throw new Error('Isolated database identity mismatch')
 const {networkCoordinator}=await import('../src/services/network/networkCoordinator.ts')
 const result=await networkCoordinator.tick(`one-shot:${process.pid}`)
 if(process.env.NETWORK_TICK_EVIDENCE)await writeFile(process.env.NETWORK_TICK_EVIDENCE,JSON.stringify(result,null,2))
 console.log(JSON.stringify(result))
}finally{await dbPool.end()}
