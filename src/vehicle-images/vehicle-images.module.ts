import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { CatalogUploadGuard } from './guards/catalog-upload.guard';
import { VehicleImagesController } from './vehicle-images.controller';
import { VehicleImagesService } from './vehicle-images.service';

@Module({
  imports: [StorageModule],
  controllers: [VehicleImagesController],
  providers: [
    VehicleImagesService,
    CatalogUploadGuard,
  ],
})
export class VehicleImagesModule {}