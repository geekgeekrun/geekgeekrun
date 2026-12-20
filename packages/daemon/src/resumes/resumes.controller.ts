import { randomUUID } from 'node:crypto'
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Inject,
  Post
} from '@nestjs/common'
import { normalizeImportedResume } from '@geekgeekrun/geek-auto-start-chat-with-boss/resume-import.mjs'
import { ConfigService, InvalidConfigJsonError } from '../config/config.service.js'

const MAX_RESUMES = 20
const MAX_ALIAS_LENGTH = 30

interface IncomingResume {
  alias?: unknown
  content?: unknown
  enabled?: unknown
}

export interface ImportResumesBody {
  resumes?: unknown
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

type NormalizedContent = ReturnType<typeof normalizeImportedResume>

function contentKey(content: NormalizedContent): string {
  return stableStringify(content)
}

function existingContentKey(entry: unknown): string | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
  const content = (entry as { content?: unknown }).content
  if (!content || typeof content !== 'object' || Array.isArray(content)) return null
  try {
    return contentKey(normalizeImportedResume(JSON.stringify(content)))
  } catch {
    return null
  }
}

/**
 * `POST /api/resumes` —— Agent 解析完简历后的批量导入入口。
 *
 * 语义：以本次上传为准。
 * - 本次简历启用；与库里已有简历内容完全一致时直接启用那条，不再追加重复项。
 * - 其余历史简历全部停用（保留条目与内容，用户仍可在简历维护里手动启用）。
 *
 * 只写不回读：响应只返回元数据，不返回任何简历正文。
 */
@Controller('api/resumes')
export class ResumesController {
  private broadcast: (msg: unknown) => void = () => {}

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  setBroadcast(fn: (msg: unknown) => void): void {
    this.broadcast = fn
  }

  @Post()
  import(@Body() body: ImportResumesBody = {}) {
    if (!Array.isArray(body.resumes) || body.resumes.length === 0) {
      throw new BadRequestException('resumes must be a non-empty array')
    }

    const incoming = body.resumes.map((item, index) => this.normalizeIncoming(item, index))

    let current: unknown[]
    try {
      const { data } = this.config.get('resumes.json')
      if (data === null) {
        current = []
      } else if (Array.isArray(data)) {
        current = data
      } else {
        throw new ConflictException({
          code: 'RESUME_FILE_CORRUPT',
          message: 'resumes.json 不是数组，已保留原文件'
        })
      }
    } catch (err) {
      if (err instanceof ConflictException) throw err
      if (err instanceof InvalidConfigJsonError) {
        throw new ConflictException({
          code: 'RESUME_FILE_CORRUPT',
          message: 'resumes.json 不是合法 JSON，已保留原文件'
        })
      }
      throw err
    }

    const existingKeyToIndex = new Map<string, number>()
    current.forEach((entry, index) => {
      const key = existingContentKey(entry)
      if (key && !existingKeyToIndex.has(key)) {
        existingKeyToIndex.set(key, index)
      }
    })

    const matchedExisting = new Set<number>()
    const additions: Array<Record<string, unknown>> = []
    const addedKeyToIndex = new Map<string, number>()
    const now = Date.now()
    const results: Array<{
      id?: unknown
      alias: string
      enabled: boolean
      schemaVersion: number
      reused: boolean
    }> = []

    for (const item of incoming) {
      const key = contentKey(item.content)
      const reusedExistingIndex = existingKeyToIndex.get(key)

      if (reusedExistingIndex !== undefined && !matchedExisting.has(reusedExistingIndex)) {
        const entry = current[reusedExistingIndex] as Record<string, unknown>
        entry.enabled = item.enabled
        matchedExisting.add(reusedExistingIndex)
        results.push({
          id: entry.id,
          alias: typeof entry.alias === 'string' ? entry.alias : String(entry.name ?? ''),
          enabled: item.enabled,
          schemaVersion: typeof entry.schemaVersion === 'number' ? entry.schemaVersion : 1,
          reused: true
        })
        continue
      }

      // 同一批里重复上传同一份简历：复用本批刚追加的那条，不再重复追加
      const addedIndex = addedKeyToIndex.get(key)
      if (addedIndex !== undefined) {
        const entry = additions[addedIndex]
        entry.enabled = item.enabled
        results.push({
          id: entry.id,
          alias: String(entry.alias ?? ''),
          enabled: item.enabled,
          schemaVersion: 2,
          reused: true
        })
        continue
      }

      const alias = item.alias || `简历${current.length + additions.length + 1}`
      const entry = {
        schemaVersion: 2,
        id: `rs_${randomUUID()}`,
        alias,
        name: alias,
        enabled: item.enabled,
        content: item.content,
        createdAt: now,
        updatedAt: now,
        source: 'import' as const
      }
      addedKeyToIndex.set(key, additions.length)
      additions.push(entry)
      results.push({
        id: entry.id,
        alias,
        enabled: entry.enabled,
        schemaVersion: 2,
        reused: false
      })
    }

    if (current.length + additions.length > MAX_RESUMES) {
      throw new ConflictException({
        code: 'TOO_MANY_RESUMES',
        message: `简历库最多 ${MAX_RESUMES} 条，请先在简历维护里删除不再需要的简历`
      })
    }

    // 其余历史简历停用；保留内容，用户可在简历维护里重新启用
    let disabledExisting = 0
    current.forEach((entry, index) => {
      if (matchedExisting.has(index)) return
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        ;(entry as Record<string, unknown>).enabled = false
        disabledExisting += 1
      }
    })

    const next = [...current, ...additions]
    const { mtime } = this.config.set('resumes.json', next)
    this.broadcast({ type: 'config-updated', name: 'resumes.json', mtime })

    // 不返回 content：Agent 只能写入，不能借这个接口读取已有简历正文
    return {
      count: next.length,
      disabledExisting,
      added: results
    }
  }

  private normalizeIncoming(item: unknown, index: number) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new BadRequestException(`resumes[${index}] must be an object`)
    }
    const input = item as IncomingResume
    if (
      typeof input.content !== 'object' ||
      input.content === null ||
      Array.isArray(input.content)
    ) {
      throw new BadRequestException(`resumes[${index}].content must be a resume object`)
    }

    let content: ReturnType<typeof normalizeImportedResume>
    try {
      content = normalizeImportedResume(JSON.stringify(input.content))
    } catch (err) {
      throw new BadRequestException(
        `resumes[${index}]: ${err instanceof Error ? err.message : String(err)}`
      )
    }

    const alias = typeof input.alias === 'string' ? input.alias.trim() : ''
    if (alias.length > MAX_ALIAS_LENGTH) {
      throw new BadRequestException(
        `resumes[${index}].alias must be at most ${MAX_ALIAS_LENGTH} characters`
      )
    }

    return {
      alias,
      content,
      enabled: input.enabled !== false
    }
  }
}
