import { IsArray, IsInt, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class ReceiveLineDto {
  @IsString() id!: string;
  /** New cumulative quantity. */
  @IsInt() @Min(0) qtyReceived!: number;
  /** Cumulative quantity the sender had on screen; refused if someone changed it since. */
  @IsOptional() @IsInt() @Min(0) expectedReceived?: number;
}

export class ReceiveLinesDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => ReceiveLineDto) lines!: ReceiveLineDto[];
}
