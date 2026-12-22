import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
} from 'class-validator';

export class UploadVehicleImageDto {
  @ApiPropertyOptional({
    example: 'https://commons.wikimedia.org/wiki/File:Example.jpg',
  })
  @IsOptional()
  @IsUrl()
  sourcePageUrl?: string;

  @ApiPropertyOptional({ example: 'CC BY 4.0' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  licenseName?: string;

  @ApiPropertyOptional({
    example: 'https://creativecommons.org/licenses/by/4.0/',
  })
  @IsOptional()
  @IsUrl()
  licenseUrl?: string;

  @ApiPropertyOptional({ example: 'Photo by Example Author' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  attribution?: string;
}