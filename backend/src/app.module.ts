import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AssetModule } from './asset/asset.module';
import { AuthModule } from './auth/auth.module';
import { ClientIpThrottlerGuard } from './common/client-ip-throttler.guard';
import { EventModule } from './event/event.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProjectModule } from './project/project.module';
import { ScenarioModule } from './scenario/scenario.module';
import { UserModule } from './user/user.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ThrottlerModule.forRoot({
      errorMessage:
        'リクエスト回数が上限を超えました。しばらく時間をおいてから再度お試しください。',
      throttlers: [
        {
          name: 'short',
          ttl: 60_000,
          limit: 120,
        },
        {
          name: 'long',
          ttl: 900_000,
          limit: 1500,
        },
      ],
    }),
    PrismaModule,
    ProjectModule,
    ScenarioModule,
    EventModule,
    UserModule,
    AuthModule,
    AssetModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ClientIpThrottlerGuard,
    },
  ],
})
export class AppModule {}
