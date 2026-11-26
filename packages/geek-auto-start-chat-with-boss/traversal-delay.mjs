/**
 * 整轮遍历之间的等待时长。
 *
 * 宿主可以通过 `traversalCompleted` 钩子返回一个数字来覆盖默认值——无人值守时
 * worker 会把连续空转后的重扫放慢到 5 分钟；不定义该钩子的宿主（如 mock 验证脚本）
 * 保持原来的 20–50 秒随机。
 *
 * 只接受有限且非负的数字：钩子里返回 NaN / 负数 / 字符串都按「没有覆盖」处理，
 * 否则 `sleep(负数)` 会变成立即重扫的忙循环。
 */
export function resolveTraversalDelay(traversalResults, random = Math.random) {
  if (Array.isArray(traversalResults)) {
    const overridden = traversalResults.find(
      (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0
    )
    if (typeof overridden === 'number') return overridden
  }
  return (20 + 30 * random()) * 1000
}
