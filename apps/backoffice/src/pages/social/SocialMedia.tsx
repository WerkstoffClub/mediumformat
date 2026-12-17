import { useEffect, useState } from 'react';
import {
  getListings,
  getSocialSettings,
  setMetaListing,
  updateSocialSettings,
  type ListingsResponse,
  type SocialSettings,
} from '../../api/social';

const idr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });

const SETUP_STEPS = [
  'Create a Meta Business Manager at business.facebook.com and a Facebook Page for Medium Format.',
  'Link your Instagram Business account (@handle below) to that Page.',
  'In Commerce Manager, create a catalogue → add items via Data Feed → paste the feed URL below, then set the refresh schedule.',
  'Install WhatsApp Business on the shop phone with the number below, then connect the same catalogue to its Catalog.',
  'Connect the same catalogue to WhatsApp Business (Commerce Manager → Catalog → WhatsApp).',
];

function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-[var(--border-sub)] flex items-center justify-between">
        <h3 className="text-micro font-semibold uppercase tracking-[0.08em] text-[var(--text-secondary)]">{title}</h3>
        {note && <span className="text-micro text-[var(--text-faint)]">{note}</span>}
      </div>
      <div className="p-3.5">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-micro uppercase tracking-[0.08em] text-[var(--text-muted)] mb-1">{label}</span>
      {children}
    </label>
  );
}

const inputCls =
  'w-full bg-[var(--bg-base)] border border-[var(--border)] rounded px-2.5 py-1.5 text-meta text-[var(--text-primary)] placeholder-[var(--text-faint)] focus:outline-none focus:border-[var(--text-muted)]';

