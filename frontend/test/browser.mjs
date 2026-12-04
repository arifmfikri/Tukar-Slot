import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createPublicClient, encodeFunctionData, getAddress, http, keccak256, parseAbi, stringToHex } from 'viem';

process.loadEnvFile('.env.local');
const rpc = 'http://127.0.0.1:8546';
const url = 'http://127.0.0.1:5174/';
assert.equal(process.env.VITE_RPC_URL, rpc);
assert.equal(process.env.VITE_CHAIN_ID, '31337');

const market = getAddress(process.env.VITE_MARKET_ADDRESS);
const token = getAddress(process.env.VITE_TOKEN_ADDRESS);
const client = createPublicClient({ transport: http(rpc, { retryCount: 0 }) });
assert.equal(await client.getChainId(), 31337);
assert.match(await client.request({ method: 'web3_clientVersion' }), /^anvil/i);
const [organizer, seller, buyer, second] = (await client.request({ method: 'eth_accounts' })).map(address => getAddress(address));
const seatId = keccak256(stringToHex('A-07'));
const abi = parseAbi([
  'function getSeat(bytes32) view returns ((address holder, uint256 price, uint64 offerId, address seller, uint8 offerStatus))',
  'function buySeat(bytes32, uint64)',
  'function transferDeadline() view returns (uint64)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address, address) view returns (uint256)',
  'function approve(address, uint256) returns (bool)',
]);
const readSeat = () => client.readContract({ address: market, abi, functionName: 'getSeat', args: [seatId] });
const balance = account => client.readContract({ address: token, abi, functionName: 'balanceOf', args: [account] });
const waitText = (page, text) => page.getByText(text, { exact: true }).first().waitFor({ timeout: 12_000 });
const waitAlert = (page, pattern) => page.getByRole('alert').filter({ hasText: pattern }).waitFor({ timeout: 12_000 });
const click = (page, name) => page.getByRole('button', { name, exact: true }).click({ timeout: 12_000 });
async function send(from, to, functionName, args) {
  const hash = await client.request({
    method: 'eth_sendTransaction',
    params: [{ from, to, data: encodeFunctionData({ abi, functionName, args }) }],
  });
  return client.waitForTransactionReceipt({ hash });
}

