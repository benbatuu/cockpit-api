
import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';

import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { FindMakesDto } from './dto/find-makes.dto';
import { FindModelsDto } from './dto/find-models.dto';
import { VehicleCatalogService } from './vehicle-catalog.service';

@ApiTags('Vehicle Catalog')
@ApiBearerAuth()
@Controller('vehicle-catalog')
export class VehicleCatalogController {
  constructor(
    private readonly vehicleCatalogService: VehicleCatalogService,
  ) {}

  @Get('makes')
  @ApiOperation({ summary: 'Get vehicle makes by vehicle type' })
  findMakes(@Query() dto: FindMakesDto) {
    return this.vehicleCatalogService.findMakes(dto);
  }

  @Get('makes/:makeId/models')
  @ApiOperation({ summary: 'Get models belonging to a make' })
  findModels(
    @Param('makeId', ParseUUIDPipe) makeId: string,
    @Query() dto: FindModelsDto,
  ) {
    return this.vehicleCatalogService.findModels(makeId, dto);
  }

  @Get('models/:modelId/years')
  @ApiOperation({ summary: 'Get available model years' })
  findModelYears(
    @Param('modelId', ParseUUIDPipe) modelId: string,
  ) {
    return this.vehicleCatalogService.findModelYears(modelId);
  }

  @Get('models/:modelId')
  @ApiOperation({ summary: 'Get vehicle model details and image' })
  findModel(
    @Param('modelId', ParseUUIDPipe) modelId: string,
  ) {
    return this.vehicleCatalogService.findModel(modelId);
  }
}
