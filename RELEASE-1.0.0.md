# 清宵 · 弦凝清霄 1.0.0

发布日期：2026-12-30

这是清宵皮肤与桌宠合并后的首个正式版本：

- 包名：`@taosee258/dsh-client-ui-skin-qingxiao`
- 版本：`1.0.0`
- 支持：DSH `0.2.2-rc.3`、`0.3.0-rc.4`、`0.4.0-rc.1`、`0.4.0-rc.2`

## 融合内容

- 原有皮肤功能、设置、人格与资源不变。
- 加入三形态 Live2D 桌宠、右键/键盘菜单、点击回应、短音、陪坐、会话思考与完成反馈。
- 迁移原独立桌宠设置页与试用小屋到插件内，可从 DSH 设置分区、调色盘「桌宠设置」和桌宠右键菜单打开。
- 设置页与桌宠菜单沿用独立桌面端的浅色纸墨 UI；设置内容以紧凑浮窗显示，不强制铺满 DSH 窗口。
- 设置页支持鼠标滚轮、触控和键盘滚动；弹窗具备未保存确认、焦点保持、背景滚动隔离与快捷键隔离。
- 支持「DSH 窗口内」与「电脑任意位置」两种显示模式；桌面模式使用透明置顶 WebView2 宿主，支持点击穿透、拖动定位、跨屏精确摆放、桌面触点互动、置顶与全屏时自动隐藏。
- 只注册一个 `ui-skin-qingxiao` 插件入口，不再需要独立桌宠包。

## 当前边界

- 独立 Windows 开机启动暂未接入，设置页会禁用并明确说明；开机后需先启动 DSH。

## 安装

```sh
dsh plugin --profile desktop add ./taosee258-dsh-client-ui-skin-qingxiao-1.0.0.tgz
dsh plugin --profile desktop remove '@taosee258/dsh-client-ui-pet-qingxiao'
```

如果 profile 的 `cordis.patch.yml` 里仍有旧测试留下的 `ui-skin-qingxiao disabled: true`，请移除该禁用项后再启动 DSH。
