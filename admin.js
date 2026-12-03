import { adminAuth, supabaseConfig } from './src/lib/supabase-rest.js';
import { createDAppClient, NetworkType } from './wallet-client.js';

const sessionKey = 'patchwork-admin-session';
const loginCard = document.querySelector('#loginCard');
const dashboard = document.querySelector('#dashboard');
const jobList = document.querySelector('#jobList');
const notice = document.querySelector('#adminNotice');
const creatorInput = document.querySelector('#creatorAddress');
const collectionInput = document.querySelector('#destinationCollection');
const adminWalletStatus = document.querySelector('#adminWalletStatus');
const collectionStatus = document.querySelector('#collectionStatus');
const collectionListStatus = document.querySelector('#collectionListStatus');
const creatorCollections = document.querySelector('#creatorCollections');
const loadCollectionsButton = document.querySelector('#loadCollections');
const connectAdminWalletButton = document.querySelector('#connectAdminWallet');
const disconnectAdminWalletButton = document.querySelector('#disconnectAdminWallet');
const verifyCollectionButton = document.querySelector('#verifyCollection');
const saveMintConfigButton = document.querySelector('#saveMintConfig');
const permitPublicKey = 'edpku7miuPXCa1eavFjEGcegDsUWWGPxTku5n42v7j8LTkMBKpXfyH';
const adminWalletClient = createDAppClient(NetworkType.SHADOWNET, 'PATCHWORK Admin');
let accessToken = sessionStorage.getItem(sessionKey) || '';
let noticeTimer;
let adminWalletAddress = '';
let verifiedCollectionAddress = '';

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
  return (await response.json()).length > 0;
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
  await Promise.all([loadJobs(), loadMintConfig()]);
}

