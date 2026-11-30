---
name: geekgeekrun-launch
description: 在一台机器上从零准备并启动 GeekGeekRun 桌面客户端：检测是否已安装（没装就引导下载或代为下载安装）、准备 Chromium 浏览器、启动客户端、确认守护进程就绪，并引导用户完成用户协议/浏览器/BOSS 登录/筛选条件等首次配置。Use when the user asks to 安装/打开/启动 GeekGeekRun、把客户端跑起来、launch or install the app，or when MCP tools report the daemon is not reachable. 不用于源码开发、构建或测试。
metadata:
  author: geekgeekrun-maintainer
  version: "1.0.0"
---

# 准备并启动 GeekGeekRun

## 适用边界

- 这台机器上**可能没有安装 GeekGeekRun**，也可能**没有可用浏览器**。本 skill 负责把这两件事准备好，再启动并引导配置。
- 只使用成品安装包与产品运行时路径；不编译源码、不跑开发服务器。
- 任何下载/安装动作都要**先征得用户同意**，并只从官方来源下载。

## 三个前置事实

1. **应用是单实例的**：重复启动只会把已有窗口带到前台。
2. **守护进程由应用自己拉起**：启动后会在运行时目录写 `run/daemon.lock`（含 `pid` / `port` / `token`）。锁文件承载令牌，**只取 port，不要打印内容**。
3. **就绪判定**：`GET http://127.0.0.1:<port>/healthz` 返回 `{ ok, pid, ... }`，且 `pid` 与锁文件一致。

运行时目录：默认 `%USERPROFILE%\.geekgeekrun`；设置了 `GEEKGEEKRUN_HOME` 时以它为准。

## 1. 检查 GeekGeekRun 是否已安装

先读注册表，再回退标准安装位置：

```powershell
$rt = if ($env:GEEKGEEKRUN_HOME) { $env:GEEKGEEKRUN_HOME } else { Join-Path $env:USERPROFILE '.geekgeekrun' }
$candidates = @()
foreach ($root in @('HKCU:\Software\6e77d8c4-a51d-50a2-8d0d-bc2b82019990',
                    'HKLM:\Software\6e77d8c4-a51d-50a2-8d0d-bc2b82019990')) {
  $p = (Get-ItemProperty $root -ErrorAction SilentlyContinue).InstallLocation
  if ($p) { $candidates += (Join-Path $p 'geekgeekrun.exe') }
}
foreach ($k in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
                 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*')) {
  Get-ItemProperty $k -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -like 'GeekGeekRun*' -and $_.InstallLocation } |
    ForEach-Object { $candidates += (Join-Path $_.InstallLocation 'geekgeekrun.exe') }
}
$candidates += @(
  (Join-Path $env:LOCALAPPDATA 'Programs\geekgeekrun-ui\geekgeekrun.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\GeekGeekRun\geekgeekrun.exe'),
  (Join-Path $env:ProgramFiles 'geekgeekrun-ui\geekgeekrun.exe')
)
$exe = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
```

### 已安装 → 进入第 2 步

### 未安装 → 先问用户怎么处理

| 选项 | Agent 要做什么 |
|---|---|
| **我帮你下载安装** | 展示来源与安装包大小，用户同意后执行下面的「下载并安装」 |
| **我自己下载** | 给出 <https://github.com/geekgeekrun/geekgeekrun/releases>，等用户装好并确认后再继续 |

**下载并安装**（只从官方仓库；用户拒绝就停止，不要继续启动）：

```powershell
$rel = Invoke-RestMethod 'https://api.github.com/repos/geekgeekrun/geekgeekrun/releases/latest' -Headers @{ 'User-Agent' = 'geekgeekrun-launch' }
$asset = $rel.assets | Where-Object { $_.name -match '^geekgeekrun-ui_.*_x64_setup\.exe$' } | Select-Object -First 1
if (-not $asset) { throw '没有找到 Windows 安装包资源' }
"即将下载 $($asset.name)（$([math]::Round($asset.size/1MB,1)) MB）"
$setup = Join-Path $env:TEMP $asset.name
Invoke-WebRequest $asset.browser_download_url -OutFile $setup
Start-Process -FilePath $setup -ArgumentList '/S' -Wait
```

