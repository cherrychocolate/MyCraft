# Muse 私有配对 · 本地验收

在 Dot 的 Muse 主对话中确认账号的自定义连接器配置项。Meta 的个人连接器说明允许通过对话创建，但未列出该账号支持的传输和鉴权字段。不要提交到公开目录。

| 配置项 | 值 |
| --- | --- |
| 连接器名称 | Lego OS · 番茄时钟 |
| 传输候选 | Streamable HTTP，POST /mcp，JSON 响应 |
| HTTPS 地址 | 待确认鉴权后配置，仅转发 /mcp 到本机 8899，绝不转发模拟器或工作台 |
| Bearer | 仅在 Muse 确认支持独立的安全凭据录入口后使用；口令由本机生成，不进聊天或 URL |
| OAuth | 若 Muse 只接受 OAuth，需要另接授权服务、核实回调并配置最小权限；现有静态 Bearer 不冒充 OAuth |

先用 `python3 lego_pa_mcp.py --http-port 8899 --profile probe --token-file .runtime/muse-probe-token`。这只监听本机，且不初始化业务数据库。请 Muse 调用 `probe_pomodoro_connector`；须在本机看到已鉴权调用的成功记录才算连通。拒绝使用公开无鉴权端点。

握手完成后，启用 `--profile pomodoro`，使用独立的 `.runtime/muse-pomodoro-token`。测试优先让桥接和单独的本地模拟器共享一个空的 `GLASSHOUSE_DATA`，避免替换日常计时器。该模式只接收起草请求、回报当前阶段与秒数；安装和开始只能在 Lego OS 执行。日志只记录 UTC 时间、模式、工具名和结果，不记录口令、标题或入参。

1. 在 Muse 说「用 Lego OS 给我创建一个 2 分钟番茄时钟草稿」。
2. 在本地模拟器对 Kai 说「查看番茄时钟草稿」，核对后确认添加，用控制器启动。
3. 在 Muse 问「刚才那个番茄时钟还剩多少秒？」对照本机日志和模拟器倒计时。
4. 结束后断开这条连接、停掉转发，测试口令不在其他服务复用。

## Dot 账号和 Muse Gadgets 复核

