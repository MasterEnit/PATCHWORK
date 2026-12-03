# PATCHWORK

masterenitcandoanything ft tdhsan

Tezos outfit studio prototype: connect a Kukai-compatible wallet, preview wearable skins by slot, and prepare a final character NFT flow.

## Run locally

```sh
npm ci
npm run dev
```

Wallet connection uses Octez Connect (Tezos TZIP-10). The current inventory is demo data. Skin ownership checks, burn transactions, character image generation, and final NFT minting are not implemented yet.

## Deploy

Push to `main` to build and deploy the static site to GitHub Pages through `.github/workflows/deploy.yml`.
