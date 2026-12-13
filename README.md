# Magpie CAM

**让 Codex 少传旧截图，需要对照时再取回原图。**

[下载 Windows 安装包](https://github.com/MkbaKa/magpie-cam/releases/latest) · [快速安装](#快速安装) · [图片保留规则](#图片保留规则) · [反馈问题](https://github.com/MkbaKa/magpie-cam/issues)

## 为什么做这个插件

让 Codex 调整一个页面，它会截图、改代码、再截图验证。几轮之后，你只想让它把按钮再往左挪一点，下一次请求却可能把之前每个版本的高清截图都重新上传一遍。截图越积越多，光是把请求发出去就要等很久。

Magpie CAM 在 [Magpie](https://usemagpie.ai/docs/zh/plugins) 转发请求前，把旧图换成带编号的文本引用，保留最近的截图。需要对比初稿时，Codex 可以用 `cam_view_image` 从本机会话记录中取回原图。整个过程复用已有的 Magpie 网关，图片保留原始分辨率。

在一次[本地测试](probe.py)中，同一轮的 25 张合成截图有 20 张被替换为引用，最近 5 张保留原图。序列化后的输入从 **19.69 MB 降至 3.96 MB**，体积减少约 80%。实际节省量取决于图片大小和保留数量。

## 快速安装

适用于 Windows。请先启动 **Magpie 0.1.6343 或更高版本**，并确认 Codex 已通过 Magpie 使用 Responses API。

1. 从 [Releases](https://github.com/MkbaKa/magpie-cam/releases/latest) 下载 `Magpie-CAM-*.zip`，解压到长期使用的目录。Magpie 会直接从这里加载插件。
2. 在 `manage.ps1` 所在目录打开 PowerShell，运行安装命令。

   ```powershell
   .\manage.ps1 Install
   ```

3. 打开 Magpie 的「资源库 → MCP」，确认 `cam` 已为 Codex 启用，然后重启 Codex。

如果脚本找不到 Magpie，用 `-Magpie` 指定本机的程序路径。

```powershell
.\manage.ps1 Install -Magpie 'C:\Apps\Magpie\magpie.exe'
```

### 第一次取回原图

在 Codex 里粘贴一张带文字的截图，让它描述页面布局。等它回答后，在同一会话发第二条消息。

> 请用 `cam_view_image` 取回上一轮的截图，逐字读出右上角的按钮文字。

在 Codex 中可以看到工具调用。双击安装目录里的 `图库.cmd`，选择刚才的会话，即可查看原图、处理次数和召回次数。

## 图片保留规则

自动模式下，从你发送一条消息到发送下一条消息算一轮。Codex 在中间连续调用工具，仍属于同一轮。

| 图片来源 | 当前轮次如何处理 |
| --- | --- |
| 你粘贴或上传的图片 | 保留原图，Codex 可以直接查看 |
| `view_image` 读取的图片、生成图 | 保留原图，不计入工具截图数量 |
| 普通工具截图 | 第 15 张出现时折叠最早 10 张。此后每新增 10 张，再折叠最早 10 张 |
| `cam_view_image` 取回的原图 | 本轮保留，下轮重新折叠 |

当你再发一条「继续」时，上一轮就结束了。CAM 会折叠符合条件的历史图片，包括上一轮粘贴的参考图。已固定的图片会保留，等待模型补充特征描述的图片也可能暂时保留。

**要让 Codex 一直看到设计稿**，在 `图库.cmd` 中打开对应会话，按文件名、编号或特征找到设计稿并固定。也可以切到手动模式，逐张选择保留的图片，或只暂停当前会话的处理。

### 按编号对照多张图

引用中的 `IMG-001` 表示会话内的顺序，`R-…` 根据原图内容生成。即使缺少图片描述，Codex 也可以使用完整引用或单独的 `R-…` 取回原图。`cam_view_image` 接受多个 ID，按传入顺序返回图片。

```json
{
  "ids": ["IMG-001@R-a1b2c3d4e5f6", "IMG-015@R-123456789abc"]
}
```

## 设置与排查

在 Magpie 侧边栏打开「图片上下文」，可调整全局开关、新会话自动选图和单次处理超时。已有会话的选图模式在图库中修改。

- **图库里没有当前会话** — 检查 Magpie 插件工具和 CAM 是否开启，以及 Codex 请求是否经过 Magpie 的 Responses 请求钩子。绕过钩子的增量数据不会被处理。
- **大图仍然重复发送** — 查看图库中的未匹配和处理失败次数。若处理超时，可将超时调至 5–10 秒。超时、无法匹配会话或本地记录尚未写入时，Magpie 会转发原请求。
- **看不到 `cam_view_image`** — 在「资源库 → MCP」中为 Codex 启用 `cam`，再重启 Codex。

图库仅监听本机临时端口，闲置 15 分钟自动退出。图库统计的是图片的 Base64 字符串大小，不含文本、协议封装或网络压缩。

## 数据与隐私

CAM 只改写发往模型的请求，保留 Codex 本地历史。默认数据目录为 `%USERPROFILE%\.magpie-cam`，用于保存图片索引、统计和选图状态。

- **索引和备份都不含原图。** 召回依赖 Codex 原始会话记录。删除最后一份包含该图片的记录后，恢复索引也无法找回图片。
- **图片引用跨会话有效。** 能调用 `cam_view_image` 并持有引用的调用方可以读取对应原图。请在个人可信环境中使用。
- 如需自定义路径，用 `MAGPIE_CAM_HOME` 指定插件数据目录，用 `CODEX_HOME` 指定 Codex 目录。确保 Magpie 和图库使用相同设置。

## 升级与卸载

升级前退出图库，在安装目录备份数据并禁用插件。

```powershell
.\manage.ps1 Backup -Archive .\cam-backup.json
.\manage.ps1 Disable
```

将新版解压到原目录，覆盖程序文件后运行 `.\manage.ps1 Enable`。

如需恢复备份，运行 `.\manage.ps1 Restore -Archive .\cam-backup.json`。恢复时会先备份当前状态，再合并索引、统计和选图状态，同名记录以备份为准。

运行 `.\manage.ps1 Uninstall` 可移除插件及其 Codex MCP 配置，本地数据目录会保留。

## 开发与许可

构建核心、运行测试和验证 Magpie 集成的方法见[开发指南](DEVELOPMENT.md)。

Magpie CAM 采用 [MIT 许可](LICENSE)，允许商用、修改和闭源分发。分发软件副本或其实质性部分时，请保留版权声明和许可声明。

图片保留策略来自 [chipfighter 的 Context Attachment Manager v0.16.0](https://github.com/chipfighter/context-attachment-manager/tree/v0.16.0)。随插件分发的 CAM 核心同样采用 MIT 许可，请一并保留[上游版权声明和许可声明](cam/vendor/CAM-LICENSE)。
