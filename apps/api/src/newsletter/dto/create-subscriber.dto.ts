import { IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

const SOURCES = ['STOREFRONT', 'CHECKOUT', 'POS', 'MANUAL', 'IMPORT'] as const;

/** Email and/or WhatsApp number — at least one (checked in the service). */
export class CreateSubscriberDto {
  @ValidateIf((o: CreateSubscriberDto) => o.email !== undefined && o.email !== null && o.email !== '')
  @IsEmail()
  email?: string | null;
  @IsOptional() @IsString() @MaxLength(32) phone?: string | null;
  @IsOptional() @IsString() name?: string | null;
  @IsOptional() @IsIn(SOURCES as unknown as string[]) source?: (typeof SOURCES)[number];
  @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
  @IsOptional() @IsBoolean() emailOptIn?: boolean;
  @IsOptional() @IsBoolean() waOptIn?: boolean;
}

export class SyncCustomersDto {
  /** Only tick when these customers agreed to marketing (UU PDP). */
  @IsBoolean() emailOptIn!: boolean;
  @IsBoolean() waOptIn!: boolean;
}
