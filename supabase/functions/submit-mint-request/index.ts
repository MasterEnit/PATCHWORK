import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const BURN_ADDRESS = 'tz1burnburnburnburnburnburnburjAYjjX';
const TZKT = 'https://api.shadownet.tzkt.io/v1';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'content-type': 'application/json' } });
}

function decodeBurn(operation: any, owner: string, requested: Array<{ contract: string; tokenId: string }>) {
  if (operation.status !== 'applied' || operation.sender?.address !== owner || operation.parameter?.entrypoint !== 'transfer') return false;
  const value = operation.parameter?.value;
  const args = value?.args;
  if (!Array.isArray(args) || args[0]?.string !== owner || !Array.isArray(args[1])) return false;
  const burned = new Set<string>();
  for (const transfer of args[1]) {
    if (transfer?.args?.[0]?.string !== BURN_ADDRESS || !Array.isArray(transfer?.args?.[1])) continue;
    for (const token of transfer.args[1]) {
      const [tokenId, amount] = token?.args || [];
      if (tokenId?.int != null && Number(amount?.int) >= 1) burned.add(`${operation.target?.address}:${tokenId.int}`);
    }
  }
  return requested.every((item) => burned.has(`${item.contract}:${item.tokenId}`));
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST' && request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return json({ error: 'Mint request service is not configured.' }, 503);
  if (request.method === 'GET') {
    const supabase = createClient(supabaseUrl, serviceKey);
    const [{ data: bucket, error: bucketError }, { error: tableError }] = await Promise.all([
      supabase.storage.getBucket('mint-backups'),
      supabase.from('mint_jobs').select('id', { head: true, count: 'exact' }).limit(0),
    ]);
    if (bucketError || !bucket || tableError) return json({ error: 'Private backup bucket or mint queue table is not ready.' }, 503);
    return json({ ready: true });
  }

  try {
    const body = await request.json();
    const owner = String(body.owner || '');
    const burnHash = String(body.burn_hash || '');
    const imageBase64 = String(body.image_base64 || '').replace(/^data:image\/png;base64,/, '');
    const items = Array.isArray(body.items) ? body.items : [];
    if (!/^tz[1-3][1-9A-HJ-NP-Za-km-z]{33}$/.test(owner)) return json({ error: 'Invalid owner wallet address.' }, 400);
    if (!/^oo[1-9A-HJ-NP-Za-km-z]{40,}$/.test(burnHash)) return json({ error: 'Invalid Shadownet burn transaction hash.' }, 400);
    if (!items.length || items.length > 5 || items.some((item: any) => !/^KT1[1-9A-HJ-NP-Za-km-z]{33}$/.test(String(item.contract)) || !/^\d+$/.test(String(item.tokenId)))) return json({ error: 'Invalid burned NFT list.' }, 400);
    if (imageBase64.length > 8_500_000) return json({ error: 'PNG is too large for the mint backup service.' }, 413);

    const supabase = createClient(supabaseUrl, serviceKey);
    const { data: existing } = await supabase.from('mint_jobs').select('id,status').eq('burn_hash', burnHash).maybeSingle();
    if (existing) return json({ job_id: existing.id, status: existing.status, duplicate: true });

    const txResponse = await fetch(`${TZKT}/operations/transactions/${encodeURIComponent(burnHash)}`);
    if (!txResponse.ok) return json({ error: 'Could not verify the burn transaction on Shadownet.' }, 422);
    const txData = await txResponse.json();
    const operations = Array.isArray(txData) ? txData : [txData];
    const verified = items.every((item: any) => operations.some((operation: any) => decodeBurn(operation, owner, [item])));
    if (!verified) return json({ error: 'The transaction does not prove that this wallet burned all requested skin tokens.' }, 422);

    const bytes = Uint8Array.from(atob(imageBase64), (character) => character.charCodeAt(0));
    if (bytes.length < 8 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return json({ error: 'The backup file is not a valid PNG.' }, 400);
    const imagePath = `${owner}/${burnHash}.png`;
    const upload = await fetch(`${supabaseUrl}/storage/v1/object/mint-backups/${imagePath}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${serviceKey}`, apikey: serviceKey, 'content-type': 'image/png', 'x-upsert': 'true' },
      body: bytes,
    });
    if (!upload.ok) return json({ error: 'Burn verified, but the PNG backup could not be stored.' }, 502);

    const { data: job, error } = await supabase.from('mint_jobs').insert({
      owner_address: owner, burn_hash: burnHash, burned_items: items, image_path: imagePath, status: 'pending',
    }).select('id,status').single();
    if (error) return json({ error: `Burn verified and PNG saved, but queue creation failed: ${error.message}` }, 500);
    return json({ job_id: job.id, status: job.status });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Request could not be processed.' }, 400);
  }
});
