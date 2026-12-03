import { createDAppClient, NetworkType, TezosOperationType } from './wallet-client.js';
import { checkPublicMintReady, isSupabaseConfigured, recordPublicMint, submitMintRequest } from './src/lib/supabase-rest.js';

const themeButton = document.querySelector('#themeButton');
const networkPicker = document.querySelector('#networkPicker');
const testnetFaucet = document.querySelector('#testnetFaucet');
const walletButton = document.querySelector('#walletButton');
const walletLabel = document.querySelector('#walletLabel');
const actionButton = document.querySelector('#actionButton');
const panelTitle = document.querySelector('#panelTitle');
const panelText = document.querySelector('#panelText');
const panelIcon = document.querySelector('#panelIcon');
const panelFootnote = document.querySelector('#panelFootnote');
const panelIndex = document.querySelector('#panelIndex');
const progressFill = document.querySelector('#progressFill');
const toast = document.querySelector('#toast');
const dialog = document.querySelector('#confirmDialog');
const equippedCount = document.querySelector('#equippedCount');
const burnSummary = document.querySelector('#burnSummary');
const confirmBurnButton = document.querySelector('#confirmBurn');
const retryMintRequestButton = document.querySelector('#retryMintRequest');
const resumeMintPanel = document.querySelector('#resumeMintPanel');
const resumeMintText = document.querySelector('#resumeMintText');
const resumeMintButton = document.querySelector('#resumeMintButton');
const dialogTitle = document.querySelector('#dialogTitle');
const dialogText = document.querySelector('#dialogText');
const dialogFootnote = document.querySelector('#dialogFootnote');
const walletAssets = document.querySelector('#walletAssets');
const skinInventory = document.querySelector('#skinInventory');
const wearableLayers = document.querySelector('#wearableLayers');
const reviewItems = document.querySelector('#reviewItems');
const previewStage = document.querySelector('#previewStage');
const stageBackground = document.querySelector('#stageBackground');
const equipped = new Map();
let step = 1;
let inventoryLoaded = false;
let inventory = [];
let toastTimer;
let preparedArtwork;
let preparedItems = [];
let preparedBurnHash = '';
let preparedOwnerAddress = '';
let preparedPermit = null;
let pendingRecovery = null;
const burnAddress = 'tz1burnburnburnburnburnburnburjAYjjX';
let destinationCollection = '';
let selectedNetwork = localStorage.getItem('patchwork-network') === 'shadownet'
  ? NetworkType.SHADOWNET
  : NetworkType.MAINNET;
const dAppClient = createDAppClient(selectedNetwork);

function networkLabel(network = selectedNetwork) {
  return network === NetworkType.SHADOWNET ? 'TESTNET · SHADOWNET' : 'MAINNET';
}

function explorerBase() {
  return selectedNetwork === NetworkType.SHADOWNET ? 'https://api.shadownet.tzkt.io/v1' : 'https://api.tzkt.io/v1';
}

function updateNetworkPicker() {
  networkPicker.querySelectorAll('[data-network]').forEach((button) => {
    const selected = button.dataset.network === (selectedNetwork === NetworkType.SHADOWNET ? 'shadownet' : 'mainnet');
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
    button.disabled = walletButton.classList.contains('connected');
  });
  if (step === 1) actionButton.innerHTML = `CONNECT ${networkLabel()} <span>↗</span>`;
  testnetFaucet.hidden = selectedNetwork !== NetworkType.SHADOWNET || walletButton.classList.contains('connected');
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('patchwork-theme', theme);
  const isNight = theme === 'night';
  themeButton.textContent = isNight ? '☀' : '☾';
  themeButton.setAttribute('aria-label', isNight ? 'Switch to daylight theme' : 'Switch to nightshift theme');
  document.querySelector('meta[name="theme-color"]').content = isNight ? '#171914' : '#f4f0e8';
}

applyTheme(localStorage.getItem('patchwork-theme') === 'night' ? 'night' : 'day');
updateNetworkPicker();

themeButton.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'night' ? 'day' : 'night');
});

networkPicker.addEventListener('click', (event) => {
  const button = event.target.closest('[data-network]');
  if (!button || walletButton.classList.contains('connected')) return;
  selectedNetwork = button.dataset.network === 'shadownet' ? NetworkType.SHADOWNET : NetworkType.MAINNET;
  localStorage.setItem('patchwork-network', button.dataset.network);
  // Recreate Octez Connect once on page load with the chosen network.
  window.location.reload();
});

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 4000);
}

function openArtworkDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('patchwork-artwork', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('artworks');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local artwork storage.'));
  });
}

async function saveArtworkLocally(blob, key = 'latest') {
  if (blob.size > 6 * 1024 * 1024) throw new Error('Final PNG is over 6 MB. Reduce its size before continuing so it can be backed up for the admin.');
  const database = await openArtworkDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction('artworks', 'readwrite');
    transaction.objectStore('artworks').put(blob, key);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('Could not save the artwork on this device.'));
    transaction.onabort = () => reject(transaction.error || new Error('Artwork storage was interrupted.'));
  });
  database.close();
}

async function loadArtworkLocally(key) {
  const database = await openArtworkDatabase();
  const blob = await new Promise((resolve, reject) => {
    const transaction = database.transaction('artworks', 'readonly');
    const request = transaction.objectStore('artworks').get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error('Could not restore the saved artwork.'));
  });
  database.close();
  return blob;
}

async function savePendingRecovery(record) {
  pendingRecovery = record;
  const database = await openArtworkDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction('artworks', 'readwrite');
    transaction.objectStore('artworks').put(record, 'pending-mint');
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('Could not save the mint recovery record.'));
    transaction.onabort = () => reject(transaction.error || new Error('Mint recovery storage was interrupted.'));
  });
  database.close();
  resumeMintText.textContent = `Burn ${record.burnHash.slice(0, 12)}… · owner ${record.owner.slice(0, 10)}… · ${record.permit?.mint_hash ? 'mint submitted; check status' : 'ready to resume'}.`;
  resumeMintPanel.hidden = false;
}

