# dsh-dedicated-autocompressor

DeepSeek Harness 的上下文自动压缩插件。

## 功能

- 默认在 258k token 触发压缩，可选择压缩模型和思考强度。
- 在对话中展开、编辑摘要。点击「删除」会临时提高上限并重读原文，下一次请求结束后恢复摘要。
- 支持离线分词的模型可统计中英文 token、裁剪工具输出和临时召回原文。
- `/ctx` 查看用量，`/ctx undo` 临时召回，`/ctx cancel` 取消召回。

## 安装

```sh
dsh plugin --profile web add https://github.com/HPchick/dsh-dedicated-autocompressor/archive/refs/heads/main.tar.gz
```

重启 DSH Web，在「设置 → 上下文自动压缩」中配置。