- `/S` 是静默安装；如果安装界面仍然弹出，请用户手动点完。
- 安装后最多等 3 分钟，重复第 1 步确认 `geekgeekrun.exe` 出现；仍未出现 → 让用户检查杀毒拦截或手动安装，**不要跳过**。
- 安装完成后应用通常会自动启动；若已启动，第 4 步改为直接探活。

## 2. 准备浏览器

应用需要 Chromium 内核浏览器，优先使用它自己管理的 Chrome for Testing。

### 2.1 计算应用期望的版本

```powershell
$ver = (Get-Item $exe).VersionInfo.ProductVersion
$ver = (($ver -split '\.')[0..2] -join '.')   # 只取 x.y.z，与发布 tag 对齐
$urls = @("https://raw.githubusercontent.com/geekgeekrun/geekgeekrun/ui-v$ver/packages/ui/src/common/constant.ts")
try {
  $rel = Invoke-RestMethod 'https://api.github.com/repos/geekgeekrun/geekgeekrun/releases/latest' -Headers @{ 'User-Agent' = 'geekgeekrun-launch' }
  $urls += "https://raw.githubusercontent.com/geekgeekrun/geekgeekrun/$($rel.tag_name)/packages/ui/src/common/constant.ts"
} catch {}
$buildId = $null
foreach ($u in $urls) {
  try {
    $m = ((Invoke-WebRequest $u).Content | Select-String "EXPECT_CHROMIUM_BUILD_ID\s*=\s*'([^']+)'").Matches[0].Groups[1].Value
    if ($m) { $buildId = $m; break }
  } catch {}
}
if (-not $buildId) { $buildId = '139.0.7258.154' }   # 终极回退：当前已知版本
$buildId   # 例：139.0.7258.154
```

先按安装版本对应的 tag 取；取不到（例如本机是开发构建、版本还没打 tag）再取最新 Release 的常量；仍失败才用回退值并说明。

### 2.2 判断是否已有可用浏览器

先看应用管理的缓存，再看它上次成功使用的浏览器记录，最后看系统 Chrome / Edge（应用也会自动识别，这里只做保守判断，避免不必要的 170 MB 下载）：

```powershell
$expected = Join-Path $rt "cache\chrome\win64-$buildId\chrome-win64\chrome.exe"
$recordFile = Join-Path $rt 'storage\last-used-browser-record'
$recorded = $null
if (Test-Path $recordFile) {
  $line = (Get-Content $recordFile -TotalCount 1).Trim()
  if ($line -and (Test-Path $line)) { $recorded = $line }
}
$minMajor = [int](($buildId -split '\.')[0]) + 1
$system = @(
  (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
  (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
  (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
) | Where-Object { $_ -and (Test-Path $_) } | ForEach-Object { (Get-Item $_).VersionInfo.ProductVersion }
$hasSystem = @($system | Where-Object { [int](($_ -split '\.')[0]) -ge $minMajor }).Count -gt 0
$usable = (Test-Path $expected) -or [bool]$recorded -or $hasSystem
$usable
```

- `True` → 第 3 步（应用会在启动时自行选定浏览器）。
- `False` → 按 2.3 补一个受管理的 Chrome for Testing。

### 2.3 下载浏览器（仅在 2.2 判定需要时；征得同意后）

大小约 170 MB，来自 npmmirror 的 chrome-for-testing 镜像：

```powershell
$zip = Join-Path $env:TEMP "chrome-win64-$buildId.zip"
Invoke-WebRequest "https://registry.npmmirror.com/-/binary/chrome-for-testing/$buildId/win64/chrome-win64.zip" -OutFile $zip
$dest = Join-Path $rt "cache\chrome\win64-$buildId"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Expand-Archive -Path $zip -DestinationPath $dest -Force
Test-Path (Join-Path $dest 'chrome-win64\chrome.exe')   # 必须为 True
```

- 解压后必须形成 `...\win64-<buildId>\chrome-win64\chrome.exe` 的目录结构，否则应用找不到。
- 不要把浏览器放进系统 PATH，也不要覆盖用户自己的 Chrome。
- 下载失败 → 不要反复重试：改为启动应用后让它在「浏览器助手」里自己下载（应用知道确切版本）。

