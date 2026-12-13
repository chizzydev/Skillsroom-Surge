export function settlementMessage(state:string|null,reason:string|null):string {
  if(state==='paid')return 'Automatically settled. The confirmed Solana receipt is below.'
  const messages:Record<string,string>={
    SETTLEMENT_USER_LIMIT:'This campaign has already reserved or paid a reward for your account. This additional reward cannot be settled under its limit.',
    SETTLEMENT_WALLET_LIMIT:'This campaign has already reserved or paid a reward for this wallet. This additional reward cannot be settled under its limit.',
    SETTLEMENT_ALLOWANCE_EXHAUSTED:'Campaign settlement allowance or claim count is exhausted. Your qualification and receipt remain available; no transaction has been fabricated.',
    SETTLEMENT_AMOUNT_CEILING:'Your full reference reward exceeds the SOL safety ceiling. Settlement is held; your reward has not been reduced.',
    SETTLEMENT_VERIFIED_WALLET_REQUIRED:'Connect and verify one reward wallet in Profile to continue automatic settlement.',
    SETTLEMENT_WALLET_AMBIGUOUS:'Verify one reward destination in Profile. Multiple authorized destinations are holding settlement.',
    SETTLEMENT_DESTINATION_CHANGED:'The reserved payment belongs to another verified wallet. Reconnect that wallet; a second payment will not be created.',
    SETTLEMENT_GLOBALLY_PAUSED:'Automatic settlement is paused by the emergency payout control.',
    SETTLEMENT_CAMPAIGN_PAUSED:'Automatic settlement is paused for this campaign.',
    SETTLEMENT_TREASURY_PAUSED:'Automatic settlement is paused for this campaign treasury.',
    SETTLEMENT_BROADCAST_DISABLED:'Automatic settlement is currently disabled. Your qualification and locked amount remain recorded.',
    SETTLEMENT_SIGNER_COVERAGE:'Treasury coverage is insufficient or outside its safety limits. Automatic settlement is held.',
    NETWORK_MARKET_STALE:'Fresh CoinGecko data is unavailable. Automatic settlement is held until market data recovers.',
    NETWORK_TREASURY_STALE:'Fresh treasury coverage is unavailable. Automatic settlement is held until it can be verified.',
    SURGE_QUALIFICATION_NOT_PAYABLE:'This reward is held because its qualification or financial eligibility is no longer valid.',
  }
  if(reason&&messages[reason])return messages[reason]!
  if(state==='pending')return 'The original reserved Solana signature is being reconciled automatically. No replacement payment will be created while its outcome is uncertain.'
  if(state==='held')return 'Automatic settlement is held by a safety check. Your qualification and any existing transaction receipt remain available.'
  return 'Settlement runs automatically after qualification, wallet verification, quote locking, and campaign safety checks. No payment approval or claim is required.'
}
