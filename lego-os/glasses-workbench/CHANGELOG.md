# Lego OS 更新日志

## 2026-12-03

- B 站的浏览与普通播放页面预留底部操作栏，滚动视频列表时仍可看到移焦、确认和返回提示。沉浸播放继续使用完整画幅。
- Widget 看板新增哔哩哔哩入口，复用 12 月 1 日已移植的应用、播放器与数据路由。

## 2026-12-01

- 用 GlassTube 源仓库 `0d7baea` 的实际页面和 Bilibili 工作台实现替换模拟器重绘版；接入 Lego OS 控制器、透明布景以及去底色 YouTube 标志。

- Bilibili 合并媒体初始化与索引读取，低码率起播并按网络升档；失败时可重试、切到官方播放器或打开原站。
- GlassTube 播放页按参考源码移植画面、进度、标题和控件顺序；应用整页透出街景，图标不再叠加独立底色。
- Kai 在唤醒时预连接已配置的 Qwen 实时模型，录音转为 16 kHz 单声道，并行读取语音配置及预取下一段播报。

- 模拟器应用中心增加 Bilibili；公开播放与账号连接分开，支持 600×800 和 800×600。方向键从标签直接下移到内容。
- GlassTube 增加首页、为你推荐、话题、片库、搜索五个页面。控制器点播、同列表下一条、返回原焦点和 Kai 点播交接沿用原系统流程。
- YouTube 提前加载控制脚本并与播放器启动并行；Bilibili 不再等待详情和字幕再开播。分别记录播放器就绪和实际进入播放状态的时间。

## 2026-11-27

- 上线 GlassTube 应用界面，搜索结果自动聚焦首条，确认播放并在返回时恢复列表焦点。
- 播放器支持前后跳 10 秒、当前列表下一条、字幕请求、声音与画面放大。嵌入播放受限时提供重试、下一条和 YouTube 官方入口。
- Kai 对话内先显示真实搜索结果，确认观看后进入应用。横竖屏的控制器路径和实际开播已在本地模拟器验收。

## 2026-11-26

- 统一看板 Small 卡片的外框高度（260 逻辑像素），覆盖已有内容与等待读取两种状态。
- 镜片内的系统文字使用白色。看板采用 19% 浅色合成和局部高斯模糊，保留街景细节。
- Kai 新增挥手、跃起和落地帧，保留观察、坐姿和转身。待机及唤醒的角色运动在内缩的安全区内进行。
- 个人助手只展示当前气泡。YouTube 结果可在对话内选择，确认观看后进入应用播放。机票行程可在对话内核对，出票需要供应商授权。

Kai 新姿态由内置图像生成工具制作，素材保存在 `static/assistant/kai-gestures.webp`。生成提示如下。

> Create one transparent 2 by 2 sprite atlas of Kai from the supplied reference. Match the indigo eyes, magenta forehead and belly, periwinkle body, four ears and tiny paws exactly. Keep poses full body with generous equal clear margins, exactly one sprite centered within each quadrant of the square atlas, no text/box/props/shadow. Upper left Kai raises the right paw to wave beside the face; upper right Kai waves the same paw farther out, body stays put; lower left Kai mid-jump with both paws raised, full head and feet visible; lower right Kai crouches gently on landing, feet close together, full body. Consistent camera framing, lighting, same size. True transparent alpha, clean edges. Sprites never touch the cell edges.
