# PATCHWORK

Tezos outfit studio prototype: connect a Kukai-compatible wallet on Shadownet, read FA2 wearables from TzKT/Objkt, equip by metadata slot, preview the combined image, and mint a final character NFT to the wallet that burned the parts.

## Shadownet public mint flow

The final collection is a **new PATCHWORK FA2 collection**, not the existing Objkt factory collection `KT1ExtaUP1PLASrvo7Fd14DVqVDs5TfYcbyq` (that contract restricts mint to its administrator). The new public `mint` entrypoint is callable by anyone but only accepts a PATCHWORK authorization signature. The signed data binds the recipient, burn transaction, metadata URI, SHA-256 image hash, one-use nonce and expiry. The contract consumes both the nonce and burn hash, preventing replay or duplicate minting from the same burn.

1. The browser renders and saves a PNG locally before any transaction.
2. The user's Shadownet wallet transfers the selected FA2 NFTs to the standard burn address.
3. The Supabase Edge Function verifies the applied burn on Shadownet, saves the PNG in private Storage, pins PNG/metadata to IPFS, and signs a one-hour permit with a dedicated verifier key.
4. The user signs the mint operation. The new contract checks the permit and mints directly to the wallet in the permit.
5. Supabase records the burn, backup, permit, submitted mint and confirmed mint in the admin history. Admin login is read-only for this flow and keeps access to the PNG backups.

The burn is an irreversible transfer to an unusable address, not a contract-level supply burn. The app must not allow burn while any required testnet configuration is missing.

## First-time Shadownet setup

The code and migration are prepared, but a new contract address must be originated before the end-to-end flow can be enabled. Do not set the GitHub variable until the contract is originated and its mint entrypoint has been checked on Shadownet.

1. Apply `supabase/migrations/202612030002_public_mint_trials.sql` in the Supabase SQL Editor. This is additive; it preserves the existing mint history and adds permit fields and append-only event history.
2. Generate a **dedicated Shadownet permit signer key** and keep its secret private. Compile `contracts/public_mint.py` with `PATCHWORK_PERMIT_PUBLIC_KEY` set to that key's `edpk…` public key; the source's test key is only for local compilation and must not be used for origination. Originate the compiled contract as a new Shadownet FA2 collection from your test wallet, then save the resulting `KT1…` address. SmartPy's IDE includes a Michelson origination flow; its docs also describe compiling and originating with Octez. Confirm the contract exposes FA2 `transfer`, `balance_of`, token metadata and the permit-gated `mint` entrypoint.
3. Deploy Edge Functions `submit-mint-request` and `record-public-mint`; remove the old unused `pin-mint-artifact` function after the migration. Configure Supabase function secrets:
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `PINATA_JWT`
   - `PATCHWORK_CREATOR_ADDRESS` (public Shadownet creator address used in metadata)
   - `PATCHWORK_PUBLIC_MINT_COLLECTION` (the new originated Shadownet `KT1…`)
   - `PATCHWORK_PERMIT_SECRET_KEY` (dedicated testnet signing key; never put this in GitHub, `.env`, or frontend variables)
   - `PATCHWORK_PERMIT_PUBLIC_KEY` (the matching public key, also used as the contract verifier)
4. In GitHub repository Actions variables set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `PATCHWORK_PUBLIC_MINT_COLLECTION`. For local development set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_PUBLIC_MINT_COLLECTION` in `.env.local`.
5. Deploy the new frontend and verify `/admin.html` displays burn/permit/mint history and private PNG backups. Only then test with Shadownet-only sample NFTs and test tez.

Use a dedicated testnet key for the verifier. Anyone with that private key could sign mint permits, so it must stay in Supabase secrets. The collection owner and token recipient are still the user wallet; the verifier key only authorizes contract minting.

## Existing setup

- Admin accounts are stored in `public.patchwork_admins`; only allowlisted Supabase users can read history and private backups.
- The Shadownet reference wearable collection is `KT1S3q8vJCb91uPqFM9DXSRwGRFjaXNgz44H`.
- Wallet NFT balances and transaction confirmations use TzKT. The app hides the wallet's native tez balance.
- Lowest active Objkt asks are only indicative estimates; testnet tez has no cash value.

## Run locally

```sh
npm ci
npm run dev
```

If the public mint collection, Edge Function secrets, migration or private backup bucket is missing, the app blocks the burn confirmation.

## Deploy

Push to `main` to build and deploy the static site to GitHub Pages through `.github/workflows/deploy.yml`.
