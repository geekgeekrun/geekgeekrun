import { describe, expect, it } from 'vitest'
import { classifyResumeImportError } from './import-error'

describe('classifyResumeImportError', () => {
  it('按错误码分类导入异常', () => {
    expect(classifyResumeImportError(new Error('TOO_MANY_RESUMES'))).toBe('too_many_resumes')
    expect(classifyResumeImportError(new Error('UNSUPPORTED_FILE: foo.txt'))).toBe(
      'unsupported_file'
    )
    expect(classifyResumeImportError(new Error('TOO_MANY_FILES'))).toBe('too_many_files')
    expect(classifyResumeImportError(new Error('FILE_TOO_LARGE'))).toBe('file_too_large')
    expect(classifyResumeImportError(new Error('NO_FILES'))).toBe('no_files')
    expect(classifyResumeImportError(new Error('NETWORK_ERROR: offline'))).toBe('network')
    expect(classifyResumeImportError(new Error('INVALID_RESUME_JSON'))).toBe('parse_failed')
  })

  it('未知或空错误回落 unknown', () => {
    expect(classifyResumeImportError(new Error(''))).toBe('unknown')
    expect(classifyResumeImportError(undefined)).toBe('unknown')
  })
})
