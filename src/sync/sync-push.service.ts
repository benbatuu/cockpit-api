import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import { Prisma, VehicleImageStatus } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { SyncService } from './sync.service';
import { SyncPushOperationDto } from './dto/sync-push.dto';

type PushResult = {
  operationId: string;
  status: 'success' | 'failed';
  result?: unknown;
  error?: {
    code: string;
    message: string;
  };
};

@Injectable()
export class SyncPushService {
  private readonly SLOT_COUNT = 6;
  private readonly logger = new Logger(SyncPushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly syncService: SyncService,
  ) {}

  async push(userId: string, operations: SyncPushOperationDto[]) {
    const results: PushResult[] = [];

    for (const operation of operations) {
      try {
        const result = await this.processOperation(userId, operation);

        results.push({
          operationId: operation.operationId,
          status: 'success',
          result,
        });
      } catch (error) {
        this.logger.error(
          `Sync operation failed: ${operation.operationId}`,
          error instanceof Error ? error.stack : String(error),
        );

        results.push({
          operationId: operation.operationId,
          status: 'failed',
          error: this.toError(error),
        });
      }
    }

    return {
      results,
      successful: results.filter((item) => item.status === 'success').length,
      failed: results.filter((item) => item.status === 'failed').length,
    };
  }

  private async processOperation(
    userId: string,
    operation: SyncPushOperationDto,
  ): Promise<unknown> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.syncService.lockUserStream(tx, userId);

        const existing = await tx.syncOperation.findUnique({
          where: {
            userId_operationId: {
              userId,
              operationId: operation.operationId,
            },
          },
        });

        if (existing) {
          const sameRequest =
            existing.entityType === operation.entityType &&
            existing.entityId === operation.entityId &&
            existing.operation === operation.operation &&
            JSON.stringify(existing.payload) ===
              JSON.stringify(operation.payload);

          if (!sameRequest) {
            throw new ConflictException(
              'Operation ID was already used with a different payload',
            );
          }

          if (existing.processedAt === null) {
            throw new ConflictException(
              'Operation exists but has not been completed',
            );
          }

          return existing.result;
        }

        await tx.syncOperation.create({
          data: {
            userId,
            operationId: operation.operationId,
            entityType: operation.entityType,
            entityId: operation.entityId,
            operation: operation.operation,
            payload: operation.payload as Prisma.InputJsonValue,
          },
        });

        const result = await this.applyOperation(tx, userId, operation);

        const resultJson = JSON.parse(
          JSON.stringify(result),
        ) as Prisma.InputJsonValue;

        await tx.syncChange.create({
          data: {
            userId,
            operationId: operation.operationId,
            changeIndex: 0,
            entityType: operation.entityType,
            entityId: operation.entityId,
            operation: this.toChangeOperation(operation.operation),
            payload: resultJson,
          },
        });

        await tx.syncOperation.update({
          where: {
            userId_operationId: {
              userId,
              operationId: operation.operationId,
            },
          },
          data: {
            result: resultJson,
            processedAt: new Date(),
          },
        });

