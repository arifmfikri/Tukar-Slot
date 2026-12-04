import assert from 'node:assert/strict';
import { createPublicClient, getAddress, http, isHash, keccak256, parseAbi, parseEventLogs, stringToHex } from 'viem';

const [marketInput, hash, sellerInput, buyerInput] = process.argv.slice(2);
assert(marketInput && hash && isHash(hash) && sellerInput && buyerInput,
  'Usage: node aevum-proof.mjs MARKET PURCHASE_HASH SELLER BUYER');
const market = getAddress(marketInput);
const seller = getAddress(sellerInput);
const buyer = getAddress(buyerInput);
assert.notEqual(seller, buyer);
const token = getAddress('0x456569838f1d43009A91ebA4263147Afd7233483');
const price = 2_000_000n;
const seatId = keccak256(stringToHex('A-07'));
const client = createPublicClient({ transport: http('https://rpc-test.qday.info', { retryCount: 0, timeout: 15_000 }) });
const abi = parseAbi([
  'function paymentToken() view returns (address)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
  'function getSeat(bytes32) view returns ((address holder,uint256 price,uint64 offerId,address seller,uint8 offerStatus))',
  'event SeatTransferred(bytes32 indexed seatId,uint64 indexed offerId,address indexed seller,address buyer,uint256 price)',
  'event Transfer(address indexed from,address indexed to,uint256 value)',
]);

assert.equal(await client.getChainId(), 44005);
assert.equal(await client.readContract({ address: market, abi, functionName: 'paymentToken' }), token);
assert.equal(await client.readContract({ address: token, abi, functionName: 'decimals' }), 6);
const [receipt, tx] = await Promise.all([
  client.getTransactionReceipt({ hash }),
  client.getTransaction({ hash }),
]);
assert.equal(receipt.status, 'success');
assert.equal(getAddress(tx.from), buyer);
assert.equal(getAddress(tx.to), market);
const sales = parseEventLogs({ abi, eventName: 'SeatTransferred', logs: receipt.logs }).filter(({ address, args }) =>
  getAddress(address) === market && args.seatId === seatId && args.seller === seller &&
  args.buyer === buyer && args.price === price);
assert.equal(sales.length, 1, 'Receipt must contain the expected TukarSlot transfer');
const payments = parseEventLogs({ abi, eventName: 'Transfer', logs: receipt.logs }).filter(({ address, args }) =>
  getAddress(address) === token && args.from === buyer && args.to === seller && args.value === price);
assert.equal(payments.length, 1, 'Receipt must contain payment in the official tUSD8');

const before = receipt.blockNumber - 1n;
const after = receipt.blockNumber;
const balance = (address, blockNumber) => client.readContract({
  address: token, abi, functionName: 'balanceOf', args: [address], blockNumber,
});
const getSeat = blockNumber => client.readContract({
  address: market, abi, functionName: 'getSeat', args: [seatId], blockNumber,
});
const [sellerBefore, sellerAfter, buyerBefore, buyerAfter, seatBefore, seatAfter, latest] = await Promise.all([
  balance(seller, before), balance(seller, after), balance(buyer, before), balance(buyer, after),
  getSeat(before), getSeat(after), getSeat(),
]);
assert.equal(seatBefore.holder, seller);
assert.equal(seatAfter.holder, buyer);
assert.equal(seatAfter.offerStatus, 3);
assert.equal(sellerAfter - sellerBefore, price);
assert.equal(buyerBefore - buyerAfter, price);

console.log(JSON.stringify({
  chainId: 44005, market, token, hash, blockNumber: String(after), offerId: String(sales[0].args.offerId),
  holderBefore: seller, holderAfter: buyer, latestHolder: latest.holder,
  sellerBefore: String(sellerBefore), sellerAfter: String(sellerAfter),
  buyerBefore: String(buyerBefore), buyerAfter: String(buyerAfter), tokenUnitDecimals: 6,
  explorer: 'https://explorer-test.qday.info/tx/' + hash,
}, null, 2));
