# Muse 与 Lego OS 联调实验

## 架构

保留一个 Beeper Gadget 接入。Muse 使用 `lego.discover` 和 `lego.invoke`。Lego OS 从已安装版本生成目录，管理权限、前台窗口和执行回执。Kai 发送前台页面、已安装应用身份和字幕采集状态。应用内容按需读取。会议工具只返回用户已共享的记录。

先用 `service.compose` 把现有应用组合成一个入口面板。用户可预览、安装并打开。OS 把新发布版本加入同一目录，Muse 可再次发现和打开。需要新数据源、交互或专门界面时，再把任务交给云端 Codex 构建并交回可校验的版本化产物。运行目标保持 Web runtime，硬件功能由宿主接入。

## 实现与验证

| 范围 | 当前状态 |
| --- | --- |
| 已安装应用发现和打开、系统导航、勿扰 | 已实现。真实 Muse 已切换模拟器看板并收到回执。 |
| 全局 Kai 的前台上下文 | 真实 Muse 在全局 Kai 中回答「你打开的是实时字幕，当前没有在收音」。细粒度应用上下文仍待逐项接入。 |
| 应用组合 | 真实 Muse 从全局 Kai 在发起请求的同一标签页打开了组合预览，回执 70 ms。隔离数据库已验证发布安装，并从同一个目录重新发现 v1。组合提供真实应用入口。 |
| 天气、日程、YouTube 和 B 站 | 沿用原有 Kai 工具。统一目录和业务动作覆盖待做。 |
| OS Audio API v1 和实时字幕 | 上轮实测合成音频转写、Muse 总结、OS 通知、共享记录检索。 |
| 云端 Codex 构建、付费订阅、Linux 或 Android 硬件接入 | 待接入与验证。 |

下一轮的验收场景是让 Kai 在应用间连续使用上下文，提取会议跟进并生成可安装的数据看板。用相同样例比较需求到安装的时间和质量，量化模板和云端构建的提速。实体麦克风与线上会议音频也需实际验收。

## 本机联调

在已配对的机器运行 `muse_mac_bridge.py`，依赖 Muse Gadget SDK 与 macOS 适配器。使 `LEGO_PERSONAL_AGENT_PROVIDER=Muse`、`LEGO_PERSONAL_AGENT_PORT=8912` 和 `LEGO_PERSONAL_AGENT_KEY_FILE` 对应本机桥接配置，运行 `server.py --port 8910`。使用字幕时同环境启动 `gemini_live_voice.py`。打开 `http://127.0.0.1:8910/os.html?voiceqa=1`。

## 从 Kai 发布字幕翻译

本机新增 `service.publish_caption_translation`，复用 Audio API v1 和字幕记录，安装版本化的「字幕翻译」应用。明确要求发布时，Muse 用安装回执中的 `releaseId` 核对结果。仅预览时沿用草稿流程。已有应用组合可用 `service.publish_composition` 直接发布。本机 8910 已验证从全局 Kai 真正发布、应用中心显示并可打开，也用合成字幕验证了 Google 返回英文译文。真实会议中的持续双语转写仍待实测。
