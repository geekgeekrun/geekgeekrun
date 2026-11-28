/**
 * Vite 的 `?raw` 导入：构建期把文件内容作为字符串内联。
 * 主进程用它把仓库 `skills/` 打包进应用，无需 extraResources。
 */
declare module '*?raw' {
  const content: string
  export default content
}
