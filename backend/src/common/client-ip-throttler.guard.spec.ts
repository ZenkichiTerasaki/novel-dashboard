import { Controller, ExecutionContext, Get, Post } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  SkipThrottle,
  Throttle,
  ThrottlerException,
  ThrottlerModule,
} from '@nestjs/throttler';
import { AppController } from '../app.controller';
import { AuthController } from '../auth/auth.controller';
import { UserController } from '../user/user.controller';
import { ClientIpThrottlerGuard } from './client-ip-throttler.guard';

@Controller('test-throttle')
class TestThrottleController {
  @Throttle({
    short: { ttl: 60_000, limit: 2 },
  })
  @Post('login')
  login() {
    return { ok: true };
  }

  @SkipThrottle({ short: true, long: true })
  @Get('health')
  health() {
    return { status: 'ok' };
  }
}

function getHandlerFn(
  controllerClass: { prototype: object },
  methodName: string,
): (...args: unknown[]) => unknown {
  const descriptor = Object.getOwnPropertyDescriptor(
    controllerClass.prototype,
    methodName,
  );
  return descriptor?.value as (...args: unknown[]) => unknown;
}

function createMockHttpContext(
  controllerClass: new (...args: unknown[]) => unknown,
  handler: (...args: unknown[]) => unknown,
  req: Record<string, unknown>,
): ExecutionContext {
  const headers: Record<string, string> = {};
  const res = {
    header: jest.fn((key: string, value: string) => {
      headers[key] = value;
    }),
    setHeader: jest.fn((key: string, value: string) => {
      headers[key] = value;
    }),
  };

  return {
    getType: () => 'http',
    getClass: () => controllerClass,
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
      getNext: () => undefined,
    }),
  } as unknown as ExecutionContext;
}

describe('ClientIpThrottlerGuard', () => {
  describe('getTracker', () => {
    it('prefers req.ip over spoofable req.ips[0]', async () => {
      const guard = Object.create(
        ClientIpThrottlerGuard.prototype,
      ) as ClientIpThrottlerGuard & {
        getTracker(req: Record<string, unknown>): Promise<string>;
      };

      const tracker = await guard.getTracker({
        ip: '203.0.113.10',
        ips: ['1.2.3.4', '203.0.113.10'],
        socket: { remoteAddress: '10.0.0.1' },
      });

      expect(tracker).toBe('203.0.113.10');
    });

    it('falls back to socket.remoteAddress and then unknown', async () => {
      const guard = Object.create(
        ClientIpThrottlerGuard.prototype,
      ) as ClientIpThrottlerGuard & {
        getTracker(req: Record<string, unknown>): Promise<string>;
      };

      expect(
        await guard.getTracker({ socket: { remoteAddress: '198.51.100.5' } }),
      ).toBe('198.51.100.5');
      expect(await guard.getTracker({})).toBe('unknown');
    });
  });

  describe('canActivate', () => {
    let guard: ClientIpThrottlerGuard;

    beforeEach(async () => {
      const moduleRef: TestingModule = await Test.createTestingModule({
        imports: [
          ThrottlerModule.forRoot({
            errorMessage:
              'リクエスト回数が上限を超えました。しばらく時間をおいてから再度お試しください。',
            throttlers: [
              {
                name: 'short',
                ttl: 60_000,
                limit: 2,
              },
              {
                name: 'long',
                ttl: 900_000,
                limit: 3,
              },
            ],
          }),
        ],
        providers: [ClientIpThrottlerGuard],
      }).compile();

      guard = moduleRef.get(ClientIpThrottlerGuard);
      await guard.onModuleInit();
    });

    it('blocks requests exceeding limit even when req.ips[0] is spoofed', async () => {
      const loginHandler = getHandlerFn(TestThrottleController, 'login');

      await expect(
        guard.canActivate(
          createMockHttpContext(TestThrottleController, loginHandler, {
            ip: '203.0.113.50',
            ips: ['1.1.1.1', '203.0.113.50'],
            headers: {},
          }),
        ),
      ).resolves.toBe(true);

      await expect(
        guard.canActivate(
          createMockHttpContext(TestThrottleController, loginHandler, {
            ip: '203.0.113.50',
            ips: ['2.2.2.2', '203.0.113.50'],
            headers: {},
          }),
        ),
      ).resolves.toBe(true);

      await expect(
        guard.canActivate(
          createMockHttpContext(TestThrottleController, loginHandler, {
            ip: '203.0.113.50',
            ips: ['3.3.3.3', '203.0.113.50'],
            headers: {},
          }),
        ),
      ).rejects.toThrow(ThrottlerException);

      // 別のクライアント IP は制限対象外で通ること
      await expect(
        guard.canActivate(
          createMockHttpContext(TestThrottleController, loginHandler, {
            ip: '203.0.113.99',
            ips: ['203.0.113.99'],
            headers: {},
          }),
        ),
      ).resolves.toBe(true);
    });

    it('skips throttling for @SkipThrottle() endpoints', async () => {
      const healthHandler = getHandlerFn(TestThrottleController, 'health');

      for (let i = 0; i < 5; i++) {
        await expect(
          guard.canActivate(
            createMockHttpContext(TestThrottleController, healthHandler, {
              ip: '203.0.113.50',
              headers: {},
            }),
          ),
        ).resolves.toBe(true);
      }
    });

    it('verifies throttle metadata on AuthController.login, UserController.create, and AppController.health', () => {
      const authLogin = getHandlerFn(AuthController, 'login');
      const userCreate = getHandlerFn(UserController, 'create');
      const appHealth = getHandlerFn(AppController, 'health');

      expect(Reflect.getMetadata('THROTTLER:LIMITshort', authLogin)).toBe(10);
      expect(Reflect.getMetadata('THROTTLER:LIMITlong', authLogin)).toBe(30);
      expect(Reflect.getMetadata('THROTTLER:LIMITshort', userCreate)).toBe(5);
      expect(Reflect.getMetadata('THROTTLER:LIMITlong', userCreate)).toBe(15);
      expect(Reflect.getMetadata('THROTTLER:SKIPshort', appHealth)).toBe(true);
      expect(Reflect.getMetadata('THROTTLER:SKIPlong', appHealth)).toBe(true);
    });
  });
});
