
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { VehicleType } from '@prisma/client';

export class FindMakesDto {
  @ApiProperty({
    enum: VehicleType,
    example: VehicleType.CAR,
  })
  @IsEnum(VehicleType)
  type: VehicleType;

  @ApiPropertyOptional({
    example: 'BMW',
    description: 'Search vehicle makes by name',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  search?: string;
}
