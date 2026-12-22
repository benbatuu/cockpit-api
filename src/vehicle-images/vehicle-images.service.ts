import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { VehicleImageStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { R2Service } from '../storage/r2.service';
import { UploadVehicleImageDto } from './dto/upload-vehicle-image.dto';
import type  { UploadedFileType } from '../storage/uploaded-file.interface';
import { validateVehicleImage } from '../storage/image-validation';

@Injectable()
export class VehicleImagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly r2: R2Service,
  ) {}

  async upload(
    modelId: string,
    file: UploadedFileType,
    dto: UploadVehicleImageDto,
  ) {
    validateVehicleImage(file);

    const model = await this.prisma.vehicleModel.findUnique({
      where: { id: modelId },
      select: { id: true },
    });

    if (!model) {
      throw new NotFoundException('Vehicle model not found');
    }

    const previousImage = await this.prisma.vehicleImage.findUnique({
      where: { modelId },
      select: { storageKey: true },
    });

    const uploaded = await this.r2.uploadVehicleImage(modelId, file);

    try {
      const image = await this.prisma.$transaction(async (tx) => {
        const savedImage = await tx.vehicleImage.upsert({
          where: { modelId },
          create: {
            modelId,
            storageKey: uploaded.key,
            publicUrl: uploaded.publicUrl,
            source: 'MANUAL_UPLOAD',
            sourceUrl: null,
            sourcePageUrl: dto.sourcePageUrl ?? null,
            licenseName: dto.licenseName ?? null,
            licenseUrl: dto.licenseUrl ?? null,
            attribution: dto.attribution ?? null,
            status: VehicleImageStatus.PENDING,
          },
          update: {
            storageKey: uploaded.key,
            publicUrl: uploaded.publicUrl,
            source: 'MANUAL_UPLOAD',
            sourceUrl: null,
            sourcePageUrl: dto.sourcePageUrl ?? null,
            licenseName: dto.licenseName ?? null,
            licenseUrl: dto.licenseUrl ?? null,
            attribution: dto.attribution ?? null,
            status: VehicleImageStatus.PENDING,
          },
        });

        // Yeni görsel onaylanana kadar eski görseli de gösterme.
        await tx.vehicle.updateMany({
          where: { modelId },
          data: { imageUrl: null },
        });

        return savedImage;
      });

      // DB kaydı başarılı olduktan sonra eski dosyayı temizle.
      if (
        previousImage?.storageKey &&
        previousImage.storageKey !== uploaded.key
      ) {
        await this.r2
          .deleteObject(previousImage.storageKey)
          .catch(() => undefined);
      }

      return {
        id: image.id,
        modelId: image.modelId,
        publicUrl: image.publicUrl,
        status: image.status,
      };
    } catch (error) {
      await this.r2.deleteObject(uploaded.key).catch(() => undefined);
      throw error;
    }
  }

  async approve(modelId: string) {
  const image = await this.prisma.vehicleImage.findUnique({
    where: { modelId },
  });

  if (!image) {
    throw new NotFoundException('Vehicle image not found');
  }

  if (!image.storageKey || !image.publicUrl) {
    throw new BadRequestException('Image file is missing');
  }

  if (
    !image.sourcePageUrl ||
    !image.licenseName ||
    !image.licenseUrl
  ) {
    throw new BadRequestException(
      'Source and license information are required before approval',
    );
  }

  await this.prisma.$transaction(async (tx) => {
    await tx.vehicleImage.update({
      where: { modelId },
      data: { status: VehicleImageStatus.APPROVED },
    });

    await tx.vehicle.updateMany({
      where: { modelId },
      data: { imageUrl: image.publicUrl },
    });
  });

  return {
    modelId,
    status: VehicleImageStatus.APPROVED,
    publicUrl: image.publicUrl,
  };
}

async reject(modelId: string) {
  const image = await this.prisma.vehicleImage.findUnique({
    where: { modelId },
  });

  if (!image) {
    throw new NotFoundException('Vehicle image not found');
  }

  await this.prisma.$transaction(async (tx) => {
    await tx.vehicleImage.update({
      where: { modelId },
      data: { status: VehicleImageStatus.REJECTED },
    });

    await tx.vehicle.updateMany({
      where: { modelId },
      data: { imageUrl: null },
    });
  });

  return {
    modelId,
    status: VehicleImageStatus.REJECTED,
  };
}
}
