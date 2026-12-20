/**
 * Vite marks the entry script and stylesheet `crossorigin`, which makes Chromium fetch them as CORS
 * requests. On `file://` (the installer's WebView2 page and the packaged app's iframe) that is blocked,
 * so the stylesheet never applies. The module script is blocked either way and the legacy fallback
 * loads the JS; removing the attribute is what lets the CSS load. IE ignores the attribute, so this
 * only affects the Chromium/file:// path.
 */
import fs from 'node:fs'
import path from 'node:path'

const file = path.resolve(process.cwd(), 'dist/page.html')
const html = fs.readFileSync(file, 'utf8')
const fixed = html.replace(/\s+crossorigin(?=[\s>])/g, '')
if (fixed !== html) {
  fs.writeFileSync(file, fixed)
  console.log('[landing-page] removed crossorigin attributes for file:// loading')
}