async function signOut() {
  if (accessToken) await supabaseRequest('/auth/v1/logout', { method: 'POST' }).catch(() => {});
  accessToken = '';
  sessionStorage.removeItem(sessionKey);
  loginCard.hidden = false;
  dashboard.hidden = true;
  jobList.replaceChildren();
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
document.querySelector('#refreshJobs').addEventListener('click', loadJobs);

function refreshMintConfigControls() {
  adminWalletStatus.textContent = adminWalletAddress ? `SHADOWNET ADMIN · ${adminWalletAddress}` : 'Admin wallet not connected';
  connectAdminWalletButton.hidden = Boolean(adminWalletAddress);
  disconnectAdminWalletButton.hidden = !adminWalletAddress;
  loadCollectionsButton.disabled = !adminWalletAddress;
  creatorInput.value = adminWalletAddress;
  saveMintConfigButton.disabled = !adminWalletAddress || !verifiedCollectionAddress || verifiedCollectionAddress !== collectionInput.value.trim();
}

async function restoreAdminWallet() {
  let account = await adminWalletClient.getActiveAccount();
  if (account && account.network?.type !== NetworkType.SHADOWNET) {
    await adminWalletClient.clearActiveAccount();
    account = undefined;
  }
  adminWalletAddress = account?.address || '';
  refreshMintConfigControls();
}

connectAdminWalletButton.addEventListener('click', async () => {
  connectAdminWalletButton.disabled = true;
  try {
    const account = await adminWalletClient.requestPermissions();
    if (!account?.address || account.network?.type !== NetworkType.SHADOWNET) throw new Error('Connect a Kukai wallet on Shadownet.');
    adminWalletAddress = account.address;
    verifiedCollectionAddress = '';
    collectionStatus.textContent = 'Verify the collection before saving.';
    refreshMintConfigControls();
    creatorCollections.replaceChildren(new Option('Load collections to choose…', ''));
    collectionListStatus.textContent = 'Wallet connected. Load its Shadownet collections.';
  } catch (error) {
    showNotice(error instanceof Error ? error.message : 'Could not connect the admin wallet.');
  } finally {
    connectAdminWalletButton.disabled = false;
  }
});

disconnectAdminWalletButton.addEventListener('click', async () => {
  try {
    await adminWalletClient.clearActiveAccount();
    adminWalletAddress = '';
    creatorCollections.replaceChildren(new Option('Connect wallet first…', ''));
    collectionListStatus.textContent = 'Connect the creator wallet first.';
    refreshMintConfigControls();
  } catch (error) {
    showNotice(error instanceof Error ? error.message : 'Could not disconnect the admin wallet.');
  }
});

loadCollectionsButton.addEventListener('click', async () => {
  if (!adminWalletAddress) return;
  loadCollectionsButton.disabled = true;
  collectionListStatus.textContent = 'Loading contracts created by this wallet…';
  try {
    const response = await fetch(`https://api.shadownet.tzkt.io/v1/contracts?creator=eq.${encodeURIComponent(adminWalletAddress)}&sort.desc=firstActivity&limit=100`);
    if (!response.ok) throw new Error('Could not load contracts from Shadownet indexer. You can still enter the KT1 address manually.');
    const contracts = await response.json();
    const options = contracts.filter((contract) => /^KT1[1-9A-HJ-NP-Za-km-z]{33}$/.test(contract.address || ''))
      .map((contract) => new Option(`${contract.alias || contract.address} · ${contract.address}`, contract.address));
    creatorCollections.replaceChildren(new Option(options.length ? 'Choose a collection…' : 'No originated contracts found', ''), ...options);
    creatorCollections.disabled = options.length === 0;
    collectionListStatus.textContent = `${options.length} originated contract${options.length === 1 ? '' : 's'} found. Choose one, then verify it.`;
  } catch (error) {
    collectionListStatus.textContent = error instanceof Error ? error.message : 'Could not load collections.';
  } finally {
    loadCollectionsButton.disabled = !adminWalletAddress;
  }
});

creatorCollections.addEventListener('change', () => {
  if (!creatorCollections.value) return;
  collectionInput.value = creatorCollections.value;
  verifiedCollectionAddress = '';
  collectionStatus.textContent = 'Collection selected. Verify it before saving.';
  refreshMintConfigControls();
});

collectionInput.addEventListener('input', () => {
  if (collectionInput.value.trim() !== verifiedCollectionAddress) {
    verifiedCollectionAddress = '';
    collectionStatus.textContent = 'Collection not verified';
  }
  refreshMintConfigControls();
});

verifyCollectionButton.addEventListener('click', async () => {
  const address = collectionInput.value.trim();
  if (!/^KT1[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) {
    collectionStatus.textContent = 'Enter a valid Shadownet KT1 address.';
    verifiedCollectionAddress = '';
    refreshMintConfigControls();
    return;
  }
  verifyCollectionButton.disabled = true;
  collectionStatus.textContent = 'Checking Shadownet contract…';
  try {
    const [entrypointsResponse, storageResponse] = await Promise.all([
      fetch(`https://api.shadownet.tzkt.io/v1/contracts/${encodeURIComponent(address)}/entrypoints`),
      fetch(`https://api.shadownet.tzkt.io/v1/contracts/${encodeURIComponent(address)}/storage`),
    ]);
    if (!entrypointsResponse.ok || !storageResponse.ok) throw new Error('Could not find this contract on Shadownet.');
    const entrypointData = await entrypointsResponse.json();
    const entrypoints = Array.isArray(entrypointData) ? entrypointData : Object.keys(entrypointData || {}).map((name) => ({ name }));
    const storage = await storageResponse.json();
    if (!entrypoints.some((entrypoint) => entrypoint.name === 'mint')) throw new Error('This contract does not expose a mint entrypoint.');
    if (storage.verifier !== permitPublicKey) throw new Error('This collection does not use the PATCHWORK permit verifier. Mint must remain protected by a PATCHWORK signature.');
    verifiedCollectionAddress = address;
    collectionStatus.textContent = 'Verified · mint entrypoint and PATCHWORK verifier found.';
  } catch (error) {
    verifiedCollectionAddress = '';
    collectionStatus.textContent = error instanceof Error ? error.message : 'Could not verify collection.';
  } finally {
    verifyCollectionButton.disabled = false;
    refreshMintConfigControls();
  }
});

document.querySelector('#mintConfigForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!adminWalletAddress || creatorInput.value !== adminWalletAddress) {
    showNotice('Connect the admin Shadownet wallet to set the creator address.');
    return;
  }
  if (!verifiedCollectionAddress || verifiedCollectionAddress !== collectionInput.value.trim()) {
    showNotice('Verify the permit-gated collection before saving.');
    return;
  }
  saveMintConfigButton.disabled = true;
  saveMintConfigButton.textContent = 'SAVING CONFIGURATION…';
  try {
    await supabaseRequest('/rest/v1/patchwork_mint_config?on_conflict=id', {
      method: 'POST',
      headers: { 'content-type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ id: 'mint_config', creator_address: adminWalletAddress, destination_collection: verifiedCollectionAddress }),
    }).then(responseJson);
    showNotice('Creator wallet and Shadownet collection saved.');
  } catch (error) {
    showNotice(error instanceof Error ? error.message : 'Could not save mint configuration.');
  } finally {
    saveMintConfigButton.textContent = 'SAVE MINT CONFIGURATION';
    refreshMintConfigControls();
  }
});

async function loadMintConfig() {
  await restoreAdminWallet();
  const response = await supabaseRequest('/rest/v1/patchwork_mint_config?select=creator_address,destination_collection&id=eq.mint_config&limit=1');
  const rows = await responseJson(response);
  if (!rows.length) return;
  const config = rows[0];
  collectionInput.value = config.destination_collection;
  if (adminWalletAddress === config.creator_address) creatorInput.value = config.creator_address;
  const [entrypointsResponse, storageResponse] = await Promise.all([
    fetch(`https://api.shadownet.tzkt.io/v1/contracts/${encodeURIComponent(config.destination_collection)}/entrypoints`),
    fetch(`https://api.shadownet.tzkt.io/v1/contracts/${encodeURIComponent(config.destination_collection)}/storage`),
  ]);
  if (entrypointsResponse.ok && storageResponse.ok) {
    const data = await entrypointsResponse.json();
    const entries = Array.isArray(data) ? data : Object.keys(data || {}).map((name) => ({ name }));
    const storage = await storageResponse.json();
    if (entries.some((entry) => entry.name === 'mint') && storage.verifier === permitPublicKey) {
      verifiedCollectionAddress = config.destination_collection;
      collectionStatus.textContent = 'Saved collection · PATCHWORK verifier confirmed.';
    }
  }
  refreshMintConfigControls();
}

async function privateImage(path) {
  const { url, key } = supabaseConfig();
  const response = await fetch(`${url}/storage/v1/object/authenticated/mint-backups/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error('Could not load a private PNG backup.');
  return URL.createObjectURL(await response.blob());
}

function makeJobCard(job, imageUrl, events) {
  const article = document.createElement('article'); article.className = 'job';
  const image = document.createElement('img'); image.src = imageUrl; image.alt = `Saved character for ${job.owner_address}`;
  const content = document.createElement('div'); content.className = 'job-meta';
  const state = document.createElement('span'); state.className = 'job-state'; state.textContent = job.status.toUpperCase();
  const title = document.createElement('h3'); title.textContent = `Owner ${job.owner_address}`;
  const burn = document.createElement('p'); burn.textContent = `Burn transaction · ${job.burn_hash}`;
  const parts = document.createElement('p'); parts.textContent = `Burned pieces · ${(job.burned_items || []).map((item) => `${item.slot || 'wearable'} ${item.contract.slice(0, 9)}… #${item.tokenId}`).join(' · ')}`;
  const links = document.createElement('div'); links.className = 'job-links';
  const download = document.createElement('a'); download.href = imageUrl; download.download = `patchwork-${job.owner_address}-${job.burn_hash.slice(0, 8)}.png`; download.textContent = 'DOWNLOAD PNG BACKUP ↧';
  links.append(download);
  if (job.destination_collection) {
    const collection = document.createElement('a'); collection.href = `https://shadownet.objkt.com/collections/${encodeURIComponent(job.destination_collection)}`; collection.target = '_blank'; collection.rel = 'noreferrer'; collection.textContent = 'VIEW TEST COLLECTION ↗'; links.append(collection);
  }
  if (job.mint_hash) {
    const mint = document.createElement('a'); mint.href = `https://shadownet.tzkt.io/${encodeURIComponent(job.mint_hash)}`; mint.target = '_blank'; mint.rel = 'noreferrer'; mint.textContent = 'VIEW MINT OPERATION ↗'; links.append(mint);
  }
  const historyTitle = document.createElement('strong'); historyTitle.textContent = 'History';
  const history = document.createElement('ol'); history.className = 'job-history';
  events.forEach((entry) => {
    const item = document.createElement('li');
    const label = document.createElement('span'); label.textContent = entry.event_type.replaceAll('_', ' ');
    const date = document.createElement('time'); date.dateTime = entry.created_at; date.textContent = new Date(entry.created_at).toLocaleString();
    item.append(label, date);
    if (entry.transaction_hash) {
      const hash = document.createElement('a'); hash.href = `https://shadownet.tzkt.io/${encodeURIComponent(entry.transaction_hash)}`; hash.target = '_blank'; hash.rel = 'noreferrer'; hash.textContent = `${entry.transaction_hash.slice(0, 12)}…`;
      item.append(hash);
    }
    history.append(item);
  });
  const errorLine = document.createElement('p'); errorLine.className = 'job-error'; errorLine.textContent = job.error || '';
  const created = document.createElement('p'); created.textContent = `Saved ${new Date(job.created_at).toLocaleString()} · Permit ${job.permit_nonce ? `#${job.permit_nonce}` : 'not issued'}`;
  content.append(state, title, burn, parts, created, errorLine, links, historyTitle, history);
  article.append(image, content);
  return article;
}

async function loadJobs() {
  jobList.innerHTML = '<p class="empty-state">Loading history…</p>';
  try {
    const [jobResponse, eventResponse] = await Promise.all([
      supabaseRequest('/rest/v1/mint_jobs?select=*&order=created_at.desc'),
      supabaseRequest('/rest/v1/mint_job_events?select=*&order=created_at.asc'),
    ]);
    const [jobs, events] = await Promise.all([responseJson(jobResponse), responseJson(eventResponse)]);
    if (!jobs.length) { jobList.innerHTML = '<p class="empty-state">No burn or mint history yet.</p>'; return; }
    const byJob = new Map();
    events.forEach((event) => { if (!byJob.has(event.job_id)) byJob.set(event.job_id, []); byJob.get(event.job_id).push(event); });
    const cards = await Promise.all(jobs.map(async (job) => makeJobCard(job, await privateImage(job.image_path), byJob.get(job.id) || [])));
    jobList.replaceChildren(...cards);
  } catch (error) {
    jobList.innerHTML = '';
    showNotice(error instanceof Error ? error.message : 'Could not load mint history. Apply the public-mint migration if it has not been applied.');
  }
}

async function init() {
  try {
    if (await verifyAdminSession()) {
      const { url, key } = supabaseConfig();
      const userResponse = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${accessToken}` } });
      const user = await responseJson(userResponse);
      document.querySelector('#signedInEmail').textContent = user.email;
      loginCard.hidden = true; dashboard.hidden = false;
      await Promise.all([loadJobs(), loadMintConfig()]);
    }
  } catch (error) { showNotice(error instanceof Error ? error.message : 'Admin setup is incomplete.'); }
}

init();
