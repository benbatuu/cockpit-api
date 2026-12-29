
import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Post,
  Query,
  Req,
} from '@nestjs/common';

import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { SyncService } from './sync.service';
import { SyncPushService } from './sync-push.service';
import { SyncPushDto } from './dto/sync-push.dto';

@ApiTags('Sync')
@ApiBearerAuth()
@Controller('sync')
export class SyncController {
  constructor(
    private readonly syncService: SyncService,
    private readonly syncPushService: SyncPushService,
  ) {}

  @Get('pull')
  @ApiOperation({
    summary: 'Pull server changes for the authenticated user',
  })
  pull(
    @Req() req: AuthenticatedRequest,
    @Query('cursor', new DefaultValuePipe('0'))
    cursor: string,
    @Query('limit')
    limit?: string,
  ) {
    return this.syncService.pull(
      req.user.sub,
      cursor,
      limit,
    );
  }

  @Post('push')
  @ApiOperation({
    summary: 'Push offline operations for the authenticated user',
  })
  push(
    @Req() req: AuthenticatedRequest,
    @Body() dto: SyncPushDto,
  ) {
    return this.syncPushService.push(
      req.user.sub,
      dto.operations,
    );
  }
}
