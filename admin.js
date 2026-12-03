import { createDAppClient, NetworkType, TezosOperationType } from './wallet-client.js';
import { adminAuth, supabaseConfig } from './src/lib/supabase-rest.js';

const FACTORY = 'KT1QzpqckWse9964dCh2FVWheRWF2SZNg9V4';
const COLLECTION_ID = '112588';
const EXPECTED_ADMIN = import.meta.env.VITE_ADMIN_WALLET || 'tz1hB76CZXR8N7mxA8BPe4GzJxiXmR1FsFtc';
const sessionKey = 'patchwork-admin-session';
const loginCard = document.querySelector('#loginCard');
const dashboard = document.querySelector('#dashboard');
const jobList = document.querySelector('#jobList');
const notice = document.querySelector('#adminNotice');
const walletStatus = document.querySelector('#walletStatus');
const client = createDAppClient(NetworkType.SHADOWNET);
let accessToken = sessionStorage.getItem(sessionKey) || '';
let adminAddress = '';
let jobs = [];
let noticeTimer;

function showNotice(message) {
  notice.textContent = message;
  notice.classList.add('show');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.classList.remove('show'), 7000);
}

function supabaseRequest(path, options = {}) {
  const { url, key } = supabaseConfig();
  const headers = { apikey: key, Authorization: `Bearer ${accessToken}`, ...(options.headers || {}) };
  return fetch(`${url}${path}`, { ...options, headers });
}

async function responseJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.msg || data.error || `Request failed (${response.status}).`);
  return data;
}

async function verifyAdminSession() {
  if (!accessToken) return false;
  const response = await supabaseRequest('/rest/v1/patchwork_admins?select=email&limit=1');
  if (!response.ok) { accessToken = ''; sessionStorage.removeItem(sessionKey); return false; }
  const records = await response.json();
  return records.length > 0;
}

async function signIn(email, password) {
  const data = await adminAuth('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) });
  accessToken = data.access_token;
  sessionStorage.setItem(sessionKey, accessToken);
  if (!await verifyAdminSession()) {
    await signOut();
    throw new Error('This account is not on the PATCHWORK admin allowlist.');
  }
  document.querySelector('#signedInEmail').textContent = data.user?.email || email;
  loginCard.hidden = true;
  dashboard.hidden = false;
  await loadJobs();
}

async function signOut() {
  if (accessToken) await supabaseRequest('/auth/v1/logout', { method: 'POST' }).catch(() => {});
  accessToken = '';
  sessionStorage.removeItem(sessionKey);
  loginCard.hidden = false;
  dashboard.hidden = true;
  jobList.replaceChildren();
  adminAddress = '';
  walletStatus.textContent = 'Connect the collection creator wallet to mint.';
}

document.querySelector('#loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  try { await signIn(document.querySelector('#adminEmail').value.trim(), document.querySelector('#adminPassword').value); }
  catch (error) { showNotice(error instanceof Error ? error.message : 'Sign-in failed.'); }
  finally { button.disabled = false; }
});

document.querySelector('#logoutButton').addEventListener('click', signOut);

document.querySelector('#connectAdminWallet').addEventListener('click', async () => {
  try {
    const active = await client.getActiveAccount();
    if (active && active.network?.type !== NetworkType.SHADOWNET) await client.clearActiveAccount();
    const account = active?.network?.type === NetworkType.SHADOWNET ? active : await client.requestPermissions();
    if (account.address !== EXPECTED_ADMIN) throw new Error(`Connected wallet is not the configured collection admin (${EXPECTED_ADMIN}).`);
    adminAddress = account.address;
    walletStatus.textContent = `ADMIN WALLET · ${adminAddress}`;
    document.querySelectorAll('[data-mint-job]').forEach((button) => {
      const job = jobs.find((entry) => entry.id === button.dataset.mintJob);
      button.disabled = !job || job.status === 'minted' || (job.status === 'mint_submitted' && !job.mint_hash);
    });
  } catch (error) { showNotice(error instanceof Error ? error.message : 'Could not connect the admin wallet.'); }
});

