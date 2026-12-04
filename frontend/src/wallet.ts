import { useCallback, useEffect, useRef, useState } from 'react';
import { getAddress, type Address, type EIP1193Provider } from 'viem';

type Provider = EIP1193Provider & {
  on(event: string, listener: () => void): void;
  removeListener(event: string, listener: () => void): void;
};
type Identity = { account?: Address; chainId?: number };
export const provider = (window as Window & { ethereum?: Provider }).ethereum;

async function readIdentity(): Promise<Identity> {
  if (!provider) return {};
  const [accounts, chain] = await Promise.all([
    provider.request({ method: 'eth_accounts' }),
    provider.request({ method: 'eth_chainId' }),
  ]);
  return { account: accounts[0] ? getAddress(accounts[0]) : undefined, chainId: Number(chain) };
}

export function useWallet() {
  const [identity, setIdentity] = useState<Identity>({});
  const [revision, setRevision] = useState(0);
  const [disconnected, setDisconnected] = useState(false);
  const epoch = useRef(0);

  const refresh = useCallback(() => {
    const generation = ++epoch.current;
    setIdentity({});
    setRevision(generation);
    void readIdentity().then(next => {
      if (generation === epoch.current) {
        setIdentity(next);
        setDisconnected(false);
      }
    }).catch(() => { if (generation === epoch.current) setDisconnected(true); });
  }, []);

  useEffect(() => {
    const events = ['accountsChanged', 'chainChanged', 'connect'];
    const disconnect = () => {
      const generation = ++epoch.current;
      setIdentity({});
      setRevision(generation);
      setDisconnected(true);
    };
    provider?.on('disconnect', disconnect);
    for (const event of events) provider?.on(event, refresh);
    refresh();
    return () => {
      ++epoch.current;
      provider?.removeListener('disconnect', disconnect);
      for (const event of events) provider?.removeListener(event, refresh);
    };
  }, [refresh]);

  async function connect() {
    if (!provider) throw new Error('Wallet browser tidak ditemukan. Buka halaman ini dengan wallet seperti MetaMask.');
    await provider.request({ method: 'eth_requestAccounts' });
    refresh();
  }

  async function assertIdentity(account: Address, chainId: number, generation: number) {
    const changed = () => new Error('Akun atau jaringan wallet berubah. Tinjau ulang sebelum mengirim transaksi.');
    if (generation !== epoch.current) throw changed();
    const current = await readIdentity().catch(() => { throw changed(); });
    if (generation !== epoch.current || current.account !== account || current.chainId !== chainId) throw changed();
  }

  return { ...identity, revision, disconnected, connect, assertIdentity };
}