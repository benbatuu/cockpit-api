
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import {
  Prisma,
  VehicleImageStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateVehicleDto } from './dto/create-vehicle.dto';

@Injectable()
export class VehiclesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string) {
    return this.prisma.vehicle.findMany({
      where: { userId },
      include: {
        apps: {
          orderBy: { sortOrder: 'asc' },
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async findOne(userId: string, vehicleId: string) {
    const vehicle = await this.prisma.vehicle.findFirst({
      where: {
        id: vehicleId,
        userId,
      },
      include: {
        apps: {
          orderBy: { sortOrder: 'asc' },
        },
      },
    });

    if (!vehicle) {
      throw new NotFoundException('Vehicle not found');
    }

    return vehicle;
  }

  async create(userId: string, dto: CreateVehicleDto) {
    return this.prisma.$transaction(
      async (tx) => {
        // 1. Resolve vehicle information from the trusted catalog.
        const catalogModel = await tx.vehicleModel.findUnique({
          where: {
            id: dto.modelId,
          },
          include: {
            make: true,
            years: true,
            image: true,
          },
        });

        if (!catalogModel) {
          throw new NotFoundException('Vehicle model not found');
        }

        // 2. Validate the selected year when catalog years are available.
        if (dto.year !== undefined && catalogModel.years.length > 0) {
          const yearExists = catalogModel.years.some(
            (item) => item.year === dto.year,
          );

          if (!yearExists) {
            throw new BadRequestException(
              'Selected year is not available for this vehicle model',
            );
          }
        }

        // 3. Preserve the existing free vehicle / entitlement logic.
        const freeVehicle = await tx.vehicle.findFirst({
          where: {
            userId,
            entitlementId: null,
          },
          select: { id: true },
        });

        let entitlementId: string | null = null;

        if (freeVehicle) {
          const entitlements = await tx.entitlement.findMany({
            where: {
              userId,
              type: 'EXTRA_VEHICLE',
            },
            include: {
              _count: {
                select: { vehicles: true },
              },
            },
            orderBy: { createdAt: 'asc' },
          });

          const availableEntitlement = entitlements.find(
            (item) => item.quantity > item._count.vehicles,
          );

          if (!availableEntitlement) {
            throw new ForbiddenException(
              'No available vehicle entitlement. Please purchase an additional vehicle slot.',
            );
          }

          entitlementId = availableEntitlement.id;
        }

        // 4. Calculate the next vehicle position.
        const lastVehicle = await tx.vehicle.findFirst({
          where: { userId },
          orderBy: { sortOrder: 'desc' },
          select: { sortOrder: true },
        });

        const nextSortOrder = (lastVehicle?.sortOrder ?? -1) + 1;

        // 5. Use catalog data, never client-provided vehicle metadata.
        const imageUrl =
          catalogModel.image?.status === VehicleImageStatus.APPROVED
            ? catalogModel.image.publicUrl
            : null;

        return tx.vehicle.create({
          data: {
            userId,
            entitlementId,
            modelId: catalogModel.id,
            name: dto.name.trim(),
            brand: catalogModel.make.name,
            model: catalogModel.name,
            year: dto.year,
            type: catalogModel.make.type,
            imageUrl,
            sortOrder: nextSortOrder,
          },
          include: {
            apps: {
              orderBy: { sortOrder: 'asc' },
            },
          },
        });
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  async markUsed(userId: string, vehicleId: string) {
    const result = await this.prisma.vehicle.updateMany({
      where: {
        id: vehicleId,
        userId,
      },
      data: {
        lastUsedAt: new Date(),
      },
    });

    if (result.count === 0) {
      throw new NotFoundException('Vehicle not found');
    }

    return this.findOne(userId, vehicleId);
  }

  async reorder(userId: string, vehicleIds: string[]) {
    if (!Array.isArray(vehicleIds) || vehicleIds.length === 0) {
      throw new BadRequestException('Vehicle order cannot be empty');
    }

    if (new Set(vehicleIds).size !== vehicleIds.length) {
      throw new BadRequestException(
        'Duplicate vehicle IDs are not allowed',
      );
    }

    return this.prisma.$transaction(
      async (tx) => {
        const userVehicles = await tx.vehicle.findMany({
          where: { userId },
          select: { id: true },
        });

        const existingIds = new Set(userVehicles.map((v) => v.id));

        if (
          existingIds.size !== vehicleIds.length ||
          vehicleIds.some((id) => !existingIds.has(id))
        ) {
          throw new BadRequestException(
            'The order must contain every vehicle belonging to this account exactly once',
          );
        }

        await Promise.all(
          vehicleIds.map((id, index) =>
            tx.vehicle.update({
              where: { id },
              data: { sortOrder: index },
            }),
          ),
        );

        return tx.vehicle.findMany({
          where: { userId },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        });
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  async remove(userId: string, vehicleId: string) {
    const result = await this.prisma.vehicle.deleteMany({
      where: {
        id: vehicleId,
        userId,
      },
    });

    if (result.count === 0) {
      throw new NotFoundException('Vehicle not found');
    }

    return {
      success: true,
      message: 'Vehicle deleted successfully',
    };
  }
}
