import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { InMemorySigner } from 'https://esm.sh/@taquito/signer@25.2.0';
import { packDataBytes, Parser } from 'https://esm.sh/@taquito/michel-codec@25.2.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const BURN_ADDRESS = 'tz1burnburnburnburnburnburnburjAYjjX';
const TZKT = 'https://api.shadownet.tzkt.io/v1';
const PERMIT_TYPE = '(pair address (pair string (pair bytes (pair bytes (pair nat timestamp)))))';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'content-type': 'application/json' } });
}

function decodeBurn(operation: any, owner: string, requested: Array<{ contract: string; tokenId: string }>) {
  if (operation.status !== 'applied' || operation.sender?.address !== owner || operation.parameter?.entrypoint !== 'transfer') return false;
  const batches = operation.parameter?.value;
  if (!Array.isArray(batches)) return false;
  const burned = new Set<string>();
  for (const batch of batches) {
    const source = batch?.from_ ?? batch?.args?.[0]?.string;
    const txs = batch?.txs ?? batch?.args?.[1];
    if (source !== owner || !Array.isArray(txs)) continue;
    for (const tx of txs) {
      const to = tx?.to_ ?? tx?.args?.[0]?.string;
      const packedToken = tx?.args?.[1];
      const tokenId = tx?.token_id ?? packedToken?.args?.[0]?.int;
      const amount = tx?.amount ?? packedToken?.args?.[1]?.int;
      if (to === BURN_ADDRESS && tokenId != null && Number(amount) >= 1) {
        burned.add(`${operation.target?.address}:${tokenId}`);
      }
    }
  }
  return requested.every((item) => burned.has(`${item.contract}:${item.tokenId}`));
}

async function addEvent(service: any, jobId: string, eventType: string, transactionHash?: string, details = {}) {
  const { error } = await service.from('mint_job_events').insert({
    job_id: jobId, event_type: eventType, transaction_hash: transactionHash || null, details,
  });
  if (error) console.error('Could not append mint history event', error.message);
}

async function pinImageAndMetadata(pinataJwt: string, image: Uint8Array, owner: string, burnHash: string, items: any[], creatorAddress: string) {
  const form = new FormData();
  form.append('file', new Blob([image], { type: 'image/png' }), 'patchwork-character.png');
  form.append('pinataMetadata', JSON.stringify({ name: `PATCHWORK-${owner}-${burnHash}` }));
  const imageResponse = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
    method: 'POST', headers: { authorization: `Bearer ${pinataJwt}` }, body: form,
  });
  const imageResult = await imageResponse.json().catch(() => ({}));
  if (!imageResponse.ok || !imageResult.IpfsHash) throw new Error(imageResult.error || 'PNG backup stored, but image pinning failed.');
  const imageUri = `ipfs://${imageResult.IpfsHash}`;
  const metadata = {
    name: `PATCHWORK Character · ${owner.slice(0, 8)}`,
    description: `Assembled in PATCHWORK from burned wearable NFTs. Burn transaction: ${burnHash}`,
    artifactUri: imageUri,
    displayUri: imageUri,
    thumbnailUri: imageUri,
    formats: [{ uri: imageUri, mimeType: 'image/png', fileName: 'patchwork-character.png' }],
    creators: [creatorAddress],
    tags: ['patchwork', 'wearable', 'assembled'],
    attributes: items.map((item: any) => ({ name: item.slot || 'wearable', value: item.name || `${item.contract}:${item.tokenId}` })),
  };
  const metadataResponse = await fetch('https://api.pinata.cloud/pinning/pinJSONToIPFS', {
    method: 'POST', headers: { authorization: `Bearer ${pinataJwt}`, 'content-type': 'application/json' },
    body: JSON.stringify({ pinataMetadata: { name: `PATCHWORK metadata ${burnHash}` }, pinataContent: metadata }),
  });
  const metadataResult = await metadataResponse.json().catch(() => ({}));
  if (!metadataResponse.ok || !metadataResult.IpfsHash) throw new Error(metadataResult.error || 'PNG pinned, but metadata pinning failed.');
  return { imageCid: imageResult.IpfsHash, metadataUri: `ipfs://${metadataResult.IpfsHash}` };
}

