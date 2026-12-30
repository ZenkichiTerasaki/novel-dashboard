import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

interface RequestWithClientIp {
  ip?: string;
  ips?: string[];
  socket?: {
    remoteAddress?: string;
  };
}

/**
 * リバースプロキシ（AWS ALB 等）経由でも偽装されにくいクライアント IP を取得する ThrottlerGuard。
 *
 * デフォルトの ThrottlerGuard は `req.ips[0]` を優先するため、クライアントが任意の
 * `X-Forwarded-For` ヘッダーを付与してレート制限を回避できる場合がある。
 * Express の `trust proxy`（ホップ数指定）によって算出される `req.ip` を優先することで、
 * 信頼するプロキシが付与した実クライアント IP に基づいて制限する。
 */
@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, unknown>): Promise<string> {
    const typedReq = req as RequestWithClientIp;
    const ip =
      (typeof typedReq.ip === 'string' && typedReq.ip.trim()) ||
      (typeof typedReq.socket?.remoteAddress === 'string' &&
        typedReq.socket.remoteAddress.trim()) ||
      'unknown';

    return Promise.resolve(ip);
  }
}
