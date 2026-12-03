import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const TZKT = 'https://api.shadownet.tzkt.io/v1';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'content-type': 'application/json' } });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return json({ error: 'Public mint history service is not configured.' }, 503);

  try {
    const { burn_hash: burnHash, mint_hash: mintHash, owner, confirmed = false } = await request.json();
    if (!/^oo[1-9A-HJ-NP-Za-km-z]{40,}$/.test(String(burnHash || '')) || !/^oo[1-9A-HJ-NP-Za-km-z]{40,}$/.test(String(mintHash || '')) || !/^tz[1-3][1-9A-HJ-NP-Za-km-z]{33}$/.test(String(owner || ''))) {
      return json({ error: 'Invalid burn, mint or owner value.' }, 400);
    }
    const service = createClient(supabaseUrl, serviceKey);
    const { data: job, error: jobError } = await service.from('mint_jobs').select('*').eq('burn_hash', burnHash).single();
    if (jobError || !job) return json({ error: 'No saved burn record exists for this mint.' }, 404);
    const collection = job.destination_collection as string;
    if (!/^KT1[1-9A-HJ-NP-Za-km-z]{33}$/.test(collection)) return json({ error: 'Saved mint destination is invalid.' }, 500);
    if (job.owner_address !== owner || job.destination_collection !== collection || !job.permit_signature) return json({ error: 'Mint does not match the saved owner, collection or permit.' }, 403);

    if (job.status === 'minted' && job.mint_hash === mintHash) return json({ job_id: job.id, status: 'minted', mint_hash: mintHash, collection, owner, duplicate: true });
    const txResponse = await fetch(`${TZKT}/operations/transactions/${encodeURIComponent(mintHash)}`);
    let operations: any[] = [];
    if (txResponse.ok) {
      const txData = await txResponse.json();
      operations = Array.isArray(txData) ? txData : [txData];
    }
    const matching = operations.find((operation: any) => operation.sender?.address === owner
      && operation.target?.address === collection && operation.parameter?.entrypoint === 'mint');
    if (!matching) return json({ error: 'Shadownet has not indexed a mint call from this owner into the PATCHWORK collection yet.' }, 422);
    if (confirmed && (!matching || matching.status !== 'applied')) return json({ error: 'Shadownet has not confirmed this public mint yet.' }, 422);
    if (matching && !['applied', 'pending'].includes(matching.status)) {
      const errorMessage = `Shadownet reports mint status ${matching.status}.`;
      await service.from('mint_jobs').update({ status: 'failed', mint_hash: mintHash, error: errorMessage, updated_at: new Date().toISOString() }).eq('id', job.id);
      await service.from('mint_job_events').insert({ job_id: job.id, event_type: 'mint_failed', transaction_hash: mintHash, details: { collection, owner, chain_status: matching.status } });
      return json({ error: errorMessage }, 422);
    }
    if (!matching && confirmed) return json({ error: 'Could not verify the applied public mint transaction on Shadownet.' }, 422);

    const now = new Date().toISOString();
    const nextStatus = confirmed ? 'minted' : 'mint_submitted';
    const { error: updateError } = await service.from('mint_jobs').update({ status: nextStatus, mint_hash: mintHash, error: null, updated_at: now }).eq('id', job.id);
    if (updateError) return json({ error: `Mint succeeded but history could not be updated: ${updateError.message}` }, 500);
    if (job.mint_hash !== mintHash || job.status !== nextStatus) {
      const { error: eventError } = await service.from('mint_job_events').insert({ job_id: job.id, event_type: nextStatus, transaction_hash: mintHash, details: { collection, owner, confirmed: Boolean(confirmed), indexed: Boolean(matching) } });
      if (eventError) console.error('Could not append mint history', eventError.message);
    }
    return json({ job_id: job.id, status: nextStatus, mint_hash: mintHash, collection, owner });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Mint could not be added to history.' }, 400);
  }
});
