import { fileURLToPath } from 'node:url'
import * as state from '../src/features/witness/witness-state.ts'
import { runContracts } from './e5b-contracts.mjs'

console.log(await runContracts(state, fileURLToPath(new URL('..', import.meta.url))))
