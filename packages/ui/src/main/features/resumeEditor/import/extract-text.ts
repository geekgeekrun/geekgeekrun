import JSZip from 'jszip'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import {
  MAX_IMPORT_FILE_COUNT,
  MAX_IMPORT_FILE_SIZE,
  MAX_IMPORT_IMAGE_COUNT,
  MAX_IMPORT_TEXT_CHARS,
  SUPPORTED_RESUME_EXTENSIONS,
  SUPPORTED_RESUME_IMAGE_EXTENSIONS,
  SUPPORTED_RESUME_TEXT_EXTENSIONS,
  extensionOf,
  isImageResumeFile,
  isSupportedResumeFile
} from '../../../../common/utils/resume-import'

export {
  MAX_IMPORT_FILE_COUNT,
  MAX_IMPORT_FILE_SIZE,
  MAX_IMPORT_IMAGE_COUNT,
  MAX_IMPORT_TEXT_CHARS,
  SUPPORTED_RESUME_EXTENSIONS,
  SUPPORTED_RESUME_IMAGE_EXTENSIONS,
  SUPPORTED_RESUME_TEXT_EXTENSIONS,
  extensionOf,
  isImageResumeFile,
  isSupportedResumeFile
}

/**
 * 纯文本抽取（不依赖 Electron），供导入流程与单测共用。
 *
 * - Markdown：按 UTF-8 解码
 * - DOCX：解开 `word/document.xml`，按段落取文本
 * - PPTX：按页码顺序解开 `ppt/slides/slideN.xml`，取 `<a:t>` 文本
 * - PDF：用 pdfjs 逐页取文本层；扫描件没有文本层，由调用方提示改用图片
 *
 * 不引入 OCR、不渲染 PDF——这些都会把依赖与资源占用放大一个量级。
 */

export class ResumeImportError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'ResumeImportError'
    this.code = code
  }
}

const XML_ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&amp;': '&',
  '&nbsp;': ' '
}

export function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&(lt|gt|quot|apos|amp|nbsp);/g, (entity) => XML_ENTITIES[entity] ?? entity)
}

/** 把 XML 片段转成纯文本：段落换行、制表符与换行保留，其余标签丢弃 */
export function xmlToText(xml: string): string {
  return decodeXmlEntities(
    xml
      .replace(/<w:tab\b[^>]*\/>/gi, '\t')
      .replace(/<w:br\b[^>]*\/>/gi, '\n')
      .replace(/<\/w:p>/gi, '\n')
      .replace(/<\/a:p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function decodeMarkdown(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim()
}

export async function extractDocxText(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes)
  const file = zip.file('word/document.xml')
  if (!file) throw new ResumeImportError('DOCX_NO_DOCUMENT', 'DOCX 中找不到正文')
  const xml = await file.async('string')
  return xmlToText(xml)
}

export async function extractPptxText(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes)
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const numberA = Number(a.match(/slide(\d+)\.xml$/)?.[1] ?? 0)
      const numberB = Number(b.match(/slide(\d+)\.xml$/)?.[1] ?? 0)
      return numberA - numberB
    })
  if (!slideNames.length) throw new ResumeImportError('PPTX_NO_SLIDES', 'PPTX 中找不到幻灯片')
  const slides: string[] = []
  for (const name of slideNames) {
    const file = zip.file(name)
    if (!file) continue
    const text = xmlToText(await file.async('string'))
    if (text) slides.push(text)
  }
  return slides.join('\n\n')
}

export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  // pdfjs 可能转移缓冲区，传副本避免调用方的数据被 detach
  const loadingTask = getDocument({ data: new Uint8Array(bytes) })
  const pdf = await loadingTask.promise
  const pages: string[] = []
  try {
    for (let index = 1; index <= pdf.numPages; index += 1) {
      const page = await pdf.getPage(index)
      const content = await page.getTextContent()
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .trim()
      if (text) pages.push(text)
    }
  } finally {
    await pdf.destroy()
  }
  const text = pages.join('\n\n').trim()
  if (!text) {
    throw new ResumeImportError(
      'PDF_NO_TEXT',
      'PDF 没有可提取的文字（可能是扫描件或纯图片）'
    )
  }
  return text
}

export function assertResumeFilesAcceptable(files: Array<{ name: string; bytes: Uint8Array }>) {
  if (!files.length) throw new ResumeImportError('NO_FILES', '请选择要解析的文件')
  if (files.length > MAX_IMPORT_FILE_COUNT) {
    throw new ResumeImportError(
      'TOO_MANY_FILES',
      `一次最多导入 ${MAX_IMPORT_FILE_COUNT} 个文件`
    )
  }
  for (const file of files) {
    if (!isSupportedResumeFile(file.name)) {
      throw new ResumeImportError(
        'UNSUPPORTED_FILE',
        `不支持的文件类型：${file.name}（支持 PDF、DOCX、Markdown、PPTX、PNG、JPEG）`
      )
    }
    if (file.bytes.byteLength > MAX_IMPORT_FILE_SIZE) {
      throw new ResumeImportError('FILE_TOO_LARGE', `文件过大（上限 20MB）：${file.name}`)
    }
  }
}

export function truncateImportText(texts: Array<{ name: string; text: string }>) {
  let total = 0
  const result: Array<{ name: string; text: string }> = []
  let truncated = false
  for (const item of texts) {
    const remaining = MAX_IMPORT_TEXT_CHARS - total
    if (remaining <= 0) {
      truncated = true
      break
    }
    const text = item.text.slice(0, remaining)
    if (text.length < item.text.length) truncated = true
    result.push({ name: item.name, text })
    total += text.length
  }
  return { texts: result, truncated }
}
