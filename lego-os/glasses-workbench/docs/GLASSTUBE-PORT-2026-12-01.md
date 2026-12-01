# GlassTube 源码迁移记录

基准：[cherrychocolate/glasstube main · 0d7baea](https://github.com/cherrychocolate/glasstube/commit/0d7baeaff6e38cdcc3c626322f31733b9c49c482)，2026-11-27 19:21:25（UTC+8）。这个提交不属于 MyCraft 仓库。

- YouTube 直接承载该版本的 `index.html`；保留原版页面、片库、卡片菜单、列表焦点和播放器状态机。Lego OS 只加同源控制器桥、官方在线检索、Kai 打开指定视频、声音和失败恢复。街景通过透明容器透出；应用图标使用透明 SVG 而非旧的位图。
- Bilibili 直接使用同提交的 `workbench/public/bilibili-*` 和路由，以 Lego OS 外壳适配。保留该版本请求限流、条目不存在、临时失败的区分，并保留本项目低码率和合并初始化 Range 的优化。没有把游客接口当作账号登录后的取源通道。
- 本机确认源版页面和透明标志返回 200；实际 BV1or1HzXEi1 返回 DASH 和 4 个分集。该次网络波动下 API 请求用时 10.93 秒，不等同于开播耗时。嵌入浏览器自动化本轮连接超时，未把接口连通记作完整横竖屏交互验收。
