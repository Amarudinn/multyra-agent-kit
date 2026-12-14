#!/usr/bin/env node
import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import {
  formatUnits,
  parseUnits,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import {
  ERC20_ABI,
  MULTYRA_AGGREGATOR_ABI,
  MULTYRA_V2_FACTORY_ABI,
  MULTYRA_V2_ROUTER_ABI,
} from './abis.js'
import {
  CONTRACTS,
  DEFAULT_BIND_API_URL,
  DEFAULT_BOUNTY_API_URL,
  DEFAULT_QUEST_API_URL,
  DEFAULT_RPC_URL,
  DEFAULT_TOKENS,
  DEX_NAMES,
  LITEFORGE_CHAIN_ID,
  buildAgentBindMessage,
  buildBountySubmitMessage,
  buildQuestClaimMessage,
  liteforge,
  txUrl,
} from './config.js'
import { createClients, ensureAllowance, resolveToken } from './wallet.js'

interface BindTokenPayload {
  v: number
  chainId: number
  mainWallet: Address
  nonce: string
  expiresAt: string
  mainSignature: Hex
  apiUrl?: string
}

function parseFlags(argv: string[]): {
  command: string
  flags: Record<string, string | boolean>
} {
  const command = argv[0] || '--help'
  const flags: Record<string, string | boolean> = {}
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (!next || next.startsWith('--')) {
      flags[key] = true
    } else {
      flags[key] = next
      i += 1
    }
  }
  return { command, flags }
}

function getFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const val = flags[key]
  return typeof val === 'string' ? val : undefined
}

function output(flags: Record<string, string | boolean>, data: unknown, textLines: string[]) {
  if (flags.json) {
    console.log(JSON.stringify(data, null, 2))
  } else {
    console.log(textLines.join('\n'))
  }
}

function ensureEnvGitignored(cwd: string): boolean {
  const giPath = path.join(cwd, '.gitignore')
  if (!fs.existsSync(giPath)) {
    fs.writeFileSync(giPath, '.env\n.env.*\n!.env.example\nnode_modules/\ndist/\n', 'utf8')
    return true
  }
  const content = fs.readFileSync(giPath, 'utf8')
  const lines = content.split(/\r?\n/).map((l) => l.trim())
  if (!lines.includes('.env')) {
    fs.appendFileSync(giPath, '\n.env\n', 'utf8')
    return true
  }
  return false
}

function printHelp() {
  console.log(`Multyra v2 AI Agent CLI (LiteForge Testnet · Chain ID ${LITEFORGE_CHAIN_ID})

Usage:
  npm run agent -- <command> [options]

Commands:
  init [--force]
      Generate a brand-new dedicated Agent wallet and save AGENT_PRIVATE_KEY to local .env.

  bind --token <BIND_CODE> [--label "My Agent"]
      Sign confirmation with your local Agent wallet and complete dual-signature binding.

  status
      Show Agent address, active binding to Main Wallet, and LiteForge token balances.

  quote --in <TOKEN> --out <TOKEN> --amount <NUM>
      Query best multi-DEX quote via MultyraAggregator (Multyra V2, Aggregated V2, Cross-DEX).

  swap --in <TOKEN> --out <TOKEN> --amount <NUM> [--slippage 0.5] [--deadline 20]
      Auto-approve (if ERC-20) and execute best-route swap via MultyraAggregator.

  pool-info --a <TOKEN> --b <TOKEN>
      Inspect Multyra V2 pool reserves, total supply, and your Agent LP balance.

  add-lp --a <TOKEN> --b <TOKEN> --amount-a <NUM> [--amount-b <NUM>] [--slippage 0.5]
      Add liquidity to Multyra V2 (auto-calculates proportional amount-b if pool exists).

  remove-lp --a <TOKEN> --b <TOKEN> --percent <1..100> [--slippage 0.5]
      Remove a percentage of your Agent LP position from Multyra V2.

  quests [--category daily|social|onboarding|agent|milestone] [--wallet 0x...]
      List active Multyra v2 Quests (works before init) and track live 1:1 merged progress if a wallet is set.

  quest-claim --id <QUEST_ID> [--proof <X_POST_URL>] | --all
      Sign EIP-191 proof with your bound Agent wallet and claim eligible Quest XP (0 gas, credited to Main Wallet).

  leaderboard [--window all|7d] [--limit 10] [--wallet 0x...]
      Inspect top Multyra v2 XP rankings (All-Time or 7D) and check your 1:1 merged Main Wallet rank.

  bounties [--wallet 0x...]
      List open LiteForge contributor bounties (MULTY + XP rewards) and optional submission status.

  bounty-submit --id <BOUNTY_ID> --proof <HTTPS_URL> --summary "<TEXT>"
      Sign EIP-191 proof and submit a bounty contribution (credited to your Main Wallet).

Global options:
  --json    Print machine-readable JSON output for AI agents.`)
}

