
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
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { ReorderVehiclesDto } from './dto/reorder-vehicles.dto';
import { VehiclesService } from './vehicles.service';

@ApiTags('Vehicles')
@ApiBearerAuth()
@Controller('vehicles')
export class VehiclesController {
  constructor(
    private readonly vehiclesService: VehiclesService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get all vehicles belonging to the user' })
  findAll(@Req() req: AuthenticatedRequest) {
    return this.vehiclesService.findAll(req.user.sub);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a vehicle by ID' })
  findOne(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.vehiclesService.findOne(req.user.sub, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a vehicle' })
  create(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateVehicleDto,
  ) {
    if (!req.user?.sub) {
      throw new UnauthorizedException('Authenticated user not found');
    }

    return this.vehiclesService.create(req.user.sub, dto);
  }

  @Patch('reorder')
  @ApiOperation({ summary: 'Save the vehicle order' })
  reorder(
    @Req() req: AuthenticatedRequest,
    @Body() dto: ReorderVehiclesDto,
  ) {
    return this.vehiclesService.reorder(
      req.user.sub,
      dto.vehicleIds,
    );
  }

  @Patch(':id/select')
  @ApiOperation({ summary: 'Mark a vehicle as recently used' })
  markUsed(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.vehiclesService.markUsed(req.user.sub, id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a vehicle' })
  remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.vehiclesService.remove(req.user.sub, id);
  }
}
