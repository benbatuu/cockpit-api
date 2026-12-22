
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class RefreshDto {
  @ApiProperty({
    example: 'your-refresh-token',
  })
  @IsString()
  @MinLength(32)
  refreshToken: string;
}
