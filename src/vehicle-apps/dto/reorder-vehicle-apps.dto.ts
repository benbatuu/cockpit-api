import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class VehicleAppSlotDto {
  @IsUUID('4')
  appId: string;

  @IsInt()
  @Min(0)
  @Max(5)
  slotIndex: number;
}

export class ReorderVehicleAppsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(6)
  @ValidateNested({ each: true })
  @Type(() => VehicleAppSlotDto)
  slots: VehicleAppSlotDto[];
}
