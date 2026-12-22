
import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { FindMakesDto } from './dto/find-makes.dto';
import { FindModelsDto } from './dto/find-models.dto';

@Injectable()
export class VehicleCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  // GET /vehicle-catalog/makes
  async findMakes(dto: FindMakesDto) {
    return this.prisma.vehicleMake.findMany({
      where: {
        type: dto.type,
        ...(dto.search
          ? {
              name: {
                contains: dto.search.trim(),
                mode: 'insensitive',
              },
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        slug: true,
        type: true,
      },
      orderBy: {
        name: 'asc',
      },
    });
  }

  // GET /vehicle-catalog/makes/:makeId/models
  async findModels(makeId: string, dto: FindModelsDto) {
    const make = await this.prisma.vehicleMake.findUnique({
      where: { id: makeId },
      select: { id: true },
    });

    if (!make) {
      throw new NotFoundException('Vehicle make not found');
    }

    return this.prisma.vehicleModel.findMany({
      where: {
        makeId,
        ...(dto.search
          ? {
              name: {
                contains: dto.search.trim(),
                mode: 'insensitive',
              },
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        slug: true,
        image: {
          select: {
            publicUrl: true,
            status: true,
          },
        },
      },
      orderBy: {
        name: 'asc',
      },
    }).then((models) =>
      models.map(({ image, ...model }) => ({
        ...model,
        imageUrl:
          image?.status === 'APPROVED'
            ? image.publicUrl
            : null,
      })),
    );
  }

  // GET /vehicle-catalog/models/:modelId
  async findModel(modelId: string) {
    const model = await this.prisma.vehicleModel.findUnique({
      where: { id: modelId },
      select: {
        id: true,
        name: true,
        slug: true,
        make: {
          select: {
            id: true,
            name: true,
            type: true,
          },
        },
        years: {
          select: {
            year: true,
          },
          orderBy: {
            year: 'desc',
          },
        },
        image: {
          select: {
            publicUrl: true,
            status: true,
            attribution: true,
            licenseName: true,
            licenseUrl: true,
          },
        },
      },
    });

    if (!model) {
      throw new NotFoundException('Vehicle model not found');
    }

    const { image, ...vehicleModel } = model;

    return {
      ...vehicleModel,
      years: model.years.map((item) => item.year),
      image:
        image?.status === 'APPROVED'
          ? {
              publicUrl: image.publicUrl,
              attribution: image.attribution,
              licenseName: image.licenseName,
              licenseUrl: image.licenseUrl,
            }
          : null,
    };
  }

  // GET /vehicle-catalog/models/:modelId/years
  async findModelYears(modelId: string) {
    const model = await this.prisma.vehicleModel.findUnique({
      where: { id: modelId },
      select: {
        id: true,
        years: {
          select: {
            year: true,
          },
          orderBy: {
            year: 'desc',
          },
        },
      },
    });

    if (!model) {
      throw new NotFoundException('Vehicle model not found');
    }

    return model.years.map((item) => item.year);
  }
}
