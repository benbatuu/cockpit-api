
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class DeleteAccountDto {
  @ApiProperty({
    example: 'StrongPassword123!',
    description: 'Current account password required to confirm deletion',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;
}
