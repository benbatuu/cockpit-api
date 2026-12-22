
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class FindModelsDto {
  @ApiPropertyOptional({
    example: 'Civic',
    description: 'Search models by name',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  search?: string;
}
