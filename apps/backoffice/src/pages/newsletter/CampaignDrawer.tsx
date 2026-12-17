import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cancelCampaign, createCampaign, deleteCampaign, getAudienceCount, getCampaign, getChannelStatus,
  listDeliveries, sendCampaign, testSendCampaign, updateCampaign,
  type Campaign, type CampaignChannel, type CampaignInput, type CampaignStatus, type ChannelStatus,
  type Delivery, type DeliveryStatus,
} from '../../api/newsletter';

const ANIM_MS = 220;

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  DRAFT: 'Draft', SCHEDULED: 'Scheduled', SENDING: 'Sending', SENT: 'Sent', FAILED: 'Failed', CANCELLED: 'Stopped',
};

const CHANNEL_LABEL: Record<CampaignChannel, string> = { EMAIL: 'Email', WHATSAPP: 'WhatsApp' };

const PROVIDER_LABEL: Record<string, string> = {
  smtp: 'SMTP', cloud: 'WhatsApp Cloud API', waha: 'WAHA', evolution: 'Evolution API',
};

const DELIVERY_DOT: Record<DeliveryStatus, string> = {
  SENT: 'var(--success)', FAILED: 'var(--danger)', PENDING: 'var(--text-faint)', SKIPPED: 'var(--warning)',
};

const nf = new Intl.NumberFormat('id-ID');

interface Props {
  /** null = new campaign (unsaved DRAFT) */
  campaignId: string | null;
  onClose: () => void;
  onSaved: () => void;
  onToast: (kind: 'ok' | 'err', text: string) => void;
}

