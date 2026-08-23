# Cloud-PE Edge Services

Cloud-PE 的开源边缘下载网关与目录刷新任务。

## 当前功能

- `p0-edgeone.cloud-pe.cn` → `files-edgeone.cloud-pe.cn/d/下载/`
- `p1-edgeone.cloud-pe.cn` → `files-edgeone.cloud-pe.cn/d/pic/`
- `p2-edgeone.cloud-pe.cn` → `files-edgeone.cloud-pe.cn/d/下载/`
- `el-edgeone.cloud-pe.cn` → `zfile.edgeless.top/d/插件包/`
- 每小时第 7、37 分钟匿名枚举 `zfile.edgeless.top/插件包`
- 复用上游返回的 OpenList `sign`，生成兼容的 `edgeless-plugins.json`
- 生成结果低于安全阈值时拒绝覆盖上一份缓存
- 快照与最新版写入 EdgeOne Blob，无需 VPS 或数据库

## 本地验证

需要 Node.js 20 或更高版本：

```bash
npm ci
npm test
npm run catalog:edgeless
```

## GitHub Actions 配置

在仓库 Secrets 中配置：

- `EDGEONE_BLOB_PROJECT_ID`
- `EDGEONE_BLOB_API_TOKEN`

工作流会在每小时第 7、37 分钟执行，也支持手动触发。未配置 `EDGEONE_BLOB_API_TOKEN` 时任务会安全跳过，不会产生失败的定时运行。GitHub 定时任务可能延迟，因此公开 API 应始终保留上一份成功快照。

## EdgeOne 网关部署

将仓库部署为 EdgeOne Makers 项目，然后绑定四个 `*-edgeone.cloud-pe.cn` 域名。网关只接受 GET/HEAD，保留 Range 和签名查询参数，并透传上游重定向；大文件不会写入 EdgeOne Blob。

EdgeOne CLI 编译完成后、打包 `.edgeone` 前运行：

```bash
npm run prepare:deployment
```

这会移除纯网关不需要的 `filesystem` 路由，确保包括 `/` 在内的所有路径都进入 Edge Function。

`bbs`、`chat`、`twikoo`、`status`、`onetap` 不属于本项目，也不会接入 EdgeOne。
