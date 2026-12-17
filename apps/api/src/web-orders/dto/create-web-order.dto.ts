import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsString,
  Matches, MaxLength, Min, Max, MinLength, ValidateIf, ValidateNested,
} from 'class-validator';
import { NotMarketplaceName } from '../../ops/dto/not-marketplace-name';

export const MAX_LINES = 30;
export const MAX_QTY_PER_LINE = 10;

export class WebOrderLineDto {
  @IsString() @MinLength(1) @MaxLength(64) releaseId!: string;
  @IsInt() @Min(1) @Max(MAX_QTY_PER_LINE) qty!: number;
}

export class CreateWebOrderDto {
  @IsString() @MinLength(2) @MaxLength(120) @NotMarketplaceName() customerName!: string;
  @IsEmail() @MaxLength(160) email!: string;
  @Matches(/^\+?[0-9 ()-]{8,20}$/, { message: 'phone must be a valid phone number' }) phone!: string;
  @IsIn(['PICKUP', 'DELIVERY']) fulfilment!: 'PICKUP' | 'DELIVERY';

  @ValidateIf(o => o.fulfilment === 'DELIVERY') @IsString() @MinLength(5) @MaxLength(400) address?: string;
  @ValidateIf(o => o.fulfilment === 'DELIVERY') @IsString() @MinLength(2) @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(10) postalCode?: string;
  @IsOptional() @IsString() @MaxLength(600) notes?: string;
  @IsOptional() @IsString() @MaxLength(40) voucherCode?: string;
  /** Courier service picked from the quotes (e.g. `jne:reg`). The price is looked up again on the server, never sent. */
  @IsOptional() @IsString() @MaxLength(60) shippingCode?: string;

  @ArrayMinSize(1) @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true }) @Type(() => WebOrderLineDto)
  lines!: WebOrderLineDto[];
}

/** Back-office order: contact details optional, channel picked by staff. */
export class CreateBackofficeOrderDto {
  @IsString() @MinLength(2) @MaxLength(120) @NotMarketplaceName() customerName!: string;
  @IsOptional() @ValidateIf((_, v) => v !== '') @IsEmail() @MaxLength(160) email?: string;
  @IsOptional() @ValidateIf((_, v) => v !== '')
  @Matches(/^\+?[0-9 ()-]{8,20}$/, { message: 'phone must be a valid phone number' }) phone?: string;
  @IsString() @MinLength(2) @MaxLength(40) channel!: string;
  @IsIn(['PICKUP', 'DELIVERY']) fulfilment!: 'PICKUP' | 'DELIVERY';

  @ValidateIf(o => o.fulfilment === 'DELIVERY') @IsString() @MinLength(5) @MaxLength(400) address?: string;
  @ValidateIf(o => o.fulfilment === 'DELIVERY') @IsString() @MinLength(2) @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(10) postalCode?: string;
  @IsOptional() @IsString() @MaxLength(600) notes?: string;
  @IsOptional() @IsString() @MaxLength(40) voucherCode?: string;
  @IsOptional() @IsBoolean() paid?: boolean;

  @ArrayMinSize(1) @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true }) @Type(() => WebOrderLineDto)
  lines!: WebOrderLineDto[];
}

export class UpdateWebOrderLineDto {
  @IsString() @MinLength(1) @MaxLength(64) id!: string;
  @IsInt() @Min(0) @Max(1_000_000_000) unitPriceIdr!: number;
}

/** Admin: correct an order after it was placed. Quantities stay (they reserved stock). Empty string clears an optional field. */
export class UpdateWebOrderDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) @NotMarketplaceName() customerName?: string;
  @IsOptional() @ValidateIf((_, v) => v !== '') @IsEmail() @MaxLength(160) email?: string;
  @IsOptional() @ValidateIf((_, v) => v !== '')
  @Matches(/^\+?[0-9 ()-]{8,20}$/, { message: 'phone must be a valid phone number' }) phone?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(40) channel?: string;
  @IsOptional() @IsIn(['PICKUP', 'DELIVERY']) fulfilment?: 'PICKUP' | 'DELIVERY';
  @IsOptional() @IsString() @MaxLength(400) address?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(10) postalCode?: string;
  @IsOptional() @IsString() @MaxLength(600) notes?: string;
  /** Back-date the order (when it was really placed). */
  @IsOptional() @IsDateString() placedAt?: string;
  @IsOptional() @ArrayMaxSize(MAX_LINES) @ValidateNested({ each: true }) @Type(() => UpdateWebOrderLineDto) lines?: UpdateWebOrderLineDto[];
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) discountIdr?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) shippingIdr?: number;
}

export class UpdateWebOrderStatusDto {
  @IsIn(['PENDING', 'PAID', 'SHIPPED', 'COMPLETED', 'CANCELLED'])
  status!: 'PENDING' | 'PAID' | 'SHIPPED' | 'COMPLETED' | 'CANCELLED';
}

export class WebOrderFilterDto {
  @IsOptional() @IsIn(['PENDING', 'PAID', 'SHIPPED', 'COMPLETED', 'CANCELLED']) status?: string;
  @IsOptional() @IsString() @MaxLength(80) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
