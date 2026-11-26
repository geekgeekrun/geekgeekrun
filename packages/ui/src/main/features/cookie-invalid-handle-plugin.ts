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

/**
 * 登录助手的等待上限（10 分钟）。
 *
 * 登录助手是**唯一**会无限等待用户操作的环节：没有人扫码时窗口不会自己关闭，
 * worker 就一直 await，心跳照常、守护进程也不会回收——无人值守时整夜白跑。
 *
 * 10 分钟足够覆盖临时离开（倒水、接电话），又远小于一夜。到点按「用户取消登录」
 * 处理：这是同一个业务结局（这次没能拿到登录态），走已有的 `LOGIN_STATUS_INVALID`
 * 终态路径，并由守护进程发出终态通知。
 */
const LOGIN_ASSISTANT_TIMEOUT_MS = 10 * 60 * 1000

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
          // timedOut 与「用户点了取消」是同一个业务结局：这次没拿到登录态。
          // 不区分的话，超时会落进下面的 sleep(2000) + 重读校验，条件仍为假 → 再弹一次窗，
          // 整夜就在「弹窗 10 分钟 → 重开」里循环。
          const { exitCode, timedOut } = await requestCookieAssistant(
            undefined,
            LOGIN_ASSISTANT_TIMEOUT_MS
          )
          if (exitCode === 1 || timedOut) {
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
        // 同上一处：超时按「用户取消登录」收场，不再无限等待
        const { exitCode, timedOut } = await requestCookieAssistant(
          undefined,
          LOGIN_ASSISTANT_TIMEOUT_MS
        )
        if (exitCode === 1 || timedOut) {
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
