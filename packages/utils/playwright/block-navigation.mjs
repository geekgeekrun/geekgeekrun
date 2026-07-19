// Playwright 版导航拦截：等价 utils/puppeteer/block-navigation.mjs。
// Puppeteer: page.setRequestInterception(true) + page.on('request', abort/continue)
// Playwright: page.route('**/*', (route, request) => route.abort()/continue())
//
// predictor 收到的是 Playwright 的 request（拥有 .url() / .isNavigationRequest()
// / .frame()），与 Puppeteer 版本的 predictor 入参接口一致，便于沿用同一判定函数。
export async function blockNavigation(page, predictor = () => true) {
  console.log(`block navigation for playwright page from url ${page.url()}`)
  const mainFrame = page.mainFrame()

  const handler = async (route, request) => {
    const req = request ?? route.request()
    if (req.isNavigationRequest() && req.frame() === mainFrame && predictor(req)) {
      await route.abort('aborted')
    } else {
      try {
        await route.continue()
      } catch {
        //
      }
    }
  }

  await page.route('**/*', handler)

  return {
    dispose: async () => {
      await page.unroute('**/*', handler)
    }
  }
}
