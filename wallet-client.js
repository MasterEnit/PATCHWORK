import { Buffer } from 'buffer/';

// Octez Connect's browser bundle uses Buffer while creating its Beacon ID.
globalThis.Buffer ??= Buffer;

const { DAppClient } = await import('@tezos-x/octez.connect-sdk');

export const dAppClient = new DAppClient({ name: 'PATCHWORK Outfit Studio' });
