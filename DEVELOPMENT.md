# 开发和验证

`cam/` 和 `manager/` 随发布包分发，无需安装 npm 依赖。维护时将 CAM 的 `811ba382bc315eca28ec843b86768ac1c1d3ed9a` 检出到同级 `cam-code`，将 Magpie v0.1.6343 的 `internal/plugin/host.js` 放到同级 `magpie-6343` 下的对应路径。

- `bun build.ts` 用 Bun 打包 CAM 核心，生成 `cam/vendor/bridge.js`。入口 `bridge.ts` 由构建脚本按需注入导出。保留第三方许可证。升级时复核 `rewriteCodexInput` 接口、特征记录和压缩处理。
- `python -X utf8 probe.py` 使用临时会话和真实 Bun 插件宿主。通过 `CAM_BUN` 指定运行时路径，默认使用 Windows 上的 Magpie Bun 1.4.5。可设置 `PLAYWRIGHT_CORE` 指向本机已安装且带浏览器的 playwright-core，以包含图库浏览器回归。
- `python -X utf8 tests/cli.py ../magpie-6343/magpie-cli.exe` 使用独立用户目录、临时端口、模拟上游和合成 Codex 历史，测试 PowerShell 安装、请求、MCP 召回、跨轮折叠、禁用、启用与卸载。需要 pwsh 和本机 Magpie Bun 1.4.5 缓存。

若 Hook 运行异常，宿主会保留请求。检查图库下方的未匹配和处理失败次数。自动选图依赖 Codex 将 `task_started` 及 `response_item` 写入本地历史。请求钩子不会修改工具定义，召回通过插件专属 MCP 端点 `/mcp/magpie/tools/cam`。Magpie 的聚合入口还会再加一个插件前缀，无需重复注册。为避免写入已有同名服务器，安装脚本会检查 `cam` 的端点。
