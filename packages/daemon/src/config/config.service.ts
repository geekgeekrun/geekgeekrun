import fs from 'node:fs'
import path from 'node:path'
import { Injectable } from '@nestjs/common'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

/**
 * 配置文件的唯一写入方。
 *
 * 此前配置由 UI 主进程经 `runtime-file-utils.mjs` 直接读写 JSON，完全绕过守护进程。
 * 后果是守护进程观察不到配置变更：worker 重启或新 worker 启动时可能读到不一致的
 * 状态（UI 写了一半就崩、或两个进程同时写）。
 *
 * 这里只做"收敛通路"，**不改格式、不加 schema 校验**——写什么存什么，与现状一致。
 */

/**
 * 允许经本端点读写的文件。
 *
 * 白名单不是形式主义：`name` 来自 HTTP 路径参数，没有白名单就等于把
 * 运行时目录下的任意 JSON 暴露给任何拿到令牌的本机进程。
 * 凭据类文件（`boss-cookies.json` 等 storage 文件）**刻意不在其中**。
 */
export const ALLOWED_CONFIG_FILES = Object.freeze([
  'boss.json',
  'dingtalk.json',
  'llm.json',
  'resumes.json',
  'schedules.json'
])

export interface ConfigReadResult {
  /** 文件不存在时为 null——与"存了个 null 进去"区分不开是可接受的，调用方本就按缺省处理 */
  data: unknown
  /** 毫秒时间戳；文件不存在为 0 */
  mtime: number
}

export interface ConfigListItem {
  name: string
  mtime: number
  exists: boolean
}

/** 非法文件名。抛它的地方一律由 controller 转 400 */
export class InvalidConfigNameError extends Error {}
/** 文件存在但不是合法 JSON */
export class InvalidConfigJsonError extends Error {}

/**
 * Node 的 `JSON.parse` 不接受 BOM。
 *
 * 配置文件由应用写入时没有 BOM，但用户/外部工具用带 BOM 的 UTF-8 保存过之后，
 * 直接解析会被当成「损坏」——在 `runtime-file-utils` 里甚至会删掉文件重建。
 * 这里在读入口统一剥掉，BOM 不再影响可读性。
 */
function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

@Injectable()
export class ConfigService {
  /**
   * 配置目录每次现算，不缓存。
   *
   * 不接受构造参数——Nest 会把可选的 `string` 构造参数当成待注入的依赖
   * （`Nest can't resolve dependencies of the ConfigService (?)`）。
   * 测试要隔离目录就设 `GEEKGEEKRUN_HOME`，与本仓其它测试一致。
   */
  private get configDir(): string {
    return path.join(getRuntimeFolderPath(), 'config')
  }

  /**
   * 解析并校验文件名。
   *
   * 两道：白名单 + 路径分隔符。只靠白名单也够，但多一道显式的分隔符检查，
   * 是为了让"这里防的是路径穿越"这件事在代码里看得见——白名单将来可能被放宽。
   */
  private resolve(name: string): string {
    if (typeof name !== 'string' || name === '') {
      throw new InvalidConfigNameError('config name is required')
    }
    if (name.includes('/') || name.includes('\\') || name.includes('..')) {
      throw new InvalidConfigNameError(`illegal config name: ${name}`)
    }
    if (!ALLOWED_CONFIG_FILES.includes(name)) {
      throw new InvalidConfigNameError(
        `config "${name}" is not allowed; expected one of: ${ALLOWED_CONFIG_FILES.join(', ')}`
      )
    }
    return path.join(this.configDir, name)
  }

  get(name: string): ConfigReadResult {
    const file = this.resolve(name)
    let raw: string
    try {
      raw = fs.readFileSync(file, 'utf-8')
    } catch {
      return { data: null, mtime: 0 }
    }
    try {
      return { data: JSON.parse(stripBom(raw)), mtime: fs.statSync(file).mtimeMs }
    } catch {
      throw new InvalidConfigJsonError(`config "${name}" is not valid JSON`)
    }
  }

  /**
   * 原子写入：先写同目录临时文件，再 rename。
   *
   * 直接覆写会在"写了一半就崩"时留下半截 JSON——而配置文件一旦坏掉，
   * 下次启动就读不出来。rename 在同一文件系统上是原子的，读者要么看到旧的、
   * 要么看到新的，不会看到半截。
   */
  set(name: string, data: unknown): { mtime: number } {
    const file = this.resolve(name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8')
    fs.renameSync(tmp, file)
    return { mtime: fs.statSync(file).mtimeMs }
  }

  list(): ConfigListItem[] {
    return ALLOWED_CONFIG_FILES.map((name) => {
      try {
        const st = fs.statSync(path.join(this.configDir, name))
        return { name, mtime: st.mtimeMs, exists: true }
      } catch {
        return { name, mtime: 0, exists: false }
      }
    })
  }
}
