# Enable image thumbnails

If your site already serves `/images/printer.jpg`, add `image_filter: true` to the `serve` route that handles that image. Standard LiteGate builds include the image filter.

## 1. Enable the filter on the image route

Open your site's YAML file. File-based deployments use `./sites/` by default. The `sites_dir` setting in the main `config.yaml` specifies the actual directory. If Consul or LiteMesh manages your sites, edit the same site in that configuration source.

**For OSS originals**, the example below uses an existing storage instance named `minio:products`. Keep your instance name and bucket prefix. Add the switch at the same indentation as `storage` and `root`. To connect a bucket for the first time, see the [file storage guide](../../file-storage.md).

```yaml
/images:
  strip_prefix: true
  serve:
    storage: minio:products
    root: catalog
    image_filter: true       # Enable image processing on this route
```

**For local originals**, add the same switch alongside the local `root`. Here `/images/printer.jpg` maps to `./photos/printer.jpg`.

```yaml
/images:
  strip_prefix: true
  serve:
    root: ./photos
    image_filter: true
```

Choose the example that matches your image source and merge it into the existing site. If your route uses the shorthand `file_server: ./photos`, expand it to a `file_server:` mapping and indent `root` and `image_filter` underneath it as above.

## 2. Save and check the configuration

A running file-based deployment automatically reloads saved site changes. To check the configuration explicitly, run this command from LiteGate's working directory with the path to your main configuration:

```sh
litegate -t -config ./config.yaml
```

In Windows PowerShell, use `.\litegate.exe -t -config ./config.yaml` if the executable is in the current directory. An error mentioning `noimagefilter` means your binary was built with image filtering excluded. Use a standard build to enable the route.

## 3. Verify with a product image

Open both URLs on your own site, substituting the path of an existing JPEG or PNG image:

| URL | Expected response |
|---|---|
| `/images/printer.jpg` | Original image |
| `/images/printer.jpg?img=fit:160x160&format=webp` | Proportional thumbnail up to 160 pixels wide and high, served as `image/webp` |

A 1200×800 original produces a 160×106 thumbnail. In your browser's Network panel, inspect the second request. Status `200` and `Content-Type: image/webp` confirm the JPEG was processed.

To show the thumbnail in a listing and open the original on click:

```html
<a href="/images/printer.jpg">
  <img src="/images/printer.jpg?img=fit:160x160&amp;format=webp" alt="Printer">
</a>
```

Use `&` between parameters in a URL and `&amp;` inside an HTML attribute. The gateway reads JPEG and PNG originals and can return WebP. For originals already in WebP, Alibaba Cloud OSS also offers image resizing. [OSS image resizing](https://help.aliyun.com/en/oss/user-guide/resize-images-4)

To disable the feature on a route, set `image_filter` to `false` or remove the line, then save the site configuration.

See [Image filter parameters](serve.md#image-filter-parameters) for other operations, OSS configuration examples and image size limits.
