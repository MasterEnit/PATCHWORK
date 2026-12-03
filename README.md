# PATCHWORK

masterenitcandoanything ft tdhsan

Tezos outfit studio prototype: connect a Kukai-compatible wallet, read wallet balances and FA2 NFTs from TzKT, inspect token metadata, and review an outfit made from NFT artwork layers.

The Shadownet test collection used as a metadata reference is [KT1S3q8vJCb91uPqFM9DXSRwGRFjaXNgz44H](https://shadownet.objkt.com/collections/KT1S3q8vJCb91uPqFM9DXSRwGRFjaXNgz44H). Metadata keys, descriptions, tags and attributes are read from the token metadata; a `clothes` key/tag maps to the top/shirt slot. Slot suggestions can be changed manually. NFT artwork is displayed without a Nightshift color filter.

Wallet tez and FA2 token balances are read from [TzKT](https://docs.tezos.com/developing/information/indexers). Lowest active Objkt asks are shown as an indicative estimate when the Objkt Shadownet API returns them. Testnet tez is not real currency, and listing asks are not guaranteed sale values.

This prototype does not burn NFTs, generate a final image file, or mint an NFT. Those transaction steps need a configured destination collection contract and a reviewed transaction flow.

## Run locally

```sh
npm ci
npm run dev
```

Wallet connection uses Octez Connect (Tezos TZIP-10). Wallet balance and NFT reads use public TzKT endpoints; the interface also requests listing prices from Objkt's Shadownet API. The equipped image is a browser preview only. Burn transactions, character image export, and final NFT minting are not implemented yet.

## Deploy

Push to `main` to build and deploy the static site to GitHub Pages through `.github/workflows/deploy.yml`.
