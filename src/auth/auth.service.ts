import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private getRefreshTokenExpiry(): Date {
    const days = Number(
      this.configService.get('REFRESH_TOKEN_EXPIRES_DAYS', '30'),
    );

    if (!Number.isInteger(days) || days < 1) {
      throw new Error('Invalid REFRESH_TOKEN_EXPIRES_DAYS configuration');
    }

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + days);

    return expiresAt;
  }

  private async createTokens(user: { id: string; email: string }) {
    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
    });

    const refreshToken = randomBytes(48).toString('hex');

    const expiresAt = this.getRefreshTokenExpiry();

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: this.hashToken(refreshToken),
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn:
        this.configService.get<string>('JWT_EXPIRES_IN') === '7d'
          ? 604800
          : 604800,
    };
  }

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await argon2.hash(dto.password);

    let user;

    try {
      user = await this.prisma.user.create({
        data: {
          email,
          passwordHash,
        },
        select: {
          id: true,
          email: true,
          isEmailVerified: true,
          createdAt: true,
        },
      });
    } catch (error) {
      // Eş zamanlı kayıt denemelerinde unique constraint koruması.
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email is already registered');
      }

      throw error;
    }

    const tokens = await this.createTokens(user);

    return {
      user,
      ...tokens,
    };
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();

    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordMatches = await argon2.verify(
      user.passwordHash,
      dto.password,
    );

    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const tokens = await this.createTokens(user);

    return {
      user: {
        id: user.id,
        email: user.email,
        isEmailVerified: user.isEmailVerified,
        createdAt: user.createdAt,
      },
      ...tokens,
    };
  }

  async refresh(refreshToken: string) {
    const tokenHash = this.hashToken(refreshToken);

    const storedToken = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !storedToken ||
      storedToken.revokedAt ||
      storedToken.expiresAt <= new Date()
    ) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const newRefreshToken = randomBytes(48).toString('hex');
    const newTokenHash = this.hashToken(newRefreshToken);

    const expiresAt = this.getRefreshTokenExpiry();

    const result = await this.prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({
        where: {
          id: storedToken.id,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: {
          revokedAt: new Date(),
        },
      });

      if (revoked.count !== 1) {
        throw new UnauthorizedException('Refresh token already used');
      }

      await tx.refreshToken.create({
        data: {
          userId: storedToken.userId,
          tokenHash: newTokenHash,
          expiresAt,
        },
      });

      return true;
    });

    if (!result) {
      throw new UnauthorizedException('Refresh failed');
    }

    const accessToken = await this.jwtService.signAsync({
      sub: storedToken.user.id,
      email: storedToken.user.email,
    });

    return {
      accessToken,
      refreshToken: newRefreshToken,
      tokenType: 'Bearer',
      expiresIn:
        this.configService.get<string>('JWT_EXPIRES_IN') === '7d'
          ? 604800
          : 604800,
    };
  }

  async logout(refreshToken: string) {
    const tokenHash = this.hashToken(refreshToken);

    await this.prisma.refreshToken.updateMany({
      where: {
        tokenHash,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });

    return { message: 'Logged out successfully' };
  }


async deleteAccount(userId: string, password: string) {
  const user = await this.prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      passwordHash: true,
    },
  });

  if (!user) {
    throw new UnauthorizedException('User not found');
  }

  const passwordMatches = await argon2.verify(
    user.passwordHash,
    password,
  );

  if (!passwordMatches) {
    throw new UnauthorizedException('Invalid password');
  }

  const now = new Date();

  await this.prisma.$transaction(async (tx) => {
    // Kullanıcının araçlarını ve araç uygulamalarını sil.
    // VehicleApp kayıtları Vehicle ilişkisi üzerinden cascade silinir.
    await tx.vehicle.deleteMany({
      where: { userId },
    });

    // Satın alma haklarını kullanıcıdan ayır ve iptal et.
    await tx.entitlement.updateMany({
      where: { userId },
      data: {
        userId: null,
        revokedAt: now,
      },
    });

    // Satın alma geçmişini koru.
    await tx.purchase.updateMany({
      where: { userId },
      data: {
        userId: null,
      },
    });

    // Abonelik geçmişini koru.
    await tx.subscription.updateMany({
      where: { userId },
      data: {
        userId: null,
      },
    });

    // Mağaza bildirim geçmişini koru.
    await tx.storeNotification.updateMany({
      where: { userId },
      data: {
        userId: null,
      },
    });

    // Kullanıcıyı sil.
    // RefreshToken ve PasswordResetToken ilişkileri
    // Cascade ise otomatik olarak temizlenir.
    await tx.user.delete({
      where: { id: userId },
    });
  });

  return {
    message: 'Account deleted successfully',
  };
}


  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        isEmailVerified: true,
        createdAt: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    return user;
  }
}
