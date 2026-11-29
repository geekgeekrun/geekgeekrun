/** 简历导入的文件类型与限额；主进程抽取与渲染层选择共用同一份定义 */

export const SUPPORTED_RESUME_TEXT_EXTENSIONS = ['.md', '.markdown', '.docx', '.pptx', '.pdf']
export const SUPPORTED_RESUME_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg']
export const SUPPORTED_RESUME_EXTENSIONS = [
  ...SUPPORTED_RESUME_TEXT_EXTENSIONS,
  ...SUPPORTED_RESUME_IMAGE_EXTENSIONS
]
export const MAX_IMPORT_FILE_COUNT = 1
export const MAX_IMPORT_FILE_SIZE = 20 * 1024 * 1024
export const MAX_IMPORT_TEXT_CHARS = 60_000
export const MAX_IMPORT_IMAGE_COUNT = 1

export function extensionOf(name: string): string {
  const match = name.match(/\.[^.]+$/)
  return (match?.[0] ?? '').toLowerCase()
}

export function isSupportedResumeFile(name: string): boolean {
  return SUPPORTED_RESUME_EXTENSIONS.includes(extensionOf(name))
}

export function isImageResumeFile(name: string): boolean {
  return SUPPORTED_RESUME_IMAGE_EXTENSIONS.includes(extensionOf(name))
}

/** 导入时用第一个文件名生成别名：去扩展名、裁剪空白、限制长度 */
export function resumeAliasFromFileName(name: string, fallback: string): string {
  const base = name.replace(/\.[^.]+$/, '').trim()
  return base ? base.slice(0, 30) : fallback
}
