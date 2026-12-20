import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import { ANALYTICS_SCENES } from '../../../../common/analyticsEvents'

/** OOBE 渲染层新增事件统一携带 scene: 'oobe'。 */
export function oobeGtag(name: string, params: Record<string, any> = {}): void {
  return baseGtagRenderer(name, {
    scene: ANALYTICS_SCENES.oobe,
    ...params
  })
}
