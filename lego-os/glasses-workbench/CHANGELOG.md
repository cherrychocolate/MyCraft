# Lego OS 更新日志


## 2026-12-04 · 模拟器应用中心、阅读、首页看板与 APL

对照 MyCraft 主分支基线 `14c161b`。本次四项功能各有独立提交，可按需移植。

| 提交 | 功能 | 相比基线的变化 | 合并范围 |
| --- | --- | --- | --- |
| `24f8bca` | 应用中心 | 从逐行滚动改为每页最多三行，横屏最多六列，竖屏最多四列。每行左对齐，整块网格和右侧竖排玻璃圆点垂直居中。第一页先显示本机最近使用，后续按名称排序。分组在原列表上以玻璃浮层展开，支持新建、改名、调整成员和移除。按返回保留页码和分组焦点。 | `os-app-launcher.js`、应用中心样式、手柄焦点接线和 `os.html` 资源版本。保留方向键、滚轮与竖向滑动。分组使用现有 OS 设置，最近使用存本机浏览器。 |
| `a53d58a` | 中文阅读 | 新增「阅读」，从中文维基文库官方 API 直接读取《西游记》《红楼梦》《三国演义》。支持 20px 正文、非白色玻璃界面、章节目录、控制器滚动和本机续读。 | 新增 `os-reader.js`、`os-reader.css`，复用应用入口和手柄。需要能访问中文维基文库，无需 API Key。Reddit 接入保持原样。 |
| `34a38bc` | 首页固定看板 | 从主页设置按服务选择，扩展为「看板 → 编辑」和主页设置共用同一选择器。支持自动、留空或选定一种卡片，如待办、下一项日程、今日日程或天气。 | `lego-home.js`、`os-cache.js`、`os-content-first.js`。已有的 `homePinServiceId` 继续有效，可选的 `homePinWidgetId` 用于记录卡片样式。保留 Bilibili 的看板入口。 |
| `58c58f2` | 实时 APL | 控制台新增每秒刷新的显示层亮度。授权采样后包含播放器实际帧，排除街景、摄像头和模拟边框。未授权时可在支持的静态画面显示页面估算。 | 新增 `os-apl.js`、`os-apl.css` 及资源注册。实帧需要浏览器支持 Element Capture，并授权共享当前标签页。画面在本地计算。 |

### 选择性合并

- 可在目标分支用 `git cherry-pick -x <提交号>` 选取单项。四项功能之间没有运行时依赖，均复用模拟器现有接口。
- 不同版本的 `static/os.html` 可能在资源注册这一行冲突。手工保留目标分支已有资源，只添加或更新所选功能的资源项。若选择阅读或应用中心，按所选功能合入 `os-device.js` 对应的焦点分支，保留目标分支的播放器和助手逻辑。
- 此次同步的对象是 GitHub 主分支源代码。Muse 语音仍在独立分支，本机配对状态、数据库、凭证及会话记录均不在此次同步范围内。在线版本沿用既有部署。

### 验收

- 从主分支基线整合后的独立模拟器通过 111 项 Python 测试。横竖屏验证了分组展开、方向键移动和返回回焦，网格及分页圆点均与模拟屏幕的垂直中线对齐。
- 使用测试数据从看板编辑中将待办固定到首页。阅读器从官方 API 取得《西游记》正文，并验证 20px 字号。
- 整合副本验证了 APL 控制台及其页面估算。街景中实际采样 YouTube 的横竖屏验收在本地开发版完成。摄像头背景通过同一隔离边界排除，本轮未实开摄像头。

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

## 2026-12-15 · Stable checkpoint before Kai companion experiments

- Retains main's launcher, APL, home widget management and Bilibili controls.
- Adds local Muse bridge and scoped connector actions, Runtime V2 grants, personal feed, reading and media checkpoints. Device pairing and credentials are not included.
- Shares Optical V2 service surfaces and Beeper 01 weather, adds proposal checks and official GlassTube startup recovery. Embedded video availability and startup latency remain provider-dependent.
- The companion interaction experiment is deliberately excluded. No live deployment or generated release assets.