        return result;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }

  private async applyOperation(
    tx: Prisma.TransactionClient,
    userId: string,
    operation: SyncPushOperationDto,
  ): Promise<unknown> {
    const payload = operation.payload;

    if (operation.entityType === 'vehicle') {
      switch (operation.operation) {
        case 'create':
        case 'upsert':
          return this.createVehicle(tx, userId, operation);

        case 'delete':
          return this.deleteVehicle(tx, userId, operation);

        case 'reorder':
          return this.reorderVehicles(tx, userId, payload);

        case 'select':
          return this.selectVehicle(tx, userId, operation);

        default:
          throw new BadRequestException('Unsupported vehicle operation');
      }
    }

    if (operation.entityType === 'vehicle_app') {
      switch (operation.operation) {
        case 'create':
        case 'upsert':
          return this.createVehicleApp(tx, userId, operation);

        case 'delete':
          return this.deleteVehicleApp(tx, userId, operation);

        case 'replace':
          return this.replaceVehicleApp(tx, userId, operation);

        case 'reorder':
          return this.reorderVehicleApps(tx, userId, payload);

        default:
          throw new BadRequestException(
            'Unsupported vehicle application operation',
          );
      }
    }

    throw new BadRequestException('Unsupported entity type');
  }

  private async createVehicle(
    tx: Prisma.TransactionClient,
    userId: string,
    operation: SyncPushOperationDto,
  ) {
    const payload = operation.payload;
    const id = this.requiredString(payload, 'id');
    const name = this.requiredString(payload, 'name');
    const modelId = this.requiredString(payload, 'modelId');
    const year = this.optionalNumber(payload, 'year');

    if (id !== operation.entityId) {
      throw new BadRequestException('Vehicle ID does not match entityId');
    }

    const existing = await tx.vehicle.findFirst({
      where: { id },
    });

    if (existing) {
      if (existing.userId === userId) {
        throw new ConflictException(
          'Vehicle already exists but this operation was not recorded',
        );
      }

      throw new ConflictException('Vehicle ID is already in use');
    }

    const catalogModel = await tx.vehicleModel.findUnique({
      where: { id: modelId },
      include: {
        make: true,
        years: true,
        image: true,
      },
    });

    if (!catalogModel) {
      throw new NotFoundException('Vehicle model not found');
    }

    if (year !== undefined && catalogModel.years.length > 0) {
      const yearExists = catalogModel.years.some((item) => item.year === year);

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

      const available = entitlements.find(
        (item) => item.quantity > item._count.vehicles,
      );

      if (!available) {
        throw new ForbiddenException('No available vehicle entitlement');
      }

      entitlementId = available.id;
    }

    const lastVehicle = await tx.vehicle.findFirst({
      where: { userId },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });

    const imageUrl =
      catalogModel.image?.status === VehicleImageStatus.APPROVED
        ? catalogModel.image.publicUrl
        : null;

    return tx.vehicle.create({
      data: {
        id,
        userId,
        entitlementId,
        modelId: catalogModel.id,
        name: name.trim(),
        brand: catalogModel.make.name,
        model: catalogModel.name,
        year,
        type: catalogModel.make.type,
        imageUrl,
        sortOrder: (lastVehicle?.sortOrder ?? -1) + 1,
      },
      include: {
        apps: true,
      },
    });
  }

  private async deleteVehicle(
    tx: Prisma.TransactionClient,
    userId: string,
    operation: SyncPushOperationDto,
  ) {
    const vehicle = await tx.vehicle.findFirst({
      where: {
        id: operation.entityId,
        userId,
      },
      select: { id: true },
    });

    if (!vehicle) {
      return {
        id: operation.entityId,
        deleted: true,
      };
    }

    await tx.vehicle.delete({
      where: { id: operation.entityId },
    });

    return {
      id: operation.entityId,
      deleted: true,
    };
  }

  private async reorderVehicles(
    tx: Prisma.TransactionClient,
    userId: string,
    payload: Record<string, unknown>,
  ) {
    const vehicleIds = payload.vehicleIds;

    if (
      !Array.isArray(vehicleIds) ||
      vehicleIds.length === 0 ||
      vehicleIds.some((id) => typeof id !== 'string')
    ) {
      throw new BadRequestException('Invalid vehicleIds');
    }

    const ids = vehicleIds as string[];

    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Duplicate vehicle IDs');
    }

    const vehicles = await tx.vehicle.findMany({
      where: { userId },
      select: { id: true },
    });

    const existingIds = new Set(vehicles.map((item) => item.id));

    if (
      existingIds.size !== ids.length ||
      ids.some((id) => !existingIds.has(id))
    ) {
      throw new BadRequestException(
        'Vehicle order must contain every vehicle exactly once',
      );
    }

    for (const [index, id] of ids.entries()) {
      await tx.vehicle.update({
        where: { id },
        data: { sortOrder: index },
      });
    }

    return {
      vehicleIds: ids,
    };
  }

  private async selectVehicle(
    tx: Prisma.TransactionClient,
    userId: string,
    operation: SyncPushOperationDto,
  ) {
    const result = await tx.vehicle.updateMany({
      where: {
        id: operation.entityId,
        userId,
      },
      data: {
        lastUsedAt: new Date(),
      },
    });

    if (result.count === 0) {
      throw new NotFoundException('Vehicle not found');
    }

    return {
      id: operation.entityId,
      selected: true,
    };
  }

  private async createVehicleApp(
    tx: Prisma.TransactionClient,
    userId: string,
    operation: SyncPushOperationDto,
  ) {
    const payload = operation.payload;

    const id = this.requiredString(payload, 'id');
    const vehicleId = this.requiredString(payload, 'vehicleId');
    const appIdentifier = this.requiredString(payload, 'appIdentifier');
    const appName = this.requiredString(payload, 'appName');
    const slotIndex = this.requiredNumber(payload, 'slotIndex');

    if (id !== operation.entityId) {
      throw new BadRequestException('Application ID does not match entityId');
    }

    this.validateSlotIndex(slotIndex);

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

    const existingApp = await tx.vehicleApp.findFirst({
      where: {
        vehicleId,
        OR: [{ id }, { appIdentifier }, { slotIndex }],
      },
    });

    if (existingApp) {
      throw new ConflictException(
        'Application identifier, ID or slot is already in use',
      );
    }

    const count = await tx.vehicleApp.count({
      where: { vehicleId },
    });

    if (count >= this.SLOT_COUNT) {
      throw new ConflictException('All six application slots are occupied');
    }

    return tx.vehicleApp.create({
      data: {
        id,
        vehicleId,
        appIdentifier: appIdentifier.trim(),
        appName: appName.trim(),
        slotIndex,
        sortOrder: slotIndex,
        entitlementId: null,
      },
    });
  }

  private async deleteVehicleApp(
    tx: Prisma.TransactionClient,
    userId: string,
    operation: SyncPushOperationDto,
  ) {
    const vehicleId = this.requiredString(operation.payload, 'vehicleId');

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

    const app = await tx.vehicleApp.findFirst({
      where: {
        id: operation.entityId,
        vehicleId,
      },
    });

    if (!app) {
      return {
        id: operation.entityId,
        vehicleId,
        deleted: true,
      };
    }

    await tx.vehicleApp.delete({
      where: { id: app.id },
    });

    return {
      id: app.id,
      vehicleId,
      slotIndex: app.slotIndex,
      deleted: true,
    };
  }

  private async replaceVehicleApp(
    tx: Prisma.TransactionClient,
    userId: string,
    operation: SyncPushOperationDto,
  ) {
    const payload = operation.payload;
    const vehicleId = this.requiredString(payload, 'vehicleId');
    const appIdentifier = this.requiredString(payload, 'appIdentifier');
    const appName = this.requiredString(payload, 'appName');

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

    const current = await tx.vehicleApp.findFirst({
      where: {
        id: operation.entityId,
        vehicleId,
      },
    });

    if (!current) {
      throw new NotFoundException('Application not found');
    }

    const duplicate = await tx.vehicleApp.findFirst({
      where: {
        vehicleId,
        appIdentifier: appIdentifier.trim(),
        NOT: { id: current.id },
      },
    });

    if (duplicate) {
      throw new ConflictException('Application already exists');
    }

    return tx.vehicleApp.update({
      where: { id: current.id },
      data: {
        appIdentifier: appIdentifier.trim(),
        appName: appName.trim(),
      },
    });
  }

  private async reorderVehicleApps(
    tx: Prisma.TransactionClient,
    userId: string,
    payload: Record<string, unknown>,
  ) {
    const vehicleId = this.requiredString(payload, 'vehicleId');
    const rawSlots = payload.slots;

    if (!Array.isArray(rawSlots) || rawSlots.length === 0) {
      throw new BadRequestException('Invalid slot assignments');
    }

    if (rawSlots.length > this.SLOT_COUNT) {
      throw new BadRequestException('Maximum six applications');
    }

    const slots = rawSlots.map((item) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        throw new BadRequestException('Invalid slot assignment');
      }

      const value = item as Record<string, unknown>;

      if (
        typeof value.appId !== 'string' ||
        typeof value.slotIndex !== 'number' ||
        !Number.isInteger(value.slotIndex)
      ) {
        throw new BadRequestException('Invalid slot assignment');
      }

      this.validateSlotIndex(value.slotIndex);

      return {
        appId: value.appId,
        slotIndex: value.slotIndex,
      };
    });

    if (
      new Set(slots.map((item) => item.appId)).size !== slots.length ||
      new Set(slots.map((item) => item.slotIndex)).size !== slots.length
    ) {
      throw new BadRequestException('Duplicate slot assignments');
    }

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

    const existingApps = await tx.vehicleApp.findMany({
      where: { vehicleId },
      select: { id: true },
    });

    const existingIds = new Set(existingApps.map((item) => item.id));

    if (
      existingIds.size !== slots.length ||
      slots.some((item) => !existingIds.has(item.appId))
    ) {
      throw new BadRequestException(
        'Assignments must contain every existing application exactly once',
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

    return {
      vehicleId,
      slots,
    };
  }

  private validateSlotIndex(slotIndex: number) {
    if (
      !Number.isInteger(slotIndex) ||
      slotIndex < 0 ||
      slotIndex >= this.SLOT_COUNT
    ) {
      throw new BadRequestException('Slot index must be between 0 and 5');
    }
  }

  private requiredString(
    payload: Record<string, unknown>,
    key: string,
  ): string {
    const value = payload[key];

    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new BadRequestException(`Invalid or missing ${key}`);
    }

    return value;
  }

  private requiredNumber(
    payload: Record<string, unknown>,
    key: string,
  ): number {
    const value = payload[key];

    if (typeof value !== 'number' || !Number.isInteger(value)) {
      throw new BadRequestException(`Invalid or missing ${key}`);
    }

    return value;
  }

  private optionalNumber(
    payload: Record<string, unknown>,
    key: string,
  ): number | undefined {
    const value = payload[key];

    if (value === undefined || value === null) {
      return undefined;
    }

    if (typeof value !== 'number' || !Number.isInteger(value)) {
      throw new BadRequestException(`Invalid ${key}`);
    }

    if (value < 1900 || value > 2100) {
      throw new BadRequestException(`Invalid ${key}`);
    }

    return value;
  }

  private toChangeOperation(operation: string): string {
    switch (operation) {
      case 'create':
      case 'upsert':
      case 'replace':
      case 'select':
      case 'reorder':
        return operation;

      case 'delete':
        return 'delete';

      default:
        return operation;
    }
  }

  private toError(error: unknown) {
    if (
      error instanceof BadRequestException ||
      error instanceof NotFoundException ||
      error instanceof ForbiddenException ||
      error instanceof ConflictException
    ) {
      const response = error.getResponse();

      if (typeof response === 'string') {
        return {
          code: error.name,
          message: response,
        };
      }

      if (
        typeof response === 'object' &&
        response !== null &&
        'message' in response
      ) {
        const message = (response as { message: unknown }).message;

        return {
          code: error.name,
          message: Array.isArray(message)
            ? message.join(', ')
            : String(message),
        };
      }
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return {
        code: 'CONFLICT',
        message: 'A record with the same unique value already exists',
      };
    }

    return {
      code: 'SYNC_OPERATION_FAILED',
      message: 'The synchronization operation could not be applied',
    };
  }
}
