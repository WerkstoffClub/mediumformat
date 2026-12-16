import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, Matches, ValidateNested } from 'class-validator';
import { MAX_LINES, WebOrderLineDto } from '../../web-orders/dto/create-web-order.dto';

export class ShippingQuoteDto {
  @Matches(/^\d{5}$/, { message: 'postalCode must be 5 digits' }) postalCode!: string;

  @ArrayMinSize(1) @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true }) @Type(() => WebOrderLineDto)
  lines!: WebOrderLineDto[];
}
