import { api } from './client';

export interface SocialSettings {
  waPhone: string | null;
  waTemplate: string;
  igUsername: string | null;
  fbPageUrl: string | null;
  storefrontUrlBase: string | null;
  feedEnabled: boolean;
  feedPath: string | null;
}

export interface ListingRow {
  releaseId: string;
  title: string;
  priceIdr: number;
  stock: number;
  condition: string;
  imageUrl: string | null;
  waPreviewUrl: string | null;
  warnings: string[];
  onMeta: boolean;
  eligible: boolean;
  ineligibleReason: 'no stock' | 'no photo' | 'no slug' | 'no category' | null;
}

export interface ListingsResponse {
  items: ListingRow[];
  exportedCount: number;
  onMetaCount: number;
  eligibleCount: number;
}

export type SocialSettingsUpdate = Partial<
  Pick<SocialSettings, 'waPhone' | 'waTemplate' | 'igUsername' | 'fbPageUrl' | 'storefrontUrlBase' | 'feedEnabled'>
>;

export async function getSocialSettings(): Promise<SocialSettings> {
  const res = await api.get<SocialSettings>('/social/settings');
  return res.data;
}

export async function updateSocialSettings(data: SocialSettingsUpdate): Promise<SocialSettings> {
  const res = await api.patch<SocialSettings>('/social/settings', data);
  return res.data;
}

export async function getListings(): Promise<ListingsResponse> {
  const res = await api.get<ListingsResponse>('/social/listings');
  return res.data;
}

export async function setMetaListing(releaseIds: string[], on: boolean): Promise<{ updated: number; unknown: number }> {
  const res = await api.patch<{ updated: number; unknown: number }>('/social/listings/meta', { releaseIds, on });
  return res.data;
}
