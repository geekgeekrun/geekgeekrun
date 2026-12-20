/**
 * 校验 landing-page 的构建产物适合安装器（IE11 + file://）与首启 iframe 使用。
 *
 * 安装器会把 dist/ 整体解压到 $PLUGINSDIR\agreement\，因此 page.html 只能引用同目录下的
 * 相对资源；IE11 又要求 X-UA-Compatible 与 Mark-of-the-Web 注释，并且必须存在 nomodule
 * 分支。任一条不满足都在构建期失败，而不是等到用户点到「同意」才发现白屏。
 */
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.cwd(), 'dist')
const pagePath = path.join(root, 'page.html')
const html = fs.readFileSync(pagePath, 'utf8')
const problems = []
const check = (ok, message) => {
  if (!ok) problems.push(message)
}

check(
  html.includes('data-geekgeekrun-landing-page="term-of-use"'),
  '缺少 data-geekgeekrun-landing-page 标记（安装器冒烟测试靠它确认页面来自本包）'
)
check(/http-equiv=["']X-UA-Compatible["']/i.test(html), '缺少 IE=edge 的 X-UA-Compatible')
check(/saved from url=\(0014\)about:internet/.test(html), '缺少 Mark-of-the-Web 注释')
check(/nomodule/.test(html), '缺少 nomodule 分支（IE11 需要）')
check(/\btype=["']module["']/.test(html), '缺少现代浏览器分支（type=module）')
check(!/\scrossorigin(?=[\s>])/i.test(html), '仍带 crossorigin：file:// 下样式会被 CORS 拦住')

const refs = []
const tagPattern = /<(script|link)\b([^>]*)>/gi
let m
while ((m = tagPattern.exec(html)) !== null) {
  const attrs = m[2]
  const ref = /\b(?:src|href)=["']([^"']+)["']/i.exec(attrs)
  if (ref) refs.push(ref[1])
}
for (const ref of refs) {
  check(!/^https?:|^\/\//i.test(ref), `引用了网络资源：${ref}`)
  check(!ref.startsWith('/'), `引用了绝对路径资源：${ref}`)
  const resolved = path.resolve(root, ref.replace(/^\.\//, ''))
  check(fs.existsSync(resolved), `引用的资源不存在：${ref}`)
}
check(refs.length > 0, 'page.html 没有任何脚本/样式引用，构建可能未完成')

const files = fs.readdirSync(root).filter((name) => name !== 'page.html')
console.log(`[landing-page] dist/page.html ${Math.round(Buffer.byteLength(html) / 1024)} KB，附带 ${files.length} 个资源文件`)

if (problems.length) {
  for (const p of problems) console.error(`[landing-page] ${p}`)
  process.exitCode = 1
}
