// cherry-entry.js — bundled with @cherrydotfun/miniapp-sdk into
// js/cherry.js (npm run build:cherry). Loaded lazily by platform.js
// ONLY when Cherry host signals are present, so the public preview
// never pays for the SDK bytes.
//
// Inside Cherry the player is already signed in via the launch token
// (no connect button, no signature to log in — Cherry's automated
// test fails games that ask). Payments are plain SOL transfers to the
// project wallet, built by hand as a legacy transaction so we do not
// need @solana/web3.js; the SDK wallet accepts raw Uint8Array bytes.
import {
  CherryMiniApp,
  getAppReferenceKeyBytes,
  isPolicyDenied
} from '@cherrydotfun/miniapp-sdk';

const RPC_ENDPOINTS = [
  'https://api.mainnet-beta.solana.com',
  'https://solana-rpc.publicnode.com'
];

let cherry = null;

async function rpc(method, params) {
  let lastErr = null;
  for (const url of RPC_ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
      });
      if (!res.ok) throw new Error('RPC HTTP ' + res.status);
      const json = await res.json();
      if (json.error) throw new Error('RPC ' + JSON.stringify(json.error));
      return json.result;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('RPC unavailable');
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58Decode(str) {
  const bytes = [0];
  for (const ch of str) {
    const val = B58.indexOf(ch);
    if (val < 0) throw new Error('bad base58: ' + str);
    let carry = val;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  let leading = 0;
  while (leading < str.length && str[leading] === '1') leading++;
  if (leading + bytes.length > 32 && bytes.every((b) => b === 0)) {
    return new Uint8Array(32); // e.g. the all-ones system program id
  }
  const out = new Uint8Array(leading + bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[leading + bytes.length - 1 - i] = bytes[i];
  }
  return out;
}

// Legacy Solana transaction: one SystemProgram transfer of `lamports`
// from payer to recipient, with Cherry's app reference key attached
// as a read-only account on the instruction (volume attribution).
function buildTransferTx(payerB58, recipientB58, lamports, blockhashB58, referenceKeyBytes) {
  const payer = base58Decode(payerB58);
  const recipient = base58Decode(recipientB58);
  const blockhash = base58Decode(blockhashB58);
  const systemProgram = new Uint8Array(32); // 111...111
  const keys = [payer, recipient, systemProgram];
  if (referenceKeyBytes) keys.push(referenceKeyBytes);
  const readonlyUnsigned = referenceKeyBytes ? 2 : 1;

  const data = new Uint8Array(12);
  const dv = new DataView(data.buffer);
  dv.setUint32(0, 2, true); // SystemInstruction::Transfer
  dv.setBigUint64(4, BigInt(lamports), true);

  const ixAccounts = referenceKeyBytes ? [0, 1, 3] : [0, 1];
  const parts = [];
  const push = (arr) => parts.push(Uint8Array.from(arr));
  push([1]); // signature count (compact-u16)
  push(new Array(64).fill(0)); // placeholder signature, Cherry signs
  push([1, 0, readonlyUnsigned]); // message header
  push([keys.length]);
  for (const k of keys) parts.push(k);
  parts.push(blockhash);
  push([1]); // instruction count
  push([2]); // program id index (system program)
  push([ixAccounts.length, ...ixAccounts]);
  push([data.length]);
  parts.push(data);

  const total = parts.reduce((n, p) => n + p.length, 0);
  const tx = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { tx.set(p, off); off += p.length; }
  return tx;
}

async function solUsdPrice() {
  // Two public sources; refuse to guess a price.
  try {
    const res = await fetch('https://api.binance.com/api/v3/ticker/price?symbol=SOLUSDT');
    if (res.ok) {
      const price = parseFloat((await res.json()).price);
      if (price > 1 && price < 10000) return price;
    }
  } catch (e) { /* fall through */ }
  const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
  if (!res.ok) throw new Error('price unavailable');
  const price = (await res.json()).solana.usd;
  if (!(price > 1 && price < 10000)) throw new Error('price unavailable');
  return price;
}

async function confirmSignature(signature) {
  // Poll until confirmed/finalized or an on-chain error appears.
  // Returns 'confirmed' | 'failed' | 'unknown' (timeout: the tx was
  // broadcast by Cherry, so the player most likely paid; granting the
  // item is fairer than denying it).
  for (let i = 0; i < 30; i++) {
    try {
      const result = await rpc('getSignatureStatuses', [[signature], { searchTransactionHistory: true }]);
      const status = result && result.value && result.value[0];
      if (status) {
        if (status.err) return 'failed';
        if (status.confirmationStatus === 'confirmed' ||
            status.confirmationStatus === 'finalized') return 'confirmed';
      }
    } catch (e) { /* keep polling */ }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return 'unknown';
}

function friendlyError(err) {
  if (err && err.code === 'USER_REJECTED') return 'Cancelled';
  if (isPolicyDenied(err)) {
    switch (err.policyCode) {
      case 'TX_LIMIT': return 'Above the per-transaction limit';
      case 'DAILY_LIMIT': return 'Daily limit reached, try again tomorrow';
      case 'PRICE_UNAVAILABLE': return 'Price check failed, try again shortly';
      case 'SIMULATION_FAILED': return 'Payment would fail, try again';
      case 'APP_PAUSED': return 'Payments are paused right now';
      default: return 'Payment refused by Cherry';
    }
  }
  if (err && err.code === 'PRECHECK_UNAVAILABLE') return 'Cherry could not check the payment, try again shortly';
  return 'Payment failed, try again';
}

window.__cherryBridge = {
  async init() {
    cherry = new CherryMiniApp({ initTimeout: 8000 });
    await cherry.init();
    const user = cherry.user || {};
    return {
      name: user.displayName || 'Cherry Pilot',
      wallet: cherry.paymentWallet || cherry.wallet.publicKey || user.publicKey || null,
      appId: cherry.appId || null,
      tier: cherry.tier || null
    };
  },

  // item: {label, priceUsd}; cfg: {paymentWallet, appId}
  // Resolves {ok:true, signature} or {ok:false, message}.
  async purchase(item, cfg) {
    try {
      const payer = cherry.paymentWallet || cherry.wallet.publicKey;
      if (!payer) return { ok: false, message: 'No wallet available' };
      const [price, blockhashResult] = await Promise.all([
        solUsdPrice(),
        rpc('getLatestBlockhash', [{ commitment: 'confirmed' }])
      ]);
      const lamports = Math.ceil((item.priceUsd / price) * 1e9);
      const sol = (lamports / 1e9).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
      const appId = cherry.appId || cfg.appId;
      const referenceKey = appId ? getAppReferenceKeyBytes(appId) : null;
      const tx = buildTransferTx(
        payer, cfg.paymentWallet, lamports,
        blockhashResult.value.blockhash, referenceKey
      );
      // Label names the action and the exact amount the tx moves
      // (Cherry shows the decoded amount next to these words).
      const label = (item.label + ' - $' + item.priceUsd.toFixed(2) +
        ' (' + sol + ' SOL)').slice(0, 80);
      const signature = await cherry.wallet.signAndSendTransaction(tx, { label });
      const outcome = await confirmSignature(signature);
      if (outcome === 'failed') {
        return { ok: false, message: 'Payment failed on-chain, you were not charged for the item' };
      }
      return { ok: true, signature };
    } catch (err) {
      return { ok: false, message: friendlyError(err) };
    }
  }
};
