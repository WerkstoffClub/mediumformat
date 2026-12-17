import { IsBoolean, IsEmail, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export class SubscribeDto {
  /** Email and/or WhatsApp number; at least one. */
  @ValidateIf((o: SubscribeDto) => !o.phone || !!o.email) @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @IsString() @MaxLength(32) phone?: string;
  /** Explicit consent to WhatsApp messages (required for the number to be used). */
  @IsOptional() @IsBoolean() whatsapp?: boolean;
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(32) source?: string;
}

export class ValidateVoucherDto {
  @IsString() @MaxLength(64) code!: string;
  @IsInt() @Min(0) @Max(1_000_000_000_000) subtotalIdr!: number;
}