- Dot 的账号确认私有连接器是由 Muse 对话安装的 CLI，不是自动注册进模型的工具。使用 `provider=lego-pomodoro`、`auth_scheme=api_key`、`placement=bearer_header`；`api_hosts` 只填最终 HTTPS 地址的裸域名。凭据由用户在 Muse 安全表单中填写。先在工具清单核实名称再配置白名单；握手版本优先 2025-11-25，通知使用 `notifications/initialized`。不需要 OAuth 才能跑本轮验收。
- [Muse Gadgets](https://gadgets.muse.ai/) 是另一条设备接入路线。[ESP32 SDK](https://github.com/facebookincubator/muse-gadget-sdk/tree/main/esp32) 可定制按钮、显示、传感器、语音输入输出；具备 Home Link 能力的板子也可让 Muse 访问局域网 HTTP 服务。接入 Lego OS 时应使用独立端口和受限业务接口；该路线需要兼容硬件及手机配对，不能直接把 127.0.0.1 交给 Dot 的 HTTPS 客户端。
- [Linux SDK](https://github.com/facebookincubator/muse-gadget-sdk/blob/main/linux/README.md) 支持配对后从本地发消息、按侧会话发送、实时语音。侧会话适合验证 Kai 与独立 Muse 任务的关联，不能假设能直接恢复实时语音会话或运行 Lego OS 的 UI。默认安装还包含按安装账户权限执行 shell 和读写文件；只在隔离、无 sudo 的实验设备评估，不安装到 Mac 主工作台。
- SDK 源码是 Apache-2.0；[SDK Token 条款](https://gadgets.muse.ai/sdk-terms)另行限制个人非商业使用，并不承诺产品支持。可用于个人样机，不能直接当成量产账户接入方案。

本轮软件闭环仍可用独立 HTTPS + Bearer。如果采用官方硬件优先，则先配对一台支持局域网访问的 Gadget，再验证只读探测、起草和倒计时读取。两条路都以本机工具日志为准，不以 Muse 的文字回复作为成功证据。

## 软件联调记录 · 2026-12-03

- Cloudflare Quick Tunnel 两次返回 HTTP 429，未分配地址。切换到 localhost.run 的临时 HTTPS 通道，SSH 服务器指纹与官方文档核对一致；只转发 8901，监督进程最多运行 20 分钟。
- 公开入口实测：无凭据 POST /mcp 返回 401；已鉴权列出草稿和状态两项工具返回 200；POST /os.html 返回 404。
- 用同一份本地模拟器代码在 8902 启动隔离实例，避免影响原模拟器里的番茄时钟；已打开 Kai 的输入区域。等待 Dot 完成安全凭据录入及真实草稿请求。在线版未发布。

## 产品目标修正：Muse 是主助手

Kai 是用户授权 Muse 后给自己的 Muse 起的名字，不是与 Muse 并行的自研助手。已连接时，从眼镜发起的对话优先交给该 Muse 账号；Lego OS 提供工具、展示界面和确认动作。未登录、用户主动不连接，或 Muse 明确不可达时，才用本地助手链路。切换时显示处理来源，不把本地回复冒充 Muse；Muse 已受理的写操作先核实状态，不自动重放给备用链路。

现有番茄 MCP 仅验证 Muse → Lego OS，不能证明 Lego OS → 用户的 Muse。公开开发资料中未找到用于第三方网页登录并访问个人 Muse 对话的接口；Meta Model API 不能代替该账号的代理和上下文，官方 Gadget SDK 则需要真实设备配对。验收门槛是从 Kai 发出输入，在同一个界面收到该已授权 Muse 返回的结果并保留侧会话，之后测试断连和不登录两条本地路径。未接通以前不显示“已登录”或“由 Muse 处理”。临时番茄通道在目标澄清后停止，未更新在线版。

## 纯软件主助手与备用链路

本地模拟器的新可选入口 `/api/personal-agent/turn` 只接本机同源请求。使用 `LEGO_PERSONAL_AGENT_PROVIDER=Muse`、`LEGO_PERSONAL_AGENT_PORT`、`LEGO_PERSONAL_AGENT_KEY_FILE`（600 文件）配置已授权的本机中继；前端不给外部助手发送设备上下文或凭据。只接受回环 HTTP 的 OpenAI 兼容对话入口。这是适配接口，不是 Meta 已提供该协议，也不等于完成 Muse 登录。未配置时继续本地，连接失败且尚未提交时切回本地；请求可能已到达时显示不确定状态，不自动重放。外部回话后可显示由本机技能数据库确认的新番茄草稿卡。

Muse 优先候选：Meta 官方 [Muse Mail](https://www.meta.com/help/superintelligence/1608220770565889/) 允许已验证的外部邮箱向自己账号的 Muse 发指令。还需确认该账号开通、发信人授权、真实回传和延迟；先只测合成番茄请求，不把日常对话发邮箱。原生网页回调仍未核实。Dot 的备选是 [MCP Events](https://developers.openai.com/plugins/build/mcp-events) + 社区 dot2api，属于异步任务，Grok Bot 的备选为 [Routine Webhooks](https://docs.grok.com/grok-bot/routine-triggers) + 结果回调；不替换本轮 Muse。

## Mac 软件 Gadget 联调

本机已构建社区适配器 `rjohnt/muse-gadget-macos`（098532c），原项目 10 项测试通过。独立配置 `.runtime/muse-gadget-macos/.env` 仅供当前 Mac 用户读取；先由本人填官方 SDK Token，再启动十分钟 BLE 窗口，用手机 Muse 的开发者模式选终端报告的唯一设备名。配对存储也在独立运行目录，未提交这些文件。全链路不使用公网隧道，也没有注册 shell、文件或刷机能力。

本地 `muse_mac_bridge.py` 将 Kai 的文本送到这个已配对 Muse 的独立侧会话，通过按请求 ID 对应的 `lego.reply` 回传，并在同一轮只开放番茄草稿和状态；安装、启动仍由 Kai 控件执行。无活动配对时回到本地，已派发但超时不重放。已测未授权请求/命令拒绝、草稿需要确认、同一轮不重复写、错误 ID 不匹配。真实手机配对和回复仍待验收。

### 真实配对验收

手机完成授权，Mac 收到真实 Muse 云端注册确认。当前 macOS 网络通过 SOCKS 时，隔离的 Python 环境需补装 `python-socks[asyncio]`，否则 WebSocket 失败但账号的云电脑列表仍可返回 200。补齐后不需要重新配对。

- 从 8902 本地模拟器的 Kai 输入创建请求，真实 Muse 创建 6 分钟草稿，界面出现「确认添加」；确认后再点「开始」，显示 06:00 和「专注中」。
- 在同一对话查询，Muse 实际读取计时器并回复剩余 354 秒，Kai 同时显示本地计时卡。另一次走相同本地对话接口的真实创建耗时 7.38 秒，没有测到可宣称的流式首字时间。
- 停止 Muse 桥后，同一 Kai 面板显示「Muse 未连接 · 已切换到本地助手」，从相同计时器读出 5:19，未重新创建。测试后重启 Muse 桥，保留配对与本地数据。未更新在线版。

### 语音与双工联调

验收地址：本机 8910 的 `/os.html?voiceqa=1`。Qwen 实时 ASR 在录音过程中返回已确认前缀与预识别后缀，Kai 只在断句之后提交最终文本。全双工模式持续打开麦克风并可打断播报；半双工过滤助手忙碌及播报期间的输入；单工保留手动提交。默认允许本地声能检测在约 680ms 静音后断句，不把状态占位符算作回答首字。

已配对 Muse 接入新版 SDK 9ba49f8 的文本订阅。独立证书文件剔除了 SDK 标记为不受信任的根，继续通过 SDK 证书检查。模拟器支持显示与当前请求匹配的真实正文增量；两条真实探针只观察到完整回传（7641 / 3565ms）。没有据此声称 Muse 已兑现流式首字或 800ms。

合成音注入的实时链路：提交音频后 ASR 2828ms，Muse 可见正文 3800ms，TTS 首 PCM 3384ms，合计 10014ms。另一次实时 ASR 在提交前观察到中间识别词，最终输出正确。指标中的 TTS 首 PCM 不是物理扬声器实测；物理麦克风、自动断句、插话和实际播放时间需用户参与复核。121 项本地回归测试通过。在线版未更新。

### Muse 原声回执

复现到语音发送 HTTP 200，SDK 也收到了正文，但在复用侧会话中，旧适配层要求回复同时带绑定标志、结束标志和文本，未能选出可用于原声下载的消息。现为原声测试的请求使用独立侧会话，保留 SDK 对该轮的关联，允许用该轮订阅报告的可读回复选择音频消息；实测返回了 113664 字节 Muse MP3。该轮是本地端点的只读探针，不能代替使用实体麦克风的自动断句、创建与查询验收。原声不再自动用 Qwen 代播已收到的 Muse 回答；连接不可用的本地助手仍独立可用，不重复提交技能。独立侧会话意味着跨轮上下文暂未通过原声模式验收。

### 原生麦克风开发快照

Kai 的麦克风将自动断句后的 WAV 发送给已配对的 Muse Gadget，语音主路径不再发往 Qwen。只显示 Muse 返回、并与本轮用户消息匹配的转写，不能用回复内容猜测转写。真实英文合成音探针获得英文 Muse 回复及原声，但未返回可核实的用户转写或番茄技能回执；不能将其算成实体麦克风或完整技能验收。原生发送与结果读取各只运行一次，未确认的请求不自动重放，Muse 音频失败不使用 Qwen 代播。断连时仍可打字使用本地助手。
