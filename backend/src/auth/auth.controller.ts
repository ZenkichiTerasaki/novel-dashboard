import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService, type AuthenticatedUser } from './auth.service';
import { CurrentUser } from './current-user.decorator';
import { LoginDto } from './dto/login.dto';
import { SessionAuthGuard } from './session-auth.guard';
import {
  SESSION_COOKIE_NAME,
  type CookieSameSite,
  type SessionCookieConfig,
  getSessionCookieOptions,
  parseCookieHeader,
} from './session.constants';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  private getCookieConfig(): SessionCookieConfig {
    const cookieSecureEnv = this.configService.get<string>('COOKIE_SECURE');
    const secure =
      cookieSecureEnv !== undefined
        ? cookieSecureEnv === 'true'
        : this.configService.get<string>('NODE_ENV') === 'production';

    const rawSameSite = (
      this.configService.get<string>('COOKIE_SAME_SITE') || 'lax'
    ).toLowerCase();
    const sameSite: CookieSameSite =
      rawSameSite === 'strict' || rawSameSite === 'none' ? rawSameSite : 'lax';

    const rawDomain = this.configService.get<string>('COOKIE_DOMAIN')?.trim();
    const domain = rawDomain ? rawDomain : undefined;

    return { secure, sameSite, domain };
  }

  @Throttle({
    short: { ttl: 60_000, limit: 10 },
    long: { ttl: 900_000, limit: 30 },
  })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { rawToken, user } = await this.authService.login(
      dto.email,
      dto.password,
    );

    res.cookie(
      SESSION_COOKIE_NAME,
      rawToken,
      getSessionCookieOptions(this.getCookieConfig(), true),
    );

    return { user };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = parseCookieHeader(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];

    await this.authService.logout(token);

    res.clearCookie(
      SESSION_COOKIE_NAME,
      getSessionCookieOptions(this.getCookieConfig(), false),
    );

    return { message: 'ログアウトしました。' };
  }

  @UseGuards(SessionAuthGuard)
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
    };
  }
}
