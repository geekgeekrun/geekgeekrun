## MODIFIED Requirements

### Requirement: 运行时目录布局与首次初始化

系统 SHALL 将全部运行时状态（用户配置、登录凭据、缓存、数据库）落在**运行时根目录**下，而非仓库或安装目录；仓库内只保存 `default-config-file/` 与 `default-storage-file/` 两套模板。运行时根目录 SHALL 由单一入口 `@geekgeekrun/utils/runtime-dir.mjs` 的 `getRuntimeFolderPath()` 统一解析：当环境变量 `GEEKGEEKRUN_HOME` 被设置且去除首尾空白后非空时，SHALL 采用它（展开前导 `~/` 后 `path.resolve` 为绝对路径）；否则 SHALL 回退为 `os.homedir()` 下的 `.geekgeekrun`。所有消费方 MUST 经该单一入口取得根目录，MUST NOT 各自硬编码 `os.homedir()/.geekgeekrun`。其下 `config/`（`configFolderPath`）与 `storage/`（`storageFilePath`）在根目录确定后派生。`ensureRuntimeFolderPathExist()` MUST 仅创建 `config` 与 `storage` 两个子目录；`cache/` 目录不由核心初始化创建，而是 UI 层在下载 Google Chrome for Testing 时独立使用。首次运行时 `ensureConfigFileExist()` 与 `ensureStorageFileExist()` SHALL 遍历登记文件列表，对任何缺失的文件写入其模板内容，且对已存在文件不作改动（幂等「缺则补、存则不动」），因此不会覆盖用户已有配置。默认情形（未设 `GEEKGEEKRUN_HOME`）的目录布局与行为 SHALL 与引入本能力前逐字节一致。

#### Scenario: 首次运行填充模板到用户目录

- **WHEN** 进程首次启动、未设置 `GEEKGEEKRUN_HOME`，且 `~/.geekgeekrun/config/boss.json` 尚不存在
- **THEN** 系统创建 `~/.geekgeekrun/{config,storage}` 目录，并把 `boss.json`、`dingtalk.json`、`target-company-list.json`、`llm.json`、`common-job-condition-config.json` 的模板内容写入 `config/`

#### Scenario: 环境变量指定运行时根目录

- **WHEN** 启动前设置 `GEEKGEEKRUN_HOME=/some/custom/dir`
- **THEN** 系统把 `config/`、`storage/`、`cache/`、`log/`、`chrome-extensions/`、`public.db` 全部落在 `/some/custom/dir` 下
- **AND** 用户真实 `~/.geekgeekrun` 不被读写

#### Scenario: 相对路径或 ~ 前缀被归一为绝对路径

- **WHEN** `GEEKGEEKRUN_HOME` 设为相对路径或以 `~/` 开头
- **THEN** 系统展开 `~/` 并解析为绝对路径后使用，避免不同工作目录下解析漂移

#### Scenario: 已存在的用户配置不被覆盖

- **WHEN** 运行时根目录中已存在一份被修改过的 `boss.json`，再次调用 `ensureConfigFileExist()`
- **THEN** 系统检测到该文件已存在，保留其现有内容，不写入模板

#### Scenario: 纯 CLI 路径不创建 cache 目录

- **WHEN** 仅以 CLI 方式运行、未经过 UI 的 Chromium 下载逻辑
- **THEN** 系统只创建 `config` 与 `storage`，运行时根目录下的 `cache` 不被创建

## ADDED Requirements

### Requirement: 运行时目录在进程树内的一致继承

主进程 SHALL 在进程**入口最早时机**（早于任何带模块加载期副作用、会计算运行时目录的模块被 import）调用 `normalizeRuntimeDirEnv()`，将解析出的**绝对**运行时根目录写回 `process.env.GEEKGEEKRUN_HOME`。系统 `spawn` 的所有子进程（守护进程、自动开聊/催单 worker、登录子进程）MUST 透传父进程环境变量，从而解析到与父进程**完全相同**的运行时根目录。同一进程树内 MUST NOT 出现两个不同的运行时根目录。

#### Scenario: 子进程继承父进程的运行时目录

- **WHEN** 父进程以自定义 `GEEKGEEKRUN_HOME` 启动，随后拉起守护/worker/登录子进程
- **THEN** 各子进程读写的 `config/`、`storage/`、`public.db` 均位于父进程相同的运行时根目录
- **AND** 例如登录子进程写回的 `boss-cookies.json` 出现在该自定义目录，而非各自的 `~/.geekgeekrun`

#### Scenario: 未显式设置时也保持进程树一致

- **WHEN** 未设置 `GEEKGEEKRUN_HOME`，父进程在入口归一化后再拉起子进程
- **THEN** 归一化已把默认绝对路径写入环境变量，子进程即便自身 `os.homedir()` 不同也解析到同一目录

#### Scenario: 归一化先于副作用模块加载

- **WHEN** 入口文件同时 import 了会在加载期建目录/迁移的模块（如 `runtime-file-utils.mjs`、登录扩展 `utils.mjs`）
- **THEN** `normalizeRuntimeDirEnv()` 在这些模块的加载期副作用执行之前完成，副作用作用于最终的运行时根目录
