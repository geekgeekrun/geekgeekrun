import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import {
  ResumeImportError,
  assertResumeFilesAcceptable,
  decodeMarkdown,
  decodeXmlEntities,
  extractDocxText,
  extractPdfText,
  extractPptxText,
  truncateImportText,
  xmlToText
} from './extract-text'

async function makeZip(files: Record<string, string>): Promise<Uint8Array> {
  const zip = new JSZip()
  for (const [name, content] of Object.entries(files)) zip.file(name, content)
  return zip.generateAsync({ type: 'uint8array' })
}

const docxXml = `<w:document><w:body>
<w:p><w:r><w:t>中科软</w:t></w:r></w:p>
<w:p><w:r><w:t>负责病案系统</w:t></w:r><w:r><w:t>开发</w:t></w:r></w:p>
</w:body></w:document>`

const pptxXml = `<p:sld><p:cSld><p:spTree>
<a:p><a:r><a:t>第一页</a:t></a:r></a:p>
<a:p><a:r><a:t>项目经历</a:t></a:r></a:p>
</p:spTree></p:cSld></p:sld>`

/** 生成一个最小可解析的 PDF（单页、一行文本） */
function makeTinyPdf(text: string): Uint8Array {
  const stream = `BT /F1 18 Tf 20 100 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, index) => {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
  })
  const xrefStart = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  offsets.forEach((offset) => {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  })
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`
  return new TextEncoder().encode(pdf)
}

describe('extract-text XML', () => {
  it('解码 XML 实体与数字引用', () => {
    expect(decodeXmlEntities('&lt;a&gt; &amp; &#39;x&#39; &#x4e2d;')).toBe("<a> & 'x' 中")
  })

  it('段落换行、标签丢弃、空行压缩', () => {
    expect(xmlToText('<w:p><w:r><w:t>第一段</w:t></w:r></w:p><w:p><w:r><w:t>第二段</w:t></w:r></w:p>')).toBe(
      '第一段\n第二段'
    )
  })
})

describe('extract-text 文件类型', () => {
  it('Markdown 按 UTF-8 解码', () => {
    const bytes = new TextEncoder().encode('# 张三\n前端工程师')
    expect(decodeMarkdown(bytes)).toBe('# 张三\n前端工程师')
  })

  it('DOCX 取正文段落', async () => {
    const bytes = await makeZip({ 'word/document.xml': docxXml })
    const text = await extractDocxText(bytes)
    expect(text).toContain('中科软')
    expect(text).toContain('负责病案系统开发')
  })

  it('PPTX 按页码顺序取文本', async () => {
    const bytes = await makeZip({
      'ppt/slides/slide2.xml': pptxXml.replace('第一页', '第二页'),
      'ppt/slides/slide1.xml': pptxXml
    })
    const text = await extractPptxText(bytes)
    expect(text.indexOf('第一页')).toBeLessThan(text.indexOf('第二页'))
    expect(text).toContain('项目经历')
  })

  it('PDF 抽取文本层', async () => {
    const text = await extractPdfText(makeTinyPdf('Hello Resume'))
    expect(text).toContain('Hello Resume')
  })

  it('没有文本层的 PDF 报 PDF_NO_TEXT', async () => {
    const bytes = makeTinyPdf('')
    await expect(extractPdfText(bytes)).rejects.toMatchObject({ code: 'PDF_NO_TEXT' })
  })
})

describe('extract-text 校验与截断', () => {
  const file = (name: string, size = 4) => ({ name, bytes: new Uint8Array(size) })

  it('拒绝不支持的类型', () => {
    expect(() => assertResumeFilesAcceptable([file('a.doc')])).toThrow(ResumeImportError)
  })

  it('一次只能导入一个文件', () => {
    expect(() => assertResumeFilesAcceptable([file('a.md'), file('b.md')])).toThrow(
      '一次最多导入 1 个文件'
    )
  })

  it('拒绝超过 20MB 的文件', () => {
    const big = { name: 'big.pdf', bytes: { byteLength: 20 * 1024 * 1024 + 1 } as Uint8Array }
    expect(() => assertResumeFilesAcceptable([big])).toThrow('文件过大')
  })

  it('超过总字数时截断并标记', () => {
    const { texts, truncated } = truncateImportText([
      { name: 'a.md', text: 'x'.repeat(40000) },
      { name: 'b.md', text: 'y'.repeat(40000) }
    ])
    expect(truncated).toBe(true)
    expect(texts).toHaveLength(2)
    expect(texts[1].text.length).toBe(20000)
  })
})
