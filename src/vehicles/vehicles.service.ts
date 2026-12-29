import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';

import { Prisma, VehicleImageStatus } from '@prisma/client';
import { randomUUID } from 'crypto';

import { PrismaService } from '../prisma/prisma.service';
import { SyncService } from '../sync/sync.service';
import { CreateVehicleDto } from './dto/create-vehicle.dto';

@Injectable()
export class VehiclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncService: SyncService,
  ) {}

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
        await this.syncService.lockUserStream(tx, userId);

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

        const lastVehicle = await tx.vehicle.findFirst({
          where: { userId },
          orderBy: { sortOrder: 'desc' },
          select: { sortOrder: true },
        });

        const nextSortOrder = (lastVehicle?.sortOrder ?? -1) + 1;

        const imageUrl =
          catalogModel.image?.status === VehicleImageStatus.APPROVED
            ? catalogModel.image.publicUrl
            : null;

        const vehicle = await tx.vehicle.create({
          data: {
            ...(dto.id ? { id: dto.id } : {}),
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

        await this.syncService.appendChange(tx, {
          userId,
          operationId: randomUUID(),
          entityType: 'vehicle',
          entityId: vehicle.id,
          operation: 'upsert',
          payload: {
            id: vehicle.id,
            name: vehicle.name,
            brand: vehicle.brand,
            model: vehicle.model,
            year: vehicle.year,
            type: vehicle.type,
            imageUrl: vehicle.imageUrl,
            modelId: vehicle.modelId,
            sortOrder: vehicle.sortOrder,
            lastUsedAt: vehicle.lastUsedAt?.toISOString() ?? null,
            apps: [],
          },
        });

        return vehicle;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  async markUsed(userId: string, vehicleId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.syncService.lockUserStream(tx, userId);

      const result = await tx.vehicle.updateMany({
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

      const vehicle = await tx.vehicle.findFirst({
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

      await this.syncService.appendChange(tx, {
        userId,
        operationId: randomUUID(),
        entityType: 'vehicle',
        entityId: vehicle.id,
        operation: 'upsert',
        payload: {
          id: vehicle.id,
          lastUsedAt: vehicle.lastUsedAt?.toISOString() ?? null,
        },
      });

      return vehicle;
    });
  }

  async reorder(userId: string, vehicleIds: string[]) {
    if (!Array.isArray(vehicleIds) || vehicleIds.length === 0) {
      throw new BadRequestException('Vehicle order cannot be empty');
    }

    if (new Set(vehicleIds).size !== vehicleIds.length) {
      throw new BadRequestException('Duplicate vehicle IDs are not allowed');
    }

    return this.prisma.$transaction(
      async (tx) => {
        await this.syncService.lockUserStream(tx, userId);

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

        for (const [index, id] of vehicleIds.entries()) {
          await tx.vehicle.update({
            where: { id },
            data: { sortOrder: index },
          });
        }

        const vehicles = await tx.vehicle.findMany({
          where: { userId },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        });

        await this.syncService.appendChange(tx, {
          userId,
          operationId: randomUUID(),
          entityType: 'vehicle',
          entityId: userId,
          operation: 'reorder',
          payload: {
            vehicleIds,
          },
        });

        return vehicles;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  async remove(userId: string, vehicleId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.syncService.lockUserStream(tx, userId);

      const vehicle = await tx.vehicle.findFirst({
        where: {
          id: vehicleId,
          userId,
        },
        select: {
          id: true,
        },
      });

      if (!vehicle) {
        throw new NotFoundException('Vehicle not found');
      }

      await tx.vehicle.delete({
        where: {
          id: vehicleId,
        },
      });

      await this.syncService.appendChange(tx, {
        userId,
        operationId: randomUUID(),
        entityType: 'vehicle',
        entityId: vehicleId,
        operation: 'delete',
        payload: {
          id: vehicleId,
        },
      });

      return {
        success: true,
        message: 'Vehicle deleted successfully',
      };
    });
  }
}
