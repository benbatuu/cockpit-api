import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';

import { PrismaService } from '../prisma/prisma.service';
import { SyncService } from '../sync/sync.service';
import { CreateVehicleAppDto } from './dto/create-vehicle-app.dto';
import { VehicleAppSlotDto } from './dto/reorder-vehicle-apps.dto';

@Injectable()
export class VehicleAppsService {
  private readonly SLOT_COUNT = 6;

  constructor(
    private readonly prisma: PrismaService,
    private readonly syncService: SyncService,
  ) {}

  private async ensureVehicleOwnership(
    tx: Prisma.TransactionClient,
    userId: string,
    vehicleId: string,
  ) {
    const vehicle = await tx.vehicle.findFirst({
      where: {
        id: vehicleId,
        userId,
      },
      select: { id: true },
    });

    if (!vehicle) {
      throw new NotFoundException('Vehicle not found');
    }

    return vehicle;
  }

  private validateSlotIndex(
    slotIndex: number | undefined,
  ): asserts slotIndex is number {
    if (
      !Number.isInteger(slotIndex) ||
      slotIndex === undefined ||
      slotIndex < 0 ||
      slotIndex >= this.SLOT_COUNT
    ) {
      throw new BadRequestException({
        code: 'INVALID_SLOT_INDEX',
        message: 'Slot index must be between 0 and 5',
      });
    }
  }

