import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { createHash, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';

export interface RegistrationConfig {
  enabled: boolean;
  inviteCodeRequired: boolean;
}

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  getRegistrationConfig(): RegistrationConfig {
    const rawEnabled = this.configService
      .get<string>('REGISTRATION_ENABLED')
      ?.trim()
      .toLowerCase();

    let enabled: boolean;
    if (rawEnabled === 'true') {
      enabled = true;
    } else if (rawEnabled === 'false') {
      enabled = false;
    } else {
      // 本番環境では未設定時に安全側（登録停止）へ倒す
      enabled = this.configService.get<string>('NODE_ENV') !== 'production';
    }

    const expectedInviteCode = this.getExpectedInviteCode();

    return {
      enabled,
      inviteCodeRequired: expectedInviteCode.length > 0,
    };
  }

  private getExpectedInviteCode(): string {
    return (
      this.configService.get<string>('REGISTRATION_INVITE_CODE')?.trim() ?? ''
    );
  }

  private isValidInviteCode(
    provided: string | undefined,
    expected: string,
  ): boolean {
    const normalizedProvided = provided?.trim() ?? '';
    if (!normalizedProvided) {
      return false;
    }

    const providedHash = createHash('sha256')
      .update(normalizedProvided, 'utf8')
      .digest();
    const expectedHash = createHash('sha256').update(expected, 'utf8').digest();

    return timingSafeEqual(providedHash, expectedHash);
  }

  async create(dto: CreateUserDto) {
    const { enabled, inviteCodeRequired } = this.getRegistrationConfig();

    if (!enabled) {
      throw new ForbiddenException(
        '現在、新規アカウント登録は停止しています。',
      );
    }

    if (inviteCodeRequired) {
      const expectedInviteCode = this.getExpectedInviteCode();
      if (!this.isValidInviteCode(dto.inviteCode, expectedInviteCode)) {
        throw new ForbiddenException('招待コードが正しくありません。');
      }
    }

    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('このメールアドレスは既に登録されています。');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    return this.prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email,
        password: hashedPassword,
      },
      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async findByEmail(email: string) {
    return this.prisma.user.findUnique({
      where: {
        email,
      },
    });
  }
}
