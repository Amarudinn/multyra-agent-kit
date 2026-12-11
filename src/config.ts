import { defineChain, type Address } from 'viem'

export const LITEFORGE_CHAIN_ID = 4441
export const DEFAULT_RPC_URL =
  process.env.LITEFORGE_RPC_URL || 'https://rpc.testnet.liteforge.zeeve.net'
export const EXPLORER_URL = 'https://explorer.testnet.liteforge.zeeve.net'
export const DEFAULT_BIND_API_URL =
  process.env.MULTYRA_BIND_API_URL ||
  'https://szajobxpxllpgaoepqfh.supabase.co/functions/v1/agent-bind'
export const DEFAULT_QUEST_API_URL =
  process.env.MULTYRA_QUEST_API_URL ||
  'https://szajobxpxllpgaoepqfh.supabase.co/functions/v1/quest-claim'
export const DEFAULT_BOUNTY_API_URL =
  process.env.MULTYRA_BOUNTY_API_URL ||
  'https://szajobxpxllpgaoepqfh.supabase.co/functions/v1/bounty-api'

export const liteforge = defineChain({
  id: LITEFORGE_CHAIN_ID,
  name: 'LiteForge Testnet',
  nativeCurrency: {
    name: 'zkLTC',
    symbol: 'zkLTC',
    decimals: 18,
  },
  rpcUrls: {
    default: { http: [DEFAULT_RPC_URL] },
  },
  blockExplorers: {
    default: {
      name: 'LiteForge Explorer',
      url: EXPLORER_URL,
    },
  },
  testnet: true,
})

export const CONTRACTS = {
  wzkltc: '0xF55Cb62097c988D457AA85Bbf2a203A63B555858' as Address,
  multy: '0x38f0aB886E8ACE17e123fe3CC11BC979E2ab49Ff' as Address,
  musdc: '0xf58E6E51Bc74744fd4799911F91FDe50805B3De7' as Address,
  wdex: '0xEa71393074fFCB6d132B8a2b6028CAF952af03A5' as Address,
  factory: '0x4e1CC8A228d7534A3Ddf68E6aFE5e45816842828' as Address,
  router: '0x1286D637Dc00c6a54920C114A3DC4099ddc8BC54' as Address,
  aggregator: '0x8f22e22f77060864E71860f44d5e0BCb63b07364' as Address,
} as const

export const DEX_NAMES: Record<number, string> = {
  0: 'Multyra V2',
  1: 'Wolfdex',
}

export interface TokenSpec {
  symbol: string
  name: string
  address: Address
  decimals: number
  isNative: boolean
}

export const DEFAULT_TOKENS: TokenSpec[] = [
  {
    symbol: 'zkLTC',
    name: 'LiteForge Native',
    address: CONTRACTS.wzkltc,
    decimals: 18,
    isNative: true,
  },
  {
    symbol: 'MULTY',
    name: 'Multyra',
    address: CONTRACTS.multy,
    decimals: 18,
    isNative: false,
  },
  {
    symbol: 'mUSDC',
    name: 'Multyra USDC',
    address: CONTRACTS.musdc,
    decimals: 6,
    isNative: false,
  },
  {
    symbol: 'WDEX',
    name: 'Wolfdex',
    address: CONTRACTS.wdex,
    decimals: 18,
    isNative: false,
  },
]

export function txUrl(hash: string): string {
  return `${EXPLORER_URL}/tx/${hash}`
}

export function buildAgentBindMessage(
  mainWallet: string,
  agentWallet: string,
  nonce: string,
  expiresAt: string,
): string {
  return [
    'Multyra v2 Agent Binding Confirmation',
    `Chain ID: ${LITEFORGE_CHAIN_ID}`,
    `Main Wallet: ${mainWallet.toLowerCase()}`,
    `Agent Wallet: ${agentWallet.toLowerCase()}`,
    `Nonce: ${nonce}`,
    `Expires At: ${expiresAt}`,
    '',
    'Sign this message with your dedicated Agent wallet to complete binding on Multyra v2.',
  ].join('\n')
}

export function buildQuestClaimMessage(
  wallet: string,
  questId: string,
  periodKey: string,
  timestamp: string,
): string {
  return [
    'Multyra v2 Quest Claim',
    `Chain ID: ${LITEFORGE_CHAIN_ID}`,
    `Wallet: ${wallet.toLowerCase()}`,
    `Quest ID: ${questId}`,
    `Period: ${periodKey}`,
    `Timestamp: ${timestamp}`,
    '',
    'Sign this message to claim your verified Quest XP on Multyra v2.',
  ].join('\n')
}

export function buildBountySubmitMessage(
  wallet: string,
  bountyId: string,
  proofUrl: string,
  timestamp: string,
): string {
  return [
    'Multyra v2 Bounty Submission',
    `Chain ID: ${LITEFORGE_CHAIN_ID}`,
    `Wallet: ${wallet.toLowerCase()}`,
    `Bounty ID: ${bountyId}`,
    `Proof URL: ${proofUrl}`,
    `Timestamp: ${timestamp}`,
    '',
    'Sign this message to submit your contribution proof on Multyra v2.',
  ].join('\n')
}
