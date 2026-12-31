# 清宵 · 弦凝清霄 1.2.0

发布日期：2026-12-31

这是合并皮肤与桌宠的全量体验、稳定性与安全加固版本。

- 包名：`@taosee258/dsh-client-ui-skin-qingxiao`
- 版本：`1.2.0`
- 支持：DSH `0.4.0-rc.1`、`0.4.0-rc.2`（并保留旧版兼容声明）

## 主要更新

- DSH 设置分区新增未应用草稿的 24 小时会话恢复、冲突过滤与“放弃草稿”；保存期间点关闭会排队完成，不再卡死。
- 修复宽矮窗口设置弹窗近乎全屏、600×500 调色盘正文过窄、嵌入态保存提示被吞，以及桌宠菜单、主题预览、人格弹窗的键盘焦点与 Esc 层级。
- 全量补齐控件可访问名称和状态；多尺寸、主题导入、人格、试用小屋、相册、偏好卡与诊断流程回归通过。
- 设置、位置、方案、人格与媒体写入改为串行原子事务；损坏文件保留 `.corrupt` 备份，媒体索引可从 `.bak` 与磁盘文件恢复。
- 写接口统一同源、JSON Content-Type 与精确 MIME 校验，超限请求立即返回 413；桌面控制器与宿主生命周期、单实例和热重载清理更稳。
- 桌面宿主采用最小环境白名单、令牌 Cookie 跳转、同源导航白名单、权限拒绝、偏好缓存与 1MB 日志轮转。
- 精确摆放和桌面触点只在宿主运行时可用；宿主崩溃或退出后不再把设置写入不可见窗口。

## 安装

```sh
dsh plugin --profile desktop remove '@taosee258/dsh-client-ui-skin-qingxiao'
dsh plugin --profile desktop add ./taosee258-dsh-client-ui-skin-qingxiao-1.2.0.tgz
```

如果 profile 的 `cordis.patch.yml` 里仍有 `ui-skin-qingxiao disabled: true`，请移除后再启动 DSH。升级桌面模式前建议先关闭旧 DSH，避免旧 `QingxiaoPetHost.exe` 被 Windows 占用。
