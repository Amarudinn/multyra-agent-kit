import {
  createPublicClient,
  createWalletClient,
  http,
  isAddress,
  maxUint256,
  type Address,
  type Hex,
} from 'viem'
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'
import { ERC20_ABI } from './abis.js'
import {
  DEFAULT_RPC_URL,
  DEFAULT_TOKENS,
  liteforge,
  type TokenSpec,
} from './config.js'

export type LiteForgePublicClient = ReturnType<typeof createPublicClient>
export type LiteForgeWalletClient = ReturnType<typeof createWalletClient>

export function createClients(requireSigner: true): {
  publicClient: LiteForgePublicClient
  walletClient: LiteForgeWalletClient
  account: PrivateKeyAccount
}
export function createClients(requireSigner: false): {
  publicClient: LiteForgePublicClient
  walletClient: LiteForgeWalletClient | null
  account: PrivateKeyAccount | null
}
export function createClients(requireSigner: boolean): {
  publicClient: LiteForgePublicClient
  walletClient: LiteForgeWalletClient | null
  account: PrivateKeyAccount | null
} {
  const transport = http(DEFAULT_RPC_URL)
  const publicClient = createPublicClient({
    chain: liteforge,
    transport,
  })

  const rawKey = (process.env.AGENT_PRIVATE_KEY || '').trim()
  if (!rawKey) {
    if (requireSigner) {
      throw new Error(
        'AGENT_PRIVATE_KEY is missing in .env. Run `npm run agent -- init` first to create a dedicated agent wallet.',
      )
    }
    return { publicClient, walletClient: null, account: null }
  }

  const normalized = (rawKey.startsWith('0x') ? rawKey : `0x${rawKey}`) as Hex
  if (!/^0x[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new Error('AGENT_PRIVATE_KEY in .env is not a valid 32-byte hex private key.')
  }

  const account = privateKeyToAccount(normalized)
  const walletClient = createWalletClient({
    account,
    chain: liteforge,
    transport,
  })

  return { publicClient, walletClient, account }
}

export async function resolveToken(
  publicClient: ReturnType<typeof createPublicClient>,
  input: string,
): Promise<TokenSpec> {
  const trimmed = input.trim()
  const lower = trimmed.toLowerCase()

  const builtIn = DEFAULT_TOKENS.find(
    (t) =>
      t.symbol.toLowerCase() === lower ||
      t.address.toLowerCase() === lower ||
      (lower === 'eth' && t.isNative),
  )
  if (builtIn) return builtIn

  if (!isAddress(trimmed)) {
    throw new Error(
      `Unknown token '${input}'. Use a default symbol (${DEFAULT_TOKENS.map((t) => t.symbol).join(', ')}) or a valid 0x ERC-20 address.`,
    )
  }

  const address = trimmed as Address
  const [symbol, name, decimals] = await Promise.all([
    publicClient.readContract({ address, abi: ERC20_ABI, functionName: 'symbol' }),
    publicClient
      .readContract({ address, abi: ERC20_ABI, functionName: 'name' })
      .catch(() => 'Custom Token'),
    publicClient.readContract({ address, abi: ERC20_ABI, functionName: 'decimals' }),
  ])

  return {
    symbol,
    name,
    address,
    decimals: Number(decimals),
    isNative: false,
  }
}

export async function ensureAllowance(params: {
  publicClient: ReturnType<typeof createPublicClient>
  walletClient: ReturnType<typeof createWalletClient>
  account: PrivateKeyAccount
  token: Address
  spender: Address
  needed: bigint
}): Promise<Hex | null> {
  const { publicClient, walletClient, account, token, spender, needed } = params
  const current = await publicClient.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: 'allowance',
    args: [account.address, spender],
  })

  if (current >= needed) return null

  const approveHash = await walletClient.writeContract({
    account,
    chain: liteforge,
    address: token,
    abi: ERC20_ABI,
    functionName: 'approve',
    args: [spender, maxUint256],
  })

  const receipt = await publicClient.waitForTransactionReceipt({ hash: approveHash })
  if (receipt.status !== 'success') {
    throw new Error(`ERC-20 approve transaction reverted: ${approveHash}`)
  }
  return approveHash
}
