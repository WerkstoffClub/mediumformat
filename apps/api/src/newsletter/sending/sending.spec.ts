import { isEmail, normalizePhone } from './phone';
import { unsubscribeToken, verifyUnsubscribeToken } from './unsubscribe-token';
import { firstName, mergeTags, renderEmail, renderWhatsApp } from './render';
import { extractInbound } from '../newsletter-public.controller';

beforeAll(() => {
  process.env.NEWSLETTER_SECRET = 'test-secret';
  process.env.NEWSLETTER_PUBLIC_URL = 'https://mf.test';
});

describe('normalizePhone', () => {
  it.each([
    ['0812-3456-7890', '6281234567890'],
    ['+62 812 3456 7890', '6281234567890'],
    ['0062 81234567890', '6281234567890'],
    ['81234567890', '6281234567890'],
    ['6281234567890@c.us', '6281234567890'],
    ['+65 9123 4567', '6591234567'],
  ])('%s → %s', (raw, want) => expect(normalizePhone(raw)).toBe(want));

  it('rejects junk', () => {
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone('123')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });

  it('isEmail', () => {
    expect(isEmail('a@b.co')).toBe(true);
    expect(isEmail('nope')).toBe(false);
  });
});

describe('unsubscribe tokens', () => {
  it('round-trips per channel', () => {
    expect(verifyUnsubscribeToken(unsubscribeToken('sub_1', 'EMAIL'))).toEqual({ subscriberId: 'sub_1', channel: 'EMAIL' });
    expect(verifyUnsubscribeToken(unsubscribeToken('sub_1', 'WHATSAPP'))).toEqual({ subscriberId: 'sub_1', channel: 'WHATSAPP' });
  });

  it('rejects tampered or empty tokens', () => {
    const t = unsubscribeToken('sub_1', 'EMAIL');
    const forged = Buffer.from('sub_2.E').toString('base64url') + '.' + t.split('.')[1];
    expect(verifyUnsubscribeToken(forged)).toBeNull();
    expect(verifyUnsubscribeToken(t.slice(0, -1) + 'x')).toBeNull();
    expect(verifyUnsubscribeToken('')).toBeNull();
    expect(verifyUnsubscribeToken(undefined)).toBeNull();
  });
});

describe('render', () => {
  const s = { id: 'sub_1', name: 'Rani Putri', email: 'rani@example.com' };

  it('merge tags', () => {
    expect(firstName(null)).toBe('kawan');
    expect(mergeTags('Hi {{first_name}} / {{ name }} / {{email}}', s, 'EMAIL')).toBe('Hi Rani / Rani Putri / rani@example.com');
    expect(mergeTags('{{name}}', { ...s, name: '<b>' }, 'EMAIL', true)).toBe('&lt;b&gt;');
  });

  it('email: markdown, preheader, unsubscribe footer', () => {
    const r = renderEmail({ subject: 'New in, {{first_name}}', previewText: 'Fresh wax', body: '**Hello** {{first_name}}' }, s);
    expect(r.subject).toBe('New in, Rani');
    expect(r.html).toContain('<strong>Hello</strong> Rani');
    expect(r.html).toContain('Fresh wax');
    expect(r.unsubscribeUrl).toMatch(/^https:\/\/mf\.test\/api\/v1\/newsletter\/unsubscribe\?t=/);
    expect(r.html).toContain(r.unsubscribeUrl);
    expect(r.text).toContain(r.unsubscribeUrl);
  });

  it('whatsapp: opt-out footer unless the body already mentions STOP', () => {
    expect(renderWhatsApp('Halo {{first_name}}', s)).toBe('Halo Rani\n\n_Balas STOP untuk berhenti menerima pesan ini._');
    expect(renderWhatsApp('Balas STOP kapan saja', s)).toBe('Balas STOP kapan saja');
  });
});

describe('extractInbound', () => {
  it('Meta Cloud API', () => {
    const body = { entry: [{ changes: [{ value: { messages: [{ from: '6281234567890', text: { body: 'STOP' } }] } }] }] };
    expect(extractInbound(body)).toEqual([{ from: '6281234567890', text: 'STOP' }]);
  });

  it('WAHA, ignoring own messages', () => {
    expect(extractInbound({ event: 'message', payload: { from: '6281234567890@c.us', body: 'berhenti' } })).toEqual([
      { from: '6281234567890@c.us', text: 'berhenti' },
    ]);
    expect(extractInbound({ event: 'message', payload: { from: 'x@c.us', body: 'hi', fromMe: true } })).toEqual([]);
  });

  it('Evolution API, ignoring groups', () => {
    const msg = (jid: string) => ({ event: 'MESSAGES_UPSERT', data: { key: { remoteJid: jid }, message: { conversation: 'Mulai' } } });
    expect(extractInbound(msg('6281234567890@s.whatsapp.net'))).toEqual([{ from: '6281234567890@s.whatsapp.net', text: 'Mulai' }]);
    expect(extractInbound(msg('1203630@g.us'))).toEqual([]);
  });
});
