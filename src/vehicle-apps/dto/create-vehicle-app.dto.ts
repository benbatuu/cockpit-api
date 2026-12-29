
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { ApiPropertyOptional } from '@nestjs/swagger';

export class CreateVehicleAppDto {
  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description:
      'Optional client-generated UUID for offline synchronization.',
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  appIdentifier: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  appName: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(5)
  slotIndex?: number;
}
