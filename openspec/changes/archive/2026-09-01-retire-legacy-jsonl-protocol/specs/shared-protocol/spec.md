## REMOVED Requirements

### Requirement: 旧数字退出码的双向映射与派生视图

**Reason**: 该映射的存在是为了让迁移期内「数字退出码」与「字符串原因」两种表示可以互换。全部退出路径改为上报原因之后，数字退出码只剩「成功/失败」两个取值，映射的两端有一端已经消失。继续保留 `legacyExitCode` 字段会诱导新代码重新以数字退出码承载原因——那正是当初要消灭的模式。

**Migration**: 退出原因以字符串 code 为唯一表达，经上报传出（见 `daemon-service`）。注册表中的 `legacyExitCode` 字段与由其派生的枚举视图一并移除；调用方改用原因 code 本身。