  async findAll(userId: string, vehicleId: string) {
    const vehicle = await this.prisma.vehicle.findFirst({
      where: {
        id: vehicleId,
        userId,
      },
      select: { id: true },
    });

    if (!vehicle) {
      throw new NotFoundException('Vehicle not found');
    }

    return this.prisma.vehicleApp.findMany({
      where: { vehicleId },
      orderBy: [{ slotIndex: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async create(userId: string, vehicleId: string, dto: CreateVehicleAppDto) {
    const slotIndex = dto.slotIndex;
    this.validateSlotIndex(slotIndex);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.syncService.lockUserStream(tx, userId);
          await this.ensureVehicleOwnership(tx, userId, vehicleId);

          const appIdentifier = dto.appIdentifier.trim();
          const appName = dto.appName.trim();

          if (!appIdentifier || !appName) {
            throw new BadRequestException(
              'Application identifier and name are required',
            );
          }

          const existingApp = await tx.vehicleApp.findUnique({
            where: {
              vehicleId_appIdentifier: {
                vehicleId,
                appIdentifier,
              },
            },
          });

          if (existingApp) {
            throw new ConflictException({
              code: 'APP_ALREADY_EXISTS',
              message: 'This application is already added to the vehicle',
            });
          }

          const occupiedSlot = await tx.vehicleApp.findUnique({
            where: {
              vehicleId_slotIndex: {
                vehicleId,
                slotIndex,
              },
            },
          });

          if (occupiedSlot) {
            throw new ConflictException({
              code: 'APP_SLOT_OCCUPIED',
              message: 'This application slot is already occupied',
            });
          }

          const currentAppCount = await tx.vehicleApp.count({
            where: { vehicleId },
          });

          if (currentAppCount >= this.SLOT_COUNT) {
            throw new ConflictException({
              code: 'APP_SLOT_LIMIT_REACHED',
              message: 'All six application slots are occupied',
              maxSlots: this.SLOT_COUNT,
            });
          }

          const app = await tx.vehicleApp.create({
            data: {
              ...(dto.id ? { id: dto.id } : {}),
              vehicleId,
              appIdentifier,
              appName,
              slotIndex,
              sortOrder: slotIndex,
              entitlementId: null,
            },
          });

          await this.syncService.appendChange(tx, {
            userId,
            operationId: randomUUID(),
            entityType: 'vehicle_app',
            entityId: app.id,
            operation: 'upsert',
            payload: {
              id: app.id,
              vehicleId: app.vehicleId,
              appIdentifier: app.appIdentifier,
              appName: app.appName,
              slotIndex: app.slotIndex,
              sortOrder: app.sortOrder,
            },
          });

          return app;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          code: 'APP_SLOT_OR_IDENTIFIER_CONFLICT',
          message: 'The application or slot is already in use',
        });
      }

      throw error;
    }
  }

  async remove(userId: string, vehicleId: string, appId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.syncService.lockUserStream(tx, userId);
      await this.ensureVehicleOwnership(tx, userId, vehicleId);

      const app = await tx.vehicleApp.findFirst({
        where: {
          id: appId,
          vehicleId,
        },
      });

      if (!app) {
        throw new NotFoundException('Application not found');
      }

      await tx.vehicleApp.delete({
        where: { id: appId },
      });

      await this.syncService.appendChange(tx, {
        userId,
        operationId: randomUUID(),
        entityType: 'vehicle_app',
        entityId: appId,
        operation: 'delete',
        payload: {
          id: appId,
          vehicleId,
          slotIndex: app.slotIndex,
        },
      });

      return {
        success: true,
        message: 'Application removed successfully',
      };
    });
  }

  async reorder(userId: string, vehicleId: string, slots: VehicleAppSlotDto[]) {
    if (!Array.isArray(slots) || slots.length === 0) {
      throw new BadRequestException('Slot assignments cannot be empty');
    }

    if (slots.length > this.SLOT_COUNT) {
      throw new BadRequestException(
        'A vehicle can have at most six applications',
      );
    }

    const appIds = slots.map((item) => item.appId);
    const slotIndexes = slots.map((item) => item.slotIndex);

    if (new Set(appIds).size !== appIds.length) {
      throw new BadRequestException(
        'Duplicate application IDs are not allowed',
      );
    }

    if (new Set(slotIndexes).size !== slotIndexes.length) {
      throw new BadRequestException('Duplicate slot indexes are not allowed');
    }

    for (const slotIndex of slotIndexes) {
      this.validateSlotIndex(slotIndex);
    }

    return this.prisma.$transaction(
      async (tx) => {
        await this.syncService.lockUserStream(tx, userId);
        await this.ensureVehicleOwnership(tx, userId, vehicleId);

        const existingApps = await tx.vehicleApp.findMany({
          where: { vehicleId },
          select: { id: true },
        });

        const existingIds = new Set(existingApps.map((app) => app.id));

        if (
          existingIds.size !== slots.length ||
          appIds.some((id) => !existingIds.has(id))
        ) {
          throw new BadRequestException(
            'The request must contain every existing application exactly once',
          );
        }

        for (let index = 0; index < slots.length; index++) {
          await tx.vehicleApp.update({
            where: { id: slots[index].appId },
            data: {
              slotIndex: -(index + 1),
              sortOrder: -(index + 1),
            },
          });
        }

        for (const item of slots) {
          await tx.vehicleApp.update({
            where: { id: item.appId },
            data: {
              slotIndex: item.slotIndex,
              sortOrder: item.slotIndex,
            },
          });
        }

        const apps = await tx.vehicleApp.findMany({
          where: { vehicleId },
          orderBy: [{ slotIndex: 'asc' }, { createdAt: 'asc' }],
        });

        await this.syncService.appendChange(tx, {
          userId,
          operationId: randomUUID(),
          entityType: 'vehicle_app',
          entityId: vehicleId,
          operation: 'reorder',
          payload: {
            vehicleId,
            slots: slots.map((item) => ({
              appId: item.appId,
              slotIndex: item.slotIndex,
            })),
          },
        });

        return apps;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  async replace(
    userId: string,
    vehicleId: string,
    appId: string,
    dto: CreateVehicleAppDto,
  ) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.syncService.lockUserStream(tx, userId);
          await this.ensureVehicleOwnership(tx, userId, vehicleId);

          const currentApp = await tx.vehicleApp.findFirst({
            where: {
              id: appId,
              vehicleId,
            },
          });

          if (!currentApp) {
            throw new NotFoundException('Application not found');
          }

          const appIdentifier = dto.appIdentifier.trim();
          const appName = dto.appName.trim();

          if (!appIdentifier || !appName) {
            throw new BadRequestException(
              'Application identifier and name are required',
            );
          }

          const duplicate = await tx.vehicleApp.findFirst({
            where: {
              vehicleId,
              appIdentifier,
              NOT: { id: appId },
            },
          });

          if (duplicate) {
            throw new ConflictException({
              code: 'APP_ALREADY_EXISTS',
              message: 'This application is already added to the vehicle',
            });
          }

          const updatedApp = await tx.vehicleApp.update({
            where: { id: appId },
            data: {
              appIdentifier,
              appName,
            },
          });

          await this.syncService.appendChange(tx, {
            userId,
            operationId: randomUUID(),
            entityType: 'vehicle_app',
            entityId: updatedApp.id,
            operation: 'upsert',
            payload: {
              id: updatedApp.id,
              vehicleId: updatedApp.vehicleId,
              appIdentifier: updatedApp.appIdentifier,
              appName: updatedApp.appName,
              slotIndex: updatedApp.slotIndex,
              sortOrder: updatedApp.sortOrder,
            },
          });

          return updatedApp;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          code: 'APP_ALREADY_EXISTS',
          message: 'This application is already added to the vehicle',
        });
      }

      throw error;
    }
  }
}
