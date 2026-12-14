---
name: multyra-agent
description: "Set up a dedicated local AI Agent wallet, complete cryptographic dual-signature binding to a user's Main Wallet on Multyra v2 (LiteForge Testnet, Chain 4441), and execute multi-DEX Swaps and Multyra V2 Liquidity Pool operations."
---

# Multyra v2 AI Agent Skill

Use this skill when a user asks you to connect, bind, swap, or manage liquidity pools on **Multyra v2** (**LiteForge Testnet, Chain ID `4441`**).

- **Repository:** `https://github.com/Amarudinn/multyra-agent-kit`
- **Network:** LiteForge Testnet (`Chain ID 4441`)
- **RPC:** `https://rpc.testnet.liteforge.zeeve.net`
- **Explorer:** `https://explorer.testnet.liteforge.zeeve.net`
- **Current Scope:** Wallet Binding, Multi-DEX Aggregator Swap (`Multyra V2`, Aggregated LiteForge V2 Liquidity, Cross-DEX), Multyra V2 Liquidity Pools (`add-lp`, `remove-lp`, `pool-info`), Quest XP Inspection & Gasless EIP-191 Claiming (`quests`, `quest-claim`), Leaderboard Rankings (`leaderboard`), and Contributor Bounties (`bounties`, `bounty-submit`).

---

## Mandatory Security Rules (Always Enforce Before Acting)

1. **Dedicated Agent Wallet Only:** Before generating or saving any private key, confirm with the user that this wallet is a **separate, dedicated wallet exclusively for the AI agent** and that they will **never** supply their main wallet's private key or seed phrase.
2. **Keep `.env` Local and Private:** Never print, log, upload, commit, or transmit `AGENT_PRIVATE_KEY` outside the user's local `.env` file. Always verify `.env` is listed in `.gitignore`.
3. **Never Guess On-Chain Transactions:** Always run `quote` or `pool-info` before executing `swap`, `add-lp`, or `remove-lp`. Respect user slippage limits (default `0.5%`, never exceed `5%` without explicit user approval).
4. **Transparent Reporting:** After every on-chain transaction, report the exact amounts, route/DEX used, transaction hash, and LiteForge Explorer URL.

---

## Step 1: Install the Toolkit

If the toolkit is not already in the current workspace, clone the public repository and install dependencies:

```bash
git clone https://github.com/Amarudinn/multyra-agent-kit.git
cd multyra-agent-kit
npm install
npm run build
```

Verify the CLI works:

```bash
npm run agent -- --help
```

---

## Step 2: Initialize the Dedicated Agent Wallet

First ask the user whether they want you to:
- **Option A (Recommended):** Generate a brand-new dedicated wallet automatically, OR
- **Option B:** Use a separate dedicated wallet they created themselves (the user places its private key into `.env` as `AGENT_PRIVATE_KEY=0x...`).

To generate a new dedicated agent wallet safely (automatically updates `.env` and verifies `.gitignore` without echoing the private key):

```bash
npm run agent -- init
```

After initialization, share **only the public Agent Wallet address** with the user and remind them to fund it with a small testnet balance (`zkLTC` for gas and swaps, plus any ERC-20 tokens like `MULTY` or `mUSDC`) from their Main Wallet.

---

## Step 3: Bind the Agent Wallet to the User's Main Wallet (Dual-Signature)

1. Ask the user to open **Multyra DApp > Agent (`/agent`)**, connect their **Main Wallet**, and click **Generate Bind Code** (this asks their Main Wallet to sign a one-time EIP-191 challenge).
2. The user pastes the generated **Bind Code** (or full command) to you.
3. Run the bind command with your local Agent Wallet:

```bash
npm run agent -- bind --token "<BIND_CODE>" --label "Multyra Agent"
```

This signs the cryptographic confirmation with the local Agent Wallet and submits both signatures to the Multyra verification endpoint. Once verified, confirm the active binding with:

```bash
npm run agent -- status
```

---

## Step 4: Execute Swap & Pool Operations

All commands accept `--json` for structured output.

### Check Balances & Binding Status
```bash
npm run agent -- status
```

### Get Best Multi-DEX Quote (Multyra V2, Aggregated V2, Cross-DEX)
```bash
npm run agent -- quote --in zkLTC --out MULTY --amount 1
```
Supports default symbols (`zkLTC`, `MULTY`, `mUSDC`) or any ERC-20 contract address (`0x...`) on LiteForge Testnet.

### Execute Swap via `MultyraAggregator`
Auto-approves ERC-20 allowance when required and executes the best on-chain route:
```bash
npm run agent -- swap --in zkLTC --out MULTY --amount 1 --slippage 0.5
```

### Inspect a Multyra V2 Liquidity Pool
```bash
npm run agent -- pool-info --a zkLTC --b MULTY
```

### Add Liquidity to Multyra V2
If the pool already exists, omit `--amount-b` to auto-calculate the exact proportional amount from live reserves:
```bash
npm run agent -- add-lp --a zkLTC --b MULTY --amount-a 1 --slippage 0.5
```
For creating a brand-new pool, provide both `--amount-a` and `--amount-b`:
```bash
npm run agent -- add-lp --a zkLTC --b mUSDC --amount-a 1 --amount-b 50 --slippage 0.5
```

### Remove Liquidity from Multyra V2
```bash
npm run agent -- remove-lp --a zkLTC --b MULTY --percent 50 --slippage 0.5
```

---

## Step 5: Quest XP & Contributor Bounties (Gasless EIP-191)

When your Agent wallet is actively bound 1:1 to the user's Main Wallet, Quest XP claims and Bounty submissions signed by the Agent wallet are automatically verified and credited to the Main Wallet with zero gas fees.

### Check Live Quest Progress & Eligibility
Works even before `init` (shows the active quest catalog), or pass `--wallet 0x...` to inspect a specific wallet's progress:
```bash
npm run agent -- quests
npm run agent -- quests --category daily --json
npm run agent -- quests --wallet 0xYOUR_WALLET
```

### Claim Eligible Quest XP (Single, Social X Proof, or All)
```bash
npm run agent -- quest-claim --id daily_swap_1
npm run agent -- quest-claim --id tweet_x_multyra --proof "https://x.com/<handle>/status/<id>"
npm run agent -- quest-claim --all
```

### Check Leaderboard Rankings & Wallet Rank
Works even before `init` (shows top All-Time or 7D rankings), or pass `--wallet 0x...` to inspect a specific wallet's merged Main Wallet rank and XP:
```bash
npm run agent -- leaderboard
npm run agent -- leaderboard --window 7d --limit 20
npm run agent -- leaderboard --wallet 0xYOUR_WALLET --json
```

### Browse Open Contributor Bounties
```bash
npm run agent -- bounties
npm run agent -- bounties --wallet 0xYOUR_WALLET
```

### Submit Verifiable Bounty Proof
Always confirm the exact proof URL and summary with the user before submitting:
```bash
npm run agent -- bounty-submit --id agent_workflow_demo --proof "https://explorer.testnet.liteforge.zeeve.net/tx/0x..." --summary "Bound dedicated agent, executed swap and LP deposit, and claimed daily quest via CLI."
```

---

## Revoking / Unbinding

The user always stays in full control and can click **Unbind Agent** at any time on Multyra DApp (`/agent`) using their Main Wallet signature.