function utf8Hex(value: string) {
  return [...new TextEncoder().encode(value)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function makePackedPermit(owner: string, burnHash: string, metadataUri: string, imageHash: string, nonce: string, expiresAt: string) {
  const parser = new Parser();
  const data = parser.parseMichelineExpression(
    `(Pair "${owner}" (Pair "${burnHash}" (Pair 0x${utf8Hex(metadataUri)} (Pair 0x${imageHash} (Pair ${nonce} "${expiresAt}")))))`,
  );
  const type = parser.parseMichelineExpression(PERMIT_TYPE);
  return packDataBytes(data as never, type as never).bytes;
}

async function createPermit(secretKey: string, publicKey: string, owner: string, burnHash: string, metadataUri: string, imageHash: string, nonce: string, expiresAt: string) {
  const signer = await InMemorySigner.fromSecretKey(secretKey);
  if (await signer.publicKey() !== publicKey) throw new Error('Permit signer public key does not match the key configured in the test contract.');
  const packed = makePackedPermit(owner, burnHash, metadataUri, imageHash, nonce, expiresAt);
  const signed = await signer.sign(packed);
  return { signature: signed.prefixSig, packed };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST' && request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const pinataJwt = Deno.env.get('PINATA_JWT');
  const permitSecret = Deno.env.get('PATCHWORK_PERMIT_SECRET_KEY');
  const permitPublicKey = Deno.env.get('PATCHWORK_PERMIT_PUBLIC_KEY');
  if (!supabaseUrl || !serviceKey) return json({ error: 'Mint backup service is not configured.' }, 503);
  const service = createClient(supabaseUrl, serviceKey);
  const { data: mintConfig, error: mintConfigError } = await service.from('patchwork_mint_config')
    .select('creator_address,destination_collection').eq('id', 'mint_config').maybeSingle();
  const creatorAddress = mintConfig?.creator_address as string | undefined;
  const mintCollection = mintConfig?.destination_collection as string | undefined;

  if (request.method === 'GET') {
    const [{ data: bucket, error: bucketError }, { error: tableError }, { error: eventError }] = await Promise.all([
      service.storage.getBucket('mint-backups'),
      service.from('mint_jobs').select('id,permit_nonce,permit_signature,permit_image_hash,permit_expires_at,destination_collection,mint_hash', { head: true, count: 'exact' }).limit(0),
      service.from('mint_job_events').select('id', { head: true, count: 'exact' }).limit(0),
    ]);
    let contractReady = false;
    let signerReady = false;
    if (mintCollection && /^KT1[1-9A-HJ-NP-Za-km-z]{33}$/.test(mintCollection)) {
      const [entrypointResponse, storageResponse, signerResult] = await Promise.all([
        fetch(`${TZKT}/contracts/${encodeURIComponent(mintCollection)}/entrypoints`).catch(() => null),
        fetch(`${TZKT}/contracts/${encodeURIComponent(mintCollection)}/storage`).catch(() => null),
        permitSecret && permitPublicKey
          ? InMemorySigner.fromSecretKey(permitSecret).then(async (signer) => (await signer.publicKey()) === permitPublicKey).catch(() => false)
          : Promise.resolve(false),
      ]);
      signerReady = signerResult;
      let contractVerifierMatches = false;
      if (storageResponse?.ok) {
        const storage = await storageResponse.json().catch(() => ({}));
        contractVerifierMatches = storage.verifier === permitPublicKey;
      }
      if (entrypointResponse?.ok) {
        const entrypointData = await entrypointResponse.json().catch(() => []);
        const entrypoints = Array.isArray(entrypointData) ? entrypointData : Object.keys(entrypointData || {}).map((name) => ({ name }));
        contractReady = contractVerifierMatches && Array.isArray(entrypoints) && entrypoints.some((entrypoint: any) => entrypoint.name === 'mint');
      }
    }
    const ready = Boolean(bucket && !bucketError && !tableError && !eventError && !mintConfigError && creatorAddress && mintCollection && pinataJwt && contractReady && signerReady);
    return json({ ready, collection: ready ? mintCollection : undefined, creator: ready ? creatorAddress : undefined, error: ready ? undefined : 'Apply the mint-config migration, connect an admin Kukai wallet, select a PATCHWORK permit-gated Shadownet collection, and configure permit keys and Pinata before burning.' }, ready ? 200 : 503);
  }
  if (mintConfigError || !creatorAddress || !mintCollection || !pinataJwt || !permitSecret || !permitPublicKey) {
    return json({ error: 'Automatic Shadownet mint is not configured. No burn should be attempted until the new collection and permit keys are configured.' }, 503);
  }

  try {
    const body = await request.json();
    const owner = String(body.owner || '');
    const burnHash = String(body.burn_hash || '');
    const imageBase64 = String(body.image_base64 || '').replace(/^data:image\/png;base64,/, '');
    const items = Array.isArray(body.items) ? body.items : [];
    if (!/^tz[1-3][1-9A-HJ-NP-Za-km-z]{33}$/.test(owner)) return json({ error: 'Invalid owner wallet address.' }, 400);
    if (!/^op[1-9A-HJ-NP-Za-km-z]{49}$/.test(burnHash)) return json({ error: 'Invalid Shadownet burn transaction hash.' }, 400);
    if (!items.length || items.length > 5 || items.some((item: any) => !/^KT1[1-9A-HJ-NP-Za-km-z]{33}$/.test(String(item.contract)) || !/^\d+$/.test(String(item.tokenId)))) return json({ error: 'Invalid burned NFT list.' }, 400);
    if (imageBase64.length > 8_500_000) return json({ error: 'PNG is too large for the mint backup service.' }, 413);

    const { data: existing } = await service.from('mint_jobs').select('*').eq('burn_hash', burnHash).maybeSingle();
    if (existing && existing.owner_address !== owner) return json({ error: 'This burn transaction is already recorded for another wallet.' }, 409);
    if (existing?.status === 'minted') return json({ error: 'This burn has already produced its final NFT. Check the saved mint history instead of retrying.' }, 409);
    if (existing?.status === 'mint_submitted' && existing.mint_hash && existing.permit_signature) {
      return json({ job_id: existing.id, status: existing.status, collection: existing.destination_collection, owner, burn_hash: burnHash, metadata_uri: existing.metadata_cid, image_hash: existing.permit_image_hash, nonce: existing.permit_nonce, expires_at: existing.permit_expires_at, signature: existing.permit_signature, mint_hash: existing.mint_hash, duplicate: true });
    }
    if (existing && existing.permit_signature && existing.permit_expires_at && new Date(existing.permit_expires_at) > new Date()) {
      return json({ job_id: existing.id, status: existing.status, collection: existing.destination_collection, owner, burn_hash: burnHash, metadata_uri: existing.metadata_cid, image_hash: existing.permit_image_hash, nonce: existing.permit_nonce, expires_at: existing.permit_expires_at, signature: existing.permit_signature, duplicate: true });
    }

    const txResponse = await fetch(`${TZKT}/operations/transactions/${encodeURIComponent(burnHash)}`);
    if (!txResponse.ok) return json({ error: 'Could not verify the burn transaction on Shadownet.' }, 422);
    const txData = await txResponse.json();
    const operations = Array.isArray(txData) ? txData : [txData];
    if (!items.every((item: any) => operations.some((operation: any) => decodeBurn(operation, owner, [item])))) {
      return json({ error: 'The transaction does not prove that this wallet burned all requested skin tokens.' }, 422);
    }

    const bytes = Uint8Array.from(atob(imageBase64), (character) => character.charCodeAt(0));
    if (bytes.length < 8 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return json({ error: 'The backup file is not a valid PNG.' }, 400);
    const imagePath = existing?.image_path || `${owner}/${burnHash}.png`;
    if (!existing) {
      const upload = await fetch(`${supabaseUrl}/storage/v1/object/mint-backups/${imagePath}`, {
        method: 'POST', headers: { authorization: `Bearer ${serviceKey}`, apikey: serviceKey, 'content-type': 'image/png', 'x-upsert': 'true' }, body: bytes,
      });
      if (!upload.ok) return json({ error: 'Burn verified, but the private PNG backup could not be stored.' }, 502);
    }
    let job = existing;
    if (!job) {
      const { data, error } = await service.from('mint_jobs').insert({
        owner_address: owner, burn_hash: burnHash, burned_items: items, image_path: imagePath, status: 'pending', destination_collection: mintCollection,
      }).select('*').single();
      if (error) return json({ error: `Burn verified and PNG saved, but history record creation failed: ${error.message}` }, 500);
      job = data;
      await addEvent(service, job.id, 'burn_verified', burnHash, { owner, item_count: items.length });
      await addEvent(service, job.id, 'backup_saved', burnHash, { image_path: imagePath });
    }

    let metadataUri = job.metadata_cid;
    if (!metadataUri || !metadataUri.startsWith('ipfs://')) {
      const pinned = await pinImageAndMetadata(pinataJwt, bytes, owner, burnHash, items, creatorAddress);
      metadataUri = pinned.metadataUri;
      await service.from('mint_jobs').update({ image_cid: pinned.imageCid, metadata_cid: metadataUri, updated_at: new Date().toISOString() }).eq('id', job.id);
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const imageHash = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const nonceBytes = crypto.getRandomValues(new Uint8Array(8));
    const nonce = BigInt(`0x${[...nonceBytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`).toString();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const { signature } = await createPermit(permitSecret, permitPublicKey, owner, burnHash, metadataUri, imageHash, nonce, expiresAt);
    const { error: updateError } = await service.from('mint_jobs').update({
      status: 'authorized', permit_nonce: nonce, permit_signature: signature, permit_expires_at: expiresAt,
      permit_image_hash: imageHash, destination_collection: mintCollection, updated_at: new Date().toISOString(), error: null,
    }).eq('id', job.id);
    if (updateError) return json({ error: `Burn and PNG are safely recorded, but authorization could not be saved: ${updateError.message}` }, 500);
    await addEvent(service, job.id, 'permit_issued', burnHash, { nonce, expires_at: expiresAt, collection: mintCollection });
    return json({ job_id: job.id, status: 'authorized', collection: mintCollection, owner, burn_hash: burnHash, metadata_uri: metadataUri, image_hash: imageHash, nonce, expires_at: expiresAt, signature });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Mint authorization could not be issued.' }, 400);
  }
});
