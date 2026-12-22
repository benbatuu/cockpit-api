import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateVehicleAppDto {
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
