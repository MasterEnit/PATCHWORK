import { createDAppClient, NetworkType } from './wallet-client.js';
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
const equipped = new Set();
let step = 1;
let inventoryLoaded = false;
let toastTimer;
let selectedNetwork = localStorage.getItem('patchwork-network') === 'shadownet'
  ? NetworkType.SHADOWNET
  : NetworkType.MAINNET;
let dAppClient = createDAppClient(selectedNetwork);

function networkLabel(network = selectedNetwork) {
  return network === NetworkType.SHADOWNET ? 'TESTNET · SHADOWNET' : 'MAINNET';
}

function updateNetworkPicker() {
  networkPicker.querySelectorAll('[data-network]').forEach((button) => {
    const selected = button.dataset.network === selectedNetwork;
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
  dAppClient = createDAppClient(selectedNetwork);
  updateNetworkPicker();
  panelFootnote.textContent = selectedNetwork === NetworkType.SHADOWNET
    ? 'Testnet only · use a Shadownet account with test tez.'
    : 'Your wallet will ask you to approve this connection.';
});

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3500);
}

function setWalletConnected(address) {
  walletButton.classList.add('connected');
  walletLabel.textContent = `${address.slice(0, 5)}…${address.slice(-4)}`;
  networkPicker.querySelectorAll('[data-network]').forEach((button) => { button.disabled = true; });
  setStep(2);
}

function setWalletDisconnected() {
  walletButton.classList.remove('connected');
  walletLabel.textContent = 'CONNECT WALLET';
  updateNetworkPicker();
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
    actionButton.innerHTML = `CONNECT ${networkLabel()} <span>↗</span>`; actionButton.disabled = false;
    networkPicker.hidden = false;
    panelFootnote.textContent = selectedNetwork === NetworkType.SHADOWNET
      ? 'Testnet only · use a Shadownet account with test tez.'
      : 'Your wallet will ask you to approve this connection.';
    testnetFaucet.hidden = selectedNetwork !== NetworkType.SHADOWNET;
  } else if (step === 2) {
    networkPicker.hidden = true;
    testnetFaucet.hidden = true;
    panelIcon.textContent = '✳'; panelTitle.textContent = 'Equip your skins';
    panelText.textContent = inventoryLoaded ? 'Choose a skin from your wallet and equip it in its matching slot.' : 'Wallet connected. Load the demo inventory to preview the equip flow.';
    actionButton.innerHTML = inventoryLoaded ? 'CONFIRM OUTFIT <span>↗</span>' : 'LOAD DEMO SKINS <span>↗</span>';
    actionButton.disabled = false;
    panelFootnote.textContent = inventoryLoaded ? 'Skin ownership is not yet read from chain.' : 'The wallet connection is real; the shown skins are placeholders.';
  } else if (step === 3) {
    networkPicker.hidden = true;
    testnetFaucet.hidden = true;
    panelIcon.textContent = '!'; panelTitle.textContent = 'Confirm burn & mint';
    panelText.textContent = `${equipped.size} equipped skin${equipped.size === 1 ? '' : 's'} would be burned. Your finished character image would then be minted as a new NFT.`;
    actionButton.innerHTML = 'REVIEW TRANSACTION <span>↗</span>'; actionButton.disabled = false;
    panelFootnote.textContent = 'This preview cannot submit burn or mint transactions.';
  } else if (step === 4) {
    networkPicker.hidden = true;
    testnetFaucet.hidden = true;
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
    let activeAccount = await dAppClient.getActiveAccount();
    if (activeAccount && activeAccount.network?.type !== selectedNetwork) {
      await dAppClient.clearActiveAccount();
      activeAccount = undefined;
    }
    const account = activeAccount ?? await dAppClient.requestPermissions();
    if (!account?.address) throw new Error('Wallet did not return a Tezos address.');
    setWalletConnected(account.address);
    showToast(`Connected ${account.address} · ${networkLabel()}`);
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
  if (account?.address && account.network?.type === selectedNetwork) setWalletConnected(account.address);
}).catch((error) => {
  console.warn('Could not restore the wallet session.', error);
});
