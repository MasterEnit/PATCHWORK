# PATCHWORK

masterenitcandoanything ft tdhsan

Tezos outfit studio prototype: connect a Kukai-compatible wallet, read wallet balances and FA2 NFTs from TzKT, inspect token metadata, and review an outfit made from NFT artwork layers.

The Shadownet test collection used as a metadata reference is [KT1S3q8vJCb91uPqFM9DXSRwGRFjaXNgz44H](https://shadownet.objkt.com/collections/KT1S3q8vJCb91uPqFM9DXSRwGRFjaXNgz44H). Metadata keys, descriptions, tags and attributes are read from the token metadata; a `clothes` key/tag maps to the top/shirt slot. Slot suggestions can be changed manually. NFT artwork is displayed without a Nightshift color filter.

Wallet FA2 NFT balances are read from [TzKT](https://docs.tezos.com/developing/information/indexers); the native tez balance is not shown in the interface. Lowest active Objkt asks are shown as an indicative estimate when the Objkt Shadownet API returns them. Testnet tez is not real currency, and listing asks are not guaranteed sale values.

The outfit review exports a square PNG to the browser's downloads and local IndexedDB before any transaction. On Shadownet, the confirmation flow asks the connected wallet to transfer one edition of each equipped skin to the Tezos burn address and waits for TzKT to confirm the operation. The app then verifies the burn, uploads a private backup to the admin queue, and assigns the request to the collection admin. This is an irreversible transfer to an unusable address, not a contract-level supply burn.

The admin dashboard is available at `/admin.html`. It uses a Supabase Auth email/password account for admin access, stores PNG backups in a private Supabase Storage bucket, verifies Shadownet burn operations in an Edge Function, pins the image and TZIP-21 metadata with a server-side Pinata JWT, and asks the authorized collection wallet to sign an Objkt factory `mint_artist` operation. The operation's `target` is the original owner's wallet, so no separate transfer is needed. The admin wallet and Supabase service-role/Pinata secrets are never included in the public frontend bundle.

### Admin backend setup

1. Create a Supabase project and apply `supabase/migrations/202612030001_mint_jobs.sql` in its SQL Editor.
2. Create an admin user in Supabase Authentication, then add that user's `id` and email to `public.patchwork_admins` from the SQL Editor. Only listed users can read the queue or private PNG backups.
3. Deploy `supabase/functions/submit-mint-request` and `supabase/functions/pin-mint-artifact`. Set Edge Function secrets `SUPABASE_SERVICE_ROLE_KEY`, `PINATA_JWT`, and `PATCHWORK_CREATOR_ADDRESS`. Never add these secrets to GitHub or frontend environment variables.
4. Add GitHub repository Actions variables `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `PATCHWORK_ADMIN_WALLET`. The public anon key is protected by the SQL/storage policies; `PATCHWORK_ADMIN_WALLET` is a public address, not a secret.
5. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and optionally `VITE_ADMIN_WALLET` in `.env.local` for local development.

Supabase free currently includes Auth, Edge Functions, and 1 GB storage, but free projects can pause after a week without activity. [Supabase pricing](https://supabase.com/pricing)

## Run locally

```sh
npm ci
npm run dev
```

Wallet connection and burn/mint operations use Octez Connect (Tezos TZIP-10). Wallet NFT reads and operation confirmations use public TzKT endpoints; the interface also requests listing prices from Objkt's Shadownet API. The combined PNG is downloaded and stored privately for the admin before minting. The admin still confirms each mint in the connected wallet.

## Deploy

Push to `main` to build and deploy the static site to GitHub Pages through `.github/workflows/deploy.yml`.
