# 清宵 · 弦凝清霄 1.3.0

发布日期：2026-12-31

这是插件管理页、桌宠右键菜单、设置页与试用小屋的统一视觉和交互大修版本。

- 包名：`@taosee258/dsh-client-ui-skin-qingxiao`
- 版本：`1.3.0`
- 支持：DSH `0.4.0-rc.1`、`0.4.0-rc.2`（并保留旧版兼容声明）

## 主要更新

- 插件管理页顶栏与工作区统一为清宵玻璃；“我的 / 发现”吸顶不丢；刷新、添加插件、下拉按钮分离且对比度达标。
- 修复配置页保存按钮白底白字、弹窗禁用安装按钮实心低对比，以及危险/恢复默认/窄屏遮挡等同类问题。
- 桌宠右键菜单改为月白毛玻璃四页签“外观 / 待机 / 互动 / 桌面”，标题改为“桌宠设置”，窗口与桌面宿主共享同一 UI、字段和保存通道。
- 快捷菜单补齐显示模式、精确摆放、跟随、定时安静、会话反馈总开关、桌面窗口行为与完整设置入口；桌面宿主也能直接打开完整设置并定位到对应页签。
- 设置页移除多余“清宵”，统一卡片、标题、说明、控件、按钮、间距与响应式规范；试用小屋同步重排并移除重复标题。
- 支持键盘操作、焦点返回、减少透明度、减少动态效果与高对比模式。

## 安装

```sh
dsh plugin --profile desktop remove '@taosee258/dsh-client-ui-skin-qingxiao'
dsh plugin --profile desktop add ./taosee258-dsh-client-ui-skin-qingxiao-1.3.0.tgz
```

如果 profile 的 `cordis.patch.yml` 里仍有 `ui-skin-qingxiao disabled: true`，请移除后再启动 DSH。升级桌面模式前建议先关闭旧 DSH，避免旧 `QingxiaoPetHost.exe` 被 Windows 占用。
