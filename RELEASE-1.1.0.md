# 清宵 · 弦凝清霄 1.1.0

发布日期：2026-12-31

这是合并版皮肤与桌宠的稳定性与体验大修版本：

- 包名：`@taosee258/dsh-client-ui-skin-qingxiao`
- 版本：`1.1.0`
- 支持：DSH `0.4.0-rc.1`、`0.4.0-rc.2`（并保留旧版兼容声明）

## 主要修复

- 修复“电脑任意位置”桌宠真实系统右键、点击和拖动失效：WPF 透明窗口改为可接收输入的 1-alpha 背景层，并保留逐像素穿透。
- 桌面宿主加入父 DSH 进程守护与单实例互斥；重启、异常退出或重复启动不再留下多个置顶窗口抢鼠标。
- 修复桌面模式跨屏精确摆放、九宫格、1px/8px 微调、撤回、桌面触点和窗口/桌面位置互相污染。
- 设置页修复 iframe 定高与滚动：支持鼠标、触屏和键盘滚动，底部按钮固定，页签切换回顶。
- 修复未保存草稿被父层关闭跳过确认、焦点逃逸、背景滚轮跟随、弹窗期间快捷键误触发，以及嵌入 `no-drag`。
- 修复试用来客路径、相册 PNG 下载、可见性初始化顺序，并恢复独立桌面端浅色纸墨 UI 与紧凑浮窗。
- 修复主题设置保存并发、`hotkeyFocus` 校验、人格文档超限写入、人格库创建/导入未启用、设置/人格文件原子写入。

## 安装

```sh
dsh plugin --profile desktop add ./taosee258-dsh-client-ui-skin-qingxiao-1.1.0.tgz
dsh plugin --profile desktop remove '@taosee258/dsh-client-ui-pet-qingxiao'
```

如果 profile 的 `cordis.patch.yml` 里仍有 `ui-skin-qingxiao disabled: true`，请移除后再启动 DSH。
