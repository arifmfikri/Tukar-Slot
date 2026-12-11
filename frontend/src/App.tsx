import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowRight, CalendarClock, Copy, MapPin, Ticket, Wallet } from 'lucide-react';
import { isHash, type Hash } from 'viem';
import { dataError, money, Offer, readConfig, snapshot, type Seat, type Snapshot } from './chain';
import { PurchaseStopped, transactionError } from './transaction-errors';
import { useWallet } from './wallet';

const { config, error: configError } = readConfig();
const checksKey = config ? 'tukarslot:receipt-checks:' + config.chain.id + ':' + config.market : undefined;

function readReceiptChecks(): Hash[] {
  if (!checksKey) return [];
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(checksKey) ?? '[]');
    return Array.isArray(stored) ? stored.filter((item): item is Hash => typeof item === 'string' && isHash(item)) : [];
  } catch {
    return [];
  }
}

const concert = {
  name: 'Pendar Malam',
  city: 'Bandung',
  date: '19 Desember 2026',
  isoDate: '2026-12-19',
};

function Stage({ className }: { className: string }) {
  return <div className={'stage ' + className} aria-hidden="true">
    <span className="stage-truss" />
    <span className="stage-beam beam-left" /><span className="stage-beam beam-right" />
    <span className="stage-arch" />
    <span className="stage-platform" />
    <span className="stage-crowd" />
  </div>;
}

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
  const [receiptChecks, setReceiptChecks] = useState(readReceiptChecks);
  const [headerError, setHeaderError] = useState<string>();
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
    if (!checksKey) return;
    try {
      sessionStorage.setItem(checksKey, JSON.stringify(receiptChecks));
    } catch {
      // Hash masih tersedia di halaman saat penyimpanan sesi diblokir.
    }
  }, [receiptChecks]);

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

  async function connect(fromHeader = false) {
    setHeaderError(undefined);
    try { await wallet.connect(); }
    catch (error) {
      const text = transactionError(error);
      if (fromHeader) setHeaderError(text);
      else setMessage({ text, error: true });
    }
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
      const { transact } = await import('./transactions');
      const result = await transact(config, account, () => wallet.assertIdentity(account, config.chain.id, revision),
        operation, (text, hash, receiptState) => {
          const previousHash = submittedHash;
          if (hash && receiptState === 'pending') {
            setReceiptChecks(items => [hash, ...items.filter(item => item !== previousHash && item !== hash)]);
          } else if (hash && receiptState === 'received') {
            setReceiptChecks(items => items.filter(item => item !== hash));
          }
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

  const checksToShow = receiptChecks.filter(hash => hash !== message?.hash);
  const date = data ? new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta',
  }).format(Number(data.deadline) * 1000) + ' WIB' : '—';

  return <>
    <a className="skip-link" href="#katalog">Lewati ke katalog</a>
    <header className="top">
      <div className="top-inner">
        <a href="#beranda" className="brand">
          <span className="brand-icon"><Ticket size={20} aria-hidden="true" /></span>
          TukarSlot
        </a>
        <nav aria-label="Navigasi utama">
          <a href="#katalog">Katalog</a>
          <a href="#detail">Detail A-07</a>
        </nav>
        <button className="wallet-button" type="button" onClick={() => void connect(true)} disabled={!!account}>
          <Wallet size={16} aria-hidden="true" />
          {account ? account.slice(0, 6) + '…' + account.slice(-4) : 'Hubungkan wallet'}
        </button>
      </div>
    </header>

    <main className="shell">
      {headerError && <div className="notice danger" role="alert">{headerError}</div>}
      <section className="hero" id="beranda" tabIndex={-1} aria-labelledby="hero-heading">
        <Stage className="hero-stage" />
        <div className="hero-copy">
          <p className="eyebrow">Pasar tiket konser</p>
          <h1 id="hero-heading">Tiket ekstra,<br /><em>malam berlanjut.</em></h1>
          <p>Temukan tiket konser yang dialihkan pemiliknya dengan harga awal.</p>
          <a className="primary hero-cta" href="#katalog">Jelajahi acara <ArrowDown size={18} aria-hidden="true" /></a>
        </div>
      </section>

      <section className="catalog region" id="katalog" tabIndex={-1} aria-labelledby="catalog-heading">
        <div className="region-head">
          <h2 id="catalog-heading">Katalog acara</h2>
          <p>Lihat acara dan status tiket tanpa menghubungkan wallet.</p>
        </div>
        <article className="event-card reveal">
          <Stage className="catalog-stage" />
          <div className="event-card-copy">
            <p className="event-type">Konser fiktif</p>
            <h3>{concert.name}</h3>
            <p className="event-meta">
              <span><MapPin size={16} aria-hidden="true" />{concert.city}</span>
              <span><CalendarClock size={16} aria-hidden="true" /><time dateTime={concert.isoDate}>{concert.date}</time></span>
            </p>
            <div className="event-card-end">
              <span className={'badge ' + status.tone}><span />{status.text}</span>
              <a className="detail-link" href="#detail" aria-label={'Lihat detail ' + concert.name}>
                Lihat detail <ArrowRight size={18} aria-hidden="true" />
              </a>
            </div>
          </div>
        </article>
      </section>

      <section className="event-detail region" id="detail" tabIndex={-1} aria-labelledby="detail-heading">
        <div className="region-head detail-heading">
          <div>
            <p className="event-type">Konser fiktif</p>
            <h2 id="detail-heading">{concert.name}</h2>
            <p className="event-meta">
              <span><MapPin size={16} aria-hidden="true" />{concert.city}</span>
              <span><CalendarClock size={16} aria-hidden="true" /><time dateTime={concert.isoDate}>{concert.date}</time></span>
            </p>
          </div>
          <span className="network"><span />{config?.chain.name ?? 'Jaringan belum siap'}</span>
        </div>

        {error && <div className="notice danger" role="alert">{error}</div>}
        {!error && !data && <div className="notice" role="status">Memuat data kursi dari chain…</div>}
        {wallet.disconnected && <div className="notice danger" role="alert">Koneksi wallet terputus. Hubungkan kembali sebelum bertransaksi.</div>}
        {wrongChain && <div className="notice danger" role="alert">Jaringan wallet salah. Pilih {config?.chain.name} ({config?.chain.id}) sebelum bertransaksi.</div>}

        <div className="dashboard">
          <div className="concert-poster reveal"><Stage className="detail-stage" /></div>

          <section className="card sale-card" aria-labelledby="sale-heading">
            <div className="sale-head">
              <div>
                <p className="event-type">Penawaran kursi</p>
                <h3 id="sale-heading">A-07</h3>
              </div>
              <div className="price">
                <span>Harga awal</span>
                <strong>{data ? money(data.seat.price) : '—'}</strong>
              </div>
            </div>
            <span className={'badge ' + status.tone}><span />{status.text}</span>
            <div className="action">
              {!account ? <button className="primary" onClick={() => void connect()}>Hubungkan wallet <ArrowRight size={18} aria-hidden="true" /></button> :
                isHolder && isOpen ? <button className="primary" disabled={!ready} onClick={() => void execute('cancel')}>Batalkan penawaran</button> :
                isHolder ? <button className="primary" disabled={!ready || !!data?.expired} onClick={() => void execute('open')}>Buka penawaran <ArrowRight size={18} aria-hidden="true" /></button> :
                <button className="primary" disabled={!ready || !canBuy}
                  onClick={() => { if (data) { setMessage(undefined); setDraft({ seat: data.seat, revision }); } }}>Beli kursi <ArrowRight size={18} aria-hidden="true" /></button>}
            </div>
            <dl className="fields sale-fields">
              <Field label="Pemegang kursi"><CopyValue value={data?.seat.holder} /></Field>
              <Field label="Tenggat pengalihan"><span className="inline"><CalendarClock size={16} aria-hidden="true" />{date}</span></Field>
              <Field label="Penjual aktif"><CopyValue value={isOpen && !data.expired ? data.seat.seller : undefined} /></Field>
              <Field label="ID penawaran">{data?.seat.offerId ? '#' + data.seat.offerId : '—'}</Field>
            </dl>
            {account && <div className="summary">
              <h4>Ringkasan wallet</h4>
              <dl className="fields">
                <Field label="Wallet · peran"><span>{role}</span><CopyValue value={account} /></Field>
                <Field label="Jaringan wallet">{wrongChain ? 'Chain ' + chainId : config?.chain.name}</Field>
                <Field label="Saldo tUSD8">{data?.balance !== undefined ? money(data.balance) : '—'}</Field>
                <Field label="Allowance">{data?.allowance !== undefined ? money(data.allowance) : '—'}</Field>
              </dl>
            </div>}
            {!draft && notice}
            {checksToShow.length > 0 && <div className="notice" aria-label="Receipt belum terverifikasi">
              <strong>Receipt belum terverifikasi</strong>
              <p>Periksa hash sebelum mengirim lagi.</p>
              {checksToShow.map(hash => <div className="inline" key={hash}>
                <CopyValue value={hash} />
                <button type="button" className="secondary"
                  onClick={() => setReceiptChecks(items => items.filter(item => item !== hash))}>
                  Hapus dari daftar
                </button>
              </div>)}
            </div>}
          </section>

          {proofs.length > 0 && <section className="card activity" id="aktivitas" aria-labelledby="activity-heading">
            <h3 id="activity-heading">Aktivitas transaksi</h3>
            <p>Transaksi terkonfirmasi pada sesi ini.</p>
            <ul>{proofs.map(proof => <li key={proof.hash}><strong>{proof.label}</strong><CopyValue value={proof.hash} />
              {config?.chain.blockExplorers && <a href={config.chain.blockExplorers.default.url + '/tx/' + proof.hash} target="_blank" rel="noreferrer">Lihat di explorer</a>}</li>)}</ul>
          </section>}
        </div>
      </section>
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
