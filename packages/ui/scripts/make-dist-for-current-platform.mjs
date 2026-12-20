import builder from 'electron-builder'
import url from 'node:url'
import path from 'node:path'
import { buildTargetListMapByPlatform, osPlatformToBuildCommandMap } from './vars/os.mjs'

const __dirname = url.fileURLToPath(new URL('.', import.meta.url))

export default async function makeDistForCurrentPlatform() {
  const buildTargets = buildTargetListMapByPlatform[process.platform]
  const platformKeyForBuildParameter = osPlatformToBuildCommandMap[process.platform]
  if (!buildTargets?.length || !platformKeyForBuildParameter) {
    console.log('Cannot build for current platform')
    process.exit(1)
  }
  const buildParameter = {
    // 传配置文件路径而不是解析后的对象：electron-builder 在没拿到 configPath 时
    // 仍会自动加载 electron-builder.yml，再把对象合并上去，数组字段（extraResources）
    // 因此被重复一遍。CI（CI=true）下非 Windows 平台用硬链接复制资源，第二遍复制
    // 同一目标会 EEXIST，导致 Linux / macOS 构建失败；Windows 不用硬链接才侥幸通过。
    config: path.join(__dirname, '../electron-builder.yml')
  }
  buildParameter[platformKeyForBuildParameter] = buildTargets.map((it) => `${it}:${process.arch}`)

  return await builder.build(buildParameter)
}

makeDistForCurrentPlatform()