async function cmdInit(flags: Record<string, string | boolean>) {
  const cwd = process.cwd()
  const envPath = path.join(cwd, '.env')
  const force = Boolean(flags.force)

  ensureEnvGitignored(cwd)

  if (fs.existsSync(envPath) && !force) {
    const existing = fs.readFileSync(envPath, 'utf8')
    const match = existing.match(/^AGENT_PRIVATE_KEY=(.+)$/m)
    if (match && match[1].trim().length > 0) {
      const key = (match[1].trim().startsWith('0x')
        ? match[1].trim()
        : `0x${match[1].trim()}`) as Hex
      const account = privateKeyToAccount(key)
      output(
        flags,
        {
          created: false,
          agentAddress: account.address,
          envPath,
          note: 'Existing dedicated Agent wallet detected in .env. Pass --force to replace.',
        },
        [
          `Existing dedicated Agent wallet found in .env`,
          `Agent Address: ${account.address}`,
          `Use --force only if you want to generate a new wallet (back up first).`,
        ],
      )
      return
    }
  }

  const pk = generatePrivateKey()
  const account = privateKeyToAccount(pk)
  const envBody = [
    '# Dedicated Multyra v2 AI Agent wallet (NEVER use your Main Wallet private key)',
    `AGENT_PRIVATE_KEY=${pk}`,
    `LITEFORGE_RPC_URL=${DEFAULT_RPC_URL}`,
    `MULTYRA_BIND_API_URL=${DEFAULT_BIND_API_URL}`,
    '',
  ].join('\n')

  fs.writeFileSync(envPath, envBody, { encoding: 'utf8', mode: 0o600 })

  output(
    flags,
    {
      created: true,
      agentAddress: account.address,
      envPath,
      gitignored: true,
    },
    [
      `Dedicated Agent wallet created and saved to .env (private key hidden, .env gitignored).`,
      `Agent Address: ${account.address}`,
      ``,
      `Next steps:`,
      `1. Fund this Agent Address with a small LiteForge Testnet zkLTC balance for gas & swaps.`,
      `2. Open Multyra DApp > Agent (/agent), click "Generate Bind Code", then run:`,
      `   npm run agent -- bind --token "<BIND_CODE>"`,
    ],
  )
}

function decodeBindToken(raw: string): BindTokenPayload {
  const cleaned = raw.trim().replace(/^multyra_bind_/, '')
  const jsonStr = Buffer.from(cleaned, 'base64url').toString('utf8')
  const parsed = JSON.parse(jsonStr) as BindTokenPayload
  if (
    !parsed ||
    !parsed.mainWallet ||
    !parsed.nonce ||
    !parsed.expiresAt ||
    !parsed.mainSignature
  ) {
    throw new Error('Invalid bind token format.')
  }
  return parsed
}

async function cmdBind(flags: Record<string, string | boolean>) {
  const token = getFlag(flags, 'token')
  if (!token) {
    throw new Error('Missing --token "<BIND_CODE>". Generate one on Multyra DApp (/agent).')
  }

  const payload = decodeBindToken(token)
  const { account } = createClients(true)

  if (account.address.toLowerCase() === payload.mainWallet.toLowerCase()) {
    throw new Error(
      'Your local AGENT_PRIVATE_KEY belongs to the same address as your Main Wallet. Use a separate dedicated Agent wallet.',
    )
  }

  const label = (getFlag(flags, 'label') || 'Multyra Agent').trim().slice(0, 40)
  const agentMsg = buildAgentBindMessage(
    payload.mainWallet,
    account.address,
    payload.nonce,
    payload.expiresAt,
  )
  const agentSignature = await account.signMessage({ message: agentMsg })

  const apiUrl = payload.apiUrl || DEFAULT_BIND_API_URL
  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'verify',
      mainWallet: payload.mainWallet,
      agentWallet: account.address,
      nonce: payload.nonce,
      expiresAt: payload.expiresAt,
      mainSignature: payload.mainSignature,
      agentSignature,
      label,
    }),
  })

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean
    error?: string
    binding?: {
      main_wallet: string
      agent_wallet: string
      label: string
      status: string
      bound_at: string
    }
  }

  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Bind verification failed (HTTP ${res.status}).`)
  }

  output(
    flags,
    {
      ok: true,
      binding: data.binding,
    },
    [
      `Agent binding verified and active.`,
      `Main Wallet : ${data.binding?.main_wallet}`,
      `Agent Wallet: ${data.binding?.agent_wallet}`,
      `Label       : ${data.binding?.label}`,
      `Bound At    : ${data.binding?.bound_at}`,
    ],
  )
}

interface ActiveBindingRow {
  main_wallet: string
  agent_wallet: string
  label: string
  status: string
  bound_at: string
}

async function fetchActiveBinding(walletAddress: string): Promise<ActiveBindingRow | null> {
  try {
    const res = await fetch(
      `${DEFAULT_BIND_API_URL}?wallet=${encodeURIComponent(walletAddress)}`,
    )
    if (!res.ok) return null
    const json = (await res.json()) as { binding?: ActiveBindingRow | null }
    return json.binding ?? null
  } catch {
    return null
  }
}

async function cmdStatus(flags: Record<string, string | boolean>) {
  const { publicClient, account } = createClients(true)

  const nativeBal = await publicClient.getBalance({ address: account.address })
  const balances: Record<string, string> = {
    zkLTC: formatUnits(nativeBal, 18),
  }

  for (const token of DEFAULT_TOKENS.filter((t) => !t.isNative)) {
    const raw = await publicClient
      .readContract({
        address: token.address,
        abi: ERC20_ABI,
        functionName: 'balanceOf',
        args: [account.address],
      })
      .catch(() => 0n)
    balances[token.symbol] = formatUnits(raw, token.decimals)
  }

  const binding = await fetchActiveBinding(account.address)

  output(
    flags,
    {
      chainId: LITEFORGE_CHAIN_ID,
      agentAddress: account.address,
      binding,
      balances,
    },
    [
      `Agent Address: ${account.address}`,
      `Network      : LiteForge Testnet (Chain ${LITEFORGE_CHAIN_ID})`,
      `Bind Status  : ${
        binding
          ? `Active (bound to Main Wallet ${binding.main_wallet}, label "${binding.label}")`
          : 'Not bound yet'
      }`,
      `Balances:`,
      ...Object.entries(balances).map(([sym, val]) => `  - ${sym.padEnd(6)}: ${val}`),
    ],
  )
}

async function cmdQuote(flags: Record<string, string | boolean>) {
  const inRaw = getFlag(flags, 'in')
  const outRaw = getFlag(flags, 'out')
  const amountRaw = getFlag(flags, 'amount')
  if (!inRaw || !outRaw || !amountRaw) {
    throw new Error('Usage: npm run agent -- quote --in <TOKEN> --out <TOKEN> --amount <NUM>')
  }

  const { publicClient } = createClients(false)
  const tokenIn = await resolveToken(publicClient, inRaw)
  const tokenOut = await resolveToken(publicClient, outRaw)
  const amountIn = parseUnits(amountRaw, tokenIn.decimals)
  if (amountIn <= 0n) throw new Error('--amount must be greater than 0.')

  const aggIn = tokenIn.isNative ? zeroAddress : tokenIn.address
  const aggOut = tokenOut.isNative ? zeroAddress : tokenOut.address

  const quote = await publicClient.readContract({
    address: CONTRACTS.aggregator,
    abi: MULTYRA_AGGREGATOR_ABI,
    functionName: 'getBestQuote',
    args: [aggIn, aggOut, amountIn],
  })

  if (quote.routeType === 0 || quote.amountOut === 0n) {
    throw new Error(`No liquidity route found for ${tokenIn.symbol} > ${tokenOut.symbol}.`)
  }

  const dexAName = DEX_NAMES[quote.dexA] ?? `DEX #${quote.dexA}`
  const dexBName = DEX_NAMES[quote.dexB] ?? `DEX #${quote.dexB}`
  const isCrossDex = quote.routeType === 2
  const routeLabel = isCrossDex
    ? `${dexAName} > ${dexBName} (Cross-DEX via zkLTC)`
    : quote.isTwoHop
      ? `${dexAName} (2-hop via zkLTC)`
      : `${dexAName} (Direct)`
  const formattedOut = formatUnits(quote.amountOut, tokenOut.decimals)

  output(
    flags,
    {
      tokenIn: tokenIn.symbol,
      tokenOut: tokenOut.symbol,
      amountIn: amountRaw,
      amountOut: formattedOut,
      routeType: quote.routeType,
      dexA: dexAName,
      dexB: isCrossDex ? dexBName : undefined,
      isTwoHop: quote.isTwoHop,
      routeLabel,
    },
    [
      `Quote: ${amountRaw} ${tokenIn.symbol} > ${formattedOut} ${tokenOut.symbol}`,
      `Route: ${routeLabel}`,
      `Fees : 0.30% LP fee · 0.00% Multyra router fee`,
    ],
  )
}