async function privateImage(path) {
  const { url, key } = supabaseConfig();
  const response = await fetch(`${url}/storage/v1/object/authenticated/mint-backups/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error('Could not load the private PNG backup.');
  return URL.createObjectURL(await response.blob());
}

function makeJobCard(job, imageUrl) {
  const article = document.createElement('article'); article.className = 'job';
  const image = document.createElement('img'); image.src = imageUrl; image.alt = `Saved character for ${job.owner_address}`;
  const content = document.createElement('div'); content.className = 'job-meta';
  const state = document.createElement('span'); state.className = 'job-state'; state.textContent = job.status.toUpperCase();
  const title = document.createElement('h3'); title.textContent = `Owner ${job.owner_address}`;
  const burn = document.createElement('p'); burn.innerHTML = `<strong>Burn transaction</strong><br>${job.burn_hash}`;
  const parts = document.createElement('p'); parts.textContent = `Burned pieces: ${(job.burned_items || []).map((item) => `${item.contract.slice(0, 9)}… #${item.tokenId}`).join(' · ')}`;
  const errorLine = document.createElement('p'); errorLine.className = 'job-error'; errorLine.textContent = job.error || '';
  const form = document.createElement('form'); form.className = 'job-form';
  const cid = document.createElement('input'); cid.type = 'text'; cid.placeholder = 'Optional existing metadata CID'; cid.value = job.metadata_cid || ''; cid.setAttribute('aria-label', 'Optional existing IPFS metadata CID');
  const mint = document.createElement('button'); mint.className = 'admin-button'; mint.textContent = job.status === 'minted' ? 'MINTED' : job.status === 'mint_submitted' ? 'CHECK MINT STATUS' : 'PIN BACKUP + MINT'; mint.type = 'submit'; mint.disabled = !adminAddress || job.status === 'minted' || (job.status === 'mint_submitted' && !job.mint_hash);
  mint.dataset.mintJob = job.id;
  form.append(cid, mint);
  const links = document.createElement('div'); links.className = 'job-links';
  const download = document.createElement('a'); download.href = imageUrl; download.download = `patchwork-${job.owner_address}.png`; download.textContent = 'DOWNLOAD PNG BACKUP ↧';
  links.append(download);
  if (job.mint_hash) { const op = document.createElement('a'); op.href = `https://shadownet.tzkt.io/${job.mint_hash}`; op.target = '_blank'; op.rel = 'noreferrer'; op.textContent = 'VIEW MINT OPERATION ↗'; links.append(op); }
  content.append(state, title, burn, parts, errorLine, form, links);
  article.append(image, content);
  form.addEventListener('submit', (event) => { event.preventDefault(); mintJob(job, cid.value.trim(), mint); });
  return article;
}

async function loadJobs() {
  jobList.innerHTML = '<p class="empty-state">Loading requests…</p>';
  try {
    const response = await supabaseRequest('/rest/v1/mint_jobs?select=*&order=created_at.desc');
    jobs = await responseJson(response);
    if (!jobs.length) { jobList.innerHTML = '<p class="empty-state">No burned outfit requests yet.</p>'; return; }
    const cards = await Promise.all(jobs.map(async (job) => makeJobCard(job, await privateImage(job.image_path))));
    jobList.replaceChildren(...cards);
  } catch (error) { jobList.innerHTML = ''; showNotice(error instanceof Error ? error.message : 'Could not load mint requests.'); }
}

function toHex(value) {
  return [...new TextEncoder().encode(value)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function waitForMint(hash) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const response = await fetch(`https://api.shadownet.tzkt.io/v1/operations/transactions/${encodeURIComponent(hash)}`);
    if (!response.ok) continue;
    const result = await response.json();
    const operation = Array.isArray(result) ? result[0] : result;
    if (operation?.status === 'applied') return;
    if (operation?.status && operation.status !== 'applied') throw new Error(`Mint transaction status: ${operation.status}.`);
  }
  throw new Error('Mint was submitted, but confirmation timed out. Check the transaction before retrying.');
}

async function patchJob(job, values) {
  const response = await supabaseRequest(`/rest/v1/mint_jobs?id=eq.${encodeURIComponent(job.id)}`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal', 'content-type': 'application/json' }, body: JSON.stringify(values),
  });
  await responseJson(response);
}

async function pinJobBackup(job) {
  const response = await supabaseRequest('/functions/v1/pin-mint-artifact', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ job_id: job.id }),
  });
  return responseJson(response);
}

