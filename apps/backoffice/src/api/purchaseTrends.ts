import { api } from './client';

export type StockStatus = 'not_carried' | 'out' | 'low' | 'in_stock';

export interface TrendRow {
  artist: string;
  bestPosition: number;
  previousPosition: number | null;
  tracks: number;
  topTrack: string;
  streams: number;
  searchInterest: number | null;
  stock: number;
  releases: Array<{ id: string; title: string; format: string; stock: number }>;
  status: StockStatus;
}

export type PurchasingTrends =
  | { ok: true; chartDate: string | null; trendsDate: string | null; rows: TrendRow[]; demand: Array<{ keyword: string; interest: number }> }
  | { ok: false; reason: string };

export interface TrendSuggestion {
  description: string;
  qtyOrdered: number;
  releaseId: string | null;
  reason: string;
}

/** What's trending in Indonesia (doubledeer: Spotify ID chart + Google Trends) against our stock. */
export const getPurchasingTrends = () =>
  api.get<PurchasingTrends>('/purchase-orders/trends').then(r => r.data);

/** AI-drafted PO lines from the trends (admin/manager). Unit cost is left for the buyer. */
export const suggestFromTrends = () =>
  api.post<{ suggestions: TrendSuggestion[]; chartDate: string | null }>('/purchase-orders/trends/suggest').then(r => r.data);
