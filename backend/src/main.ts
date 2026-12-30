import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);

  // ALB 等のリバースプロキシ経由時に req.ip で実クライアント IP を取得するための設定
  // 数値指定にすることで X-Forwarded-For の先頭偽装によるレート制限回避を防ぐ
  const rawTrustProxy = config.get<string>('TRUST_PROXY')?.trim().toLowerCase();
  if (rawTrustProxy === 'false' || rawTrustProxy === '0') {
    app.set('trust proxy', false);
  } else if (rawTrustProxy && /^\d+$/.test(rawTrustProxy)) {
    app.set('trust proxy', Number(rawTrustProxy));
  } else {
    app.set('trust proxy', 1);
  }

  const corsOrigin =
    config.get<string>('CORS_ORIGIN') || 'http://localhost:3001';

  app.enableCors({
    origin: corsOrigin.split(',').map((o) => o.trim()),
    credentials: true,
  });

  // 基本的なセキュリティレスポンスヘッダーを付与
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  await app.listen(config.get<number>('PORT') ?? 3000);
}
bootstrap();