async function clearPendingRecovery() {
  const record = pendingRecovery;
  pendingRecovery = null;
  preparedPermit = null;
  const database = await openArtworkDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction('artworks', 'readwrite');
    transaction.objectStore('artworks').delete('pending-mint');
    if (record?.burnHash) transaction.objectStore('artworks').delete(`burn:${record.burnHash}`);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('Could not clear the completed recovery record.'));
  });
  database.close();
  resumeMintPanel.hidden = true;
}

async function restorePendingRecovery() {
  try {
    const saved = await loadArtworkLocally('pending-mint');
    if (!saved?.burnHash || !saved?.owner) return;
    pendingRecovery = saved;
    preparedBurnHash = saved.burnHash;
    preparedOwnerAddress = saved.owner;
    preparedItems = Array.isArray(saved.items) ? saved.items : [];
    preparedPermit = saved.permit || null;
    preparedArtwork = await loadArtworkLocally(`burn:${saved.burnHash}`);
    resumeMintText.textContent = `Burn ${saved.burnHash.slice(0, 12)}… · owner ${saved.owner.slice(0, 10)}… · ${saved.permit?.mint_hash ? 'mint submitted; resume confirmation' : saved.permit ? 'permit saved; resume mint' : 'burn saved; request permit and mint'}.`;
    resumeMintPanel.hidden = false;
  } catch (error) {
    console.warn('Could not restore pending mint recovery.', error);
  }
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function queueMintRequest(owner, hash) {
  return submitMintRequest({
    owner,
    burn_hash: hash,
    items: preparedItems.map((item) => ({ contract: item.contract, tokenId: item.tokenId, slot: item.slot, name: item.name })),
    image_base64: await blobToBase64(preparedArtwork),
  });
}

async function getPermitForRecovery() {
  if (preparedPermit?.mint_hash) return preparedPermit;
  if (preparedPermit?.signature && Date.parse(preparedPermit.expires_at) > Date.now()) return preparedPermit;
  const permit = await queueMintRequest(preparedOwnerAddress, preparedBurnHash);
  preparedPermit = permit;
  await savePendingRecovery({ ...pendingRecovery, owner: preparedOwnerAddress, burnHash: preparedBurnHash, items: preparedItems, permit }).catch(() => {});
  return permit;
}

function utf8Hex(value) {
  return [...new TextEncoder().encode(value)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function mintPermitParameters(permit) {
  return {
    entrypoint: 'mint',
    value: { prim: 'Pair', args: [
      { prim: 'Pair', args: [
        { string: permit.owner },
        { prim: 'Pair', args: [
          { string: permit.burn_hash },
          { prim: 'Pair', args: [
            { bytes: utf8Hex(permit.metadata_uri) },
            { prim: 'Pair', args: [
              { bytes: permit.image_hash },
              { prim: 'Pair', args: [{ int: String(permit.nonce) }, { string: permit.expires_at }] },
            ] },
          ] },
        ] },
      ] },
      { string: permit.signature },
    ] },
  };
}

async function mintAuthorizedOutfit(permit, burnHash) {
  const account = await dAppClient.getActiveAccount();
  if (!account?.address || account.network?.type !== NetworkType.SHADOWNET) throw new Error('Reconnect the same Shadownet wallet that burned the pieces.');
  if (account.address !== permit.owner || account.address !== preparedOwnerAddress) throw new Error('The connected wallet does not match the owner bound to the mint permit.');
  if (!permit.signature || permit.burn_hash !== burnHash || !/^KT1[1-9A-HJ-NP-Za-km-z]{33}$/.test(permit.collection || '')) throw new Error('The authorization does not match this burn or a valid Shadownet collection.');
  destinationCollection = permit.collection;

  let mintHash = permit.mint_hash || '';
  if (!mintHash) {
    burnSummary.textContent = 'BURN VERIFIED · PERMIT READY · CONFIRM FINAL MINT IN YOUR WALLET';
    confirmBurnButton.hidden = false;
    confirmBurnButton.disabled = true;
    confirmBurnButton.textContent = 'WAITING FOR MINT…';
    const result = await dAppClient.requestOperation({ operationDetails: [{
      kind: TezosOperationType.TRANSACTION,
      destination: permit.collection,
      amount: '0',
      parameters: mintPermitParameters(permit),
    }] });
    mintHash = result?.transactionHash || '';
    if (!mintHash) throw new Error('The wallet returned no transaction hash. Your burn and saved permit are preserved; retry mint from this page.');
    permit.mint_hash = mintHash;
    permit.status = 'mint_submitted';
    preparedPermit = permit;
    await savePendingRecovery({ ...pendingRecovery, owner: permit.owner, burnHash, items: preparedItems, permit }).catch((error) => console.warn('Could not persist the submitted mint hash locally.', error));
    await recordPublicMint({ burn_hash: burnHash, mint_hash: mintHash, owner: permit.owner, confirmed: false });
  }
  burnSummary.textContent = `MINT SUBMITTED · ${mintHash.slice(0, 12)}… · CHECKING SHADOWNET`;
  try {
    await waitForBurn(mintHash);
  } catch (error) {
    await recordPublicMint({ burn_hash: burnHash, mint_hash: mintHash, owner: permit.owner, confirmed: true }).catch(() => {});
    throw error;
  }
  await recordPublicMint({ burn_hash: burnHash, mint_hash: mintHash, owner: permit.owner, confirmed: true });
  await clearPendingRecovery().catch((error) => console.warn('Mint completed; local recovery record cleanup failed.', error));
  dialogTitle.textContent = 'Character minted';
  dialogText.textContent = 'The Shadownet contract verified PATCHWORK’s one-time permit and minted the assembled character directly to your wallet.';
  burnSummary.textContent = `MINTED · ${mintHash.slice(0, 12)}… · OWNER ${permit.owner}`;
  dialogFootnote.textContent = 'The private PNG and every burn/permit/mint transaction are saved in admin history.';
  retryMintRequestButton.hidden = true;
  confirmBurnButton.hidden = true;
  panelTitle.textContent = 'Character minted to you';
  panelText.textContent = 'Your final character is on Shadownet and belongs to the wallet that burned the selected parts.';
  showToast('Character minted to your wallet.');
  setStep(4);
  progressFill.style.width = '100%';
}

function downloadArtwork(blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'patchwork-character.png';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function drawCover(context, image, x, y, width, height) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const cropWidth = width / scale;
  const cropHeight = height / scale;
  context.drawImage(image,
    (image.naturalWidth - cropWidth) / 2,
    (image.naturalHeight - cropHeight) / 2,
    cropWidth, cropHeight, x, y, width, height);
}

async function prepareArtwork() {
  const items = inventory.filter((item) => item.slot !== 'other' && equipped.get(item.slot) === item.key);
  const character = items.find((item) => item.slot === 'character');
  if (!character) throw new Error('Equip a character base NFT before creating the final image.');
  const stageRect = previewStage.getBoundingClientRect();
  if (!stageRect.width || !stageRect.height) throw new Error('The character preview is not ready yet.');
  const displayedLayers = [...wearableLayers.querySelectorAll('.wearable-layer')];
  if (!displayedLayers.some((image) => image.classList.contains('layer-character'))) {
    throw new Error('The character base image is not available. Fix its NFT image loading before burning any skins.');
  }
  const loadedLayers = [];
  for (const image of displayedLayers) {
    if (!image.complete || !image.naturalWidth) throw new Error(`Wait for ${image.alt || 'NFT artwork'} to finish loading, then try again.`);
    if (image.decode) await image.decode();
    loadedLayers.push({ image, rect: image.getBoundingClientRect() });
  }
  const background = stageBackground.hidden ? null : stageBackground;
  if (background && (!background.complete || !background.naturalWidth)) throw new Error('Wait for the selected background image to load, then try again.');

  const scale = 2;
  const width = Math.round(stageRect.width * scale);
  const height = Math.round(stageRect.height * scale);
  const stageCanvas = document.createElement('canvas');
  stageCanvas.width = width;
  stageCanvas.height = height;
  const context = stageCanvas.getContext('2d');
  if (!context) throw new Error('This browser could not create the final image.');
  if (background) drawCover(context, background, 0, 0, width, height);

  const order = { character: 1, hat: 2, shirt: 3, pants: 4 };
  loadedLayers.sort((a, b) => (order[a.image.classList.contains('layer-character') ? 'character' : a.image.classList.contains('layer-hat') ? 'hat' : a.image.classList.contains('layer-shirt') ? 'shirt' : 'pants'] || 5)
    - (order[b.image.classList.contains('layer-character') ? 'character' : b.image.classList.contains('layer-hat') ? 'hat' : b.image.classList.contains('layer-shirt') ? 'shirt' : 'pants'] || 5));
  loadedLayers.forEach(({ image, rect }) => {
    context.drawImage(image,
      (rect.left - stageRect.left) * scale,
      (rect.top - stageRect.top) * scale,
      rect.width * scale,
      rect.height * scale);
  });

  const side = Math.min(width, height);
  const square = document.createElement('canvas');
  square.width = 1200;
  square.height = 1200;
  const squareContext = square.getContext('2d');
  if (!squareContext) throw new Error('This browser could not create the final image.');
  squareContext.drawImage(stageCanvas, (width - side) / 2, (height - side) / 2, side, side, 0, 0, 1200, 1200);
  const blob = await new Promise((resolve, reject) => square.toBlob((image) => image ? resolve(image) : reject(new Error('Could not export the image. Check whether the NFT image host allows downloads.')), 'image/png'));
  await saveArtworkLocally(blob);
  preparedArtwork = blob;
  preparedItems = items;
  downloadArtwork(blob);
  return items;
}

function fa2TransferParameters(source, items) {
  return {
    entrypoint: 'transfer',
    value: [{
      prim: 'Pair',
      args: [
        { string: source },
        items.map((item) => ({
          prim: 'Pair',
          args: [
            { string: burnAddress },
            [{ prim: 'Pair', args: [{ int: String(item.tokenId) }, { int: '1' }] }],
          ],
        })),
      ],
    }],
  };
}

async function confirmBurnAndContinueToMint() {
  const account = await dAppClient.getActiveAccount();
  if (!account?.address || account.network?.type !== NetworkType.SHADOWNET) throw new Error('Connect a Shadownet wallet before burning skins.');
  if (!preparedArtwork || !preparedItems.length) throw new Error('Save the combined character image before confirming the burn.');
  confirmBurnButton.disabled = true;
  confirmBurnButton.textContent = 'WAITING FOR WALLET…';
  const byContract = new Map();
  preparedItems.forEach((item) => {
    if (!byContract.has(item.contract)) byContract.set(item.contract, []);
    byContract.get(item.contract).push(item);
  });
  const operationDetails = [...byContract.entries()].map(([contract, items]) => ({
    kind: TezosOperationType.TRANSACTION,
    destination: contract,
    amount: '0',
    parameters: fa2TransferParameters(account.address, items),
  }));

  let submittedHash = '';
  try {
    burnSummary.textContent = `${preparedItems.length} SELECTED TOKEN${preparedItems.length === 1 ? '' : 'S'} · PNG SAVED LOCALLY · REQUESTING BURN`;
    const result = await dAppClient.requestOperation({ operationDetails });
    const hash = result?.transactionHash;
    if (!hash) throw new Error('Wallet did not return a transaction hash. The mint link was not opened.');
    submittedHash = hash;
    preparedBurnHash = hash;
    preparedOwnerAddress = account.address;
    await saveArtworkLocally(preparedArtwork, `burn:${hash}`).catch((error) => console.warn('Local burn image backup copy failed.', error));
    await savePendingRecovery({ owner: account.address, burnHash: hash, items: preparedItems.map(({ contract, tokenId, slot, name, key }) => ({ contract, tokenId, slot, name, key })), permit: null }).catch((error) => console.warn('Local mint recovery record failed.', error));
    burnSummary.textContent = `BURN SUBMITTED · ${hash.slice(0, 12)}… · CHECKING SHADOWNET`;
    await waitForBurn(hash);
    const permit = await queueMintRequest(account.address, hash);
    preparedPermit = permit;
    await savePendingRecovery({ ...pendingRecovery, permit }).catch((error) => console.warn('Local mint permit backup failed.', error));
    await mintAuthorizedOutfit(permit, hash);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Burn was not confirmed.';
    burnSummary.textContent = `${submittedHash ? 'BURN SUBMITTED · MINT CAN BE RETRIED' : 'BURN NOT CONFIRMED'} · ${message}`;
    if (submittedHash) {
      confirmBurnButton.hidden = true;
      dialogTitle.textContent = 'Burn submitted; mint needs retry';
      dialogText.textContent = 'Your burn transaction and local PNG are preserved. Retry authorization/mint; do not burn these pieces again.';
      dialogFootnote.textContent = `Burn transaction: ${submittedHash}. PATCHWORK records the backup and status in private admin history.`;
      preparedBurnHash = submittedHash;
      preparedOwnerAddress = account.address;
      retryMintRequestButton.hidden = false;
      retryMintRequestButton.textContent = 'RETRY MINT';
    } else {
      confirmBurnButton.disabled = false;
      confirmBurnButton.textContent = 'TRY BURN AGAIN';
    }
    showToast(`Burn not confirmed: ${message}`);
  }
}

async function waitForBurn(hash) {
  const url = `${explorerBase()}/operations/transactions/${encodeURIComponent(hash)}`;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const response = await fetch(url);
    if (!response.ok) continue;
    const operations = await response.json();
    const operation = Array.isArray(operations) ? operations[0] : operations;
    if (operation?.status === 'applied') return operation;
    if (operation?.status && operation.status !== 'applied') throw new Error(`Shadownet reports transaction status: ${operation.status}.`);
  }
  throw new Error('Transaction was submitted, but Shadownet confirmation timed out. Check the hash before trying again.');
}

function setStep(next) {
  step = next;
  document.querySelectorAll('[data-step-label]').forEach((label) => {
    label.classList.toggle('active', Number(label.dataset.stepLabel) <= step);
  });
  progressFill.style.width = `${((step - 1) / 3) * 100}%`;
  panelIndex.textContent = `STEP 0${Math.min(step, 4)} / 04`;

  if (step === 1) {
    panelIcon.textContent = '↗'; panelTitle.textContent = 'Connect your wallet';
    panelText.textContent = 'Connect Kukai or another Tezos wallet to view Shadownet NFTs and their metadata.';
    actionButton.innerHTML = `CONNECT ${networkLabel()} <span>↗</span>`; actionButton.disabled = false;
    networkPicker.hidden = false;
    panelFootnote.textContent = selectedNetwork === NetworkType.SHADOWNET
      ? 'Testnet only · use a Shadownet account with test tez.'
      : 'Your wallet will ask you to approve this connection.';
    testnetFaucet.hidden = selectedNetwork !== NetworkType.SHADOWNET;
  } else if (step === 2) {
    networkPicker.hidden = true;
    testnetFaucet.hidden = true;
    panelIcon.textContent = '✳'; panelTitle.textContent = 'Review your wallet skins';
    panelText.textContent = inventoryLoaded
      ? 'Choose the right slot for each wearable. PATCHWORK reads NFT metadata and suggests a slot; you can change it.'
      : 'Loading NFT balances and metadata from the selected Tezos network.';
    actionButton.innerHTML = 'REVIEW OUTFIT <span>↗</span>';
    actionButton.disabled = !inventoryLoaded || !inventory.some((item) => item.slot !== 'other');
    panelFootnote.textContent = inventoryLoaded
      ? 'Description, tags and attributes are shown on each NFT card. No assets are changed.'
      : 'Reading the account from TzKT and checking Objkt listing data.';
  } else if (step === 3) {
    networkPicker.hidden = true;
    testnetFaucet.hidden = true;
    panelIcon.textContent = '!'; panelTitle.textContent = 'Review final character';
    panelText.textContent = `${equipped.size} wearable slot${equipped.size === 1 ? '' : 's'} selected. Check the image layers and the metadata used to identify each piece.`;
    actionButton.innerHTML = 'OPEN REVIEW <span>↗</span>'; actionButton.disabled = false;
    panelFootnote.textContent = 'The final PNG is backed up before burn; Shadownet verifies a one-use mint permit.';
  } else if (step === 4) {
    networkPicker.hidden = true;
    testnetFaucet.hidden = true;
    panelIcon.textContent = '✦'; panelTitle.textContent = 'Character minted to you';
    panelText.textContent = 'The final character was minted on Shadownet and is owned by your connected wallet.';
    actionButton.innerHTML = 'VIEW DESTINATION COLLECTION <span>↗</span>'; actionButton.disabled = false;
    panelFootnote.textContent = 'The admin page keeps the PNG backup and an immutable record of the burn, permit and mint.';
  }
}

function safeMetadata(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return {}; }
}

function ipfsUrl(uri) {
  if (typeof uri !== 'string' || !uri) return [];
  if (uri.startsWith('ipfs://')) {
    const path = uri.slice(7).replace(/^ipfs\//, '');
    return [
      `https://gateway.pinata.cloud/ipfs/${path}`,
      `https://ipfs.filebase.io/ipfs/${path}`,
      `https://ipfs.io/ipfs/${path}`,
      `https://dweb.link/ipfs/${path}`,
    ];
  }
  if (/^https?:\/\//i.test(uri)) return [uri];
  return [];
}

function setImageWithFallback(image, sources, alt) {
  image.alt = alt;
  image.crossOrigin = 'anonymous';
  let index = 0;
  const tryNextSource = () => {
    if (index >= sources.length) {
      if (image.classList.contains('wearable-layer')) {
        if (image.classList.contains('layer-character')) previewStage.classList.remove('has-character');
        image.remove();
        return;
      }
      if (image === stageBackground) {
        stageBackground.hidden = true;
        previewStage.classList.remove('has-background');
        return;
      }
      const placeholder = document.createElement('span');
      placeholder.className = 'image-placeholder';
      placeholder.textContent = 'Could not load image: all IPFS gateways returned a blocked response (403).';
      image.replaceWith(placeholder);
      return;
    }
    image.src = sources[index++];
  };
  image.onerror = tryNextSource;
  image.onload = null;
  tryNextSource();
}

function metadataFacts(metadata) {
  const attrs = Array.isArray(metadata.attributes) ? metadata.attributes
    : (metadata.attributes && typeof metadata.attributes === 'object'
      ? Object.entries(metadata.attributes).map(([trait_type, value]) => ({ trait_type, value })) : []);
  const tags = Array.isArray(metadata.tags) ? metadata.tags.map((tag) => typeof tag === 'string' ? tag : (tag?.name || tag?.value || ''))
    : (typeof metadata.tags === 'string' ? metadata.tags.split(/[\s,]+/).filter(Boolean) : []);
  const attributeText = attrs.map((attribute) => {
    if (typeof attribute === 'string') return attribute;
    const key = attribute.trait_type || attribute.name || attribute.type || 'trait';
    const value = attribute.value ?? attribute.display_value ?? '';
    return `${key}: ${value}`;
  });
  const all = [metadata.name, metadata.description, ...tags, ...attributeText]
    .filter((value) => typeof value === 'string').join(' ').toLowerCase();
  const keys = attrs.map((attribute) => typeof attribute === 'object'
    ? `${attribute.trait_type || ''} ${attribute.name || ''} ${attribute.type || ''} ${attribute.value || ''}`.toLowerCase()
    : attribute.toLowerCase());
  const slotHint = keys.join(' ');
  const clothesKey = Object.keys(metadata).find((key) => key.toLowerCase() === 'clothes');
  let slot = 'other';
  if (clothesKey || /clothes/.test(slotHint) || /(^|[\s#/_-])clothes([\s#/_-]|$)/.test(all)) slot = 'shirt';
  else if (/background|(^|[\s#/_-])bg([\s#/_-]|$)/.test(`${slotHint} ${all}`)) slot = 'background';
  else if (/character|avatar|(^|[\s#/_-])body([\s#/_-]|$)/.test(`${slotHint} ${all}`)) slot = 'character';
  else if (/slot|wearable|category|body.?part|garment|part/.test(slotHint) && /head|hat|cap|helmet|headwear/.test(slotHint)) slot = 'hat';
  else if (/slot|wearable|category|body.?part|garment|part/.test(slotHint) && /bottom|pant|trouser|skirt|leg/.test(slotHint)) slot = 'pants';
  else if (/slot|wearable|category|body.?part|garment|part/.test(slotHint) && /top|shirt|tee|jacket|torso|chest/.test(slotHint)) slot = 'shirt';
  else if (/(^|[\s#/_-])(hat|cap|helmet|headwear)([\s#/_-]|$)/.test(all)) slot = 'hat';
  else if (/(^|[\s#/_-])(pants|trousers|bottom|skirt)([\s#/_-]|$)/.test(all)) slot = 'pants';
  else if (/(^|[\s#/_-])(shirt|tee|top|jacket|hoodie)([\s#/_-]|$)/.test(all)) slot = 'shirt';
  const slotAttribute = attrs.find((attribute) => typeof attribute === 'object' && /clothes|slot|wearable|category|body.?part|part/i.test(`${attribute.trait_type || ''} ${attribute.name || ''} ${attribute.type || ''}`));
  const slotSource = slotAttribute
    ? `${slotAttribute.trait_type || slotAttribute.name || slotAttribute.type}: ${slotAttribute.value}`
    : clothesKey ? `metadata key: ${clothesKey}`
      : /clothes/i.test(`${metadata.description || ''} ${tags.join(' ')}`) ? 'clothes key/tag in description' : (slot !== 'other' ? 'name / description / tags' : 'no matching slot tag');
  return { slot, tags, attributeText, description: metadata.description || '', slotSource };
}

function formatTez(mutez) {
  return `${(Number(mutez || 0) / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 4 })} ꜩ`;
}

function objktApi() {
  return selectedNetwork === NetworkType.SHADOWNET
    ? 'https://data.shadownet.objkt.com/v3/graphql'
    : 'https://data.objkt.com/v3/graphql';
}

async function fetchListingPrices(address) {
  const query = `query { token(where: {holders: {holder_address: {_eq: "${address}"}}}) { token_id fa_contract lowest_ask } }`;
  const response = await fetch(objktApi(), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query }),
  });
  if (!response.ok) throw new Error(`Objkt API returned ${response.status}`);
  const result = await response.json();
  if (result.errors?.length) throw new Error(result.errors[0].message || 'Objkt query failed');
  return new Map((result.data?.token || []).map((token) => [`${token.fa_contract}:${token.token_id}`, token.lowest_ask]));
}

function makeAssetCard(item) {
  const card = document.createElement('article');
  card.className = 'ingredient-card nft-card';
  card.dataset.token = item.slot;
  card.dataset.nftKey = item.key;
  const art = document.createElement('div');
  art.className = 'token-art nft-art';
  if (item.imageSources.length) {
    const image = document.createElement('img');
    image.loading = 'lazy'; image.className = 'nft-token-image';
    setImageWithFallback(image, item.imageSources, `${item.name} NFT artwork`);
    art.append(image);
  } else {
    const fallback = document.createElement('span'); fallback.className = 'nft-no-image'; fallback.textContent = 'NO ART'; art.append(fallback);
  }
  const tokenNo = document.createElement('span'); tokenNo.className = 'token-number'; tokenNo.textContent = `TOKEN ${item.tokenId}`; art.append(tokenNo);
  const info = document.createElement('div'); info.className = 'token-info';
  const type = document.createElement('div'); type.className = 'token-type'; type.textContent = `SUGGESTED SLOT / ${item.slot.toUpperCase()}`;
  const title = document.createElement('h3'); title.textContent = item.name;
  const slotLabel = document.createElement('label'); slotLabel.className = 'slot-label'; slotLabel.textContent = `SLOT · ${item.slotSource}`;
  const select = document.createElement('select'); select.className = 'slot-picker'; select.setAttribute('aria-label', `Choose outfit slot for ${item.name}`);
  [['other', 'NOT A WEARABLE'], ['background', 'BACKGROUND'], ['character', 'CHARACTER BASE'], ['shirt', 'TOP / SHIRT'], ['pants', 'BOTTOM / PANTS'], ['hat', 'HEAD / HAT']].forEach(([value, label]) => {
    const option = document.createElement('option'); option.value = value; option.textContent = label; option.selected = value === item.slot; select.append(option);
  });
  slotLabel.append(select);
  const footer = document.createElement('div'); footer.className = 'token-footer';
  const quantity = document.createElement('span'); quantity.textContent = `OWNED × ${item.balance}`;
  const equip = document.createElement('button'); equip.className = 'equip-button'; equip.type = 'button'; equip.textContent = equipped.get(item.slot) === item.key ? 'EQUIPPED' : 'EQUIP'; equip.disabled = item.slot === 'other';
  footer.append(quantity, equip);
  const price = document.createElement('div'); price.className = 'nft-price'; price.textContent = item.lowestAsk == null ? 'No active Objkt listing' : `Lowest listing · ${formatTez(item.lowestAsk)}`;
  const details = document.createElement('details'); details.className = 'nft-metadata';
  const summary = document.createElement('summary'); summary.textContent = 'DESCRIPTION · TAGS · ATTRIBUTES';
  const description = document.createElement('p'); description.textContent = item.description || 'No description in token metadata.';
  const facts = document.createElement('p'); facts.textContent = [...item.attributeText, ...item.tags.map((tag) => `#${tag}`)].join(' · ') || 'No tags or attributes in token metadata.';
  details.append(summary, description, facts);
  info.append(type, title, slotLabel, price, footer, details);
  card.append(art, info);
  return card;
}

function updateEquippedCount() {
  equippedCount.textContent = `${equipped.size} / 5 EQUIPPED`;
  skinInventory.querySelectorAll('.ingredient-card').forEach((card) => {
    const type = card.dataset.token;
    const button = card.querySelector('.equip-button');
    const isEquipped = type !== 'other' && equipped.get(type) === card.dataset.nftKey;
    button.classList.toggle('equipped', isEquipped);
    button.textContent = isEquipped ? 'EQUIPPED' : 'EQUIP';
    button.disabled = type === 'other';
    card.classList.toggle('owned', isEquipped);
  });
  document.querySelectorAll('[data-wearable]').forEach((part) => part.classList.toggle('equipped', equipped.has(part.dataset.wearable)));
  wearableLayers.replaceChildren();
  reviewItems.replaceChildren();
  const backgroundItem = inventory.find((item) => item.slot === 'background' && equipped.get('background') === item.key);
  stageBackground.hidden = !backgroundItem;
  previewStage.classList.toggle('has-background', Boolean(backgroundItem));
  if (backgroundItem) setImageWithFallback(stageBackground, backgroundItem.previewSources, 'Selected NFT background');
  const characterItem = inventory.find((item) => item.slot === 'character' && equipped.get('character') === item.key);
  previewStage.classList.toggle('has-character', Boolean(characterItem));
  const selected = inventory
    .filter((item) => item.slot !== 'other' && equipped.get(item.slot) === item.key)
    .sort((a, b) => ['character', 'hat', 'shirt', 'pants'].indexOf(a.slot) - ['character', 'hat', 'shirt', 'pants'].indexOf(b.slot));
  selected.forEach((item) => {
    if (item.slot !== 'background' && item.previewSources.length) {
      const image = document.createElement('img'); image.className = `wearable-layer layer-${item.slot}`; image.title = item.name;
      setImageWithFallback(image, item.previewSources, `${item.name} ${item.slot} layer`);
      wearableLayers.append(image);
    }
    const line = document.createElement('p');
    const label = document.createElement('strong'); label.textContent = `${item.slot.toUpperCase()} · ${item.name}`;
    const source = document.createElement('span');
    const tags = item.tags.length ? item.tags.map((tag) => `#${tag}`).join(' ') : 'none';
    const attributes = item.attributeText.length ? item.attributeText.join(' · ') : 'none';
    source.textContent = `Slot matched from ${item.slotSource}. Description: ${item.description || 'none'}. Tags: ${tags}. Attributes: ${attributes}.`;
    line.append(label, source); reviewItems.append(line);
  });
  if (!selected.length) {
    const note = document.createElement('span'); note.textContent = 'Equip wallet NFTs to review their metadata and image layers here.'; reviewItems.append(note);
  }
}

async function loadWalletAssets(address) {
  walletAssets.hidden = false;
  document.querySelector('#walletNetworkName').textContent = selectedNetwork === NetworkType.SHADOWNET ? 'SHADOWNET' : 'MAINNET';
  document.querySelector('#nftCount').textContent = '…';
  document.querySelector('#nftEstimate').textContent = '…';
  skinInventory.innerHTML = '<p class="asset-empty">Loading wallet NFTs…</p>';
  inventoryLoaded = false;
  const base = explorerBase();
  const tokensRequest = fetch(`${base}/tokens/balances?account=${encodeURIComponent(address)}&balance.gt=0&token.standard=fa2&limit=1000&sort.desc=lastLevel`).then((response) => {
    if (!response.ok) throw new Error(`TzKT NFT list returned ${response.status}`);
    return response.json();
  });
  try {
    const balances = await tokensRequest;
    const nfts = (Array.isArray(balances) ? balances : []).map((balance) => {
      const token = balance.token || {};
      const metadata = safeMetadata(token.metadata);
      const facts = metadataFacts(metadata);
      const contract = token.contract?.address || token.contract || '';
      const tokenId = String(token.tokenId ?? token.token_id ?? '');
      const priceKey = `${contract}:${tokenId}`;
      return {
        key: `${priceKey}:${facts.slot}`, contract, tokenId,
        balance: balance.balance ?? '1',
        name: metadata.name || `Tezos NFT #${tokenId}`,
        imageSources: ipfsUrl(metadata.displayUri || metadata.image || metadata.formats?.find((format) => /display|thumbnail/i.test(format.fileName || ''))?.uri || metadata.thumbnailUri || metadata.artifactUri),
        previewSources: ipfsUrl(metadata.artifactUri || metadata.formats?.find((format) => /artifact/i.test(format.fileName || ''))?.uri || metadata.displayUri || metadata.image),
        description: facts.description, tags: facts.tags, attributeText: facts.attributeText,
        slot: facts.slot, slotSource: facts.slotSource, lowestAsk: null,
      };
    });
    inventory = nfts;
    let map = new Map();
    let pricingAvailable = true;
    try { map = await fetchListingPrices(address); } catch (error) { pricingAvailable = false; console.warn('Objkt Shadownet listing prices unavailable.', error); }
    inventory.forEach((item) => { item.lowestAsk = map.get(`${item.contract}:${item.tokenId}`) ?? null; });
    document.querySelector('#nftCount').textContent = String(inventory.length);
    const askingTotal = inventory.reduce((sum, item) => sum + (item.lowestAsk == null ? 0 : Number(item.lowestAsk)), 0);
    const pricedCount = inventory.filter((item) => item.lowestAsk != null).length;
    document.querySelector('#nftEstimate').textContent = pricedCount ? formatTez(askingTotal) : 'No listings';
    document.querySelector('#assetNote').textContent = `${selectedNetwork === NetworkType.SHADOWNET ? 'Shadownet ꜩ is test currency with no cash value. ' : ''}${pricingAvailable ? `${pricedCount} of ${inventory.length} NFT types have active lowest listings on Objkt; this sum is indicative only. ` : 'Objkt listing prices are unavailable right now. NFT ownership and metadata are read from TzKT. '}${'NFT artwork is fetched from IPFS, with backup gateways if one returns 403.'}`;
    document.querySelector('#assetInventoryHint').textContent = inventory.length
      ? `${inventory.length} token type${inventory.length === 1 ? '' : 's'} loaded. Select a suggested slot on each NFT card below, then equip pieces to review the assembled artwork.`
      : 'No FA2 NFTs with a positive balance were found in this wallet on the selected network.';
    if (inventory.length) {
      skinInventory.replaceChildren(...inventory.slice(0, 60).map(makeAssetCard));
      if (inventory.length > 60) document.querySelector('#assetInventoryHint').textContent += ' Showing the first 60 items.';
    } else {
      const empty = document.createElement('p'); empty.className = 'asset-empty'; empty.textContent = 'No NFTs found for this wallet on this network.'; skinInventory.replaceChildren(empty);
    }
    inventoryLoaded = true;
    setStep(2);
    updateEquippedCount();
  } catch (error) {
    console.error('Could not load wallet assets.', error);
    document.querySelector('#nftCount').textContent = 'Unavailable';
    document.querySelector('#nftEstimate').textContent = 'Unavailable';
    document.querySelector('#assetInventoryHint').textContent = 'The wallet is connected, but the selected network indexer could not be reached. Refresh to try again.';
    skinInventory.innerHTML = '<p class="asset-empty">Could not read this wallet. Check the selected network and try again.</p>';
    inventoryLoaded = true;
    setStep(2);
    showToast('Connected, but could not load wallet assets.');
  }
}

async function setWalletConnected(address) {
  walletButton.classList.add('connected');
  walletLabel.textContent = `${address.slice(0, 5)}…${address.slice(-4)}`;
  networkPicker.querySelectorAll('[data-network]').forEach((button) => { button.disabled = true; });
  walletAssets.hidden = false;
  await loadWalletAssets(address);
}

function setWalletDisconnected() {
  walletButton.classList.remove('connected');
  walletLabel.textContent = 'CONNECT WALLET';
  updateNetworkPicker();
  inventoryLoaded = false;
  inventory = [];
  equipped.clear();
  walletAssets.hidden = true;
  skinInventory.innerHTML = '<p class="asset-empty">Connect your wallet to load owned skins.</p>';
  updateEquippedCount();
  setStep(1);
}

async function connectWallet() {
  actionButton.disabled = true;
  actionButton.textContent = 'OPENING WALLET…';
  try {
    let activeAccount = await dAppClient.getActiveAccount();
    if (activeAccount && activeAccount.network?.type !== selectedNetwork) {
      await dAppClient.clearActiveAccount();
      activeAccount = undefined;
    }
    const account = activeAccount ?? await dAppClient.requestPermissions();
    if (!account?.address) throw new Error('Wallet did not return a Tezos address.');
    await setWalletConnected(account.address);
    showToast(`Connected ${account.address} · ${networkLabel()}`);
  } catch (error) {
    setStep(1);
    const message = error instanceof Error ? error.message : 'Wallet connection was cancelled.';
    showToast(`Could not connect: ${message}`);
  } finally {
    if (step === 1) actionButton.disabled = false;
  }
}

walletButton.addEventListener('click', async () => {
  if (!walletButton.classList.contains('connected')) {
    await connectWallet();
    return;
  }
  try {
    await dAppClient.clearActiveAccount();
    setWalletDisconnected();
    showToast('Wallet disconnected from PATCHWORK');
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Could not disconnect wallet.');
  }
});

skinInventory.addEventListener('change', (event) => {
  const select = event.target.closest('.slot-picker');
  if (!select) return;
  const card = select.closest('.ingredient-card');
  const oldSlot = card.dataset.token;
  if (equipped.get(oldSlot) === card.dataset.nftKey) { showToast('Unequip this NFT before changing its slot.'); select.value = oldSlot; return; }
  card.dataset.token = select.value;
  const item = inventory.find((entry) => entry.key === card.dataset.nftKey);
  if (item) { item.slot = select.value; item.slotSource = 'selected manually'; }
  card.querySelector('.token-type').textContent = `SUGGESTED SLOT / ${select.value.toUpperCase()}`;
  card.querySelector('.slot-label').firstChild.textContent = 'SLOT · selected manually ';
  card.querySelector('.equip-button').disabled = select.value === 'other';
  updateEquippedCount();
  setStep(2);
});

skinInventory.addEventListener('click', (event) => {
  const button = event.target.closest('.equip-button');
  if (!button || !inventoryLoaded) return;
  const card = button.closest('.ingredient-card');
  const slot = card.dataset.token;
  const item = inventory.find((entry) => entry.key === card.dataset.nftKey);
  if (!item || slot === 'other') return;
  if (equipped.get(slot) === item.key) equipped.delete(slot);
  else equipped.set(slot, item.key);
  updateEquippedCount();
});

document.querySelector('#refreshAssets').addEventListener('click', async () => {
  const account = await dAppClient.getActiveAccount();
  if (account?.address) await loadWalletAssets(account.address);
});

actionButton.addEventListener('click', async () => {
  if (step === 1) await connectWallet();
  else if (step === 2) {
    if (!equipped.size) { showToast('Equip at least one wearable first.'); return; }
    setStep(3);
    document.querySelector('#previewCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
  } else if (step === 3) {
    actionButton.disabled = true;
    actionButton.textContent = 'SAVING FINAL IMAGE…';
    try {
      if (!isSupabaseConfigured()) throw new Error('Supabase backup and public-mint service are not configured. No burn will be sent.');
      const mintConfig = await checkPublicMintReady();
      destinationCollection = mintConfig.collection;
      const items = await prepareArtwork();
      dialogTitle.textContent = 'Save your final artwork';
      dialogText.textContent = 'PATCHWORK saves a private PNG backup before burning. When Shadownet confirms the burn, PATCHWORK issues a signed one-use permit and automatically mints the final NFT to your wallet.';
      burnSummary.textContent = `${items.length} SELECTED TOKEN${items.length === 1 ? '' : 'S'} · PNG SAVED LOCALLY · READY TO BURN`;
      confirmBurnButton.hidden = false;
      confirmBurnButton.disabled = false;
      confirmBurnButton.textContent = 'CONFIRM BURN';
      dialogFootnote.textContent = 'Cancel now to keep every skin. The admin history saves your backup and each burn, permit and mint status.';
      dialog.showModal();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not save the combined character image.');
    } finally {
      actionButton.disabled = false;
      actionButton.innerHTML = 'OPEN REVIEW <span>↗</span>';
    }
  } else if (step === 4) window.open(`https://shadownet.objkt.com/collections/${destinationCollection}`, '_blank', 'noopener,noreferrer');
});

document.querySelector('#cancelCombine').addEventListener('click', () => dialog.close());
confirmBurnButton.addEventListener('click', confirmBurnAndContinueToMint);
retryMintRequestButton.addEventListener('click', async () => {
  retryMintRequestButton.disabled = true;
  retryMintRequestButton.textContent = 'VERIFYING BURN…';
  try {
    await waitForBurn(preparedBurnHash);
    const permit = await getPermitForRecovery();
    retryMintRequestButton.textContent = 'WAITING FOR WALLET…';
    await mintAuthorizedOutfit(permit, preparedBurnHash);
  } catch (error) {
    if (/transaction status: (failed|backtracked|skipped)/i.test(error instanceof Error ? error.message : '')) {
      preparedPermit = preparedPermit ? { ...preparedPermit, mint_hash: '' } : preparedPermit;
      if (pendingRecovery && preparedPermit) await savePendingRecovery({ ...pendingRecovery, permit: preparedPermit }).catch(() => {});
    }
    retryMintRequestButton.disabled = false;
    retryMintRequestButton.textContent = 'RETRY MINT';
    showToast(error instanceof Error ? error.message : 'Backup upload failed.');
  }
});
resumeMintButton.addEventListener('click', async () => {
  const account = await dAppClient.getActiveAccount();
  if (!account?.address || account.network?.type !== NetworkType.SHADOWNET) { showToast('Connect your Shadownet wallet to resume.'); return; }
  if (account.address !== preparedOwnerAddress) { showToast('Connect the same wallet that burned the wearable pieces.'); return; }
  try {
    if (!preparedArtwork) preparedArtwork = await loadArtworkLocally(`burn:${preparedBurnHash}`);
    if (!preparedPermit && (!preparedArtwork || !preparedItems.length)) throw new Error('This browser no longer has the local PNG/items. The admin history still has the private backup and burn record.');
    dialogTitle.textContent = 'Resume your Shadownet mint';
    dialogText.textContent = 'PATCHWORK will reuse your saved burn and one-use permit. It will not ask you to burn the skin pieces again.';
    burnSummary.textContent = `BURN ${preparedBurnHash.slice(0, 12)}… · OWNER VERIFIED`;
    confirmBurnButton.hidden = true;
    retryMintRequestButton.hidden = true;
    dialog.showModal();
    await waitForBurn(preparedBurnHash);
    const permit = await getPermitForRecovery();
    await mintAuthorizedOutfit(permit, preparedBurnHash);
  } catch (error) {
    if (/transaction status: (failed|backtracked|skipped)/i.test(error instanceof Error ? error.message : '')) {
      preparedPermit = preparedPermit ? { ...preparedPermit, mint_hash: '' } : preparedPermit;
      if (pendingRecovery && preparedPermit) await savePendingRecovery({ ...pendingRecovery, permit: preparedPermit }).catch(() => {});
    }
    confirmBurnButton.hidden = true;
    retryMintRequestButton.hidden = false;
    retryMintRequestButton.disabled = false;
    retryMintRequestButton.textContent = 'RETRY MINT';
    showToast(error instanceof Error ? error.message : 'Could not resume the saved mint.');
  }
});
restorePendingRecovery();
// Restore an already-approved account without opening the wallet prompt.
dAppClient.getActiveAccount().then((account) => {
  if (account?.address && account.network?.type === selectedNetwork) setWalletConnected(account.address);
}).catch((error) => console.warn('Could not restore the wallet session.', error));
