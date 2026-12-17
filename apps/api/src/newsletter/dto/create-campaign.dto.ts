import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUrl, MaxLength, Min } from 'class-validator';

/** Staff can only set these by hand; SENDING/SENT/FAILED/CANCELLED come from the sender. */
const CAMPAIGN_STATUSES = ['DRAFT', 'SCHEDULED'] as const;
const CHANNELS = ['EMAIL', 'WHATSAPP'] as const;

export class CreateCampaignDto {
  @IsString() subject!: string;
  @IsOptional() @IsString() previewText?: string;
  @IsString() body!: string;
  @IsOptional() @IsIn(CAMPAIGN_STATUSES as unknown as string[]) status?: (typeof CAMPAIGN_STATUSES)[number];
  @IsOptional() @IsString() scheduledAt?: string;
  @IsOptional() @IsInt() @Min(0) recipientCount?: number;
  @IsOptional() @IsIn(CHANNELS as unknown as string[]) channel?: (typeof CHANNELS)[number];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) audienceTags?: string[];
  @IsOptional() @IsString() @MaxLength(512) waTemplateName?: string;
  @IsOptional() @IsString() @MaxLength(16) waTemplateLang?: string;
  @IsOptional() @IsUrl({ require_protocol: true }) imageUrl?: string;
}

export class TestSendDto {
  /** Email address (email campaign) or WhatsApp number (WhatsApp campaign). */
  @IsString() @MaxLength(254) to!: string;
}

export class AudienceQueryDto {
  @IsOptional() @IsIn(CHANNELS as unknown as string[]) channel?: (typeof CHANNELS)[number];
  /** Comma-separated. */
  @IsOptional() @IsString() tags?: string;
}
