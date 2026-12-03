import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'content-type': 'application/json' } });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const pinataJwt = Deno.env.get('PINATA_JWT');
  const creatorAddress = Deno.env.get('PATCHWORK_CREATOR_ADDRESS');
  if (!supabaseUrl || !serviceKey || !pinataJwt || !creatorAddress) return json({ error: 'Admin IPFS pinning is not configured.' }, 503);

  try {
    const authorization = request.headers.get('authorization') || '';
    const accessToken = authorization.replace(/^Bearer\s+/i, '');
    if (!accessToken) return json({ error: 'Admin sign-in is required.' }, 401);
    const service = createClient(supabaseUrl, serviceKey);
    const { data: { user }, error: userError } = await service.auth.getUser(accessToken);
    if (userError || !user?.id) return json({ error: 'Admin session is invalid or expired.' }, 401);
    const { data: admin } = await service.from('patchwork_admins').select('user_id').eq('user_id', user.id).maybeSingle();
    if (!admin) return json({ error: 'This account is not a PATCHWORK admin.' }, 403);

    const body = await request.json();
    const jobId = String(body.job_id || '');
    const { data: job, error: jobError } = await service.from('mint_jobs').select('*').eq('id', jobId).single();
    if (jobError || !job) return json({ error: 'Mint request was not found.' }, 404);
    if (job.status === 'minted' || job.status === 'mint_submitted') return json({ error: 'This request is already being minted or is complete.' }, 409);
    const { data: image, error: imageError } = await service.storage.from('mint-backups').download(job.image_path);
    if (imageError || !image) return json({ error: 'Private PNG backup is missing.' }, 404);
    if (image.size > 6 * 1024 * 1024) return json({ error: 'PNG backup is larger than the 6 MB limit.' }, 413);

    let imageCid = job.image_cid;
    if (!imageCid) {
      const fileForm = new FormData();
      fileForm.append('file', image, 'patchwork-character.png');
      fileForm.append('pinataMetadata', JSON.stringify({ name: `PATCHWORK-${job.owner_address}-${job.burn_hash}` }));
      const fileResponse = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
        method: 'POST', headers: { authorization: `Bearer ${pinataJwt}` }, body: fileForm,
      });
      const fileResult = await fileResponse.json().catch(() => ({}));
      if (!fileResponse.ok || !fileResult.IpfsHash) return json({ error: fileResult.error || 'Could not pin the PNG to IPFS.' }, 502);
      imageCid = fileResult.IpfsHash;
      await service.from('mint_jobs').update({ image_cid: imageCid, updated_at: new Date().toISOString() }).eq('id', job.id);
    }
    const imageUri = `ipfs://${imageCid}`;
    const metadata = {
      name: `PATCHWORK Character · ${job.owner_address.slice(0, 8)}`,
      description: `Assembled in PATCHWORK from burned wearable NFTs. Burn transaction: ${job.burn_hash}`,
      artifactUri: imageUri,
      displayUri: imageUri,
      thumbnailUri: imageUri,
      formats: [{ uri: imageUri, mimeType: 'image/png', fileName: 'patchwork-character.png' }],
      creators: [creatorAddress],
      tags: ['patchwork', 'wearable', 'assembled'],
      attributes: (job.burned_items || []).map((item: any) => ({ name: item.slot || 'wearable', value: item.name || `${item.contract}:${item.tokenId}` })),
    };
    const metadataResponse = await fetch('https://api.pinata.cloud/pinning/pinJSONToIPFS', {
      method: 'POST',
      headers: { authorization: `Bearer ${pinataJwt}`, 'content-type': 'application/json' },
      body: JSON.stringify({ pinataMetadata: { name: `PATCHWORK metadata ${job.burn_hash}` }, pinataContent: metadata }),
    });
    const metadataResult = await metadataResponse.json().catch(() => ({}));
    if (!metadataResponse.ok || !metadataResult.IpfsHash) return json({ error: metadataResult.error || 'PNG is pinned, but metadata could not be pinned.' }, 502);
    const metadataCid = `ipfs://${metadataResult.IpfsHash}`;
    await service.from('mint_jobs').update({ metadata_cid: metadataCid, updated_at: new Date().toISOString() }).eq('id', job.id);
    return json({ image_cid: imageCid, metadata_cid: metadataCid, metadata });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Could not prepare mint metadata.' }, 500);
  }
});