/** The API's own message when it gave one ("Email sending is not set up…"), else a fallback. */
function apiError(e: unknown, fallback: string): string {
  const m = (e as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (typeof m === 'string') return m;
  if (Array.isArray(m) && typeof m[0] === 'string') return m[0];
  return fallback;
}

function PanelHdr({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-4 py-2 bg-[var(--accent)] text-[var(--accent-text)] text-[11px] font-semibold uppercase tracking-[0.08em]">
      {children}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mx-4 mb-4 border border-[var(--border)] rounded-[8px] overflow-hidden">
      <PanelHdr>{title}</PanelHdr>
      <div className="p-4 space-y-3 bg-[var(--bg-surface)]">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-[var(--text-faint)] mt-1">{hint}</span>}
    </label>
  );
}

const inputCls =
  'w-full bg-[var(--bg-surface)] border border-[var(--border)] rounded-[5px] px-2 py-1.5 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--text-muted)] placeholder:text-[var(--text-faint)] disabled:opacity-70';
const btnCls =
  'text-[12px] px-3 py-2 rounded-[6px] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--text-muted)] disabled:opacity-50 transition-colors';
const primaryCls = 'text-[12px] px-3 py-2 rounded-[6px] bg-[var(--accent)] text-[var(--accent-text)] font-semibold disabled:opacity-50';

const dtLocalValue = (v: string | null | undefined) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const isoFromLocal = (v: string): string | null => {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
};

const parseTags = (s: string) => [...new Set(s.split(',').map(t => t.trim().toLowerCase()).filter(Boolean))];

export function CampaignDrawer({ campaignId: initialId, onClose, onSaved, onToast }: Props) {
  // A new campaign gets an id on its first save (e.g. before a test send) and stays open.
  const [campaignId, setCampaignId] = useState<string | null>(initialId);
  const isNew = campaignId === null;

  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [channel, setChannel] = useState<CampaignChannel>('EMAIL');
  const [subject, setSubject] = useState('');
  const [previewText, setPreviewText] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [waTemplateName, setWaTemplateName] = useState('');
  const [waTemplateLang, setWaTemplateLang] = useState('id');
  const [scheduledAt, setScheduledAt] = useState('');
  const [testTo, setTestTo] = useState('');

  const [channels, setChannels] = useState<ChannelStatus | null>(null);
  const [audience, setAudience] = useState<number | null>(null);
  const [deliveries, setDeliveries] = useState<{ items: Delivery[]; total: number; byStatus: Partial<Record<DeliveryStatus, number>> } | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);

  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  const close = useCallback(() => {
    setOpen(false);
    setTimeout(() => onCloseRef.current(), ANIM_MS);
  }, []);

  useEffect(() => {
    const t = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(t);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  useEffect(() => {
    getChannelStatus().then(setChannels).catch(() => setChannels(null));
  }, []);

  const fill = (c: Campaign) => {
    setCampaign(c);
    setChannel(c.channel ?? 'EMAIL');
    setSubject(c.subject);
    setPreviewText(c.previewText ?? '');
    setBody(c.body);
    setTags((c.audienceTags ?? []).join(', '));
    setImageUrl(c.imageUrl ?? '');
    setWaTemplateName(c.waTemplateName ?? '');
    setWaTemplateLang(c.waTemplateLang ?? 'id');
    setScheduledAt(dtLocalValue(c.scheduledAt));
  };

  useEffect(() => {
    if (initialId === null) return;
    let active = true;
    setError(null);
    getCampaign(initialId)
      .then(c => { if (active) fill(c); })
      .catch(() => { if (active) setError('Could not load this campaign.'); });
    return () => { active = false; };
  }, [initialId]);

  const status: CampaignStatus = campaign?.status ?? 'DRAFT';
  const editable = status === 'DRAFT' || status === 'SCHEDULED';
  const sendingOrDone = !editable;

  // While sending: refresh progress every few seconds. Once done: load the delivery log.
  useEffect(() => {
    if (!campaign || editable) return;
    let active = true;
    const load = () => {
      listDeliveries(campaign.id, { limit: 100 }).then(d => { if (active) setDeliveries(d); }).catch(() => {});
    };
    load();
    if (status !== 'SENDING') return () => { active = false; };
    const t = setInterval(() => {
      getCampaign(campaign.id).then(c => { if (active) setCampaign(c); }).catch(() => {});
      load();
    }, 2000);
    return () => { active = false; clearInterval(t); };
  }, [campaign?.id, status, editable]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live audience size for the chosen channel + tags.
  const tagList = parseTags(tags);
  const tagKey = tagList.join(',');
  useEffect(() => {
    if (!editable) return;
    let active = true;
    const t = setTimeout(() => {
      getAudienceCount(channel, tagKey ? tagKey.split(',') : [])
        .then(r => { if (active) setAudience(r.count); })
        .catch(() => { if (active) setAudience(null); });
    }, 300);
    return () => { active = false; clearTimeout(t); };
  }, [channel, tagKey, editable]);

  const channelReady = channel === 'EMAIL' ? channels?.email.configured : channels?.whatsapp.configured;
  const waProvider = channels?.whatsapp.provider ?? null;
  const needsTemplate = channel === 'WHATSAPP' && waProvider === 'cloud';

  const validate = (): string | null => {
    if (!subject.trim()) return channel === 'EMAIL' ? 'Subject is required.' : 'Give the campaign a name.';
    if (!body.trim() && !(needsTemplate && waTemplateName.trim())) return 'Body is required.';
    if (imageUrl.trim() && !/^https:\/\//.test(imageUrl.trim())) return 'Image URL must start with https://';
    return null;
  };

  const payload = (): CampaignInput => ({
    channel,
    subject: subject.trim(),
    previewText: channel === 'EMAIL' ? previewText.trim() || null : null,
    body,
    audienceTags: tagList,
    imageUrl: channel === 'WHATSAPP' ? imageUrl.trim() || null : null,
    waTemplateName: channel === 'WHATSAPP' ? waTemplateName.trim() || null : null,
    waTemplateLang: channel === 'WHATSAPP' && waTemplateName.trim() ? waTemplateLang.trim() || 'id' : null,
    scheduledAt: isoFromLocal(scheduledAt),
  });

  /** Save the form; returns the saved campaign (or null when invalid / failed). */
  const persist = async (nextStatus?: 'DRAFT' | 'SCHEDULED'): Promise<Campaign | null> => {
    const err = validate();
    if (err) { onToast('err', err); return null; }
    const body = { ...payload(), ...(nextStatus ? { status: nextStatus } : {}) };
    const saved = campaign ? await updateCampaign(campaign.id, body) : await createCampaign(body);
    setCampaign(saved);
    setCampaignId(saved.id);
    return saved;
  };

  const run = async (fn: () => Promise<void>, failMsg: string) => {
    setSaving(true);
    try { await fn(); } catch (e) { onToast('err', apiError(e, failMsg)); } finally { setSaving(false); }
  };

  const doSave = (nextStatus?: 'DRAFT' | 'SCHEDULED') => {
    if (nextStatus === 'SCHEDULED' && !scheduledAt) { onToast('err', 'Pick a scheduled-for time.'); return; }
    return run(async () => {
      const saved = await persist(nextStatus);
      if (!saved) return;
      onToast('ok', nextStatus === 'SCHEDULED' ? 'Campaign scheduled.'
        : nextStatus === 'DRAFT' && status === 'SCHEDULED' ? 'Campaign unscheduled.'
          : isNew ? 'Draft saved.' : 'Changes saved.');
      onSaved();
      close();
    }, 'Save failed. Try again.');
  };

  const doSendNow = () => run(async () => {
    const n = audience ?? 0;
    if (!n) { onToast('err', 'Nobody in this audience yet.'); return; }
    const what = `${nf.format(n)} ${channel === 'EMAIL' ? 'email' : 'WhatsApp'} recipient${n === 1 ? '' : 's'}`;
    if (!confirm(`Send "${subject.trim()}" to ${what} now?`)) return;
    const saved = await persist('DRAFT');
    if (!saved) return;
    const c = await sendCampaign(saved.id);
    setCampaign(c);
    onToast('ok', `Sending to ${what}…`);
    onSaved();
  }, 'Could not start sending.');

  const doTest = () => run(async () => {
    if (!testTo.trim()) { onToast('err', channel === 'EMAIL' ? 'Enter an email address.' : 'Enter a WhatsApp number.'); return; }
    const saved = editable ? await persist() : campaign;
    if (!saved) return;
    const r = await testSendCampaign(saved.id, testTo.trim());
    onToast('ok', `Test sent to ${r.to}.`);
    onSaved();
  }, 'Test send failed.');

  const doCancel = () => run(async () => {
    if (!campaign) return;
    if (status === 'SENDING' && !confirm('Stop sending? Messages already sent stay sent.')) return;
    const c = await cancelCampaign(campaign.id);
    if (c.status === 'DRAFT') fill(c); else setCampaign(c);
    onToast('ok', status === 'SENDING' ? 'Sending stopped.' : 'Campaign unscheduled.');
    onSaved();
  }, 'Could not stop the campaign.');

  const doDelete = async () => {
    if (!campaign) return;
    if (!confirm(`Delete "${campaign.subject}"? This can't be undone.`)) return;
    await run(async () => {
      await deleteCampaign(campaign.id);
      onToast('ok', 'Campaign deleted.');
      onSaved();
      close();
    }, 'Delete failed.');
  };

  const providerName = channel === 'EMAIL'
    ? (channels?.email.configured ? 'SMTP' : null)
    : (waProvider ? PROVIDER_LABEL[waProvider] ?? waProvider : null);

  // Live counts from the delivery log (the campaign row's counters update per batch).
  const stat = {
    recipients: deliveries?.total ?? campaign?.recipientCount ?? 0,
    sent: deliveries?.byStatus.SENT ?? campaign?.sentCount ?? 0,
    failed: deliveries?.byStatus.FAILED ?? campaign?.failedCount ?? 0,
    skipped: deliveries?.byStatus.SKIPPED ?? 0,
  };
  const done = stat.sent + stat.failed + stat.skipped;
  const pct = stat.recipients ? Math.round((done / stat.recipients) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50">
      <div
        className={`absolute inset-0 bg-black/50 transition-opacity duration-200 ${open ? 'opacity-100' : 'opacity-0'}`}
        onClick={close}
      />
      <aside
        role="dialog"
        aria-label={campaign ? `Campaign ${campaign.subject}` : 'New campaign'}
        className={`absolute right-0 top-0 h-full w-full max-w-[640px] bg-[var(--bg-base)] border-l border-[var(--border)] shadow-[0_8px_24px_rgba(0,0,0,.6)] flex flex-col transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${open ? 'translate-x-0' : 'translate-x-full'}`}
      >
        <div className="flex items-start gap-3 px-5 py-3.5 border-b border-[var(--border)] flex-shrink-0 bg-[var(--bg-surface)]">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] uppercase tracking-[0.08em] text-[var(--text-muted)]">
              {isNew ? 'New campaign' : `${CHANNEL_LABEL[channel]} campaign`}
            </p>
            <div className="flex items-center gap-2 mt-1 min-w-0">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)] truncate">
                {subject || 'Untitled campaign'}
              </h2>
              <span className="text-[10px] px-1.5 py-0.5 rounded-full border border-[var(--border)] text-[var(--text-secondary)] whitespace-nowrap">
                {CAMPAIGN_STATUS_LABEL[status]}
              </span>
            </div>
          </div>
          <button
            onClick={close}
            aria-label="Close"
            className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-overlay)] flex-shrink-0"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto pt-4">
          {error && <p className="mx-4 mb-4 text-[12px] text-[var(--danger)]">{error}</p>}
          {!error && !isNew && !campaign && <p className="mx-4 mb-4 text-[12px] text-[var(--text-faint)]">Loading…</p>}
          {(isNew || campaign) && !error && (
            <>
              {sendingOrDone && campaign && (
                <Section title="Delivery">
                  <div className="grid grid-cols-4 gap-2">
                    {([
                      ['Recipients', stat.recipients],
                      ['Sent', stat.sent],
                      ['Failed', stat.failed],
                      ['Skipped', stat.skipped],
                    ] as const).map(([k, v]) => (
                      <div key={k} className="rounded-[6px] border border-[var(--border)] px-2.5 py-2">
                        <p className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">{k}</p>
                        <p className="text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">{nf.format(v)}</p>
                      </div>
                    ))}
                  </div>
                  {status === 'SENDING' && (
                    <div>
                      <div className="h-1.5 rounded-full bg-[var(--bg-overlay)] overflow-hidden">
                        <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
                        {pct}% · {channel === 'WHATSAPP' ? 'WhatsApp messages go out slowly on purpose to protect the number.' : 'Sending…'}
                      </p>
                    </div>
                  )}
                  {status !== 'SENDING' && (
                    <p className="text-[11.5px] text-[var(--text-secondary)]">
                      {status === 'SENT' && `Sent${campaign.sentAt ? ` ${new Date(campaign.sentAt).toLocaleString('id-ID')}` : ''}. `}
                      {status === 'FAILED' && 'Nothing could be delivered — check the errors below and the channel settings. '}
                      {status === 'CANCELLED' && 'Sending was stopped. '}
                      Duplicate the campaign to send it again or to change it.
                    </p>
                  )}
                  {deliveries && deliveries.items.length > 0 && (
                    <div className="border border-[var(--border)] rounded-[6px] max-h-[260px] overflow-y-auto">
                      <table className="w-full text-[11.5px]">
                        <tbody>
                          {deliveries.items.map(d => (
                            <tr key={d.id} className="border-b border-[var(--border)] last:border-b-0">
                              <td className="px-2.5 py-1.5 text-[var(--text-primary)] truncate max-w-[150px]">{d.name ?? '—'}</td>
                              <td className="px-2.5 py-1.5 text-[var(--text-secondary)] tabular-nums truncate max-w-[190px]">
                                {channel === 'WHATSAPP' ? `+${d.address}` : d.address}
                              </td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap" title={d.error ?? undefined}>
                                <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: DELIVERY_DOT[d.status] }} />
                                  {d.status.charAt(0) + d.status.slice(1).toLowerCase()}
                                </span>
                              </td>
                              <td className="px-2.5 py-1.5 text-[var(--text-faint)] truncate max-w-[160px]">{d.error ?? ''}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {deliveries.total > deliveries.items.length && (
                        <p className="px-2.5 py-1.5 text-[11px] text-[var(--text-faint)]">
                          Showing {deliveries.items.length} of {nf.format(deliveries.total)}.
                        </p>
                      )}
                    </div>
                  )}
                </Section>
              )}

              <Section title="Channel & audience">
                <div className="flex items-center gap-2">
                  {(['EMAIL', 'WHATSAPP'] as const).map(ch => (
                    <button
                      key={ch}
                      type="button"
                      disabled={!editable}
                      onClick={() => setChannel(ch)}
                      aria-pressed={channel === ch}
                      className={`text-[12px] px-3 py-1.5 rounded-full border transition-colors disabled:opacity-70 ${channel === ch
                        ? 'bg-[var(--accent)] text-[var(--accent-text)] border-[var(--accent)] font-semibold'
                        : 'border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
                    >
                      {CHANNEL_LABEL[ch]}
                    </button>
                  ))}
                  <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: channelReady ? 'var(--success)' : 'var(--warning)' }} />
                    {channels === null ? 'Checking…' : channelReady ? `via ${providerName}` : 'Not connected'}
                  </span>
                </div>
                {channels && !channelReady && (
                  <p className="text-[11.5px] text-[var(--text-secondary)]">
                    {channel === 'EMAIL'
                      ? 'Email sending is not set up yet (SMTP settings on the server). You can still write and save drafts.'
                      : 'No WhatsApp gateway connected yet (Meta Cloud API, WAHA or Evolution API on the server). You can still write and save drafts.'}
                  </p>
                )}
                <Field
                  label="Audience tags (optional)"
                  hint={<>Only subscribers with <em>all</em> these tags, e.g. <code>customer, jazz</code>. Empty = everyone opted in to {CHANNEL_LABEL[channel]}.</>}
                >
                  <input type="text" value={tags} onChange={e => setTags(e.target.value)} disabled={!editable} placeholder="customer, jazz" className={inputCls} />
                </Field>
                {editable && (
                  <p className="text-[12px] text-[var(--text-primary)]">
                    <span className="font-semibold tabular-nums">{audience === null ? '…' : nf.format(audience)}</span>{' '}
                    <span className="text-[var(--text-secondary)]">
                      {channel === 'EMAIL' ? 'email' : 'WhatsApp'} recipient{audience === 1 ? '' : 's'}
                    </span>
                  </p>
                )}
              </Section>

              <Section title="Content">
                <Field label={channel === 'EMAIL' ? 'Subject' : 'Campaign name (internal)'}>
                  <input type="text" value={subject} onChange={e => setSubject(e.target.value)} disabled={!editable} className={inputCls} />
                </Field>
                {channel === 'EMAIL' && (
                  <Field label="Preview text (optional)">
                    <input
                      type="text"
                      value={previewText}
                      onChange={e => setPreviewText(e.target.value)}
                      disabled={!editable}
                      placeholder="Shown after the subject in the inbox…"
                      className={inputCls}
                    />
                  </Field>
                )}
                {channel === 'WHATSAPP' && (
                  <Field label="Image URL (optional)" hint="Sent as a photo with the message as its caption.">
                    <input type="url" value={imageUrl} onChange={e => setImageUrl(e.target.value)} disabled={!editable} placeholder="https://…" className={inputCls} />
                  </Field>
                )}
                <Field
                  label={channel === 'EMAIL' ? 'Body (Markdown)' : 'Message'}
                  hint={
                    <>
                      Merge tags: <code>{'{{first_name}}'}</code> <code>{'{{name}}'}</code>
                      {channel === 'EMAIL' && <> <code>{'{{unsubscribe_url}}'}</code> (an unsubscribe link is added automatically)</>}
                      {channel === 'WHATSAPP' && <>. Formatting: *bold* _italic_ ~strike~. "Balas STOP untuk berhenti" is added automatically.</>}
                    </>
                  }
                >
                  <textarea
                    value={body}
                    onChange={e => setBody(e.target.value)}
                    disabled={!editable}
                    className={`${inputCls} font-mono resize-y`}
                    style={{ minHeight: channel === 'EMAIL' ? 240 : 160 }}
                  />
                </Field>
              </Section>

              {channel === 'WHATSAPP' && (waProvider === 'cloud' || waTemplateName) && (
                <Section title="WhatsApp template">
                  <p className="text-[11.5px] text-[var(--text-secondary)]">
                    The official WhatsApp Cloud API only lets businesses start a conversation with an approved
                    <em> marketing template</em>. Enter its name exactly as approved in Meta Business Manager;
                    <code> {'{{1}}'}</code> in the template is filled with the subscriber's first name.
                  </p>
                  <div className="grid grid-cols-[1fr_90px] gap-2">
                    <Field label="Template name">
                      <input type="text" value={waTemplateName} onChange={e => setWaTemplateName(e.target.value)} disabled={!editable} placeholder="new_arrivals" className={inputCls} />
                    </Field>
                    <Field label="Language">
                      <input type="text" value={waTemplateLang} onChange={e => setWaTemplateLang(e.target.value)} disabled={!editable} placeholder="id" className={inputCls} />
                    </Field>
                  </div>
                </Section>
              )}

              {editable && (
                <Section title="Schedule">
                  <Field label="Scheduled for (required to schedule)">
                    <input type="datetime-local" value={scheduledAt} onChange={e => setScheduledAt(e.target.value)} className={inputCls} />
                  </Field>
                </Section>
              )}

              {channelReady && (
                <Section title="Send a test">
                  <div className="flex gap-2">
                    <input
                      type={channel === 'EMAIL' ? 'email' : 'tel'}
                      value={testTo}
                      onChange={e => setTestTo(e.target.value)}
                      placeholder={channel === 'EMAIL' ? 'you@mediumformat.info' : '0812 3456 7890'}
                      className={inputCls}
                    />
                    <button type="button" onClick={doTest} disabled={saving} className={`${btnCls} whitespace-nowrap`}>
                      Send test
                    </button>
                  </div>
                </Section>
              )}
            </>
          )}
        </div>

        {(isNew || campaign) && !error && (
          <div className="border-t border-[var(--border)] px-4 py-3 flex items-center gap-2 flex-shrink-0 bg-[var(--bg-surface)] flex-wrap">
            {campaign && status !== 'SENDING' && (
              <button
                type="button"
                onClick={doDelete}
                disabled={saving}
                className="text-[12px] px-3 py-2 rounded-[6px] border border-[var(--border)] text-[var(--danger)] hover:border-[var(--danger)] disabled:opacity-50 transition-colors"
              >
                Delete
              </button>
            )}
            <div className="flex-1" />

            {status === 'SENDING' && (
              <button type="button" onClick={doCancel} disabled={saving} className={btnCls}>Stop sending</button>
            )}

            {!editable && status !== 'SENDING' && (
              <button type="button" onClick={close} className={btnCls}>Close</button>
            )}

            {editable && (
              <>
                <button type="button" onClick={close} disabled={saving} className={btnCls}>Cancel</button>
                {status === 'SCHEDULED' ? (
                  <>
                    <button type="button" onClick={doCancel} disabled={saving} className={btnCls}>Unschedule</button>
                    <button type="button" onClick={() => doSave('SCHEDULED')} disabled={saving} className={btnCls}>Save changes</button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => doSave('DRAFT')} disabled={saving} className={btnCls}>Save draft</button>
                    <button
                      type="button"
                      onClick={() => doSave('SCHEDULED')}
                      disabled={saving || !scheduledAt}
                      title={!scheduledAt ? 'Pick a scheduled-for time first' : undefined}
                      className={btnCls}
                    >
                      Schedule
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={doSendNow}
                  disabled={saving || !channelReady || !audience}
                  title={!channelReady ? `${CHANNEL_LABEL[channel]} sending is not connected yet` : !audience ? 'Nobody in this audience' : undefined}
                  className={primaryCls}
                >
                  Send now
                </button>
              </>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
