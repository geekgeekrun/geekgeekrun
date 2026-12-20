export type ResumeImportErrorCode =
  | 'too_many_resumes'
  | 'unsupported_file'
  | 'too_many_files'
  | 'file_too_large'
  | 'no_files'
  | 'parse_failed'
  | 'network'
  | 'unknown'

/** 把简历导入异常归类为有限错误码；不上报原始错误文本或文件名。 */
export function classifyResumeImportError(err: unknown): ResumeImportErrorCode {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  if (!message.trim()) return 'unknown'
  if (message.includes('TOO_MANY_RESUMES')) return 'too_many_resumes'
  if (message.includes('UNSUPPORTED_FILE')) return 'unsupported_file'
  if (message.includes('TOO_MANY_FILES')) return 'too_many_files'
  if (message.includes('FILE_TOO_LARGE')) return 'file_too_large'
  if (message.includes('NO_FILES')) return 'no_files'
  if (/NETWORK_ERROR|ECONN|ENOTFOUND|ETIMEDOUT|fetch failed|network/i.test(message)) {
    return 'network'
  }
  return 'parse_failed'
}
