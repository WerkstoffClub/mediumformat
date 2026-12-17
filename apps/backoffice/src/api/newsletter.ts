import { api } from './client';

export type NewsletterSource = 'STOREFRONT' | 'CHECKOUT' | 'POS' | 'MANUAL' | 'IMPORT';

export interface Subscriber {
  id: string;
  /** A subscriber has an email, a WhatsApp number (E.164 digits, no "+") or both. */
  email: string | null;
  phone: string | null;
  emailOptIn: boolean;
  waOptIn: boolean;
  waOptInAt: string | null;
  name: string | null;
  source: NewsletterSource;
  subscribedAt: string;
  unsubscribedAt: string | null;
  tags: string[];
}

interface SubscriberList {
  items: Subscriber[];
  total: number;
  page: number;
  limit: number;
}

export const listSubscribers = (
  p: {
    page?: number; limit?: number; q?: string; source?: NewsletterSource; tag?: string;
    channel?: 'email' | 'whatsapp';
  } = {},
) => api.get<SubscriberList>('/newsletter/subscribers', { params: p }).then(r => r.data);

export type SubscriberInput = Partial<
  Pick<Subscriber, 'email' | 'phone' | 'name' | 'source' | 'tags' | 'emailOptIn' | 'waOptIn'>
>;

export const createSubscriber = (body: SubscriberInput) =>
  api.post<Subscriber>('/newsletter/subscribers', body).then(r => r.data);

export const updateSubscriber = (id: string, body: SubscriberInput) =>
  api.patch<Subscriber>(`/newsletter/subscribers/${id}`, body).then(r => r.data);

export const unsubscribeSubscriber = (id: string) =>
  api.post<Subscriber>(`/newsletter/subscribers/${id}/unsubscribe`).then(r => r.data);

export const deleteSubscriber = (id: string) =>
  api.delete(`/newsletter/subscribers/${id}`).then(r => r.data);

export const importSubscribersCsv = (file: File, opts: { emailOptIn?: boolean; waOptIn?: boolean } = {}) => {
  const form = new FormData();
  form.append('file', file);
  return api
    .post<{ added: number; updated?: number; skipped: number }>('/newsletter/subscribers/import', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      params: {
        emailOptIn: String(opts.emailOptIn ?? true),
        waOptIn: String(opts.waOptIn ?? false),
      },
    })
    .then(r => r.data);
};

/** Add back-office + DealPOS customers to the list (existing subscribers are merged, never duplicated). */
export const syncCustomers = (body: { emailOptIn: boolean; waOptIn: boolean }) =>
  api
    .post<{ added: number; updated: number; skipped: number }>('/newsletter/subscribers/sync-customers', body)
    .then(r => r.data);

export interface SubscriberSummary {
  total: number;
  active: number;
  unsubscribed: number;
  newThisMonth: number;
  new30d: number;
  unsub30d: number;
  net30d: number;
  growth30dPct: number | null;
  emailReach: number;
  whatsappReach: number;
  bySource: Array<{ source: NewsletterSource; count: number }>;
}

export const getSubscriberSummary = () =>
  api.get<SubscriberSummary>('/newsletter/subscribers/summary').then(r => r.data);

export const exportSubscribersCsvUrl = () => '/api/v1/newsletter/subscribers/export.csv';

export type CampaignStatus = 'DRAFT' | 'SCHEDULED' | 'SENDING' | 'SENT' | 'FAILED' | 'CANCELLED';
export type CampaignChannel = 'EMAIL' | 'WHATSAPP';

export interface Campaign {
  id: string;
  subject: string;
  previewText: string | null;
  body: string;
  status: CampaignStatus;
  channel: CampaignChannel;
  audienceTags: string[];
  /** WhatsApp Cloud API only: approved template name (+ language), needed outside the 24h window. */
  waTemplateName: string | null;
  waTemplateLang: string | null;
  imageUrl: string | null;
  scheduledAt: string | null;
  startedAt: string | null;
  sentAt: string | null;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  createdAt: string;
  updatedAt: string;
}

interface CampaignList {
  items: Campaign[];
  total: number;
  page: number;
  limit: number;
}

export type CampaignInput = Partial<
  Pick<
    Campaign,
    | 'subject' | 'previewText' | 'body' | 'scheduledAt' | 'channel' | 'audienceTags'
    | 'waTemplateName' | 'waTemplateLang' | 'imageUrl'
  > & { status: 'DRAFT' | 'SCHEDULED' }
>;

export const listCampaigns = (p: { page?: number; limit?: number; q?: string; status?: CampaignStatus } = {}) =>
  api.get<CampaignList>('/newsletter/campaigns', { params: p }).then(r => r.data);

export const getCampaign = (id: string) =>
  api.get<Campaign>(`/newsletter/campaigns/${id}`).then(r => r.data);

export const createCampaign = (body: CampaignInput) =>
  api.post<Campaign>('/newsletter/campaigns', body).then(r => r.data);

export const updateCampaign = (id: string, body: CampaignInput) =>
  api.patch<Campaign>(`/newsletter/campaigns/${id}`, body).then(r => r.data);

export const duplicateCampaign = (id: string) =>
  api.post<Campaign>(`/newsletter/campaigns/${id}/duplicate`).then(r => r.data);

export const deleteCampaign = (id: string) =>
  api.delete(`/newsletter/campaigns/${id}`).then(r => r.data);

export const sendCampaign = (id: string) =>
  api.post<Campaign>(`/newsletter/campaigns/${id}/send`).then(r => r.data);

/** SCHEDULED → back to draft; SENDING → stop (already-sent messages stay sent). */
export const cancelCampaign = (id: string) =>
  api.post<Campaign>(`/newsletter/campaigns/${id}/cancel`).then(r => r.data);

/** Send one copy to an email address or WhatsApp number (merge tags use your own name). */
export const testSendCampaign = (id: string, to: string) =>
  api.post<{ ok: true; to: string }>(`/newsletter/campaigns/${id}/test`, { to }).then(r => r.data);

export type DeliveryStatus = 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';

export interface Delivery {
  id: string;
  name: string | null;
  address: string;
  status: DeliveryStatus;
  error: string | null;
  sentAt: string | null;
}

export const listDeliveries = (id: string, p: { page?: number; limit?: number } = {}) =>
  api
    .get<{ items: Delivery[]; total: number; byStatus: Partial<Record<DeliveryStatus, number>> }>(
      `/newsletter/campaigns/${id}/deliveries`,
      { params: p },
    )
    .then(r => r.data);

export const getAudienceCount = (channel: CampaignChannel, tags: string[]) =>
  api
    .get<{ channel: CampaignChannel; tags: string[]; count: number }>('/newsletter/campaigns/audience', {
      params: { channel, tags: tags.join(',') || undefined },
    })
    .then(r => r.data);

export interface ChannelStatus {
  email: { configured: boolean; provider: string | null; from: string };
  whatsapp: { configured: boolean; provider: 'cloud' | 'waha' | 'evolution' | null };
}

export const getChannelStatus = () =>
  api.get<ChannelStatus>('/newsletter/campaigns/channels').then(r => r.data);
