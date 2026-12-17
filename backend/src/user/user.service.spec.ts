import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { UserService } from './user.service';

describe('UserService', () => {
  let service: UserService;
  let prisma: {
    user: {
      findUnique: jest.Mock;
      create: jest.Mock;
    };
  };
  let env: Record<string, string | undefined>;

  beforeEach(async () => {
    env = {};
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
    };

    const configService = {
      get: jest.fn((key: string) => env[key]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getRegistrationConfig', () => {
    it('defaults to disabled in production when REGISTRATION_ENABLED is unset', () => {
      env.NODE_ENV = 'production';
      expect(service.getRegistrationConfig()).toEqual({
        enabled: false,
        inviteCodeRequired: false,
      });
    });

    it('defaults to enabled in development when REGISTRATION_ENABLED is unset', () => {
      env.NODE_ENV = 'development';
      expect(service.getRegistrationConfig()).toEqual({
        enabled: true,
        inviteCodeRequired: false,
      });
    });

    it('reflects REGISTRATION_ENABLED and REGISTRATION_INVITE_CODE', () => {
      env.NODE_ENV = 'production';
      env.REGISTRATION_ENABLED = 'true';
      env.REGISTRATION_INVITE_CODE = 'secret-code-123';
      expect(service.getRegistrationConfig()).toEqual({
        enabled: true,
        inviteCodeRequired: true,
      });
    });
  });

  describe('create', () => {
    const baseDto = {
      name: 'Alice',
      email: 'alice@example.com',
      password: 'password123',
    };

    it('rejects registration with ForbiddenException when disabled without querying DB', async () => {
      env.REGISTRATION_ENABLED = 'false';

      await expect(service.create(baseDto)).rejects.toThrow(ForbiddenException);
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('rejects registration in production when REGISTRATION_ENABLED is unset', async () => {
      env.NODE_ENV = 'production';

      await expect(service.create(baseDto)).rejects.toThrow(ForbiddenException);
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('rejects registration when invite code is required and missing or wrong', async () => {
      env.REGISTRATION_ENABLED = 'true';
      env.REGISTRATION_INVITE_CODE = 'my-secret-invite';

      await expect(service.create(baseDto)).rejects.toThrow(ForbiddenException);
      await expect(
        service.create({ ...baseDto, inviteCode: 'wrong-code' }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('creates user when enabled and invite code matches', async () => {
      env.NODE_ENV = 'production';
      env.REGISTRATION_ENABLED = 'true';
      env.REGISTRATION_INVITE_CODE = 'my-secret-invite';
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 1,
        name: baseDto.name,
        email: baseDto.email,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const created = await service.create({
        ...baseDto,
        inviteCode: ' my-secret-invite ',
      });

      expect(created.email).toBe(baseDto.email);
      expect(prisma.user.create).toHaveBeenCalledTimes(1);
    });

    it('throws ConflictException when email already exists', async () => {
      env.REGISTRATION_ENABLED = 'true';
      prisma.user.findUnique.mockResolvedValue({ id: 1 });

      await expect(service.create(baseDto)).rejects.toThrow(ConflictException);
    });
  });
});
