import { sendToDaemon } from '../flow/OPEN_SETTING_WINDOW/connect-to-daemon'
import minimist from 'minimist'
import { requestCookieAssistant } from './ui-request-client'
import { checkCookieListFormat } from '../../common/utils/cookie'
import { sleep } from '@geekgeekrun/utils/sleep.mjs'
import {
  readStorageFile,
  writeStorageFile
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'

const runRecordId = minimist(process.argv.slice(2))['run-record-id'] ?? null
export class CookieInvalidHandlePlugin {
  apply(hooks) {
    hooks.cookieWillSet.tapPromise('CookieInvalidHandlePlugin', async ({ cookies, browser } = {}) => {
      // 模拟运行：mock 页面不需要真实登录态，跳过 cookie 格式检查与登录助手
      if (process.env.GEEKGEEKRUN_SKIP_LOGIN_CHECK === '1') return
      let isValid = checkCookieListFormat(cookies)
      while (!isValid) {
        try {
          browser && (await browser.close())
        } catch (err) {
          console.log(`close browser failed`, err)
        }
        try {
          // popup login dialog, then update login status
          //
          // 这里**不碰 Dock**。登录助手是守护进程另起的独立界面进程，自带 Dock 图标；
          // worker 自己没有窗口，不该也冒一个图标。（旧代码在这里 `dock.show()` / `hide()`，
          // 是助手还在 worker 进程内建窗时代的遗留。）
          const { exitCode } = await requestCookieAssistant()
          if (exitCode === 1) {
            throw new Error('USER_CANCELLED_LOGIN')
          }
          await sleep(2000)
          const newCookies = readStorageFile('boss-cookies.json')
          isValid = checkCookieListFormat(newCookies)
          if (isValid) {
            cookies.length = 0
            for (const cookie of newCookies) {
              cookies.push(cookie)
            }
          }
        } catch (e) {
          if (e?.message === 'USER_CANCELLED_LOGIN') {
            sendToDaemon({
              type: 'worker-to-gui-message',
              workerId: process.env.GEEKGEEKRUND_WORKER_ID,
              data: {
                type: 'prerequisite-step-by-step-check',
                step: {
                  id: 'basic-cookie-check',
                  status: 'rejected'
                },
                runRecordId
              }
            })
            throw new Error('LOGIN_STATUS_INVALID')
          }
        }
      }
      sendToDaemon({
        type: 'worker-to-gui-message',
        workerId: process.env.GEEKGEEKRUND_WORKER_ID,
        data: {
          type: 'prerequisite-step-by-step-check',
          step: {
            id: 'basic-cookie-check',
            status: 'fulfilled'
          },
          runRecordId
        }
      })
    })
    hooks.userInfoResponse.tapPromise('CookieInvalidHandlePlugin', async ({ userInfoResponse, browser } = {}) => {
      if (process.env.GEEKGEEKRUN_SKIP_LOGIN_CHECK === '1') {
        // 模拟运行不执行登录检查，但要把这两步在运行面板标成「已跳过」，
        // 否则它们会一直停在待办 / 进行中，看起来像卡住了
        for (const id of ['basic-cookie-check', 'login-status-check']) {
          sendToDaemon({
            type: 'worker-to-gui-message',
            workerId: process.env.GEEKGEEKRUND_WORKER_ID,
            data: {
              type: 'prerequisite-step-by-step-check',
              step: { id, status: 'skipped' },
              runRecordId
            }
          })
        }
        return
      }
      if (userInfoResponse.code === 0) {
        sendToDaemon({
          type: 'worker-to-gui-message',
          workerId: process.env.GEEKGEEKRUND_WORKER_ID,
          data: {
            type: 'prerequisite-step-by-step-check',
            step: {
              id: 'login-status-check',
              status: 'fulfilled'
            },
            runRecordId
          }
        })
        return
      }
      try {
        browser && (await browser.close())
      } catch (err) {
        console.log(`close browser failed`, err)
      }
      await writeStorageFile('boss-cookies.json', [])
      try {
        // popup login dialog, then update login status
        //
        // 这里**不碰 Dock**，原因同上一处。
        const { exitCode } = await requestCookieAssistant()
        if (exitCode === 1) {
          throw new Error('USER_CANCELLED_LOGIN')
        }
      } catch (e) {
        if (e?.message === 'USER_CANCELLED_LOGIN') {
          sendToDaemon({
            type: 'worker-to-gui-message',
            workerId: process.env.GEEKGEEKRUND_WORKER_ID,
            data: {
              type: 'prerequisite-step-by-step-check',
              step: {
                id: 'login-status-check',
                status: 'rejected'
              },
              runRecordId
            }
          })
          throw new Error('LOGIN_STATUS_INVALID')
        }
      }
      // throw new Error('THROW_FOR_RETRY')
      return Promise.reject(new Error('THROW_FOR_RETRY'))
    })
  }
}
