import { Buffer } from 'buffer/';

// Octez Connect's browser bundle uses Buffer while creating its Beacon ID.
globalThis.Buffer ??= Buffer;

const { DAppClient, NetworkType, TezosOperationType } = await import('@tezos-x/octez.connect-sdk');

export { NetworkType, TezosOperationType };

export function createDAppClient(networkType) {
  return new DAppClient({
    name: 'PATCHWORK Outfit Studio',
    network: { type: networkType },
  });
}
