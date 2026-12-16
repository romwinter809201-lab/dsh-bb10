# Web Lite · 在黑莓浏览器中看图提问

这个可选的 HTML 客户端参考了 donggua 的 [DeepSeek for BlackBerry 10](https://github.com/romwinter809201-lab/dsh-bb10)。感谢原项目为 Q20 上的聊天界面和 API 直连提供参考。网页版与原生版分别运行，共用仓库的 [MIT 许可证](../LICENSE)。

## 在手机上打开

1. 从可信的仓库副本中取出 `deepseek-lite.html` 和 `deepseek-icon.png`，放进黑莓的同一个文件夹。图标文件可选。
2. 在文件管理器中选择 HTML 文件，用系统浏览器打开。如果出现源代码，返回文件管理器，改用「打开方式」选择浏览器。
3. 点右上角「密钥」，填入你自己的 [DeepSeek API Key](https://platform.deepseek.com/)，保存后先试发一条文字消息。
4. 选择一张图片，等到显示「图片已就绪」再点「发送」。可以只发图片，也可以先输入问题。点「收起输入」可以腾出阅读空间。

页面不需要电脑中继或手机上的 Python 服务。请求由浏览器直接发往 `https://api.deepseek.com/chat/completions`，需要联网。页面使用 `deepseek-flash` 和联网搜索工具，能否搜索或读取图片取决于 [API 支持情况](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)。联网搜索是否实际触发请查看回复状态。

## 图片、对话和密钥

- 选择图片时只在本机预览，点「发送」才上传。支持浏览器能解码的 JPG、PNG、GIF 和 WebP。原文件上限为 8 MiB，大图会尝试缩到最长边 1280 像素。编码后仍超过 4 MiB 的图片需要先缩小。
- 每次请求最多附带之前的 12 条消息。追问可能再次发送最近的图片。发送新图时会从请求上下文移除旧图，点「新对话」可清空本页的对话。刷新会丢失聊天记录。
- API 可能收费。请勿上传敏感图片，原图可能包含位置等元数据。选中「在本机记住密钥」会将密钥明文存入浏览器的 localStorage。默认不勾选。要清除密钥，请取消勾选、清空输入框并保存。部分浏览器限制本地文件的存储或跨域请求。
- 不要把密钥写进 HTML、测试用例或问题报告。请勿在来源不明的在线副本中输入密钥。

## 验证

原始网页版在 BlackBerry Classic SQC100-1、BB10 10.3.3.3216 上完成过选图及问答。此目录的回归测试使用桌面 Chromium 和模拟 API，不使用真实密钥。其他机型、本地文件权限及浏览器版本可能有差异。

在本目录执行以下命令即可运行测试。需要 Node.js 20 或更高版本。Node.js 和 Playwright 仅供开发者测试使用。

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node --test test_image_upload.mjs
```

真机复测时，建议按顺序试一次文字提问、选图后移除、单图发送、追问、切换新图、点「新对话」后再次发送。网络错误时可以保留原图和问题重试。
