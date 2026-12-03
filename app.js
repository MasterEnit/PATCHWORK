import { dAppClient } from './wallet-client.js';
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
const equipped = new Set();
let step = 1;
let inventoryLoaded = false;
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3500);
}

function setWalletConnected(address) {
  walletButton.classList.add('connected');
  walletLabel.textContent = `${address.slice(0, 5)}…${address.slice(-4)}`;
  setStep(2);
}

function setWalletDisconnected() {
  walletButton.classList.remove('connected');
  walletLabel.textContent = 'CONNECT KUKAI';
  inventoryLoaded = false;
  equipped.clear();
  document.querySelectorAll('.equip-button').forEach((button) => { button.disabled = true; });
  document.querySelectorAll('.token-footer > span').forEach((label) => { label.textContent = 'DEMO SKIN'; });
  updateEquippedCount();
  setStep(1);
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
    panelText.textContent = 'Connect Kukai or another Tezos wallet to continue to the outfit studio.';
    actionButton.innerHTML = 'CONNECT TEZOS WALLET <span>↗</span>'; actionButton.disabled = false;
    panelFootnote.textContent = 'Your wallet will ask you to approve this connection.';
  } else if (step === 2) {
    panelIcon.textContent = '✳'; panelTitle.textContent = 'Equip your skins';
    panelText.textContent = inventoryLoaded ? 'Choose a skin from your wallet and equip it in its matching slot.' : 'Wallet connected. Load the demo inventory to preview the equip flow.';
    actionButton.innerHTML = inventoryLoaded ? 'CONFIRM OUTFIT <span>↗</span>' : 'LOAD DEMO SKINS <span>↗</span>';
    actionButton.disabled = false;
    panelFootnote.textContent = inventoryLoaded ? 'Skin ownership is not yet read from chain.' : 'The wallet connection is real; the shown skins are placeholders.';
  } else if (step === 3) {
    panelIcon.textContent = '!'; panelTitle.textContent = 'Confirm burn & mint';
    panelText.textContent = `${equipped.size} equipped skin${equipped.size === 1 ? '' : 's'} would be burned. Your finished character image would then be minted as a new NFT.`;
    actionButton.innerHTML = 'REVIEW TRANSACTION <span>↗</span>'; actionButton.disabled = false;
    panelFootnote.textContent = 'This preview cannot submit burn or mint transactions.';
  } else if (step === 4) {
    panelIcon.textContent = '✦'; panelTitle.textContent = 'Outfit preview complete';
    panelText.textContent = 'The character preview is ready. NFT creation will be available after the collection and contract are configured.';
    actionButton.innerHTML = 'VIEW OBJKT <span>↗</span>'; actionButton.disabled = false;
    panelFootnote.textContent = 'No NFT was burned or minted.';
  }
}

function updateEquippedCount() {
  equippedCount.textContent = `${equipped.size} / 3 EQUIPPED`;
  document.querySelectorAll('.ingredient-card').forEach((card) => {
    const type = card.dataset.token;
    const button = card.querySelector('.equip-button');
    const isEquipped = equipped.has(type);
    button.classList.toggle('equipped', isEquipped);
    button.textContent = isEquipped ? 'EQUIPPED' : 'EQUIP';
    card.classList.toggle('owned', isEquipped);
    const previewPart = document.querySelector(`[data-wearable="${type}"]`);
    if (previewPart) previewPart.classList.toggle('equipped', isEquipped);
  });
}

async function connectWallet() {
  actionButton.disabled = true;
  actionButton.textContent = 'OPENING WALLET…';
  try {
    const activeAccount = await dAppClient.getActiveAccount();
    const account = activeAccount ?? await dAppClient.requestPermissions();
    if (!account?.address) throw new Error('Wallet did not return a Tezos address.');
    setWalletConnected(account.address);
    showToast(`Connected ${account.address}`);
  } catch (error) {
    setStep(1);
    const message = error instanceof Error ? error.message : 'Wallet connection was cancelled.';
    showToast(`Could not connect: ${message}`);
  } finally {
    actionButton.disabled = false;
  }
}

function loadDemoInventory() {
  actionButton.disabled = true;
  actionButton.textContent = 'LOADING DEMO SKINS…';
  setTimeout(() => {
    inventoryLoaded = true;
    document.querySelectorAll('.equip-button').forEach((button) => { button.disabled = false; });
    document.querySelectorAll('.token-footer > span').forEach((label) => { label.textContent = 'DEMO SKIN'; });
    setStep(2);
    showToast('Demo skins loaded. Wallet NFTs are not queried yet.');
  }, 500);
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
    const message = error instanceof Error ? error.message : 'Could not disconnect wallet.';
    showToast(message);
  }
});

document.querySelectorAll('.equip-button').forEach((button) => {
  button.addEventListener('click', () => {
    if (!inventoryLoaded) return;
    const type = button.closest('.ingredient-card').dataset.token;
    if (equipped.has(type)) equipped.delete(type);
    else equipped.add(type);
    updateEquippedCount();
  });
});

actionButton.addEventListener('click', async () => {
  if (step === 1) await connectWallet();
  else if (step === 2 && !inventoryLoaded) loadDemoInventory();
  else if (step === 2 && inventoryLoaded) {
    if (equipped.size === 0) { showToast('Equip at least one skin first'); return; }
    setStep(3);
  } else if (step === 3) {
    burnSummary.textContent = `${equipped.size} EQUIPPED SKIN${equipped.size === 1 ? '' : 'S'} · 1 NEW CHARACTER NFT`;
    dialog.showModal();
  } else if (step === 4) window.open('https://objkt.com', '_blank', 'noopener,noreferrer');
});

document.querySelector('#cancelCombine').addEventListener('click', () => dialog.close());
document.querySelector('#confirmCombine').addEventListener('click', () => {
  dialog.close();
  setStep(4);
  progressFill.style.width = '100%';
  showToast('Preview complete — no NFT was burned or minted');
});

// Restore an already-approved account without opening the wallet prompt.
dAppClient.getActiveAccount().then((account) => {
  if (account?.address) setWalletConnected(account.address);
}).catch((error) => {
  console.warn('Could not restore the wallet session.', error);
});
