import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ArrowLeftRight, CalendarClock, Copy, History, Ticket, Wallet } from 'lucide-react';
import type { Hash } from 'viem';
import { dataError, money, Offer, readConfig, snapshot, type Seat, type Snapshot } from './chain';
import { PurchaseStopped, transact, transactionError } from './transactions';
import { useWallet } from './wallet';

const { config, error: configError } = readConfig();

function CopyValue({ value }: { value?: string }) {
  const [feedback, setFeedback] = useState('');
  useEffect(() => setFeedback(''), [value]);
  if (!value) return <span>—</span>;
  return <span className="copy">
    <code title={value}>{value.slice(0, 8)}…{value.slice(-6)}</code>
    <button type="button" className="copy-button" aria-label={'Salin ' + value}
      onClick={() => void navigator.clipboard.writeText(value)
        .then(() => setFeedback('Disalin')).catch(() => setFeedback(value))}><Copy size={14} /></button>
    <span role="status" className="copy-feedback">{feedback}</span>
  </span>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="field"><dt>{label}</dt><dd>{children}</dd></div>;
}

function badge(data?: Snapshot) {
  if (!data) return { text: 'Status belum tersedia', tone: 'neutral' };
  if (data.seat.offerStatus === Offer.Open) {
    return data.expired ? { text: 'Penawaran kedaluwarsa', tone: 'pink' } : { text: 'Tersedia', tone: 'mint' };
  }
  if (data.seat.offerStatus === Offer.Cancelled) return { text: 'Penawaran dibatalkan', tone: 'pink' };
  if (data.seat.offerStatus === Offer.Sold) return { text: 'Sudah dialihkan', tone: 'mint' };
  return { text: 'Penawaran belum dibuka', tone: 'neutral' };
}

type Proof = { label: string; hash: Hash };
type Message = { text: string; hash?: Hash; error?: boolean; allowanceNotice?: string };

