# 清宵 · 弦凝清霄 1.3.1

发布日期：2026-12-31

这是针对桌宠菜单可读性、去装饰图标与全站下拉控件统一的修复版本。

- 包名：`@taosee258/dsh-client-ui-skin-qingxiao`
- 版本：`1.3.1`
- 支持：DSH `0.4.0-rc.1`、`0.4.0-rc.2`（并保留旧版兼容声明）

## 主要修复

- 去掉桌宠菜单标题和分页前的黄色菱形装饰；选中指示改为清晰的功能性勾选标记。
- 修复深色 DSH 主题下菜单背景变暗但正文仍偏暗的问题，深/浅主题分别使用可读玻璃配色。
- 桌宠右键菜单、设置页、试用小屋与 standalone 页面全部下拉统一为自绘毛玻璃选择器，支持键盘、视口翻转、滚动和禁用态。
- 统一时间输入、复选、文件选择等系统感控件的视觉；支持减少动态、减少透明度与高对比模式。
- 修复首次深色默认在页面重载时覆盖用户浅色选择的问题。

## 安装

```sh
dsh plugin --profile desktop remove '@taosee258/dsh-client-ui-skin-qingxiao'
dsh plugin --profile desktop add ./taosee258-dsh-client-ui-skin-qingxiao-1.3.1.tgz
```

如果 profile 的 `cordis.patch.yml` 里仍有 `ui-skin-qingxiao disabled: true`，请移除后再启动 DSH。升级桌面模式前建议先关闭旧 DSH，避免旧 `QingxiaoPetHost.exe` 被 Windows 占用。