async function cmdSwap(flags: Record<string, string | boolean>) {
  const inRaw = getFlag(flags, 'in')
  const outRaw = getFlag(flags, 'out')
  const amountRaw = getFlag(flags, 'amount')
  if (!inRaw || !outRaw || !amountRaw) {
    throw new Error(
      'Usage: npm run agent -- swap --in <TOKEN> --out <TOKEN> --amount <NUM> [--slippage 0.5]',
    )
  }

  const slippagePct = Number(getFlag(flags, 'slippage') ?? '0.5')
  if (!Number.isFinite(slippagePct) || slippagePct <= 0 || slippagePct > 50) {
    throw new Error('--slippage must be between 0.01 and 50 (percent).')
  }
  const slippageBps = BigInt(Math.round(slippagePct * 100))
  const deadlineMinutes = Math.max(1, Number(getFlag(flags, 'deadline') ?? '20'))

  const { publicClient, walletClient, account } = createClients(true)
  const tokenIn = await resolveToken(publicClient, inRaw)
  const tokenOut = await resolveToken(publicClient, outRaw)
  const amountIn = parseUnits(amountRaw, tokenIn.decimals)
  if (amountIn <= 0n) throw new Error('--amount must be greater than 0.')

  // Balance pre-check
  const balance = tokenIn.isNative
    ? await publicClient.getBalance({ address: account.address })
    : await publicClient.readContract({
        address: tokenIn.address,
        abi: ERC20_ABI,
        functionName: 'balanceOf',
        args: [account.address],
      })

  if (balance < amountIn) {
    throw new Error(
      `Insufficient ${tokenIn.symbol} balance. Have ${formatUnits(balance, tokenIn.decimals)}, need ${amountRaw}.`,
    )
  }

  const aggIn = tokenIn.isNative ? zeroAddress : tokenIn.address
  const aggOut = tokenOut.isNative ? zeroAddress : tokenOut.address

  const quote = await publicClient.readContract({
    address: CONTRACTS.aggregator,
    abi: MULTYRA_AGGREGATOR_ABI,
    functionName: 'getBestQuote',
    args: [aggIn, aggOut, amountIn],
  })

  if (quote.routeType === 0 || quote.amountOut === 0n) {
    throw new Error(`No liquidity route found for ${tokenIn.symbol} > ${tokenOut.symbol}.`)
  }

  const minOut = (quote.amountOut * (10_000n - slippageBps)) / 10_000n
  const deadline = BigInt(Math.floor(Date.now() / 1000) + deadlineMinutes * 60)

  let approveTx: Hex | null = null
  if (!tokenIn.isNative) {
    approveTx = await ensureAllowance({
      publicClient,
      walletClient,
      account,
      token: tokenIn.address,
      spender: CONTRACTS.aggregator,
      needed: amountIn,
    })
  }

  const swapHash =
    quote.routeType === 2
      ? await walletClient.writeContract({
          account,
          chain: liteforge,
          address: CONTRACTS.aggregator,
          abi: MULTYRA_AGGREGATOR_ABI,
          functionName: 'swapCrossDex',
          args: [
            quote.dexA,
            quote.dexB,
            aggIn,
            aggOut,
            amountIn,
            minOut,
            account.address,
            deadline,
          ],
        })
      : await walletClient.writeContract({
          account,
          chain: liteforge,
          address: CONTRACTS.aggregator,
          abi: MULTYRA_AGGREGATOR_ABI,
          functionName: 'swapSingleDex',
          args: [
            quote.dexA,
            aggIn,
            aggOut,
            amountIn,
            minOut,
            quote.isTwoHop,
            account.address,
            deadline,
          ],
          value: tokenIn.isNative ? amountIn : 0n,
        })

  const receipt = await publicClient.waitForTransactionReceipt({ hash: swapHash })
  if (receipt.status !== 'success') {
    throw new Error(`Swap transaction reverted: ${txUrl(swapHash)}`)
  }

  const dexAName = DEX_NAMES[quote.dexA] ?? `DEX #${quote.dexA}`
  const dexBName = DEX_NAMES[quote.dexB] ?? `DEX #${quote.dexB}`
  const routeLabel = quote.routeType === 2 ? `${dexAName} > ${dexBName}` : dexAName

  output(
    flags,
    {
      ok: true,
      txHash: swapHash,
      explorerUrl: txUrl(swapHash),
      approveTx,
      tokenIn: tokenIn.symbol,
      tokenOut: tokenOut.symbol,
      amountIn: amountRaw,
      expectedOut: formatUnits(quote.amountOut, tokenOut.decimals),
      minOut: formatUnits(minOut, tokenOut.decimals),
      route: routeLabel,
    },
    [
      `Swap confirmed on LiteForge Testnet!`,
      `Sold    : ${amountRaw} ${tokenIn.symbol}`,
      `Expected: ${formatUnits(quote.amountOut, tokenOut.decimals)} ${tokenOut.symbol} (min ${formatUnits(minOut, tokenOut.decimals)})`,
      `Route   : ${routeLabel}`,
      `Tx Hash : ${swapHash}`,
      `Explorer: ${txUrl(swapHash)}`,
    ],
  )
}

