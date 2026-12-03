# Lego OS · Glasshouse 工作台

个人使用的本地服务编排、界面设计、发布与 OS 模拟空间。主服务监听 127.0.0.1:8765，模型和个人助手网关监听 127.0.0.1:8766。

## 启动

需要 Python 3.11+。已构建前端可直接使用；实时 Qwen 适配器额外需要 WebSocket 库：

```sh
python3 -m pip install --target .runtime/pythondeps websockets==15.0.1
python3 server.py
```

另一个终端启动独立网关：

```sh
python3 launch_models.py
```

打开 http://127.0.0.1:8765/ ，OS 为 /os.html。已有主服务时不要重复启动或为加载网关而结束主服务；旧连接可能仍在主进程内保存会话凭据。`GLASSHOUSE_DATA` 可指定独立数据目录。编辑器重新构建需要项目 Node/npm 依赖，运行 `npm run build`。

## 当前实现

- 原子能力库：分类 Tab、搜索、编辑、回收站、Apify 独立操作目录及执行范围审计。定义、图节点执行器和 OS 系统机制分开标注。
- 服务工作流、图形图层、多页面原型与模拟；发布版本独立于后续草稿。
- Lego OS：轻量默认主页、四向空间、真实手柄输入适配、Widget、完整应用窗口、全局助手与共享业务状态。
- 模型中心：多个模型、按用途选择、真实测试、调用状态/耗时/用量。macOS持久凭据使用钥匙串，旧主服务会话凭据不迁出。
- 个人助手：每轮读取安装版本技能目录，受约束工具计划、设备回执、服务 UI 对话浮层、本地会话和显式个人记忆。
- 百炼：Realtime 模型走服务端 WebSocket，需区域与 Workspace ID；ASR/TTS 走独立语音接口并引用保存的百炼凭据。

当前实测链路：诊断语音 → Qwen ASR → Qwen 3.8 Omni 的文本控制轮次 → 日程技能执行 → 对话内应用窗口 → Qwen TTS 播放。尚未实现持续全双工音视频、原生相机或低功耗唤醒；不能当作已验收刷机固件。飞书和 Apify 的真实内容需要各自有效授权，网络失败不以模拟成功替代。

个人助手详细架构和设备部署边界：[architecture.html](docs/personal-agent/architecture.html)。本轮核心流程走查：[report.html](docs/personal-agent/report.html)，浏览器入口 `/qa-report/personal-agent.html`。其他旧报告保留历史背景，不代表当前全部能力状态。

## 数据与部署

工作空间可导出能力、服务、发布版本、用户数据、会话与运行记录；凭据不导出。跨设备需要重新注入供应商凭据。`device_runtime.py --data /device/private/lego-os --check` 检查参考宿主配置；实际启动需要设备侧受保护环境凭据、Python环境和WebView/音频适配。仅绑定本机，不提供多用户云端安全边界。

## 验证

```sh
python3 -m unittest discover -s tests -q
node --test tests/*.test.mjs
npm run build
```
