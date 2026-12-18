# dsh-dedicated-autocompressor

**本插件正在早期开发测试中，不要用于生产环境。**

DeepSeek Harness 的上下文自动压缩插件。

## 功能

- 默认在 258k token 触发压缩，可选择压缩模型和思考强度。
- 在对话中展开、编辑摘要。点击「删除」会临时提高上限并重读原文，下一次请求结束后恢复摘要。
- 支持离线分词的模型可统计中英文 token、裁剪工具输出和临时召回原文。
- DeepSeek Flash 和 V4 Pro 按各自的消息格式计数，分列工具定义、调用、结果和保留的推理内容。
- `/ctx` 查看用量，`/ctx undo` 临时召回，`/ctx cancel` 取消召回。

## 安装

如果装过旧名 `dsh-auto-compressor`，请先卸载旧版，避免重复加载。

```sh
dsh plugin --profile web add dsh-dedicated-autocompressor
```

也可以启用「自定义插件索引」，在「插件 → 发现」中添加[索引地址](https://raw.githubusercontent.com/HPchick/dsh-dedicated-autocompressor/main/dsh-index.json)，选择「上下文自动压缩」。

重启 DSH Web，在「设置 → 上下文自动压缩」中配置。
