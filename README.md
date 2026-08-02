# Obsidian 知乎收藏同步

将一个知乎收藏夹中的回答和文章导入 Obsidian，保存为带 YAML 元数据的 Markdown 文件。支持分页、重复同步、正文图片本地化和失败条目隔离。

## 安装

```bash
npm install
npm run build
```

然后把以下文件复制到 Vault 的 `.obsidian/plugins/zhihu-favorites-sync/`：

- `main.js`
- `manifest.json`
- `versions.json`

重启 Obsidian，在“设置 → 第三方插件”中启用“知乎收藏同步”。也可以使用 BRAT 或符号链接进行开发安装。

## 配置与使用

1. 在知乎打开目标收藏夹，从网址 `https://www.zhihu.com/collection/123456789` 取得收藏夹 ID。
2. 登录知乎，打开浏览器开发者工具，在 Network 中选择一个 `www.zhihu.com/api/` 请求，从 Request Headers 复制完整 `Cookie` 值。
3. 在 Obsidian 的插件设置中填写收藏夹 ID 和 Cookie。
4. 点击左侧下载图标，或从命令面板运行“同步知乎收藏夹”。

Cookie 属于敏感登录信息，只应保存在自己的设备上，不要提交或分享插件目录中的 `data.json`。

## 文件规则

笔记名包含稳定的知乎类型和 ID，例如：

```text
为什么…… [zhihu-answer-123456789].md
```

因此同一条内容不会重复创建。若标题在知乎发生变化，旧文件名不会被自动重命名；这是为了避免破坏 Obsidian 内部链接。

## 限制

- 知乎没有为此用途提供稳定的公开 API，网页接口变化后可能需要更新插件。
- Cookie 会过期，出现 401/403 时请重新复制。
- 仅支持 Obsidian 桌面端；移动端不会加载此插件。
- 当前重点支持回答和专栏文章，其他收藏内容会尽力按接口返回内容导入。

## 开发

```bash
npm run dev
```

`main.js` 会在源码变化时自动重新构建。