async function cmdPoolInfo(flags: Record<string, string | boolean>) {
  const aRaw = getFlag(flags, 'a')
  const bRaw = getFlag(flags, 'b')
  if (!aRaw || !bRaw) {
    throw new Error('Usage: npm run agent -- pool-info --a <TOKEN> --b <TOKEN>')
  }

  const { publicClient, account } = createClients(false)
  const tokenA = await resolveToken(publicClient, aRaw)
  const tokenB = await resolveToken(publicClient, bRaw)

  const pairAddress = await publicClient.readContract({
    address: CONTRACTS.factory,
    abi: MULTYRA_V2_FACTORY_ABI,
    functionName: 'getPair',
    args: [tokenA.address, tokenB.address],
  })

  if (pairAddress === zeroAddress) {
    output(
      flags,
      { exists: false, tokenA: tokenA.symbol, tokenB: tokenB.symbol },
      [`Multyra V2 pool ${tokenA.symbol} / ${tokenB.symbol} does not exist yet.`],
    )
    return
  }

  const [[reserveA, reserveB], totalSupply, lpBalance] = await Promise.all([
    publicClient.readContract({
      address: CONTRACTS.router,
      abi: MULTYRA_V2_ROUTER_ABI,
      functionName: 'getReserves',
      args: [tokenA.address, tokenB.address],
    }),
    publicClient.readContract({
      address: pairAddress,
      abi: ERC20_ABI,
      functionName: 'totalSupply',
    }),
    account
      ? publicClient.readContract({
          address: pairAddress,
          abi: ERC20_ABI,
          functionName: 'balanceOf',
          args: [account.address],
        })
      : Promise.resolve(0n),
  ])

  const sharePct =
    totalSupply > 0n ? Number((lpBalance * 10_000n) / totalSupply) / 100 : 0

  output(
    flags,
    {
      exists: true,
      pairAddress,
      tokenA: tokenA.symbol,
      tokenB: tokenB.symbol,
      reserveA: formatUnits(reserveA, tokenA.decimals),
      reserveB: formatUnits(reserveB, tokenB.decimals),
      totalLpSupply: formatUnits(totalSupply, 18),
      agentLpBalance: formatUnits(lpBalance, 18),
      agentSharePct: sharePct,
    },
    [
      `Multyra V2 Pool: ${tokenA.symbol} / ${tokenB.symbol}`,
      `Pair Address   : ${pairAddress}`,
      `Reserves       : ${formatUnits(reserveA, tokenA.decimals)} ${tokenA.symbol} · ${formatUnits(reserveB, tokenB.decimals)} ${tokenB.symbol}`,
      `Agent LP       : ${formatUnits(lpBalance, 18)} LP (${sharePct.toFixed(2)}% share)`,
    ],
  )
}

