import { adminAuth, supabaseConfig } from './src/lib/supabase-rest.js';

const sessionKey = 'patchwork-admin-session';
const loginCard = document.querySelector('#loginCard');
const dashboard = document.querySelector('#dashboard');
const jobList = document.querySelector('#jobList');
const notice = document.querySelector('#adminNotice');
let accessToken = sessionStorage.getItem(sessionKey) || '';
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
  await loadJobs();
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
      await loadJobs();
    }
  } catch (error) { showNotice(error instanceof Error ? error.message : 'Admin setup is incomplete.'); }
}

init();
