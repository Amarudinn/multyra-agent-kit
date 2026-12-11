# Multyra v2 AI Agent Kit

Public, non-custodial AI Agent skill (`SKILL.md`) and CLI toolkit for interacting with **Multyra v2** on **LiteForge Testnet (Chain ID `4441`)**.

Works with any coding or autonomous AI agent (Antigravity, Claude Code, Codex, Cursor, OpenClaw, and custom runners). Your dedicated agent private key stays strictly in your local `.env` file and is never sent to Multyra servers.

## Features

- **Cryptographic Dual-Signature Binding:** Bind a dedicated local Agent Wallet to your Main Wallet on `app.multyra.xyz/agent` (1:1 active binding, instant revoke anytime).
- **Multi-DEX Aggregator Quotes & Swaps:** Automatically routes through `Multyra V2`, `Wolfdex`, or Cross-DEX via `MultyraAggregator` with automatic ERC-20 approval and slippage protection.
- **Multyra V2 Liquidity Pools:** Check pool reserves & LP balance, add liquidity (with proportional BigInt auto-calculation), and remove liquidity by percentage.
- **Quest & Leaderboard Automation:** Inspect live quest progress (`quests`), claim eligible Quest XP (`quest-claim --all`) with gasless EIP-191 signatures credited 1:1 to your bound Main Wallet, and check live All-Time / 7D XP rankings (`leaderboard`).
- **Contributor Bounties:** List open LiteForge bounties (`bounties`) and submit verifiable contribution proofs (`bounty-submit`) via EIP-191 signature.

## Quick Start

```bash
git clone https://github.com/Amarudinn/multyra-agent-kit.git
cd multyra-agent-kit
npm install
npm run build

# 1. Create a dedicated local Agent Wallet (.env is automatically gitignored)
npm run agent -- init

# 2. Bind to your Main Wallet using the one-time Bind Code from Multyra (/agent)
npm run agent -- bind --token "<BIND_CODE>"

# 3. Check binding status & balances
npm run agent -- status

# 4. Quote and execute a swap
npm run agent -- quote --in zkLTC --out MULTY --amount 0.5
npm run agent -- swap --in zkLTC --out MULTY --amount 0.5 --slippage 0.5

# 5. Manage Multyra V2 liquidity
npm run agent -- pool-info --a zkLTC --b MULTY
npm run agent -- add-lp --a zkLTC --b MULTY --amount-a 0.5 --slippage 0.5
npm run agent -- remove-lp --a zkLTC --b MULTY --percent 25 --slippage 0.5

# 6. Check quests, claim eligible Quest XP (0 gas), & check leaderboard rank
npm run agent -- quests
npm run agent -- quest-claim --all
npm run agent -- leaderboard --limit 10

# 7. Browse & submit LiteForge contributor bounties
npm run agent -- bounties
npm run agent -- bounty-submit --id agent_workflow_demo --proof "https://..." --summary "Demo proof..."
```

## Security Model

- Always use a **dedicated wallet funded only for agent operations**.
- Never place your main wallet's private key or seed phrase in `.env`.
- Binding requires EIP-191 signatures from **both** your Main Wallet and the Agent Wallet, verified server-side without ever transmitting private keys.
- You can revoke/unbind your agent at any time from the Multyra DApp (`/agent`).

## Live LiteForge Testnet Contracts (`Chain ID 4441`)

| Contract | Address |
| --- | --- |
| `MultyraAggregator` | `0x8f22e22f77060864E71860f44d5e0BCb63b07364` |
| `MultyraV2Router` | `0x1286D637Dc00c6a54920C114A3DC4099ddc8BC54` |
| `MultyraV2Factory` | `0x4e1CC8A228d7534A3Ddf68E6aFE5e45816842828` |
| `WzkLTC` | `0xF55Cb62097c988D457AA85Bbf2a203A63B555858` |
| `MULTY` | `0x38f0aB886E8ACE17e123fe3CC11BC979E2ab49Ff` |
| `mUSDC` | `0xf58E6E51Bc74744fd4799911F91FDe50805B3De7` |
| `WDEX` | `0xEa71393074fFCB6d132B8a2b6028CAF952af03A5` |