export function SocialMedia() {
  const [settings, setSettings] = useState<SocialSettings | null>(null);
  const [listings, setListings] = useState<ListingsResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'all' | 'eligible' | 'meta'>('all');

  useEffect(() => {
    getSocialSettings().then(setSettings).catch(() => setMessage({ kind: 'err', text: 'Could not load settings.' }));
    getListings().then(setListings).catch(() => {});
  }, []);

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    setMessage(null);
    try {
      const updated = await updateSocialSettings({
        waPhone: settings.waPhone || undefined,
        waTemplate: settings.waTemplate,
        igUsername: settings.igUsername || undefined,
        fbPageUrl: settings.fbPageUrl || undefined,
        storefrontUrlBase: settings.storefrontUrlBase || undefined,
        feedEnabled: settings.feedEnabled,
      });
      setSettings(updated);
      setMessage({ kind: 'ok', text: 'Saved.' });
      getListings().then(setListings).catch(() => {});
    } catch {
      setMessage({ kind: 'err', text: 'Save failed — check the values (URLs need https://, phone digits only).' });
    } finally {
      setSaving(false);
    }
  };

  const refetch = () => getListings().then(setListings).catch(() => {});
  const tick = async (ids: string[], on: boolean) => {
    setMessage(null);
    setBusy(true);
    try {
      // Chunks of 500 = API limit per request.
      for (let i = 0; i < ids.length; i += 500) await setMetaListing(ids.slice(i, i + 500), on);
    } catch {
      setMessage({ kind: 'err', text: 'Could not update the Meta selection.' });
    }
    await refetch();
    setBusy(false);
  };

  // Header box: a double-click must not wipe a hand-picked catalogue, so a big change asks first.
  const tickShown = (on: boolean) => {
    const ids = shown.filter(i => i.onMeta !== on).map(i => i.releaseId);
    if (ids.length > 20 && !window.confirm(`${on ? 'Put' : 'Take'} ${ids.length} releases ${on ? 'on' : 'off'} Meta?`)) return;
    tick(ids, on);
  };

  const feedUrl = settings?.feedPath ? `${window.location.origin}${settings.feedPath}` : null;
  const copyFeed = async () => {
    if (!feedUrl) return;
    await navigator.clipboard.writeText(feedUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const set = <K extends keyof SocialSettings>(key: K, value: SocialSettings[K]) =>
    setSettings(s => (s ? { ...s, [key]: value } : s));

  const shown = (listings?.items ?? []).filter(i => filter === 'all' || (filter === 'eligible' ? i.eligible : i.onMeta));
  const allShownOn = shown.length > 0 && shown.every(i => i.onMeta);
  const warningCount = listings?.items.reduce((n, i) => n + i.warnings.length, 0) ?? 0;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-h1 font-semibold tracking-[-0.04em] leading-8 text-[var(--text-primary)]">Social Media</h1>
        <p className="text-small text-[var(--text-muted)] mt-0.5">
          One Meta catalogue → Facebook, Instagram & WhatsApp Business. Product links open mediumformat.info.
        </p>
      </div>

      {message && (
        <div className={`text-micro rounded-md px-3 py-2 border ${message.kind === 'ok' ? 'text-[var(--success)] border-[var(--success)]' : 'text-[var(--danger)] border-[var(--danger)]'}`}>
          {message.text}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Panel title="Settings">
          {!settings ? (
            <p className="text-micro text-[var(--text-faint)]">Loading…</p>
          ) : (
            <div className="space-y-3">
              <Field label="WhatsApp Business number">
                <input className={inputCls} placeholder="0812-3456-7890" value={settings.waPhone ?? ''} onChange={e => set('waPhone', e.target.value)} />
              </Field>
              <Field label="Buy-Now message template — {artist} {title} {price}">
                <textarea className={`${inputCls} h-16 resize-none`} value={settings.waTemplate} onChange={e => set('waTemplate', e.target.value)} />
              </Field>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Instagram handle">
                  <input className={inputCls} placeholder="mediumformat.jkt" value={settings.igUsername ?? ''} onChange={e => set('igUsername', e.target.value)} />
                </Field>
                <Field label="Facebook Page URL">
                  <input className={inputCls} placeholder="https://facebook.com/…" value={settings.fbPageUrl ?? ''} onChange={e => set('fbPageUrl', e.target.value)} />
                </Field>
              </div>
              <Field label="Storefront product URL base (optional — replaces WhatsApp links once the store is live)">
                <input className={inputCls} placeholder="https://mediumformat.info/releases" value={settings.storefrontUrlBase ?? ''} onChange={e => set('storefrontUrlBase', e.target.value)} />
              </Field>
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-meta text-[var(--text-secondary)]">
                  <input type="checkbox" checked={settings.feedEnabled} onChange={e => set('feedEnabled', e.target.checked)} />
                  Feed enabled
                </label>
                <button
                  onClick={save}
                  disabled={saving}
                  className="text-micro px-3.5 py-1.5 rounded-md bg-[var(--text-primary)] text-[var(--bg-base)] font-semibold disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save settings'}
                </button>
              </div>
            </div>
          )}
        </Panel>

        <div className="space-y-3">
          <Panel title="Catalogue feed" note={listings ? `${listings.exportedCount} products exported` : undefined}>
            {feedUrl ? (
              <div className="space-y-2">
                <div className="flex gap-1.5">
                  <input readOnly value={feedUrl} className={`${inputCls} font-mono text-micro`} onFocus={e => e.target.select()} />
                  <button onClick={copyFeed} className="text-micro px-2.5 rounded border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap">
                    {copied ? 'Copied ✓' : 'Copy'}
                  </button>
                </div>
                <p className="text-micro text-[var(--text-faint)]">
                  Paste into Meta Commerce Manager → Data sources → Data feed → Scheduled.
                  {warningCount > 0 && <span className="text-[var(--warning)]"> {warningCount} item warning{warningCount > 1 ? 's' : ''} below.</span>}
                </p>
              </div>
            ) : (
              <p className="text-micro text-[var(--danger)]">SOCIAL_FEED_TOKEN is not set on the API server — the feed URL cannot be generated.</p>
            )}
          </Panel>

          <Panel title="One-time Meta setup">
            <ol className="space-y-1.5 list-decimal list-inside">
              {SETUP_STEPS.map(step => (
                <li key={step} className="text-micro leading-snug text-[var(--text-secondary)]">{step}</li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>

      <Panel
        title="Listings"
        note={listings ? `On Meta: ${listings.exportedCount} exported · ${listings.onMetaCount} ticked · ${listings.eligibleCount} eligible` : undefined}
      >
        <div className="flex gap-1.5 mb-2">
          {([['all', 'All'], ['eligible', 'Eligible'], ['meta', 'On Meta']] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`text-micro px-2.5 py-1 rounded-full border ${filter === key ? 'border-[var(--text-primary)] text-[var(--text-primary)]' : 'border-[var(--border)] text-[var(--text-secondary)]'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {listings && listings.exportedCount > 100 && (
          <p className="text-micro text-[var(--warning)] mb-2">Over 100 products on Meta. Target is 50–100.</p>
        )}
        <div className="max-h-96 overflow-y-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="w-6 pb-1.5">
                  <input type="checkbox" aria-label="Tick all shown" className="accent-[var(--accent)]" checked={allShownOn} disabled={busy || shown.length === 0} onChange={e => tickShown(e.target.checked)} />
                </th>
                {['Release', 'Price', 'Stock', 'Cond.', 'Warnings', ''].map(header => (
                  <th key={header} className="text-left text-micro uppercase tracking-[0.08em] text-[var(--text-muted)] font-semibold pb-1.5">{header}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-2 text-micro text-[var(--text-faint)] border-t border-[var(--border-sub)]">
                    {!listings ? 'Loading…' : listings.items.length === 0 ? 'No releases yet — run a DealPOS sync to populate inventory, and the feed follows.' : 'Nothing matches this filter.'}
                  </td>
                </tr>
              )}
              {shown.map(item => (
                <tr key={item.releaseId}>
                  <td className="py-1.5 border-t border-[var(--border-sub)]">
                    <input type="checkbox" aria-label={`Put ${item.title} on Meta`} className="accent-[var(--accent)]" disabled={busy} checked={item.onMeta} onChange={e => tick([item.releaseId], e.target.checked)} />
                  </td>
                  <td className="py-1.5 text-meta border-t border-[var(--border-sub)] max-w-[280px] truncate" title={item.title}>{item.title}</td>
                  <td className="py-1.5 text-meta border-t border-[var(--border-sub)] font-mono text-right">{idr.format(item.priceIdr)}</td>
                  <td className="py-1.5 text-meta border-t border-[var(--border-sub)] font-mono text-right">{item.stock}</td>
                  <td className="py-1.5 text-meta border-t border-[var(--border-sub)]">{item.condition}</td>
                  <td className="py-1.5 text-micro border-t border-[var(--border-sub)] text-[var(--warning)]">
                    {[item.onMeta && item.ineligibleReason ? `${item.ineligibleReason} — won't export` : null, ...item.warnings].filter(Boolean).join('; ')}
                  </td>
                  <td className="py-1.5 text-micro border-t border-[var(--border-sub)] text-right">
                    {item.waPreviewUrl && (
                      <a href={item.waPreviewUrl} target="_blank" rel="noreferrer" className="text-[var(--text-secondary)] underline hover:text-[var(--text-primary)]">
                        WA preview
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