async function cmdAddLp(flags: Record<string, string | boolean>) {
  const aRaw = getFlag(flags, 'a')
  const bRaw = getFlag(flags, 'b')
  const amountARaw = getFlag(flags, 'amount-a')
  const amountBRaw = getFlag(flags, 'amount-b')
  if (!aRaw || !bRaw || !amountARaw) {
    throw new Error(
      'Usage: npm run agent -- add-lp --a <TOKEN> --b <TOKEN> --amount-a <NUM> [--amount-b <NUM>] [--slippage 0.5]',
    )
  }

  const slippagePct = Number(getFlag(flags, 'slippage') ?? '0.5')
  const slippageBps = BigInt(Math.round(slippagePct * 100))
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60)

  const { publicClient, walletClient, account } = createClients(true)
  const tokenA = await resolveToken(publicClient, aRaw)
  const tokenB = await resolveToken(publicClient, bRaw)
  if (tokenA.address.toLowerCase() === tokenB.address.toLowerCase()) {
    throw new Error('Token A and Token B must be different.')
  }

  const amountA = parseUnits(amountARaw, tokenA.decimals)
  if (amountA <= 0n) throw new Error('--amount-a must be greater than 0.')

  const pairAddress = await publicClient.readContract({
    address: CONTRACTS.factory,
    abi: MULTYRA_V2_FACTORY_ABI,
    functionName: 'getPair',
    args: [tokenA.address, tokenB.address],
  })

  let amountB: bigint
  if (amountBRaw) {
    amountB = parseUnits(amountBRaw, tokenB.decimals)
  } else {
    if (pairAddress === zeroAddress) {
      throw new Error(
        `Pool ${tokenA.symbol}/${tokenB.symbol} does not exist yet. Provide both --amount-a and --amount-b to initialize it.`,
      )
    }
    const [resA, resB] = await publicClient.readContract({
      address: CONTRACTS.router,
      abi: MULTYRA_V2_ROUTER_ABI,
      functionName: 'getReserves',
      args: [tokenA.address, tokenB.address],
    })
    if (resA === 0n || resB === 0n) {
      throw new Error('Pool reserves are zero. Provide both --amount-a and --amount-b.')
    }
    amountB = (amountA * resB) / resA
  }

  if (amountB <= 0n) throw new Error('Calculated amount B is 0.')

  const minA = (amountA * (10_000n - slippageBps)) / 10_000n
  const minB = (amountB * (10_000n - slippageBps)) / 10_000n

  if (!tokenA.isNative) {
    await ensureAllowance({
      publicClient,
      walletClient,
      account,
      token: tokenA.address,
      spender: CONTRACTS.router,
      needed: amountA,
    })
  }
  if (!tokenB.isNative) {
    await ensureAllowance({
      publicClient,
      walletClient,
      account,
      token: tokenB.address,
      spender: CONTRACTS.router,
      needed: amountB,
    })
  }

  let hash: Hex
  if (tokenA.isNative || tokenB.isNative) {
    const erc20Token = tokenA.isNative ? tokenB : tokenA
    const erc20Desired = tokenA.isNative ? amountB : amountA
    const erc20Min = tokenA.isNative ? minB : minA
    const ethDesired = tokenA.isNative ? amountA : amountB
    const ethMin = tokenA.isNative ? minA : minB

    hash = await walletClient.writeContract({
      account,
      chain: liteforge,
      address: CONTRACTS.router,
      abi: MULTYRA_V2_ROUTER_ABI,
      functionName: 'addLiquidityETH',
      args: [erc20Token.address, erc20Desired, erc20Min, ethMin, account.address, deadline],
      value: ethDesired,
    })
  } else {
    hash = await walletClient.writeContract({
      account,
      chain: liteforge,
      address: CONTRACTS.router,
      abi: MULTYRA_V2_ROUTER_ABI,
      functionName: 'addLiquidity',
      args: [
        tokenA.address,
        tokenB.address,
        amountA,
        amountB,
        minA,
        minB,
        account.address,
        deadline,
      ],
    })
  }

  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  if (receipt.status !== 'success') {
    throw new Error(`Add liquidity transaction reverted: ${txUrl(hash)}`)
  }

  output(
    flags,
    {
      ok: true,
      txHash: hash,
      explorerUrl: txUrl(hash),
      tokenA: tokenA.symbol,
      tokenB: tokenB.symbol,
      amountA: formatUnits(amountA, tokenA.decimals),
      amountB: formatUnits(amountB, tokenB.decimals),
    },
    [
      `Liquidity added to Multyra V2!`,
      `Pair    : ${tokenA.symbol} / ${tokenB.symbol}`,
      `Amounts : ${formatUnits(amountA, tokenA.decimals)} ${tokenA.symbol} + ${formatUnits(amountB, tokenB.decimals)} ${tokenB.symbol}`,
      `Tx Hash : ${hash}`,
      `Explorer: ${txUrl(hash)}`,
    ],
  )
}

async function cmdRemoveLp(flags: Record<string, string | boolean>) {
  const aRaw = getFlag(flags, 'a')
  const bRaw = getFlag(flags, 'b')
  const pctRaw = Number(getFlag(flags, 'percent') ?? '')
  if (!aRaw || !bRaw || !Number.isFinite(pctRaw) || pctRaw <= 0 || pctRaw > 100) {
    throw new Error(
      'Usage: npm run agent -- remove-lp --a <TOKEN> --b <TOKEN> --percent <1..100> [--slippage 0.5]',
    )
  }

  const slippagePct = Number(getFlag(flags, 'slippage') ?? '0.5')
  const slippageBps = BigInt(Math.round(slippagePct * 100))
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60)

  const { publicClient, walletClient, account } = createClients(true)
  const tokenA = await resolveToken(publicClient, aRaw)
  const tokenB = await resolveToken(publicClient, bRaw)

  const pairAddress = await publicClient.readContract({
    address: CONTRACTS.factory,
    abi: MULTYRA_V2_FACTORY_ABI,
    functionName: 'getPair',
    args: [tokenA.address, tokenB.address],
  })
  if (pairAddress === zeroAddress) {
    throw new Error(`No Multyra V2 pool found for ${tokenA.symbol} / ${tokenB.symbol}.`)
  }

  const [[reserveA, reserveB], totalSupply, lpBalance] = await Promise.all([
    publicClient.readContract({
      address: CONTRACTS.router,
      abi: MULTYRA_V2_ROUTER_ABI,
      functionName: 'getReserves',
      args: [tokenA.address, tokenB.address],
    }),
    publicClient.readContract({
      address: pairAddress,
      abi: ERC20_ABI,
      functionName: 'totalSupply',
    }),
    publicClient.readContract({
      address: pairAddress,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [account.address],
    }),
  ])

  if (lpBalance <= 0n || totalSupply <= 0n) {
    throw new Error(`Your Agent wallet holds 0 LP tokens for ${tokenA.symbol} / ${tokenB.symbol}.`)
  }

  const pctBps = BigInt(Math.round(pctRaw * 100))
  const liquidity = (lpBalance * pctBps) / 10_000n
  if (liquidity <= 0n) throw new Error('Calculated LP amount to remove is 0.')

  const expectedA = (liquidity * reserveA) / totalSupply
  const expectedB = (liquidity * reserveB) / totalSupply
  const minA = (expectedA * (10_000n - slippageBps)) / 10_000n
  const minB = (expectedB * (10_000n - slippageBps)) / 10_000n

  await ensureAllowance({
    publicClient,
    walletClient,
    account,
    token: pairAddress,
    spender: CONTRACTS.router,
    needed: liquidity,
  })

  let hash: Hex
  if (tokenA.isNative || tokenB.isNative) {
    const erc20Token = tokenA.isNative ? tokenB : tokenA
    const erc20Min = tokenA.isNative ? minB : minA
    const ethMin = tokenA.isNative ? minA : minB

    hash = await walletClient.writeContract({
      account,
      chain: liteforge,
      address: CONTRACTS.router,
      abi: MULTYRA_V2_ROUTER_ABI,
      functionName: 'removeLiquidityETH',
      args: [erc20Token.address, liquidity, erc20Min, ethMin, account.address, deadline],
    })
  } else {
    hash = await walletClient.writeContract({
      account,
      chain: liteforge,
      address: CONTRACTS.router,
      abi: MULTYRA_V2_ROUTER_ABI,
      functionName: 'removeLiquidity',
      args: [
        tokenA.address,
        tokenB.address,
        liquidity,
        minA,
        minB,
        account.address,
        deadline,
      ],
    })
  }

  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  if (receipt.status !== 'success') {
    throw new Error(`Remove liquidity transaction reverted: ${txUrl(hash)}`)
  }

  output(
    flags,
    {
      ok: true,
      txHash: hash,
      explorerUrl: txUrl(hash),
      percentRemoved: pctRaw,
      expectedA: formatUnits(expectedA, tokenA.decimals),
      expectedB: formatUnits(expectedB, tokenB.decimals),
    },
    [
      `Liquidity removed from Multyra V2 (${pctRaw}%)!`,
      `Est. Received: ${formatUnits(expectedA, tokenA.decimals)} ${tokenA.symbol} + ${formatUnits(expectedB, tokenB.decimals)} ${tokenB.symbol}`,
      `Tx Hash      : ${hash}`,
      `Explorer     : ${txUrl(hash)}`,
    ],
  )
}

