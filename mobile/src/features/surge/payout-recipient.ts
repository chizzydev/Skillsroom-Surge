import { address } from '@solana/kit'

type PayoutRecipientInput = {
  selectedAddress: string | null
  chain: string | null
  status: string
  boundAddress?: string | null
}

// Read the wallet store again when submitting, rather than trusting a rendered address.
export function payoutRecipient(input: PayoutRecipientInput): string {
  if (input.chain !== 'solana:devnet') throw new Error('Select Solana devnet before requesting a reward payout.')
  if (!input.selectedAddress) throw new Error('Connect your Solana wallet first.')
  const recipient = String(address(input.selectedAddress))
  if (input.status !== 'quoted' && input.status !== 'payout_pending') {
    throw new Error('Only a locked reward can be paid.')
  }
  if (input.status === 'payout_pending' && !input.boundAddress) {
    throw new Error('The pending payout has no bound wallet. Refresh Surge before retrying.')
  }
  if (input.boundAddress && input.boundAddress !== recipient) {
    throw new Error('This reward is bound to another wallet. Connect that wallet to resume.')
  }
  return recipient
}
