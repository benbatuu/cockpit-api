
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsObject,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import { Type } from 'class-transformer';

export class SyncPushOperationDto {
  @IsUUID()
  operationId: string;

  @IsIn(['vehicle', 'vehicle_app'])
  entityType: 'vehicle' | 'vehicle_app';

  @IsUUID()
  entityId: string;

  @IsIn([
    'create',
    'upsert',
    'delete',
    'reorder',
    'select',
    'replace',
  ])
  operation:
    | 'create'
    | 'upsert'
    | 'delete'
    | 'reorder'
    | 'select'
    | 'replace';

  @IsObject()
  payload: Record<string, unknown>;
}

export class SyncPushDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SyncPushOperationDto)
  operations: SyncPushOperationDto[];
}
