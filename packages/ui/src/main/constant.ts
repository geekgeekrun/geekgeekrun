import path from 'node:path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

export const cacheDir = path.join(getRuntimeFolderPath(), 'cache')