interface RemoteQuestItem {
  id: string
  title: string
  category: string
  cadence: 'once' | 'daily'
  metric_type?: string
  target_value: number
  xp_reward: number
  periodKey: string
  progress: number
  eligible: boolean
  claimed: boolean
}

interface RemoteQuestResponse {
  wallet: string | null
  todayUtc?: string
  metrics: {
    mainWallet: string
    boundAgentWallet: string | null
    todayUtc: string
    totalSwaps: number
    totalLiquidity: number
    distinctTokens: number
    dailySwaps: number
    dailyLiquidity: number
    currentStreak: number
    longestStreak: number
  } | null
  quests: RemoteQuestItem[]
  error?: string
}

async function fetchQuestState(walletAddress?: string | null): Promise<RemoteQuestResponse> {
  const query = walletAddress ? `?wallet=${encodeURIComponent(walletAddress)}` : ''
  const res = await fetch(`${DEFAULT_QUEST_API_URL}${query}`)
  const data = (await res.json().catch(() => ({}))) as RemoteQuestResponse
  if (!res.ok) {
    throw new Error(data.error || `Failed to load quests (HTTP ${res.status}).`)
  }
  return data
}

async function cmdQuests(flags: Record<string, string | boolean>) {
  const { account } = createClients(false)
  const walletFlag = getFlag(flags, 'wallet')
  const targetWallet = walletFlag || account?.address || null
  const categoryFilter = getFlag(flags, 'category')?.toLowerCase()
  const state = await fetchQuestState(targetWallet)

  const filtered = categoryFilter
    ? state.quests.filter((q) => q.category.toLowerCase() === categoryFilter)
    : state.quests

  const todayUtc = state.metrics?.todayUtc || state.todayUtc || new Date().toISOString().slice(0, 10)

  if (!targetWallet || !state.metrics) {
    output(
      flags,
      {
        canonicalWallet: null,
        todayUtc,
        quests: filtered,
      },
      [
        `Multyra v2 Active Quests (UTC ${todayUtc})`,
        `Catalog: ${filtered.length} active quest(s) (pass --wallet 0x... or run 'init' to track live progress)`,
        '',
        ...filtered.map((q) => {
          const cadenceTag = q.cadence === 'daily' ? '[DAILY] ' : '[ONCE]  '
          return `${cadenceTag} ${q.id.padEnd(20)} +${String(q.xp_reward).padEnd(4)} XP  (target: ${q.target_value})  ${q.title}`
        }),
      ],
    )
    return
  }

  const claimable = filtered.filter((q) => q.eligible && !q.claimed)
  const claimedCount = filtered.filter((q) => q.claimed).length

  output(
    flags,
    {
      canonicalWallet: state.wallet,
      queriedWallet: targetWallet,
      todayUtc,
      metrics: state.metrics,
      claimableCount: claimable.length,
      claimedCount,
      quests: filtered,
    },
    [
      `Multyra v2 Quests (UTC ${todayUtc})`,
      `Main Wallet  : ${state.wallet}`,
      `Queried      : ${targetWallet}${state.metrics.boundAgentWallet ? ' (merged 1:1 with bound agent)' : ''}`,
      `Activity     : ${state.metrics.totalSwaps} swaps · ${state.metrics.totalLiquidity} LP · ${state.metrics.currentStreak}d streak`,
      `Summary      : ${claimedCount}/${filtered.length} claimed · ${claimable.length} ready to claim`,
      '',
      ...filtered.map((q) => {
        const tag = q.claimed ? '[CLAIMED]  ' : q.eligible ? '[CLAIMABLE]' : '[PROGRESS] '
        const prog = `${Math.min(q.progress, q.target_value)}/${q.target_value}`
        return `${tag} ${q.id.padEnd(20)} +${String(q.xp_reward).padEnd(4)} XP  (${prog})  ${q.title}`
      }),
      ...(claimable.length > 0 && account
        ? ['', `Run: npm run agent -- quest-claim --all`]
        : []),
    ],
  )
}

