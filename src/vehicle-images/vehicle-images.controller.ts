import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';

import { Public } from '../auth/decorators/public.decorator';
import type  { UploadedFileType as VehicleUploadedFile } from '../storage/uploaded-file.interface';
import { CatalogUploadGuard } from './guards/catalog-upload.guard';
import { UploadVehicleImageDto } from './dto/upload-vehicle-image.dto';
import { VehicleImagesService } from './vehicle-images.service';

@ApiTags('Vehicle Images')
@Controller('internal/vehicle-images')
export class VehicleImagesController {
  constructor(
    private readonly vehicleImagesService: VehicleImagesService,
  ) {}

  @Post(':modelId')
  @Public()
  @UseGuards(CatalogUploadGuard)
  @ApiOperation({ summary: 'Upload a vehicle catalog image' })
  @ApiHeader({
    name: 'x-catalog-upload-key',
    required: true,
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        sourcePageUrl: { type: 'string' },
        licenseName: { type: 'string' },
        licenseUrl: { type: 'string' },
        attribution: { type: 'string' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 },
      fileFilter: (_request, file, callback) => {
        const allowedTypes = [
          'image/png',
          'image/jpeg',
          'image/webp',
        ];

        if (!allowedTypes.includes(file.mimetype)) {
          return callback(
            new BadRequestException('Unsupported image format'),
            false,
          );
        }

        callback(null, true);
      },
    }),
  )
  async upload(
    @Param('modelId', ParseUUIDPipe) modelId: string,
    @UploadedFile() file: VehicleUploadedFile | undefined,
    @Body() dto: UploadVehicleImageDto,
  ) {
    if (!file) {
      throw new BadRequestException('Image file is required');
    }

    return this.vehicleImagesService.upload(modelId, file, dto);
  }

  @Post(':modelId/approve')
  @Public()
  @UseGuards(CatalogUploadGuard)
  @ApiHeader({ name: 'x-catalog-upload-key', required: true })
  @ApiOperation({ summary: 'Approve a vehicle catalog image' })
  approve(@Param('modelId', ParseUUIDPipe) modelId: string) {
    return this.vehicleImagesService.approve(modelId);
  }

  @Post(':modelId/reject')
  @Public()
  @UseGuards(CatalogUploadGuard)
  @ApiHeader({ name: 'x-catalog-upload-key', required: true })
  @ApiOperation({ summary: 'Reject a vehicle catalog image' })
  reject(@Param('modelId', ParseUUIDPipe) modelId: string) {
    return this.vehicleImagesService.reject(modelId);
  }
}