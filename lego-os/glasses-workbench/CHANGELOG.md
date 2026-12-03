# Lego OS 更新日志

## 2026-12-03

- 重做本地 OS 看板。即时摘要采用等高双列，完整日程独占一行；预算和番茄时钟合并进入同一布局。看板编辑统一管理服务变体和会话卡；方向键按视觉行走，返回保留卡片焦点。
- Grok Bot 本机桥接增加独立配对口令文件，默认只监听本机；桌面客户端更新及远程配对待确认。

- 本地第二阶段：旅行预算、YouTube 和番茄时钟共用技能注册、权限和 Session 存储。GlassTube 保存选片与播放器进度，Kai 可以读取并恢复；新开窗口时停在上次位置，等用户确认播放。
- 番茄时钟可从 Kai 创建，确认后为首页、看板和应用窗口提供同一份计时状态。新增本机 MCP，仅向外部代理提供番茄时钟草稿和查询。

- Kai 可用一句话创建本地旅行预算。对话、账本和看板共用一个 Session；可用控制器改账，关闭网页后由本地服务继续检查。从看板可恢复同一账本。
- 订票 Session 经确认后只获得剩余额度和币种，不共享账目和对话；本次不接入出票服务。
- B 站的头部标签按下后保留当前焦点。镜片内文字使用白色，老版选中态和弹层改用共用玻璃材质。

## 2026-12-01

- 用 GlassTube 源仓库 `0d7baea` 的实际页面和 Bilibili 工作台实现替换模拟器重绘版；接入 Lego OS 控制器、透明布景以及去底色 YouTube 标志。

- Bilibili 合并媒体初始化与索引读取，低码率起播并按网络升档；失败时可重试、切到官方播放器或打开原站。
- GlassTube 播放页按参考源码移植画面、进度、标题和控件顺序；应用整页透出街景，图标不再叠加独立底色。
- Kai 在唤醒时预连接已配置的 Qwen 实时模型，录音转为 16 kHz 单声道，并行读取语音配置及预取下一段播报。

- 模拟器应用中心增加 Bilibili；公开播放与账号连接分开，支持 600×800 和 800×600。方向键从标签直接下移到内容。
- GlassTube 增加首页、为你推荐、话题、片库、搜索五个页面。控制器点播、同列表下一条、返回原焦点和 Kai 点播交接沿用原系统流程。
- YouTube 提前加载控制脚本并与播放器启动并行；Bilibili 不再等待详情和字幕再开播。分别记录播放器就绪和实际进入播放状态的时间。

## 2026-11-26

- 统一看板 Small 卡片的外框高度（260 逻辑像素），覆盖已有内容与等待读取两种状态。
- 镜片内的系统文字使用白色。看板采用 19% 浅色合成和局部高斯模糊，保留街景细节。
- Kai 新增挥手、跃起和落地帧，保留观察、坐姿和转身。待机及唤醒的角色运动在内缩的安全区内进行。
- 个人助手只展示当前气泡。YouTube 结果可在对话内选择，确认观看后进入应用播放。机票行程可在对话内核对，出票需要供应商授权。

Kai 新姿态由内置图像生成工具制作，素材保存在 `static/assistant/kai-gestures.webp`。生成提示如下。

> Create one transparent 2 by 2 sprite atlas of Kai from the supplied reference. Match the indigo eyes, magenta forehead and belly, periwinkle body, four ears and tiny paws exactly. Keep poses full body with generous equal clear margins, exactly one sprite centered within each quadrant of the square atlas, no text/box/props/shadow. Upper left Kai raises the right paw to wave beside the face; upper right Kai waves the same paw farther out, body stays put; lower left Kai mid-jump with both paws raised, full head and feet visible; lower right Kai crouches gently on landing, feet close together, full body. Consistent camera framing, lighting, same size. True transparent alpha, clean edges. Sprites never touch the cell edges.

## 2026-12-03 · Muse 语音与本地模拟器

- Kai 优先连接已配对的个人 Muse；支持受限番茄技能、草稿确认、本地计时和断连后的文字助手。
- 本机加入自动断句和 Muse WAV 原声实验，分别记录转写、首字与开播。已接单的请求不会重复派发，Muse 原声缺失时显示失败，不用 Qwen 代播。
- 实体麦克风、英文识别与 800ms 首字仍待最终验收。
