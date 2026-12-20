import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { IncomingMessage } from 'node:http'
import { authorizeRequest } from './authorize.js'
import { PUBLIC_METADATA_KEY } from './public.decorator.js'
import { DAEMON_CONTEXT, DaemonContext } from '../runtime/daemon-context.js'

@Injectable()
export class AccessGuard implements CanActivate {
  // 全部依赖显式 @Inject：不依赖 `emitDecoratorMetadata` 发射的构造参数类型，
  // 这样源码在只支持 `experimentalDecorators` 的转译器（esbuild / vitest）下同样可用。
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DAEMON_CONTEXT) private readonly ctx: DaemonContext
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_METADATA_KEY, [
      context.getHandler(),
      context.getClass()
    ])
    const request = context.switchToHttp().getRequest<IncomingMessage>()
    const result = authorizeRequest(request.headers, this.ctx.token, { requireToken: !isPublic })
    if (result.ok) {
      return true
    }
    // 来源不合法即使令牌正确也拒绝——这两条是独立的门槛
    if (result.status === 403) {
      throw new ForbiddenException(result.reason)
    }
    throw new UnauthorizedException(result.reason)
  }
}