async function cmdQuestClaim(flags: Record<string, string | boolean>) {
  const { account } = createClients(true)
  const questIdFlag = getFlag(flags, 'id')
  const proofUrlFlag = getFlag(flags, 'proof')?.trim()
  const claimAll = Boolean(flags.all)

  if (!questIdFlag && !claimAll) {
    throw new Error(
      'Usage: npm run agent -- quest-claim --id <QUEST_ID> [--proof <X_POST_URL>] (or pass --all)',
    )
  }

  const state = await fetchQuestState(account.address)
  const targets = claimAll
    ? state.quests.filter(
        (q) =>
          q.eligible &&
          !q.claimed &&
          q.metric_type !== 'x_follow' &&
          q.metric_type !== 'x_tweet',
      )
    : state.quests.filter((q) => q.id === questIdFlag)

  if (targets.length === 0) {
    if (claimAll) {
      output(
        flags,
        { ok: true, claimed: [], note: 'No eligible unclaimed quests right now.' },
        ['No eligible unclaimed quests right now. Run `npm run agent -- quests` to inspect progress.'],
      )
      return
    }
    throw new Error(`Quest '${questIdFlag}' not found. Run 'npm run agent -- quests' to see valid IDs.`)
  }

  const results: Array<{
    questId: string
    title: string
    xpAwarded: number
    wallet: string
    claimedBy: string
  }> = []

  for (const quest of targets) {
    if (quest.claimed) {
      if (!claimAll) {
        throw new Error(`Quest '${quest.id}' is already claimed for period '${quest.periodKey}'.`)
      }
      continue
    }
    const isXTweet = quest.metric_type === 'x_tweet'
    if (isXTweet && !proofUrlFlag) {
      throw new Error(
        `Quest '${quest.id}' requires a public X post URL tagging @multyra_dex. Pass --proof "https://x.com/<handle>/status/<id>".`,
      )
    }
    if (!isXTweet && !quest.eligible) {
      if (!claimAll) {
        throw new Error(
          `Quest '${quest.id}' requirements not met yet (${quest.progress}/${quest.target_value}).`,
        )
      }
      continue
    }

    const timestamp = new Date().toISOString()
    const message = buildQuestClaimMessage(account.address, quest.id, quest.periodKey, timestamp)
    const signature = await account.signMessage({ message })

    const res = await fetch(DEFAULT_QUEST_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wallet: account.address,
        questId: quest.id,
        periodKey: quest.periodKey,
        timestamp,
        signature,
        ...(proofUrlFlag ? { proofUrl: proofUrlFlag } : {}),
      }),
    })

    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      wallet?: string
      claimedBy?: string
      xpAwarded?: number
      error?: string
    }

    if (!res.ok || !json.ok) {
      throw new Error(json.error || `Failed to claim '${quest.id}' (HTTP ${res.status}).`)
    }

    results.push({
      questId: quest.id,
      title: quest.title,
      xpAwarded: json.xpAwarded ?? quest.xp_reward,
      wallet: json.wallet ?? state.wallet ?? account.address,
      claimedBy: json.claimedBy ?? 'agent',
    })
  }

  const totalAwarded = results.reduce((sum, r) => sum + r.xpAwarded, 0)
  output(
    flags,
    {
      ok: true,
      claimedCount: results.length,
      totalXpAwarded: totalAwarded,
      results,
    },
    [
      `Claimed ${results.length} quest(s) for +${totalAwarded} XP (0 gas, EIP-191 verified):`,
      ...results.map(
        (r) => `  - ${r.questId} (+${r.xpAwarded} XP) -> credited to ${r.wallet}`,
      ),
    ],
  )
}

interface RemoteLeaderboardEntry {
  rank: number
  wallet: string
  bound_agent_wallet: string | null
  has_active_agent: boolean
  quests_completed: number
  quest_xp: number
  bounty_xp: number
  total_xp: number
  current_streak: number
  active_days: number
  last_active_at: string | null
}

interface RemoteLeaderboardResponse {
  window: 'all' | '7d'
  totalRanked: number
  wallet: string | null
  myRank: RemoteLeaderboardEntry | null
  entries: RemoteLeaderboardEntry[]
  error?: string
}

function shortAddr(addr: string): string {
  return addr.length >= 12 ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : addr
}

async function cmdLeaderboard(flags: Record<string, string | boolean>) {
  const { account } = createClients(false)
  const walletFlag = getFlag(flags, 'wallet')
  const targetWallet = walletFlag || account?.address || null
  const rawWindow = (getFlag(flags, 'window') || 'all').toLowerCase()
  if (rawWindow !== 'all' && rawWindow !== '7d') {
    throw new Error('Invalid --window value. Use "all" or "7d".')
  }
  const rawLimit = Number(getFlag(flags, 'limit') || '10')
  if (!Number.isFinite(rawLimit) || rawLimit < 1 || rawLimit > 100) {
    throw new Error('Invalid --limit value. Use a number between 1 and 100.')
  }
  const limit = Math.trunc(rawLimit)

  const params = new URLSearchParams({
    view: 'leaderboard',
    window: rawWindow,
    limit: String(limit),
  })
  if (targetWallet) {
    params.set('wallet', targetWallet)
  }

  const res = await fetch(`${DEFAULT_QUEST_API_URL}?${params.toString()}`)
  const data = (await res.json().catch(() => ({}))) as RemoteLeaderboardResponse
  if (!res.ok) {
    throw new Error(data.error || `Failed to load leaderboard (HTTP ${res.status}).`)
  }
  if (!Array.isArray(data.entries)) {
    throw new Error(
      'Leaderboard API mode is not enabled on quest-claim yet. Deploy the latest supabase/functions/quest-claim/index.ts.',
    )
  }

  const label = data.window === '7d' ? 'Last 7 Days' : 'All-Time'
  const lines: string[] = [
    `Multyra v2 Leaderboard (${label}) · ${data.totalRanked} ranked wallet(s)`,
  ]

  if (data.wallet) {
    if (data.myRank) {
      const streakLabel =
        data.window === '7d'
          ? `${data.myRank.active_days}d active`
          : `${data.myRank.current_streak}d streak`
      lines.push(
        `Your Rank : #${data.myRank.rank} · ${data.myRank.wallet} · ${data.myRank.total_xp} XP (${data.myRank.quests_completed} quests · ${streakLabel})`,
      )
    } else {
      lines.push(
        `Your Rank : Unranked (${data.wallet}). Claim a Quest to enter the leaderboard.`,
      )
    }
  }

  lines.push('')
  if (data.entries.length === 0) {
    lines.push('No ranked wallets found for this window yet.')
  } else {
    for (const row of data.entries) {
      const rankCol = `#${row.rank}`.padEnd(5)
      const walletCol = shortAddr(row.wallet).padEnd(15)
      const agentTag = row.has_active_agent ? '[AGENT]' : '       '
      const xpCol = `${row.total_xp} XP`.padStart(10)
      const qCol = `${row.quests_completed}Q`.padStart(4)
      const sCol =
        data.window === '7d'
          ? `${row.active_days}d`.padStart(4)
          : `${row.current_streak}d`.padStart(4)
      lines.push(`${rankCol} ${walletCol} ${agentTag}  ${xpCol}  ${qCol}  ${sCol}`)
    }
  }

  output(
    flags,
    {
      window: data.window,
      totalRanked: data.totalRanked,
      canonicalWallet: data.wallet,
      queriedWallet: targetWallet,
      myRank: data.myRank,
      entries: data.entries,
    },
    lines,
  )
}

