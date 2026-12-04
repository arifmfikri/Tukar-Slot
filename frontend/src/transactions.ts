import {
  createWalletClient, custom, numberToHex, parseEventLogs, type Address, type Hash,
} from 'viem';
import { marketAbi, tokenAbi } from './abi';
import { money, Offer, seatId, snapshot, type ChainConfig, type Seat, type Snapshot } from './chain';
import { provider } from './wallet';

type Operation = 'open' | 'cancel' | 'buy';
export type Progress = (text: string, hash?: Hash) => void;

export class PurchaseStopped extends Error {
  constructor(public readonly allowanceNotice: string, cause: unknown) {
    super(transactionError(cause), { cause });
  }
}

export async function transact(
  config: ChainConfig, account: Address, assertIdentity: () => Promise<void>,
  operation: Operation, report: Progress, expected?: Seat,
) {
  if (!provider) throw new Error('Wallet browser tidak ditemukan.');
  const connectedProvider = provider;
  const { client, chain, market, token } = config;
  const wallet = createWalletClient({ chain, transport: custom(provider, { retryCount: 0 }), account });
  const contract = { address: market, abi: marketAbi, account } as const;
  const currency = { address: token, abi: tokenAbi, account } as const;

  async function checkWalletBlock({ block }: Snapshot) {
    await assertIdentity();
    const walletBlock = await connectedProvider.request({
      method: 'eth_getBlockByNumber', params: [numberToHex(block.number), false],
    });
    if (!walletBlock || walletBlock.hash !== block.hash) {
      throw new Error('Blok wallet berbeda dari RPC TukarSlot. Periksa jaringan dan URL RPC wallet.');
    }
    await assertIdentity();
  }

  async function receipt(hash: Hash, label: string) {
    const pending = label + ' · Menunggu konfirmasi';
    report(pending, hash);
    let cancelled = false;
    const result = await client.waitForTransactionReceipt({
      hash, timeout: 60_000,
      onReplaced({ reason, transactionReceipt }) {
        cancelled = reason === 'cancelled';
        report(pending, transactionReceipt.transactionHash);
      },
    }).catch(() => {
      throw new Error('Konfirmasi belum dapat diperiksa. Gunakan hash transaksi untuk memeriksa status sebelum mencoba lagi.');
    });
    if (cancelled) throw new Error(label + ' dibatalkan oleh transaksi pengganti.');
    if (result.status !== 'success') throw new Error(label + ' gagal di chain.');
    return result;
  }

  async function checkOffer(offer: Seat) {
    await assertIdentity();
    const live = await snapshot(config, account);
    if (live.expired || live.seat.offerStatus !== Offer.Open || live.seat.offerId !== offer.offerId ||
        live.seat.price !== offer.price || live.seat.seller !== offer.seller || live.seat.holder === account) {
      throw new Error('Penawaran berubah atau sudah tidak tersedia. Tutup dialog dan tinjau ulang kursi.');
    }
    if ((live.balance ?? 0n) < offer.price) throw new Error('Saldo tUSD8 kurang untuk membeli kursi.');
    return live;
  }

  const fromMarket = (address: Address) => address.toLowerCase() === market.toLowerCase();
  if (operation !== 'buy') {
    const before = await snapshot(config);
    if (before.seat.holder !== account) throw new Error('Hanya pemegang kursi yang dapat mengubah penawaran.');
    if (!expected || expected.offerId !== before.seat.offerId || expected.offerStatus !== before.seat.offerStatus) {
      throw new Error('Penawaran berubah. Segarkan data sebelum mengubah penawaran.');
    }
    const open = operation === 'open';
    const { request } = await client.simulateContract({
      ...contract, functionName: open ? 'openOffer' : 'cancelOffer', args: [seatId],
      blockNumber: before.block.number,
    });
    await checkWalletBlock(before);
    report('Konfirmasi penawaran di wallet');
    const result = await receipt(await wallet.writeContract(request), 'Penawaran');
    const matched = open
      ? parseEventLogs({ abi: marketAbi, eventName: 'OfferOpened', logs: result.logs }).some(
        ({ address, args }) => fromMarket(address) && args.seatId === seatId &&
          args.offerId === before.seat.offerId + 1n && args.seller === account && args.price === before.seat.price,
      )
      : parseEventLogs({ abi: marketAbi, eventName: 'OfferCancelled', logs: result.logs }).some(
        ({ address, args }) => fromMarket(address) && args.seatId === seatId && args.offerId === before.seat.offerId,
      );
    if (!matched) throw new Error('Receipt penawaran tidak memuat aksi yang diminta. Periksa hash transaksi.');
    return { hash: result.transactionHash, label: open ? 'Penawaran dibuka' : 'Pembatalan penawaran terkonfirmasi' };
  }

  if (!expected) throw new Error('Buka ulang dialog pembelian.');
  let approvalSubmitted = false;
  let hadAllowance = false;
  try {
    const before = await checkOffer(expected);
    hadAllowance = (before.allowance ?? 0n) > 0n;
    if ((before.allowance ?? 0n) < expected.price) {
      const { request } = await client.simulateContract({
        ...currency, functionName: 'approve', args: [market, expected.price],
      });
      await checkWalletBlock(before);
      report('Setujui allowance sesuai harga di wallet');
      const hash = await wallet.writeContract(request);
      approvalSubmitted = true;
      const result = await receipt(hash, 'Persetujuan token');
      const approved = parseEventLogs({ abi: tokenAbi, eventName: 'Approval', logs: result.logs }).some(
        ({ address, args }) => address.toLowerCase() === token.toLowerCase() &&
          args.owner === account && args.spender === market && args.value === expected.price,
      );
      if (!approved) throw new Error('Receipt persetujuan tidak sesuai dengan nominal dan kontrak yang diminta.');
      report('Persetujuan token terkonfirmasi. Memeriksa kembali penawaran.');
    }
    const ready = await checkOffer(expected);
    if ((ready.allowance ?? 0n) < expected.price) throw new Error('Allowance belum mencukupi setelah persetujuan.');
    const { request } = await client.simulateContract({
      ...contract, functionName: 'buySeat', args: [seatId, expected.offerId],
    });
    await checkWalletBlock(ready);
    report('Konfirmasi pembayaran di wallet');
    const result = await receipt(await wallet.writeContract(request), 'Pembayaran');

    const matched = parseEventLogs({ abi: marketAbi, eventName: 'SeatTransferred', logs: result.logs }).some(
      ({ address, args }) => fromMarket(address) && args.seatId === seatId && args.offerId === expected.offerId &&
        args.buyer === account && args.seller === expected.seller && args.price === expected.price,
    );
    if (!matched) throw new Error('Receipt tidak memuat pengalihan yang diminta. Periksa hash transaksi.');
    return { hash: result.transactionHash, label: 'Kursi sudah dialihkan' };
  } catch (error) {
    if (!approvalSubmitted && !hadAllowance) throw error;
    // Read for the original buyer even if the wallet has switched to another account.
    const live = await snapshot(config, account).catch(() => undefined);
    const left = live?.allowance;
    const notice = left === undefined
      ? 'Allowance akun yang memulai pembelian belum dapat diperiksa.'
      : left > 0n ? 'Allowance akun yang memulai pembelian masih tersisa: ' + money(left) + '.' : '';
    if (notice) throw new PurchaseStopped(notice, error);
    throw error;
  }
}

export function transactionError(error: unknown) {
  if (!(error instanceof Error)) return 'Transaksi gagal. Segarkan data lalu coba lagi.';
  const details = error.message;
  if (/4001|user rejected|user denied/i.test(details)) return 'Tanda tangan dibatalkan di wallet.';
  if (/StaleOffer|OfferNotOpen|TransferClosed/.test(details)) return 'Penawaran berubah atau sudah tidak tersedia. Tinjau ulang kursi.';
  if (/timed out|timeout/i.test(details)) return 'Konfirmasi belum dapat diperiksa. Gunakan hash transaksi bila tersedia.';
  if (!details.includes('\n') && details.length < 200) return details;
  return 'Transaksi gagal. Periksa wallet, jaringan, dan data penawaran.';
}
