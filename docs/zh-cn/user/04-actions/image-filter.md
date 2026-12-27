# 如何开启图片缩略图

如果站点已经能打开 `/images/printer.jpg`，只需在负责提供这张图片的 `serve` 路由里加一行 `image_filter: true`。标准版 LiteGate 已包含这个功能。

## 1. 在图片路由打开开关

打开站点的 YAML 文件。文件部署默认使用 `./sites/`，实际目录由主配置 `config.yaml` 的 `sites_dir` 指定。使用 Consul 或 LiteMesh 管理站点时，在对应的配置源修改同一个站点。

**原图在 OSS**，以下示例使用已配置的存储实例 `minio:products`。在已有路由中保留自己的实例名和桶内目录，将开关与 `storage`、`root` 对齐。首次连接桶可参阅[文件存储配置](../../file-storage.md)。

```yaml
/images:
  strip_prefix: true
  serve:
    storage: minio:products
    root: catalog
    image_filter: true       # 开启此路由的图片处理
```

**原图在本地**，同一个开关放在本地目录的 `root` 下方。这里的 `/images/printer.jpg` 对应 `./photos/printer.jpg`。

```yaml
/images:
  strip_prefix: true
  serve:
    root: ./photos
    image_filter: true
```

两个示例按图片来源选一个，合并到现有站点。如果原配置使用 `file_server: ./photos` 简写，可将它展开为 `file_server:`，再像上例一样缩进填写 `root` 和 `image_filter`。

## 2. 保存并检查配置

文件模式下，运行中的 LiteGate 会自动加载保存后的站点配置。也可以在 LiteGate 的启动目录执行配置检查，使用当前部署的主配置路径：

```sh
litegate -t -config ./config.yaml
```

Windows PowerShell 中，如果程序在当前目录，运行 `.\litegate.exe -t -config ./config.yaml`。若提示 `noimagefilter`，当前使用的是已裁剪图片功能的版本，需要换用包含该功能的标准版。

## 3. 用商品图验证

在浏览器用自己的域名和一张实际存在的 JPEG 或 PNG 图片测试以下两个地址：

| 地址 | 预期结果 |
|---|---|
| `/images/printer.jpg` | 显示原图 |
| `/images/printer.jpg?img=fit:160x160&format=webp` | 返回等比缩略图，宽和高都不超过 160 像素，响应类型为 `image/webp` |

例如，1200×800 的原图会缩成 160×106。打开浏览器开发者工具，在“网络”中查看第二个请求的响应标头，看到 `200` 和 `Content-Type: image/webp` 即可确认该 JPEG 已被处理。

列表显示缩略图、点击查看原图，可以这样写：

```html
<a href="/images/printer.jpg">
  <img src="/images/printer.jpg?img=fit:160x160&amp;format=webp" alt="打印机">
</a>
```

直接访问 URL 时参数之间使用 `&`。在 HTML 属性里写 `&amp;`。网关可读取 JPEG、PNG 原图并输出 WebP；如果桶里的原图已经是 WebP，可使用阿里云 OSS 的图片缩放功能。[OSS 图片缩放说明](https://help.aliyun.com/zh/oss/user-guide/resize-images-4)

要关闭该路由的图片功能，将 `image_filter` 改为 `false` 或删除这一行，保存配置即可。

更多操作、OSS 接入示例和图片大小限制见[图片处理参数](serve.md#图片处理参数)。