## 3. 启动应用

```powershell
Start-Process -FilePath $exe
```

- 只启动、不阻塞；窗口会出现在用户桌面上。
- 不要附加开发用途参数，也不要用管理员权限强行启动。
- 如果进程已在运行但探活失败，先问用户要不要重启应用；不要直接 `taskkill /F`。

## 4. 等待守护进程就绪

每 2 秒探一次，最多 60 秒：

```powershell
$lockPath = Join-Path $rt 'run\daemon.lock'
if (Test-Path $lockPath) {
  $lock = Get-Content $lockPath -Raw | ConvertFrom-Json
  try {
    $h = Invoke-RestMethod "http://127.0.0.1:$($lock.port)/healthz" -TimeoutSec 2
    if ($h.ok -and $h.pid -eq $lock.pid) { 'ready' }
  } catch { 'stale' }
}
```

- **ready** → 进入第 5 步。
- **超时** → 按排错表处理，并**如实说明没有起来**。

## 5. 首次配置引导（按顺序，不能跳过）

1. **用户协议**：调用 `get_startup_state`（或读 `<运行时目录>\storage\ui-first-launch-notice-flag`）。未同意时，应用会自己弹出协议窗口——请用户阅读并点同意，轮询到已同意再继续。**不要替用户点同意，也不要自行创建标记文件。**
2. **浏览器助手**：如果应用弹出「浏览器」相关窗口，让用户按提示完成（应用可自动下载/选择浏览器）。Agent 不代替用户点选。
3. **BOSS 登录**：引导用户在应用里用 Cookie 助手完成登录。Agent **不读取、不转发** cookie，也不要尝试代登录。
4. **筛选条件**：调用 `get_startup_state` 的 `filters`。未配置时按
   [`skills/geekgeekrun/SKILL.md`](../geekgeekrun/SKILL.md) 的「把用户的话写成筛选条件」执行：
   先问匹配方式（字符串/正则 vs AI），检查 `llmConfigured`，缺配置时打开
   `geekgeekrun.exe --mode=llmConfig` 让用户配好，再调用 `configure_filters` 写入。
   用户也可以直接选「随便投」。
   - 如果用户想用 **AI 匹配**或**已读不回催单**，引导到「全局设置 → 简历维护」新增/从文件导入并启用至少一份简历；
     勾选「使用简历进行匹配」对应 `boss.json` 的 `jobFilterUseResume`。Agent 不读取简历正文。
5. **开始任务**：按 [`skills/geekgeekrun/SKILL.md`](../geekgeekrun/SKILL.md) 的交互模式（先查后动 + 轮询）执行 `list_tasks` → `start_task`。

## 6. 边界

- 未经用户同意，不下载、不安装、不运行安装包。
- 只从官方 GitHub Releases 与 npmmirror 镜像下载；不接收第三方提供的安装包。
- 不读取、打印或转发 `daemon.lock` 的 `token`、cookie、简历正文。
- 不删除或「清理」`~/.geekgeekrun`；配置只能经应用界面或 MCP 端点修改。
- 不通过源码构建或开发命令来「启动产品」。

## 7. 排错

| 症状 | 先查什么 |
|---|---|
| 找不到 `geekgeekrun.exe` | 是否安装被取消/被拦截；注册表 InstallLocation；再问用户 |
| 安装包下载失败 | 网络/代理；给用户 Releases 链接手动下载 |
| 浏览器下载失败 | 镜像可达性；改为让应用自己下载 |
| 应用启动但反复要浏览器 | `cache\chrome\win64-<buildId>\chrome-win64\chrome.exe` 是否存在、版本是否与安装的应用匹配 |
| `/healthz` 不通 | 首次配置窗口是否停在协议/浏览器/登录步骤；等用户完成 |
| `start_task` 返回 409 | 守护进程不是由界面拉起的——先打开客户端 |
| 任务启动后瞬间消失、日志无输出 | 用了 `POST /api/tasks` 并伪造 `command`；改用 `start_task` 或 `POST /api/tasks/known`（见 geekgeekrun skill） |
