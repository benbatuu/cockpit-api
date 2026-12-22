import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';

import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { CreateVehicleAppDto } from './dto/create-vehicle-app.dto';
import { ReorderVehicleAppsDto } from './dto/reorder-vehicle-apps.dto';
import { VehicleAppsService } from './vehicle-apps.service';

@ApiTags('Vehicle Apps')
@ApiBearerAuth()
@Controller('vehicles/:vehicleId/apps')
export class VehicleAppsController {
  constructor(private readonly vehicleAppsService: VehicleAppsService) {}

  @Get()
  @ApiOperation({ summary: 'Get applications and their slot positions' })
  findAll(
    @Req() req: AuthenticatedRequest,
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
  ) {
    return this.vehicleAppsService.findAll(req.user.sub, vehicleId);
  }

  @Post()
  @ApiOperation({ summary: 'Add an application to an empty vehicle slot' })
  create(
    @Req() req: AuthenticatedRequest,
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
    @Body() dto: CreateVehicleAppDto,
  ) {
    return this.vehicleAppsService.create(req.user.sub, vehicleId, dto);
  }

  @Patch('reorder')
  @ApiOperation({ summary: 'Move applications between vehicle slots' })
  reorder(
    @Req() req: AuthenticatedRequest,
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
    @Body() dto: ReorderVehicleAppsDto,
  ) {
    return this.vehicleAppsService.reorder(
      req.user.sub,
      vehicleId,
      dto.slots,
    );
  }

  @Delete(':appId')
  @ApiOperation({ summary: 'Remove an application and leave its slot empty' })
  remove(
    @Req() req: AuthenticatedRequest,
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
    @Param('appId', ParseUUIDPipe) appId: string,
  ) {
    return this.vehicleAppsService.remove(req.user.sub, vehicleId, appId);
  }

  @Patch(':appId/replace')
  @ApiOperation({ summary: 'Replace an application while preserving its slot' })
  replace(
    @Req() req: AuthenticatedRequest,
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
    @Param('appId', ParseUUIDPipe) appId: string,
    @Body() dto: CreateVehicleAppDto,
  ) {
    return this.vehicleAppsService.replace(
      req.user.sub,
      vehicleId,
      appId,
      dto,
    );
  }
}
