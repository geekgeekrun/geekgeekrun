import path from 'node:path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import fs from 'node:fs'
import dayjs from 'dayjs'

export default function overrideConsole() {
  const originConsoleLog = console.log.bind(console)
  const originConsoleWarn = console.warn.bind(console)
  const originConsoleError = console.error.bind(console)

  const runtimeFolderPath = getRuntimeFolderPath()
  const logDirPath = path.join(runtimeFolderPath, 'log')
  if (!fs.existsSync(logDirPath)) {
    fs.mkdirSync(logDirPath, { recursive: true })
  }

  const logFileStream = fs.createWriteStream(path.join(logDirPath, `log.log`), {
    flags: 'a' // 追加模式
  })
  const warnFileStream = fs.createWriteStream(path.join(logDirPath, `warn.log`), {
    flags: 'a' // 追加模式
  })
  const errorFileStream = fs.createWriteStream(path.join(logDirPath, `error.log`), {
    flags: 'a' // 追加模式
  })

  console.log = (...args: any[]) => {
    const lineHead = `${dayjs().format('YYYY-MM-DD HH:mm:ss.SSS')} [log][PID=${process.pid}]`
    originConsoleLog(lineHead, ...args)
    logFileStream.write(
      [
        lineHead,
        args.map((arg) => {
          try {
            return JSON.stringify(arg)
          } catch (err) {
            return `[[${JSON.stringify(err?.toString())}]]`
          }
        })
      ].join(' ') + '\n'
    )
  }
  console.warn = (...args: any[]) => {
    const lineHead = `${dayjs().format('YYYY-MM-DD HH:mm:ss.SSS')} [warn][PID=${process.pid}]`
    originConsoleWarn(lineHead, ...args)
    warnFileStream.write(
      [
        lineHead,
        args.map((arg) => {
          try {
            return JSON.stringify(arg)
          } catch (err) {
            return `[[${JSON.stringify(err?.toString())}]]`
          }
        })
      ].join(' ') + '\n'
    )
  }
  console.error = (...args: any[]) => {
    // 标签是 [error]——此处原为 [warn]（从上面的 warn 分支复制后忘了改），
    // 导致 error.log 里每一行都自称 warn，按等级过滤排障时会看走眼（KI-5）。
    const lineHead = `${dayjs().format('YYYY-MM-DD HH:mm:ss.SSS')} [error][PID=${process.pid}]`
    originConsoleError(lineHead, ...args)
    errorFileStream.write(
      [
        lineHead,
        args.map((arg) => {
          try {
            return JSON.stringify(arg)
          } catch (err) {
            return `[[${JSON.stringify(err?.toString())}]]`
          }
        })
      ].join(' ') + '\n'
    )
  }
}
