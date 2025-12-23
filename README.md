# SecureFHE: Encrypted Personal Database on FHEVM

SecureFHE is a privacy-first dApp that lets each user create a personal encrypted database on-chain. A user generates a
random EVM address locally, encrypts that address with Zama FHE, and stores the encrypted handle as the user's key. Every
string record is encrypted client-side with AES-256-GCM derived from the address, then stored on-chain as ciphertext. To
decrypt, the user decrypts the encrypted key via the Zama relayer, then uses that key to decrypt the stored record.

## Project Goals

- Provide user-owned encrypted storage without a trusted backend.
- Keep encryption keys private by storing them as FHE ciphertexts.
- Make records easy to index and retrieve without exposing plaintext.
- Deliver a complete end-to-end flow in a single dApp (key creation, storage, retrieval, decryption).

## Problem It Solves

Public blockchains are transparent, which makes storing private strings unsafe. SecureFHE solves this by:

- Keeping plaintext off-chain at all times.
- Storing only encrypted data and public metadata (nonce, timestamp).
- Ensuring the encryption key is protected with FHE and can only be revealed with the user's signature.

## Key Advantages

- End-to-end privacy: plaintext never touches the chain.
- User-owned keys: the key is generated locally and never stored in cleartext on-chain.
- No trusted server: encryption and decryption happen in the client.
- Deterministic retrieval: records are indexable by count and index.
- Clear auditability: on-chain events show when keys and records are created without revealing content.

## How It Works

1. The client generates a random EVM address (the personal key address).
2. The address is encrypted via Zama FHE and stored in the contract as an encrypted handle.
3. The client derives an AES-256-GCM key from the address with `keccak256(address)`.
4. The user encrypts a string locally and stores `ciphertext + nonce` on-chain.
5. To decrypt, the client uses the Zama relayer to decrypt the stored key handle, then decrypts the record locally.

## Architecture Overview

- Smart Contract: `EncryptedDatabase` stores encrypted keys and encrypted records per user.
- Zama FHEVM + Relayer: handles encrypted key storage and user-authorized decryption.
- Frontend dApp: React + Vite UI to manage keys and records.
- Hardhat Tasks: CLI helpers to register keys, store records, and decrypt data.

## Smart Contract Interface

Contract: `contracts/EncryptedDatabase.sol`

- `registerKey(externalEaddress encryptedKey, bytes inputProof)` registers or replaces the encrypted key.
- `hasKey(address user)` checks if a user has a key.
- `getKey(address user)` returns the encrypted key handle.
- `addRecord(bytes ciphertext, bytes12 nonce)` stores a record for the caller.
- `getRecordCount(address user)` returns the number of records for a user.
- `getRecord(address user, uint256 index)` returns ciphertext, nonce, and timestamp.

Events:
- `KeyRegistered(address user)`
- `RecordAdded(address user, uint256 index)`

## Frontend Features

- Wallet connect and chain status (Sepolia).
- Key vault: generate and register a key, or decrypt an existing key.
- Encrypt and store records using AES-256-GCM.
- Load records by index and decrypt them locally.
- No local storage or backend state; all records are pulled from the contract.

## Data Model

Each record is stored as:

- `ciphertext`: AES-256-GCM ciphertext including the auth tag.
- `nonce`: 12-byte AES-GCM nonce.
- `createdAt`: block timestamp for ordering and history.

## Tech Stack

- Smart Contracts: Solidity 0.8.x, Zama FHEVM, FHE library types (`eaddress`, `externalEaddress`).
- Dev Tooling: Hardhat, hardhat-deploy, TypeScript.
- Frontend: React + Vite, wagmi + RainbowKit, viem for reads, ethers for writes.
- Cryptography: Web Crypto API (AES-256-GCM), `keccak256` for key derivation.
- Network: Sepolia testnet (configured via Infura in `hardhat.config.ts`).

## Repository Structure

```
securefhe/
├── contracts/             # Solidity contract(s)
├── deploy/                # Hardhat deploy scripts
├── tasks/                 # Hardhat tasks for CLI usage
├── test/                  # Contract tests
├── deployments/           # Deployment artifacts (includes ABI for frontend)
├── app/                   # React + Vite frontend
├── hardhat.config.ts      # Hardhat configuration
└── README.md
```

## Prerequisites

- Node.js 20+
- npm
- Sepolia testnet wallet with ETH
- Infura API key

## Installation

From the repository root:

```bash
npm install
```

For the frontend:

```bash
cd app
npm install
```

## Environment Variables (Hardhat Only)

Create a `.env` file in the repository root with:

```
PRIVATE_KEY=0xYOUR_PRIVATE_KEY
INFURA_API_KEY=YOUR_INFURA_KEY
ETHERSCAN_API_KEY=OPTIONAL
```

Notes:
- Private key only, no mnemonic.
- The frontend does not use environment variables.

## Compile and Test

```bash
npm run compile
npm run test
```

## Deployments

Local node deployment (for contract testing):

```bash
npx hardhat node
npx hardhat deploy --network localhost
```

Sepolia deployment (after tasks and tests pass):

```bash
npx hardhat deploy --network sepolia
npx hardhat verify --network sepolia <CONTRACT_ADDRESS>
```

## CLI Tasks

These tasks live in `tasks/EncryptedDatabase.ts`.

Get the deployed contract address:

```bash
npx hardhat task:address --network sepolia
```

Register an encrypted key:

```bash
npx hardhat task:register-key --network sepolia
```

Decrypt the stored key for a user:

```bash
npx hardhat task:decrypt-key --network sepolia --user 0xUSER_ADDRESS
```

Encrypt and store a record:

```bash
npx hardhat task:add-record --network sepolia --message "secret text" --key 0xKEY_ADDRESS
```

Fetch and optionally decrypt a record:

```bash
npx hardhat task:get-record --network sepolia --index 0 --user 0xUSER_ADDRESS --key 0xKEY_ADDRESS
```

## Frontend Usage

1. Run the frontend dev server from `app/`.
2. Connect a wallet on Sepolia (the dApp is configured for Sepolia, not localhost chains).
3. Generate and register a key in the Key Vault.
4. Encrypt and store a plaintext string.
5. Load a record by index and decrypt it with your key.

## Security and Privacy Notes

- The encrypted key is stored as an FHE ciphertext handle and can only be decrypted via user authorization.
- Record ciphertexts are public, but without the decrypted key address they are not readable.
- If the decrypted key address is lost, records cannot be recovered.
- Timestamps and record counts are public metadata and may reveal usage patterns.

## Future Roadmap

- Record labels and encrypted tags for better UX.
- Encrypted search or filtering using FHE-compatible metadata.
- Sharing keys with explicit consent for delegated access.
- Batch record upload and pagination helpers.
- Optional off-chain storage with on-chain integrity proofs.

## License

BSD-3-Clause-Clear. See `LICENSE`.