async function mintJob(job, rawCid, button) {
  if (!adminAddress || adminAddress !== EXPECTED_ADMIN) { showNotice('Connect the authorized Shadownet admin wallet first.'); return; }
  if (job.status === 'mint_submitted') {
    if (!job.mint_hash) { showNotice('This mint request has no recorded operation hash. Check the wallet and chain history before retrying.'); return; }
    button.disabled = true; button.textContent = 'CHECKING SHADOWNET…';
    try {
      await waitForMint(job.mint_hash);
      await patchJob(job, { status: 'minted', error: null, updated_at: new Date().toISOString() });
      showNotice(`Mint confirmed for ${job.owner_address}.`);
      await loadJobs();
    } catch (error) {
      button.disabled = false; button.textContent = 'CHECK MINT STATUS';
      showNotice(error instanceof Error ? error.message : 'Mint is not confirmed yet.');
    }
    return;
  }
  button.disabled = true; button.textContent = 'CONFIRM IN WALLET…';
  let mintHash = '';
  let preparedCid = '';
  try {
    let cid = rawCid.trim();
    if (!cid) {
      button.textContent = 'PINNING BACKUP…';
      const pinned = await pinJobBackup(job);
      cid = pinned.metadata_cid;
    }
    cid = cid.startsWith('ipfs://') ? cid : `ipfs://${cid}`;
    if (!/^ipfs:\/\/[A-Za-z0-9]+(?:\/[A-Za-z0-9._~%-]+)*$/.test(cid)) throw new Error('Enter a valid IPFS metadata CID.');
    preparedCid = cid;
    await patchJob(job, { status: 'mint_submitted', metadata_cid: cid, error: 'Waiting for admin wallet approval.', updated_at: new Date().toISOString() });
    button.textContent = 'CONFIRM IN WALLET…';
    const uriHex = toHex(cid);
    const value = { prim: 'Pair', args: [
      { int: COLLECTION_ID },
      { prim: 'Pair', args: [
        { int: '1' },
        { prim: 'Pair', args: [{ bytes: uriHex }, { string: job.owner_address }] },
      ] },
    ] };
    const result = await client.requestOperation({ operationDetails: [{
      kind: TezosOperationType.TRANSACTION,
      destination: FACTORY,
      amount: '0',
      parameters: { entrypoint: 'mint_artist', value },
    }] });
    mintHash = result?.transactionHash || '';
    if (!mintHash) throw new Error('Wallet returned no mint transaction hash.');
    await patchJob(job, { status: 'mint_submitted', metadata_cid: cid, mint_hash: mintHash, error: null, updated_at: new Date().toISOString() });
    await waitForMint(mintHash);
    await patchJob(job, { status: 'minted', updated_at: new Date().toISOString() });
    showNotice(`Mint confirmed for ${job.owner_address}. The NFT was minted directly to that wallet.`);
    await loadJobs();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Mint failed.';
    if (!mintHash) {
      await patchJob(job, { status: 'pending', metadata_cid: preparedCid || job.metadata_cid, error: message, updated_at: new Date().toISOString() }).catch(() => {});
      button.disabled = false;
      button.textContent = 'PIN BACKUP + MINT';
    }
    if (mintHash) {
      const failedOnChain = /transaction status: (failed|backtracked|skipped)/i.test(message);
      await patchJob(job, { status: failedOnChain ? 'failed' : 'mint_submitted', metadata_cid: cid, mint_hash: mintHash, error: message, updated_at: new Date().toISOString() }).catch(() => {});
      button.textContent = 'CHECK TRANSACTION';
    }
    showNotice(`${message}${mintHash ? ` Hash: ${mintHash}. Do not submit a duplicate.` : ''}`);
  }
}

document.querySelector('#refreshJobs').addEventListener('click', loadJobs);

async function init() {
  try {
    if (await verifyAdminSession()) {
      const { url, key } = supabaseConfig();
      const userResponse = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${accessToken}` } });
      const user = await responseJson(userResponse);
      document.querySelector('#signedInEmail').textContent = user.email;
      loginCard.hidden = true; dashboard.hidden = false;
      await loadJobs();
    }
  } catch (error) { showNotice(error instanceof Error ? error.message : 'Admin setup is incomplete.'); }
}

init();
