import { BadRequestException, Injectable } from '@nestjs/common';

import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const MAX_CURSOR = 9223372036854775807n;

export interface SyncPullResult {
  changes: Array<{
    cursor: string;
    operationId: string;
    changeIndex: number;
    entityType: string;
    entityId: string;
    operation: string;
    payload: Prisma.JsonValue;
    createdAt: Date;
  }>;
  nextCursor: string;
  hasMore: boolean;
}

export interface AppendSyncChangeInput {
  userId: string;
  operationId: string;
  changeIndex?: number;
  entityType: string;
  entityId: string;
  operation: string;
  payload: Prisma.InputJsonValue;
}

@Injectable()
export class SyncService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Serializes change-log writes for one user.
   *
   * The PostgreSQL transaction-level advisory lock is held until
   * the surrounding transaction commits or rolls back.
   *
   * Every transaction that writes SyncChange MUST use this lock
   * before inserting its change records.
   */
  async lockUserStream(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    await tx.$queryRaw`
    WITH lock_acquired AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))
    )
    SELECT true AS locked
    FROM lock_acquired
  `;
  }

  /**
   * Appends a change inside the caller's existing transaction.
   *
   * Do not call this with the root PrismaService. Pass the same
   * TransactionClient that performed the business mutation.
   */
  async appendChange(
    tx: Prisma.TransactionClient,
    input: AppendSyncChangeInput,
  ): Promise<string> {
    await this.lockUserStream(tx, input.userId);

    const change = await tx.syncChange.create({
      data: {
        userId: input.userId,
        operationId: input.operationId,
        changeIndex: input.changeIndex ?? 0,
        entityType: input.entityType,
        entityId: input.entityId,
        operation: input.operation,
        payload: input.payload,
      },
      select: {
        cursor: true,
      },
    });

    return change.cursor.toString();
  }

  async pull(
    userId: string,
    cursorInput: string,
    limitInput?: string,
  ): Promise<SyncPullResult> {
    if (!/^\d+$/.test(cursorInput)) {
      throw new BadRequestException('Invalid sync cursor');
    }

    let cursor: bigint;

    try {
      cursor = BigInt(cursorInput);
    } catch {
      throw new BadRequestException('Invalid sync cursor');
    }

    if (cursor > MAX_CURSOR) {
      throw new BadRequestException('Sync cursor is out of range');
    }

    const parsedLimit = limitInput === undefined ? 100 : Number(limitInput);

    if (
      !Number.isInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > 500
    ) {
      throw new BadRequestException('Limit must be between 1 and 500');
    }

    const rows = await this.prisma.syncChange.findMany({
      where: {
        userId,
        cursor: {
          gt: cursor,
        },
      },
      orderBy: {
        cursor: 'asc',
      },
      take: parsedLimit + 1,
    });

    const hasMore = rows.length > parsedLimit;
    const changes = rows.slice(0, parsedLimit);

    const nextCursor =
      changes.length > 0
        ? changes[changes.length - 1].cursor.toString()
        : cursorInput;

    return {
      changes: changes.map((change) => ({
        cursor: change.cursor.toString(),
        operationId: change.operationId,
        changeIndex: change.changeIndex,
        entityType: change.entityType,
        entityId: change.entityId,
        operation: change.operation,
        payload: change.payload,
        createdAt: change.createdAt,
      })),
      nextCursor,
      hasMore,
    };
  }
}