interface RemoteBountySummary {
  id: string
  title: string
  category: string
  difficulty: string
  reward_multy: string | number
  xp_reward: number
  max_slots: number
  remaining_slots: number
  status: string
}

interface RemoteBountySubmission {
  id: number
  bounty_id: string
  status: string
  proof_url: string
  payout_tx_hash: string | null
  submitted_at: string
}

async function cmdBounties(flags: Record<string, string | boolean>) {
  const { account } = createClients(false)
  const targetWallet = getFlag(flags, 'wallet') || account?.address || null
  const query = targetWallet ? `?wallet=${encodeURIComponent(targetWallet)}` : ''
  const res = await fetch(`${DEFAULT_BOUNTY_API_URL}${query}`)
  const data = (await res.json().catch(() => ({}))) as {
    wallet?: string | null
    bounties?: RemoteBountySummary[]
    submissions?: RemoteBountySubmission[]
    error?: string
  }
  if (!res.ok) {
    throw new Error(data.error || `Failed to load bounties (HTTP ${res.status}).`)
  }

  const bounties = data.bounties ?? []
  const submissions = data.submissions ?? []
  const subByBounty = new Map<string, RemoteBountySubmission>()
  for (const s of submissions) {
    if (!subByBounty.has(s.bounty_id)) subByBounty.set(s.bounty_id, s)
  }

  output(
    flags,
    {
      canonicalWallet: data.wallet ?? null,
      bounties,
      submissions,
    },
    [
      `Multyra v2 Bounties (LiteForge Testnet)`,
      ...(data.wallet ? [`Wallet: ${data.wallet}`] : []),
      '',
      ...bounties.map((b) => {
        const sub = subByBounty.get(b.id)
        const statusTag = sub ? `[${sub.status.toUpperCase()}]` : `[${b.status.toUpperCase()}]`
        return `${statusTag.padEnd(10)} ${b.id.padEnd(22)} ${String(b.reward_multy).padStart(5)} MULTY + ${b.xp_reward} XP  (${b.remaining_slots}/${b.max_slots} left)  ${b.title}`
      }),
    ],
  )
}

async function cmdBountySubmit(flags: Record<string, string | boolean>) {
  const bountyId = getFlag(flags, 'id')
  const proofUrl = getFlag(flags, 'proof')
  const summary = getFlag(flags, 'summary')

  if (!bountyId || !proofUrl || !summary) {
    throw new Error(
      'Usage: npm run agent -- bounty-submit --id <BOUNTY_ID> --proof <HTTPS_URL> --summary "<TEXT>"',
    )
  }

  const { account } = createClients(true)
  const timestamp = new Date().toISOString()
  const message = buildBountySubmitMessage(account.address, bountyId, proofUrl, timestamp)
  const signature = await account.signMessage({ message })

  const res = await fetch(DEFAULT_BOUNTY_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'submit',
      wallet: account.address,
      bountyId,
      proofUrl,
      summary,
      timestamp,
      signature,
    }),
  })

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean
    wallet?: string
    submission?: { id: number; bounty_id: string; status: string; submitted_at: string }
    error?: string
  }

  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Bounty submission failed (HTTP ${res.status}).`)
  }

  output(
    flags,
    {
      ok: true,
      wallet: data.wallet,
      submission: data.submission,
    },
    [
      `Bounty submission recorded (pending review)!`,
      `Submission ID : #${data.submission?.id}`,
      `Bounty ID     : ${data.submission?.bounty_id}`,
      `Credited To   : ${data.wallet}`,
      `Proof URL     : ${proofUrl}`,
    ],
  )
}

async function main() {
  const { command, flags } = parseFlags(process.argv.slice(2))

  switch (command) {
    case '--help':
    case '-h':
    case 'help':
      printHelp()
      return
    case 'init':
      await cmdInit(flags)
      return
    case 'bind':
      await cmdBind(flags)
      return
    case 'status':
      await cmdStatus(flags)
      return
    case 'quote':
      await cmdQuote(flags)
      return
    case 'swap':
      await cmdSwap(flags)
      return
    case 'pool-info':
      await cmdPoolInfo(flags)
      return
    case 'add-lp':
      await cmdAddLp(flags)
      return
    case 'remove-lp':
      await cmdRemoveLp(flags)
      return
    case 'quests':
      await cmdQuests(flags)
      return
    case 'quest-claim':
      await cmdQuestClaim(flags)
      return
    case 'leaderboard':
      await cmdLeaderboard(flags)
      return
    case 'bounties':
      await cmdBounties(flags)
      return
    case 'bounty-submit':
      await cmdBountySubmit(flags)
      return
    default:
      console.error(`Unknown command: ${command}\n`)
      printHelp()
      process.exitCode = 1
  }
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err)
  console.error(`Error: ${message}`)
  process.exitCode = 1
})