assert.equal((await readSeat()).holder, seller, 'Gunakan fixture baru pada Anvil khusus pengujian');
assert.equal((await readSeat()).offerStatus, 0);
const restorePoint = await client.request({ method: 'evm_snapshot' });
let browser;
const hashes = [];
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || '/usr/bin/chromium', headless: true });
  async function pageFor(account, mobile = false) {
    const page = await browser.newPage({ viewport: mobile ? { width: 375, height: 812 } : { width: 1440, height: 940 },
      isMobile: mobile, hasTouch: mobile });
    await page.exposeFunction('readAnvilTestBlock', number =>
      client.request({ method: 'eth_getBlockByNumber', params: [number, false] }));
    await page.exposeFunction('sendAnvilTestTransaction', async (tx, mode) => {
      assert.equal(await client.getChainId(), 31337);
      assert([organizer, seller, buyer, second].includes(getAddress(tx.from)));
      assert([market, token].includes(getAddress(tx.to)));
      if (mode === 'timeout') {
        const hash = '0x' + 'a'.repeat(64);
        hashes.push({ hash, data: tx.data, from: getAddress(tx.from) });
        return hash;
      }
      if (mode === 'unrelated') tx = { from: tx.from, to: tx.from, value: '0x0' };
      if (mode === 'pending') tx = { ...tx, gas: '0x493e0', gasPrice: '0xb2d05e00' };
      const hash = await client.request({ method: 'eth_sendTransaction', params: [tx] });
      hashes.push({ hash, data: tx.data, from: getAddress(tx.from) });
      return hash;
    });
    await page.addInitScript(initial => {
      const callbacks = new Map();
      const emit = event => callbacks.get(event)?.forEach(callback => callback());
      let account = initial;
      let connected = false;
      let chain = '0x7a69';
      let reject = false;
      let rejectPayment = false;
      let mode;
      let wrongBlock = false;
      let switchAfterApproval;
      window.walletTest = {
        account(next) { account = next; emit('accountsChanged'); },
        chain(next) { chain = next; emit('chainChanged'); },
        reject() { reject = true; },
        rejectPayment() { rejectPayment = true; },
        mode(next) { mode = next; },
        wrongBlock(next) { wrongBlock = next; },
        disconnect() { connected = false; emit('disconnect'); },
        switchAfterApproval(next) { switchAfterApproval = next; },
      };
      window.ethereum = {
        on(event, callback) {
          if (!callbacks.has(event)) callbacks.set(event, new Set());
          callbacks.get(event).add(callback);
        },
        removeListener(event, callback) { callbacks.get(event)?.delete(callback); },
        async request({ method, params }) {
          switch (method) {
            case 'eth_accounts': return connected ? [account] : [];
            case 'eth_chainId': return chain;
            case 'eth_getBlockByNumber': return wrongBlock ? null : window.readAnvilTestBlock(params[0]);
            case 'eth_requestAccounts': connected = true; emit('accountsChanged'); return [account];
            case 'eth_sendTransaction': {
              if (reject || (rejectPayment && !params[0].data.startsWith('0x095ea7b3'))) {
                reject = false;
                rejectPayment = false;
                throw Object.assign(new Error('User rejected'), { code: 4001 });
              }
              const txMode = mode;
              mode = undefined;
              const result = await window.sendAnvilTestTransaction(params[0], txMode);
              if (switchAfterApproval && params[0].data.startsWith('0x095ea7b3')) {
                window.walletTest.account(switchAfterApproval);
                switchAfterApproval = undefined;
              }
              return result;
            }
            default: throw Object.assign(new Error('Unsupported test wallet method ' + method), { code: -32601 });
          }
        },
      };
    }, account);
    await page.goto(url);
    return page;
  }
  async function connect(page) {
    await page.getByRole('button', { name: 'Hubungkan wallet', exact: true }).first().click();
  }
  async function noOverflow(page) {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }

  const desktop = await pageFor(seller);
  await waitText(desktop, 'A-07');
  await waitText(desktop, 'Penawaran belum dibuka');
  await noOverflow(desktop);
  await connect(desktop);
  await desktop.evaluate(() => window.walletTest.disconnect());
  await waitAlert(desktop, 'Koneksi wallet terputus');
  await connect(desktop);
  await desktop.evaluate(() => window.walletTest.wrongBlock(true));
  await click(desktop, 'Buka penawaran');
  await waitText(desktop, 'Blok wallet berbeda dari RPC TukarSlot. Periksa jaringan dan URL RPC wallet.');
  assert.equal(hashes.length, 0);
  await desktop.evaluate(() => window.walletTest.wrongBlock(false));

  const timeoutPage = await pageFor(seller);
  await timeoutPage.clock.install();
  await connect(timeoutPage);
  await timeoutPage.evaluate(() => window.walletTest.mode('timeout'));
  const beforeTimeout = hashes.length;
  await click(timeoutPage, 'Buka penawaran');
  await waitText(timeoutPage, 'Penawaran · Menunggu konfirmasi');
  await timeoutPage.clock.fastForward(65_000);
  await waitText(timeoutPage, 'Konfirmasi belum dapat diperiksa. Gunakan hash transaksi untuk memeriksa status sebelum mencoba lagi.');
  assert.equal(await timeoutPage.getByRole('button', { name: 'Salin 0x' + 'a'.repeat(64) }).count(), 1);
  assert.equal(hashes.length, beforeTimeout + 1);
  assert.equal((await readSeat()).offerStatus, 0);
  await timeoutPage.close();

  await client.request({ method: 'evm_setAutomine', params: [false] });
  let cancelledHash;
  try {
    const originalRead = desktop.waitForResponse(response => {
      if (response.url() !== rpc + '/') return false;
      return response.request().postDataJSON()?.method === 'eth_getTransactionByHash';
    });
    await desktop.evaluate(() => window.walletTest.mode('pending'));
    await click(desktop, 'Buka penawaran');
    await waitText(desktop, 'Penawaran · Menunggu konfirmasi');
    await originalRead;
    const original = await client.getTransaction({ hash: hashes.at(-1).hash });
    cancelledHash = await client.request({
      method: 'eth_sendTransaction',
      params: [{ from: seller, to: seller, value: '0x0', nonce: '0x' + original.nonce.toString(16),
        gas: '0x5208', gasPrice: '0x165a0bc00' }],
    });
    await client.request({ method: 'evm_mine' });
    await waitText(desktop, 'Penawaran dibatalkan oleh transaksi pengganti.');
    assert.equal(await desktop.getByRole('button', { name: 'Salin ' + cancelledHash }).count(), 1);
    assert.equal(await desktop.getByText('Penawaran dibuka', { exact: true }).count(), 0);
    assert.equal((await readSeat()).offerStatus, 0);
  } finally {
    await client.request({ method: 'evm_setAutomine', params: [true] });
  }

  await click(desktop, 'Buka penawaran');
  await waitText(desktop, 'Tersedia');
  assert.equal((await readSeat()).offerId, 1n);

  const mobile = await pageFor(buyer, true);
  await waitText(mobile, 'Tersedia');
  await noOverflow(mobile);
  await connect(mobile);
  await click(mobile, 'Beli kursi');
  await mobile.getByRole('dialog').waitFor();
  await noOverflow(mobile);

  // A successful receipt without the matching event cannot confirm cancellation.
  await desktop.evaluate(() => window.walletTest.mode('unrelated'));
  await click(desktop, 'Batalkan penawaran');
  await waitText(desktop, 'Receipt penawaran tidak memuat aksi yang diminta. Periksa hash transaksi.');
  assert.equal((await readSeat()).offerStatus, 1);
  assert.equal(await desktop.getByText('Pembatalan penawaran terkonfirmasi', { exact: true }).count(), 0);

  // Leaving a buyer dialog open across cancellation and relisting must not sign any transaction.
  await click(desktop, 'Batalkan penawaran');
  await waitText(desktop, 'Penawaran dibatalkan');
  await click(desktop, 'Buka penawaran');
  await waitText(desktop, 'Tersedia');
  assert.equal((await readSeat()).offerId, 2n);
  const beforeStale = hashes.length;
  await click(mobile, 'Lanjutkan di wallet');
  await waitText(mobile, 'Penawaran berubah atau sudah tidak tersedia. Tutup dialog dan tinjau ulang kursi.');
  assert.equal(hashes.length, beforeStale);
  await click(mobile, 'Tutup');

  // Wrong chain and wallet rejection leave the active offer unchanged.
  await mobile.evaluate(() => window.walletTest.chain('0x1'));
  await waitAlert(mobile, 'Jaringan wallet salah');
  assert(await mobile.getByRole('button', { name: 'Beli kursi' }).isDisabled());
  await mobile.evaluate(() => window.walletTest.chain('0x7a69'));
  await click(mobile, 'Beli kursi');
  await mobile.evaluate(() => window.walletTest.reject());
  await click(mobile, 'Lanjutkan di wallet');
  await waitText(mobile, 'Tanda tangan dibatalkan di wallet.');
  assert.equal((await readSeat()).offerStatus, 1);
  await click(mobile, 'Tutup');

  // Account changes after approval must never continue to the buy signature.
  await click(mobile, 'Beli kursi');
  await mobile.evaluate(other => window.walletTest.switchAfterApproval(other), second);
  const beforeSwitch = hashes.length;
  await click(mobile, 'Lanjutkan di wallet');
  await waitText(mobile, 'Akun atau jaringan wallet berubah. Tinjau ulang sebelum mengirim transaksi.');
  await waitText(mobile, 'Allowance akun yang memulai pembelian masih tersisa: 2 tUSD8.');
  assert.equal(hashes.length, beforeSwitch + 1);
  assert(hashes.at(-1).data.startsWith('0x095ea7b3'));
  assert.equal((await readSeat()).holder, seller);
  const approved = await client.readContract({ address: token, abi, functionName: 'allowance', args: [buyer, market] });
  assert.equal(approved, 2_000_000n);
  await click(mobile, 'Tutup');
  await mobile.evaluate(next => window.walletTest.account(next), buyer);
  await click(mobile, 'Beli kursi');
  await waitText(mobile, 'Allowance cukup. Persetujuan tambahan tidak diperlukan.');
  // Reset allowance to verify the uninterrupted approve + buy path as well.
  const reset = await send(buyer, token, 'approve', [market, 0n]);
  assert.equal(reset.status, 'success');
  await waitText(mobile, 'Wallet akan meminta persetujuan sebesar harga tiket sebelum pembayaran.');

  await mobile.evaluate(() => window.walletTest.rejectPayment());
  await click(mobile, 'Lanjutkan di wallet');
  await waitText(mobile, 'Tanda tangan dibatalkan di wallet.');
  await waitText(mobile, 'Allowance akun yang memulai pembelian masih tersisa: 2 tUSD8.');
  assert.equal((await readSeat()).holder, seller);
  assert.equal((await send(buyer, token, 'approve', [market, 0n])).status, 'success');
  await waitText(mobile, 'Wallet akan meminta persetujuan sebesar harga tiket sebelum pembayaran.');

  const holderBefore = (await readSeat()).holder;
  const sellerBefore = await balance(seller);
  const buyerBefore = await balance(buyer);
  const beforePurchase = hashes.length;
  await click(mobile, 'Lanjutkan di wallet');
  await waitText(mobile, 'Kursi sudah dialihkan');
  await waitText(mobile, 'Sudah dialihkan');
  assert.equal(hashes.length, beforePurchase + 2);
  assert.equal(hashes.at(-2).data, encodeFunctionData({ abi, functionName: 'approve', args: [market, 2_000_000n] }));
  const purchase = hashes.at(-1).hash;
  assert.equal((await client.waitForTransactionReceipt({ hash: purchase })).status, 'success');
  const sold = await readSeat();
  const sellerAfter = await balance(seller);
  const buyerAfter = await balance(buyer);
  assert.equal(sold.holder, buyer);
  assert.equal(sold.offerStatus, 3);
  assert.equal(sellerAfter - sellerBefore, 2_000_000n);
  assert.equal(buyerBefore - buyerAfter, 2_000_000n);

  const secondBefore = await balance(second);
  await assert.rejects(client.simulateContract({
    address: market, abi, account: second, functionName: 'buySeat', args: [seatId, sold.offerId],
  }), /revert/i);
  const staleHash = await client.request({
    method: 'eth_sendTransaction',
    params: [{
      from: second, to: market, gas: '0x493e0',
      data: encodeFunctionData({ abi, functionName: 'buySeat', args: [seatId, sold.offerId] }),
    }],
  });
  assert.equal((await client.waitForTransactionReceipt({ hash: staleHash })).status, 'reverted');
  assert.equal(await balance(second), secondBefore);
  await mobile.route(rpc + '/', route => route.abort());
  await waitAlert(mobile, 'Data kontrak tidak dapat diperbarui');
  assert(await mobile.getByRole('button', { name: 'Beli kursi' }).isDisabled());
  await mobile.unroute(rpc + '/');
  await waitText(mobile, 'Sudah dialihkan');
  await noOverflow(mobile);

  await click(mobile, 'Buka penawaran');
  await waitText(mobile, 'Tersedia');
  await mobile.clock.setFixedTime(new Date('2099-01-01'));
  await waitText(mobile, 'Tersedia');
  const deadline = await client.readContract({ address: market, abi, functionName: 'transferDeadline' });
  await client.request({ method: 'evm_setNextBlockTimestamp', params: ['0x' + deadline.toString(16)] });
  await client.request({ method: 'evm_mine' });
  await waitText(mobile, 'Penawaran kedaluwarsa');
  await click(mobile, 'Batalkan penawaran');
  await waitText(mobile, 'Pembatalan penawaran terkonfirmasi');

  console.log(JSON.stringify({
    result: 'Desktop 1440px, mobile 375px, cancel/relist, stale ID, wrong chain, rejection, account change, RPC recovery, replacement cancellation, mismatched receipt, remaining allowance, wallet block check, block deadline, and real Anvil receipts passed',
    approval: hashes.findLast(tx => tx.data.startsWith('0x095ea7b3')).hash,
    purchase, cancelledHash, staleHash, holderBefore, holderAfter: sold.holder,
    sellerBefore: String(sellerBefore), sellerAfter: String(sellerAfter),
    buyerBefore: String(buyerBefore), buyerAfter: String(buyerAfter),
    secondBefore: String(secondBefore), secondAfter: String(await balance(second)),
  }, null, 2));
} finally {
  await browser?.close();
  assert(await client.request({ method: 'evm_revert', params: [restorePoint] }));
}