export function App() {
  const wallet = useWallet();
  const { account, chainId, revision } = wallet;
  const [view, setView] = useState<{ revision: number; account?: string; data?: Snapshot; error?: string }>();
  const [refresh, setRefresh] = useState(0);
  const current = view?.revision === revision && view.account === account ? view : undefined;
  const data = current?.data;
  const [proofs, setProofs] = useState<Proof[]>([]);
  const [message, setMessage] = useState<Message>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [draft, setDraft] = useState<{ seat: Seat; revision: number }>();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!config) return;
    const activeConfig = config;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      try {
        const next = await snapshot(activeConfig, account);
        if (!stopped) setView({ revision, account, data: next });
      } catch (error) {
        if (!stopped) setView({ revision, account, error: dataError(error) });
      } finally {
        if (!stopped) timer = setTimeout(update, 2300);
      }
    }
    void update();
    return () => { stopped = true; clearTimeout(timer); };
  }, [account, revision, refresh]);

  useEffect(() => {
    if (draft && !dialog.current?.open) dialog.current?.showModal();
  }, [draft]);

  const status = badge(data);
  const wrongChain = Boolean(account && config && chainId !== config.chain.id);
  const isHolder = Boolean(account && data?.seat.holder === account);
  const isOpen = data?.seat.offerStatus === Offer.Open;
  const canBuy = !!data && isOpen && !data.expired && !isHolder;
  const error = configError || current?.error;
  const ready = Boolean(config && data && account && !wrongChain && !busy);
  const role = !account ? 'Belum terhubung' : isHolder ? 'Pemegang kursi' :
    data?.organizer === account ? 'Panitia' : 'Peserta';

  async function connect() {
    try { await wallet.connect(); }
    catch (error) { setMessage({ text: transactionError(error), error: true }); }
  }

  async function execute(operation: 'open' | 'cancel' | 'buy') {
    if (!config || !account || !ready || lock.current) return;
    const selected = draft;
    if (operation === 'buy' && (!selected || selected.revision !== revision)) return;
    lock.current = true;
    setBusy(true);
    let submittedHash: Hash | undefined;
    setMessage(undefined);
    try {
      const result = await transact(config, account, () => wallet.assertIdentity(account, config.chain.id, revision),
        operation, (text, hash) => {
          submittedHash = hash;
          setMessage({ text, hash });
        }, operation === 'buy' ? selected?.seat : data?.seat);
      setProofs(items => [result, ...items]);
      setMessage({ text: result.label, hash: result.hash });
      dialog.current?.close();
    } catch (error) {
      setMessage({
        text: transactionError(error), hash: submittedHash, error: true,
        allowanceNotice: error instanceof PurchaseStopped ? error.allowanceNotice : undefined,
      });
    } finally {
      setView(undefined);
      setRefresh(value => value + 1);
      lock.current = false;
      setBusy(false);
    }
  }

  const notice = message && <div className={message.error ? 'notice danger' : 'notice'} role="status">
    <strong>{message.text}</strong>{message.hash && <CopyValue value={message.hash} />}
    {message.allowanceNotice && <span>{message.allowanceNotice}</span>}
  </div>;

  const date = data ? new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta',
  }).format(Number(data.deadline) * 1000) + ' WIB' : '—';

  return <>
    <header className="top"><div className="top-inner">
      <a href="#kursi" className="brand"><span className="brand-icon"><ArrowLeftRight size={20} /></span>TukarSlot</a>
      <nav aria-label="Navigasi utama"><a href="#kursi" aria-current="page">Kursi</a><a href="#aktivitas">Aktivitas</a></nav>
      <button className="wallet-button" type="button" onClick={() => void connect()} disabled={!!account}>
        <Wallet size={17} />{account ? account.slice(0, 6) + '…' + account.slice(-4) : 'Hubungkan wallet'}
      </button>
    </div></header>

    <main className="shell" id="kursi">
      <div className="hero">
        <div className="hero-copy"><span className="eyebrow"><span /> WORKSHOP KAMPUS</span>
          <h1>Pengalihan kursi</h1>
          <p>Alihkan kursi workshop kepada peserta lain dengan harga tiket awal.</p>
        </div>
        <span className="network"><span />{config?.chain.name ?? 'Jaringan belum siap'}</span>
      </div>

      {error && <div className="notice danger" role="alert">{error}</div>}
      {!error && !data && <div className="notice" role="status">Memuat data kursi dari chain…</div>}
      {wallet.disconnected && <div className="notice danger" role="alert">Koneksi wallet terputus. Hubungkan kembali sebelum bertransaksi.</div>}
      {wrongChain && <div className="notice danger" role="alert">Jaringan wallet salah. Pilih {config?.chain.name} ({config?.chain.id}) sebelum bertransaksi.</div>}

      <div className="dashboard">
        <section className="card seat-card" aria-labelledby="seat-heading">
          <div className="section-title"><span className="icon lavender"><Ticket size={21} /></span>
            <div><h2 id="seat-heading">Detail kursi</h2><p>Workshop kampus</p></div>
          </div>
          <div className="ticket">
            <div><span className="eyebrow">NOMOR KURSI</span><strong>A-07</strong></div>
            <div className="ticket-divider" />
            <div className="ticket-price"><span className="eyebrow">HARGA AWAL</span><strong>{data ? money(data.seat.price) : '—'}</strong></div>
          </div>
          <dl className="fields">
            <Field label="Pemegang kursi"><CopyValue value={data?.seat.holder} /></Field>
            <Field label="Tenggat pengalihan"><span className="inline"><CalendarClock size={16} />{date}</span></Field>
          </dl>
        </section>

        <section className="card sale-card" aria-labelledby="sale-heading">
          <div className="section-title"><span className="icon mint"><ArrowLeftRight size={20} /></span>
            <div><h2 id="sale-heading">Penawaran</h2><p>Status pengalihan kursi</p></div>
          </div>
          <div className={'badge ' + status.tone}><span />{status.text}</div>
          <dl className="fields sale-fields">
            <Field label="Penjual aktif"><CopyValue value={isOpen && !data.expired ? data.seat.seller : undefined} /></Field>
            <Field label="ID penawaran">{data?.seat.offerId ? '#' + data.seat.offerId : '—'}</Field>
          </dl>
          <div className="action">
            {!account ? <button className="primary" onClick={() => void connect()}>Hubungkan wallet <ArrowRight size={18} /></button> :
              isHolder && isOpen ? <button className="primary" disabled={!ready} onClick={() => void execute('cancel')}>Batalkan penawaran</button> :
              isHolder ? <button className="primary" disabled={!ready || !!data?.expired} onClick={() => void execute('open')}>Buka penawaran <ArrowRight size={18} /></button> :
              <button className="primary" disabled={!ready || !canBuy}
                onClick={() => { if (data) { setMessage(undefined); setDraft({ seat: data.seat, revision }); } }}>Beli kursi <ArrowRight size={18} /></button>}
          </div>
          <div className="summary">
            <h3>Ringkasan pembayaran</h3>
            <dl className="fields">
              <Field label="Total">{data ? money(data.seat.price) : '—'}</Field>
              <Field label="Wallet · peran"><span>{role}</span><CopyValue value={account} /></Field>
              <Field label="Jaringan wallet">{!account ? '—' : wrongChain ? 'Chain ' + chainId : config?.chain.name}</Field>
              <Field label="Saldo tUSD8">{data?.balance !== undefined ? money(data.balance) : '—'}</Field>
              <Field label="Allowance">{data?.allowance !== undefined ? money(data.allowance) : '—'}</Field>
            </dl>
          </div>
          {!draft && notice}
        </section>

        <section className="card activity" id="aktivitas" aria-labelledby="activity-heading">
          <div className="section-title"><span className="icon pink"><History size={21} /></span>
            <div><h2 id="activity-heading">Aktivitas transaksi</h2><p>Transaksi terkonfirmasi melalui halaman ini pada sesi ini.</p></div>
          </div>
          {proofs.length === 0 ? <div className="empty">Belum ada transaksi terkonfirmasi pada sesi ini.</div> :
            <ul>{proofs.map(proof => <li key={proof.hash}><strong>{proof.label}</strong><CopyValue value={proof.hash} />
              {config?.chain.blockExplorers && <a href={config.chain.blockExplorers.default.url + '/tx/' + proof.hash} target="_blank" rel="noreferrer">Lihat di explorer</a>}</li>)}</ul>}
        </section>
      </div>
    </main>

    <dialog ref={dialog} aria-labelledby="confirm-title" onClose={() => setDraft(undefined)}
      onCancel={event => { if (busy) event.preventDefault(); }}>
      {draft && <>
        <h2 id="confirm-title">Konfirmasi pembelian A-07</h2>
        <dl className="fields">
          <Field label="Total">{money(draft.seat.price)}</Field>
          <Field label="Penjual"><CopyValue value={draft.seat.seller} /></Field>
          <Field label="Kontrak TukarSlot"><CopyValue value={config?.market} /></Field>
          <Field label="Jaringan">{config?.chain.name} ({config?.chain.id})</Field>
          <Field label="ID penawaran">#{draft.seat.offerId.toString()}</Field>
        </dl>
        <p>{draft.revision !== revision ? 'Akun atau jaringan wallet berubah. Tutup dialog dan tinjau ulang.' :
          data?.allowance === undefined ? 'Allowance sedang diperiksa.' :
          data.allowance >= draft.seat.price ? 'Allowance cukup. Persetujuan tambahan tidak diperlukan.' :
          'Wallet akan meminta persetujuan sebesar harga tiket sebelum pembayaran.'}</p>
        {notice}
        <div className="dialog-actions">
          <button className="secondary" disabled={busy} onClick={() => dialog.current?.close()}>Tutup</button>
          <button className="primary" disabled={!ready || draft.revision !== revision}
            onClick={() => void execute('buy')}>Lanjutkan di wallet</button>
        </div>
      </>}
    </dialog>
  </>;
}