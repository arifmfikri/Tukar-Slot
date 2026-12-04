import {
  createPublicClient, defineChain, getAddress, http, isAddress, keccak256, stringToHex,
  zeroAddress, formatUnits, type Address,
} from 'viem';
import { marketAbi, tokenAbi } from './abi';

export const seatId = keccak256(stringToHex('A-07'));
export const Offer = { None: 0, Open: 1, Cancelled: 2, Sold: 3 } as const;
export const money = (value: bigint) => formatUnits(value, 6) + ' tUSD8';

class ConfigError extends Error {}

function configure() {
  const env = import.meta.env;
  const network = env.VITE_NETWORK || 'local';
  if (network !== 'local' && network !== 'aevum') throw new ConfigError('VITE_NETWORK harus local atau aevum.');
  const local = network === 'local';
  const id = local ? 31337 : 44005;
  const name = local ? 'Anvil Lokal' : 'QDay Aevum Testnet';
  if (!local && !env.VITE_MARKET_ADDRESS) throw new ConfigError('Deployment TukarSlot di Aevum Testnet belum tersedia.');
  if (Number(env.VITE_CHAIN_ID) !== id) throw new ConfigError('VITE_CHAIN_ID harus ' + id + ' untuk ' + name + '.');
  const url: string = env.VITE_RPC_URL || '';
  let rpc: URL;
  try { rpc = new URL(url); }
  catch { throw new ConfigError('VITE_RPC_URL harus berupa URL HTTP atau HTTPS.'); }
  if (!['http:', 'https:'].includes(rpc.protocol) || rpc.username || rpc.password) {
    throw new ConfigError('VITE_RPC_URL harus berupa URL HTTP atau HTTPS tanpa kredensial.');
  }
  if (local && !['http://127.0.0.1:8545/', 'http://127.0.0.1:8546/'].includes(rpc.href)) {
    throw new ConfigError('RPC Anvil harus memakai loopback pada port 8545 atau 8546.');
  }
  const market = configAddress(env.VITE_MARKET_ADDRESS, 'VITE_MARKET_ADDRESS');
  const token = configAddress(env.VITE_TOKEN_ADDRESS, 'VITE_TOKEN_ADDRESS');
  if (!local && (rpc.href !== 'https://rpc-test.qday.info/' ||
      token !== '0x456569838f1d43009A91ebA4263147Afd7233483')) {
    throw new ConfigError('Aevum memerlukan RPC resmi dan alamat tUSD8 resmi.');
  }
  const chain = defineChain({
    id, name, nativeCurrency: { name: local ? 'Anvil ETH' : 'Test QDAY', symbol: local ? 'ETH' : 'tQDAY', decimals: 18 },
    rpcUrls: { default: { http: [url] } },
    ...(local ? {} : { blockExplorers: { default: { name: 'Aevum Explorer', url: 'https://explorer-test.qday.info' } } }),
  });
  return {
    chain, market, token,
    client: createPublicClient({ chain, transport: http(url, { retryCount: 0, timeout: 6000 }), pollingInterval: 800 }),
  };
}

function configAddress(value: string | undefined, name: string) {
  if (!value || !isAddress(value) || value === zeroAddress) {
    throw new ConfigError(name + ' kosong atau bukan alamat kontrak yang valid. Periksa konfigurasi fixture terbaru.');
  }
  return getAddress(value);
}

export type ChainConfig = ReturnType<typeof configure>;
export function readConfig(): { config: ChainConfig; error?: never } | { config?: never; error: string } {
  try { return { config: configure() }; }
  catch (error) { return { error: error instanceof Error ? error.message : 'Konfigurasi tidak valid.' }; }
}

export async function snapshot(config: ChainConfig, account?: Address) {
  const { client, chain, market, token } = config;
  const [id, block] = await Promise.all([client.getChainId(), client.getBlock()]);
  if (id !== chain.id) throw new ConfigError('Chain ID RPC ' + id + ' tidak cocok dengan konfigurasi ' + chain.id + '.');
  const at = { blockNumber: block.number };
  const [marketCode, tokenCode] = await Promise.all([
    client.getCode({ address: market, ...at }),
    client.getCode({ address: token, ...at }),
  ]);
  if (!marketCode || marketCode === '0x' || !tokenCode || tokenCode === '0x') {
    throw new ConfigError('Bytecode TukarSlot atau token tidak ditemukan. Jalankan fixture dan perbarui alamat di .env.local.');
  }

  const contract = { abi: marketAbi, address: market, ...at };
  const currency = { abi: tokenAbi, address: token, ...at };
  const [payment, decimals] = await Promise.all([
    client.readContract({ ...contract, functionName: 'paymentToken' }),
    client.readContract({ ...currency, functionName: 'decimals' }),
  ]);
  if (getAddress(payment) !== token) throw new ConfigError('paymentToken() tidak cocok dengan VITE_TOKEN_ADDRESS.');
  if (decimals !== 6) throw new ConfigError('Token pembayaran harus memiliki 6 desimal.');
  const [seat, deadline, organizer, balance, allowance] = await Promise.all([
    client.readContract({ ...contract, functionName: 'getSeat', args: [seatId] }),
    client.readContract({ ...contract, functionName: 'transferDeadline' }),
    client.readContract({ ...contract, functionName: 'organizer' }),
    account ? client.readContract({ ...currency, functionName: 'balanceOf', args: [account] }) : undefined,
    account ? client.readContract({ ...currency, functionName: 'allowance', args: [account, market] }) : undefined,
  ]);
  return { seat, deadline, organizer, balance, allowance, block, expired: block.timestamp >= deadline };
}

export type Snapshot = Awaited<ReturnType<typeof snapshot>>;
export type Seat = Snapshot['seat'];

export function dataError(error: unknown) {
  if (error instanceof ConfigError) return error.message;
  if (error instanceof Error && error.message.includes('SeatNotFound')) return 'Kursi A-07 belum diterbitkan. Periksa fixture terbaru.';
  return 'Data kontrak tidak dapat diperbarui. Periksa RPC dan jalankan ulang fixture bila Anvil baru dimulai.';
}