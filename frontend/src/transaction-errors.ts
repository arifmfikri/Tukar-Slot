export class PurchaseStopped extends Error {
  constructor(public readonly allowanceNotice: string, cause: unknown) {
    super(transactionError(cause), { cause });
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
