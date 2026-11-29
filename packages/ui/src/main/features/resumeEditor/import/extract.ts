import { nativeImage } from 'electron'
import {
  MAX_IMPORT_IMAGE_COUNT,
  ResumeImportError,
  assertResumeFilesAcceptable,
  decodeMarkdown,
  extensionOf,
  extractDocxText,
  extractPdfText,
  extractPptxText,
  isImageResumeFile,
  truncateImportText
} from './extract-text'

export interface ResumeImportFilePayload {
  name: string
  bytes: Uint8Array
}

export interface ExtractedResumeInput {
  fileNames: string[]
  texts: Array<{ name: string; text: string }>
  imageUrls: string[]
  warnings: string[]
}

const IMAGE_MAX_EDGE = 1600

/** 图片统一转成 PNG data URL，并把最长边缩到 1600px 控制 token */
export function toImageDataUrl(bytes: Uint8Array): string {
  const image = nativeImage.createFromBuffer(Buffer.from(bytes))
  if (image.isEmpty()) {
    throw new ResumeImportError('IMAGE_INVALID', '无法识别图片内容')
  }
  const { width, height } = image.getSize()
  const longest = Math.max(width, height)
  const resized =
    longest > IMAGE_MAX_EDGE
      ? image.resize({
          width: Math.round((width * IMAGE_MAX_EDGE) / longest),
          height: Math.round((height * IMAGE_MAX_EDGE) / longest)
        })
      : image
  return `data:image/png;base64,${resized.toPNG().toString('base64')}`
}

export async function extractResumeInputs(
  files: ResumeImportFilePayload[]
): Promise<ExtractedResumeInput> {
  assertResumeFilesAcceptable(files)
  const texts: Array<{ name: string; text: string }> = []
  const imageUrls: string[] = []
  const warnings: string[] = []

  for (const file of files) {
    const ext = extensionOf(file.name)
    try {
      if (ext === '.md' || ext === '.markdown') {
        const text = decodeMarkdown(file.bytes)
        if (text) texts.push({ name: file.name, text })
        else warnings.push(`${file.name} 没有可提取的文字`)
        continue
      }
      if (ext === '.docx') {
        const text = await extractDocxText(file.bytes)
        if (text) texts.push({ name: file.name, text })
        else warnings.push(`${file.name} 没有可提取的文字`)
        continue
      }
      if (ext === '.pptx') {
        const text = await extractPptxText(file.bytes)
        if (text) texts.push({ name: file.name, text })
        else warnings.push(`${file.name} 没有可提取的文字`)
        continue
      }
      if (ext === '.pdf') {
        const text = await extractPdfText(file.bytes)
        texts.push({ name: file.name, text })
        continue
      }
      if (isImageResumeFile(file.name)) {
        if (imageUrls.length >= MAX_IMPORT_IMAGE_COUNT) {
          warnings.push(`最多解析 ${MAX_IMPORT_IMAGE_COUNT} 张图片，已忽略 ${file.name}`)
          continue
        }
        imageUrls.push(toImageDataUrl(file.bytes))
        continue
      }
    } catch (err) {
      // 单个文件抽取失败只跳过并提示；全部失败时下面统一报 NO_CONTENT
      const message = err instanceof Error ? err.message : String(err)
      warnings.push(`${file.name} 无法解析：${message}`)
    }
  }

  const { texts: clippedTexts, truncated } = truncateImportText(texts)
  if (truncated) warnings.push('文本超出上限，已截断后交给模型')
  if (!clippedTexts.length && !imageUrls.length) {
    throw new ResumeImportError(
      'NO_CONTENT',
      '没有从文件中提取到可用内容；扫描件 PDF 请导出为 PNG/JPEG 后再导入'
    )
  }

  return {
    fileNames: files.map((file) => file.name),
    texts: clippedTexts,
    imageUrls,
    warnings
  }
}
