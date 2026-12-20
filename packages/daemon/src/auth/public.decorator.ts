import { SetMetadata } from '@nestjs/common'

/** 标记为免令牌的端点。目前只有健康检查用到。 */
export const PUBLIC_METADATA_KEY = 'ggr:public'
export const Public = (): MethodDecorator & ClassDecorator =>
  SetMetadata(PUBLIC_METADATA_KEY, true)
