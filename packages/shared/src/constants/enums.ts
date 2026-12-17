export enum PoStatus {
  DRAFT     = 'DRAFT',
  SENT      = 'SENT',
  PARTIAL   = 'PARTIAL',
  RECEIVED  = 'RECEIVED',
  CANCELLED = 'CANCELLED',
}

export enum VoucherKind {
  PERCENT   = 'PERCENT',
  FIXED_IDR = 'FIXED_IDR',
}

export enum NewsletterSource {
  STOREFRONT = 'STOREFRONT',
  CHECKOUT   = 'CHECKOUT',
  POS        = 'POS',
  MANUAL     = 'MANUAL',
  IMPORT     = 'IMPORT',
}

export enum CampaignStatus {
  DRAFT     = 'DRAFT',
  SCHEDULED = 'SCHEDULED',
  SENT      = 'SENT',
}

export enum CategoryPageTemplate {
  FULL_HERO = 'FULL_HERO',
  HALF_HERO = 'HALF_HERO',
  TEXT_HERO = 'TEXT_HERO',
  NO_HERO = 'NO_HERO',
}

export enum CategoryPageStatus {
  DRAFT     = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
}
