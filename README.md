# dsh-dedicated-autocompressor

**本插件正在早期开发测试中，不要用于生产环境。**

DeepSeek Harness 的上下文自动压缩插件。

## 功能

- 默认在 258k token 触发压缩，并强制模型上下文窗口为384k，以解决注意力偏移问题。在压缩中可选择压缩模型和思考强度。
- 在对话中展开、编辑摘要。点击「删除」会临时提高上限并重读原文，下一次请求结束后恢复摘要。
- 按照deepseekai官方分词器和词表重写了分词计数器，在无api校准环境中，对中文token估算更加准确。
- 支持统计、工具输出裁剪和和ui化临时召回原文。
- 依照dsh官方上下文recall，新增工具，压缩后，模型可通过 `recall_context` 在当前会话检索扩展摘要和历史原文，长片段可分段续读。召回结果会保留到下次压缩。
- 点击会话右上角的「历史摘要」即可搜索、编辑或移除条目。每个会话最多保留 12 条，连续 6 次压缩未使用的条目会过期。
- DeepSeek Flash 和 V4 Pro 按各自的消息格式计数，分列工具定义、调用、结果和保留的推理内容。
- `/ctx` 查看用量，`/ctx undo` 临时召回，`/ctx cancel` 取消召回。

## 安装

Beta 1 适用于 DSH `0.3.0-rc.4` 至 `0.3.x`。如果装过旧名 `dsh-auto-compressor`，请先卸载旧版，避免重复加载。

在本仓库根目录安装 Beta 1。

```sh
npm pack
dsh plugin --profile web add ./dsh-dedicated-autocompressor-0.1.0-beta.1.tgz
```

也可以安装 npm 上的已发布版。

```sh
dsh plugin --profile web add dsh-dedicated-autocompressor
```

也可以启用「自定义插件索引」，在「插件 → 发现」中添加[索引地址](https://raw.githubusercontent.com/HPchick/dsh-dedicated-autocompressor/main/dsh-index.json)，选择「上下文自动压缩」。

重启 DSH Web，在「设置 → 上下文自动压缩」中配置。
