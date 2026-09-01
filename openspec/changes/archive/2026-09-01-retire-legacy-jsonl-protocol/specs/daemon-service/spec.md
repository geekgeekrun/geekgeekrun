## REMOVED Requirements

### Requirement: 新旧两扇门同进程并存且互不干扰

**Reason**: 该 requirement 约束的是过渡期内新传输通道与旧 JSONL 通道之间的隔离。旧通道已整体移除，不再存在需要隔离的第二扇门；继续保留这条约束只会让人误以为仓库里还有另一套通信设施。

**Migration**: 守护进程仅监听本地 HTTP + WebSocket 端点。此前由 JSONL 侧承担的连接分类记账，已由会话与任务归属模型承担（见 `daemon-lifecycle`）。
