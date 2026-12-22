
import { IsArray, IsUUID, ArrayNotEmpty } from 'class-validator';

export class ReorderVehiclesDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('4', { each: true })
  vehicleIds: string[];
}
