# dsh-dedicated-autocompressor

[简体中文](./README.md) · **English** · [Русский](./README.ru.md) · [Français](./README.fr.md)

Automatic context compression for DeepSeek Harness. In long conversations, models like Flash sometimes lose sight of the original goal or bring back requirements you’ve already changed. This plugin turns earlier messages into summaries you can edit. If a detail is missing, you can ask the model to look up the original wording. The aim is to help you chat, write, or work on a project in one window without having to keep explaining what came before.

[Installation](#installation) · [Usage](#usage) · [Settings](#settings) · [Model support](#model-support) · [FAQ](#faq)

## Features

- **Automatic compression** starts at 258k tokens by default. The plugin caps input in DSH at 384k tokens and prioritizes room for the model’s reply. Compression never interrupts a reply in progress.
- **Context usage.** The redesigned local token counter for DeepSeek Flash and V4 Pro uses the official vocabularies and tokenization rules. DSH’s built-in context meter and usage breakdown show estimates even when the API returns no usage data. Type `/ctx` to see how much space Chinese characters, English text, system prompts, and tools take up.
- **Editable summaries.** Expand **Context summary** in the conversation to make changes. You can also have the model reread the original messages once, with a temporary limit of 320k or 370k tokens.
- **On-demand recall** lets the model use `recall_context` to search extended notes and the original messages behind a summary. You can search, edit, and remove entries in **Summary history**. Each conversation has its own recall index.
- **A separate summary model** lets you use one model for the conversation and another for summaries. You can choose the summary model and its reasoning effort in settings.

## Installation

Version 0.1.0 supports only DSH Web `>=0.4.0-rc.1 <0.5.0-0` and has been tested on both RC1 and RC2. Installing either release of DSH via npm requires Node.js `^24.22.3 || >=26.13.1`. Run `node --version` and `dsh --version` to check your versions.

If you installed the old `dsh-auto-compressor` package, run `dsh plugin --profile web remove dsh-auto-compressor` first to avoid loading both versions.

### 1. Install from npm or a plugin index

On DSH 0.4, run the command below to install or upgrade to 0.1.0. If you’re still using DSH 0.3 (starting with `0.3.0-rc.4`), use `dsh-dedicated-autocompressor@0.1.0-beta.2` instead.

```sh
dsh plugin --profile web add dsh-dedicated-autocompressor@0.1.0
```

Alternatively, enable **Custom plugin indexes** in DSH, open **Plugins → Discover**, add the URL below, and search for **Auto Compressor**. Check the version before installing.

```text
https://raw.githubusercontent.com/HPchick/dsh-dedicated-autocompressor/main/dsh-index.json
```

### 2. Install 0.1.0 from source

If you already have the source for `v0.1.0`, start with `npm pack` in the repository root.

```sh
git clone --branch v0.1.0 --depth 1 https://github.com/HPchick/dsh-dedicated-autocompressor.git
cd dsh-dedicated-autocompressor
npm pack
dsh plugin --profile web add ./dsh-dedicated-autocompressor-0.1.0.tgz
```

### Verify the installation

Restart DSH Web and open **Settings → Automatic context compression**. Choose a conversation model and type `/ctx` in the conversation. The command currently reports its status in Chinese.

If you installed via npm, save your settings and click **Check for updates** in the bottom right. DSH automatically installs the latest compatible stable release. Restart DSH Web if prompted.

- **离线分词** (local tokenization) means the plugin can count tokens, trim tool output, and temporarily reread original messages.
- **仅自动压缩** (automatic compression only) means the plugin relies on DSH’s usage meter to decide when to compress. See [Model support](#model-support) to add a local tokenizer.

## Usage

Chat or run tasks as usual. To see compression in action sooner, set **When to compress** to 64k. If trimming long tool outputs frees up enough space at the threshold, the plugin skips summarization for that round.

### View and edit the main summary

After compression, a collapsed **Context summary** appears in the conversation. Expand it to see what the model will receive in subsequent requests. The token count beside the heading shows how much history was compressed.

If the summary gets something wrong or leaves out a detail, wait for the reply to finish, click **Edit summary**, make your changes, and save. Subsequent requests use the revised main summary.

| Goal | Where to go | What changes |
| --- | --- | --- |
| Correct a requirement for future replies | Context summary → Edit summary | Updates the main summary currently in use |
| Reread a passage on the next request | Context summary → Delete | Replaces the summary with a read-only copy of that passage for one request, then restores the summary |
| Add a detail for later lookup | Summary history → Edit notes | Updates the title and extended notes without changing the main summary |
| Stop the model from using an entry to look up the original text | Summary history → Remove entry → Confirm removal | Removes the recall entry and keeps the main summary and original conversation |

> [!IMPORTANT]
> **Delete** in the conversation schedules a one-time reread. The original messages stay in the DSH session log. To cancel, type `/ctx cancel` before sending your next message.

### Commands

| Command | What it does |
| --- | --- |
| `/ctx` | Shows the current model, counting method, estimated input size, and compression threshold for this turn. With a local tokenizer, it also shows a usage breakdown and remaining space. |
| `/ctx undo` | Schedules a one-time reread of the messages behind the most recent valid summary on the next request. |
| `/ctx cancel` | Cancels a pending reread. |

Rereading requires a local tokenizer. After `/ctx undo`, keep the same provider and model, then ask your question. Past tool calls appear as quoted text and are never executed again. If the full passage won’t fit, the plugin restores the summary and preserves your outgoing message. Try a keyword search instead.

### Ask the model to find a detail

In **Standard mode**, choose a model with local tokenization and ask in plain language. Custom modes must allow `recall_context`.

> Please use `recall_context` to find what I said about breakfast yesterday in this conversation. What did I say I ate? Quote my exact words.

The model can list entries for this conversation, search the extended notes and original messages by keyword, and read longer passages in parts. The model decides whether to call the tool and how much of a passage to read.

To browse on your own, open **Summary history** at the top right of the conversation. Search for words in a saved title or note. If you need the exact wording of something the notes leave out, ask the model to search the original messages.

**In DSH 0.4 RC1 and RC2, the built-in Chat mode gives the model access only to web search and web fetch.** You can still manage summary history manually in this mode. Switch to Standard mode to let the model call `recall_context`.

## Settings

Open **Settings → Automatic context compression**, choose your options, and click **Save**. In the table below, 1k means 1,000 tokens.

| Setting | Default | Options |
| --- | --- | --- |
| Summary model | DeepSeek V4 Pro | DeepSeek V4 Pro, DeepSeek Flash, Conversation model, or a specific provider and model from the DSH catalog |
| Reasoning effort | High | The slider shows the levels the model supports. It reads **Follow conversation** when using the conversation’s setting and **Not adjustable** when the model offers no choice. |
| When to compress | 258k | 64k, 128k, 192k, 258k |
| Temporary limit for rereading | 370k | 320k, 370k |
| Tool output trimming | 8,192 tokens | Off, 4,096, 8,192, 16,384 |

### Summary model

Click the current summary model, then click the model name above the slider. The list groups models by provider and marks the current selection with a check on the right. When you choose a separate summary model, use the slider to adjust its reasoning effort.

- **Conversation model** also inherits the conversation’s reasoning effort, including **Off**. If no level is set, the model’s default applies.
- For the built-in **DeepSeek V4 Pro** and **DeepSeek Flash** options, the plugin looks for the model with your current provider. If it’s unavailable, the plugin uses the conversation model.
- When you choose a model from a specific provider’s list, **that provider receives the messages selected for compression**. If the model is retired or unavailable, select another one.

> [!IMPORTANT]
> Generating a summary makes an additional model request and may incur charges. Tokenization runs locally on the DSH host. Counting tokens makes no additional model API calls.

### Compression thresholds and tool output

The 384k cap applies to input sent to the conversation model. If the model has a smaller context window, the smaller limit applies. The normal compression threshold is the lower of your selected value and 80% of that input window.

| Available model context | Selected threshold | Maximum normal threshold |
| --- | --- | --- |
| 128,000 | 258k | 102,400 |
| 256,000 | 258k | 204,800 |
| 1,000,000 | 258k | 258,000 |

Input and output must still fit together in the model’s actual context window. When space runs low, the plugin compresses older messages first. If that still isn’t enough, it may lower the output limit for this request on models with local tokenization. Check `/ctx` for the effective threshold. The 320k and 370k limits apply only to temporary rereads.

With local tokenization, the plugin first trims long tool outputs, keeping the beginning, the end, and any error messages where possible. If that frees up enough space, it skips summarization. Automatic compression still works with **Tool output trimming** turned off.

### How much recent history is kept?

The plugin keeps recent messages by token count, so the number of messages varies. The first compression pass aims to retain about 16% of the effective threshold.

| Compression threshold | Target amount to keep |
| :--- | ---: |
| 64k | 10,240 tokens |
| 128k | 20,480 tokens |
| 192k | 30,720 tokens |
| 258k | 41,280 tokens |

How much stays in context depends on the length of each message and where tool calls begin and end. If the first pass doesn’t free up enough space, the second pass drops the 16% reservation. Your pending input is kept verbatim.

## Model support

| Model or configuration | Counting method | Available features |
| --- | --- | --- |
| DeepSeek Flash, DeepSeek V4 Pro | Bundled vocabularies and matching message templates | Automatic compression, the built-in usage display, detailed counts, tool output trimming, temporary rereads, and on-demand recall |
| Recognized GPT models such as `gpt-4o`, o-series models such as `o3` and `o4-mini`, and models with a compatible local tokenizer | Built-in tiktoken encoding or a local `tokenizer.json` | The same features, with estimates for message formatting, attachments, and other overhead |
| No matching tokenizer or tokenizer failed to load | DSH’s own meter | Automatic compression and basic usage information |

The plugin matches the model IDs used by DSH. `deepseek-flash`, `deepseek-v4.1-flash`, `deepseek-v4.1-flash-1214`, and `deepseek-v4.1-flash-1017` share the bundled 1214 vocabulary. `deepseek-v4-pro` uses a separate vocabulary.

<details>
<summary>Set up a local tokenizer for a custom model</summary>

Open **Advanced · Local tokenizers**. If DSH runs on a remote machine, use paths on that machine.

- **Local tokenizer directory** points to the folder containing the tokenizers for your models. Leave it blank to use the default directory. The plugin bundles only the two DeepSeek vocabularies. Supply a compatible tokenizer for any other model that needs a separate file.
- Use **Model tokenizer mappings (JSON)** to link model aliases to existing tokenizers, encoding names, or local files. Set an individual model to `false` to disable local tokenization for it.

```json
{
  "my-provider/flash-alias": "deepseek-flash",
  "my-provider/custom-model": "D:/models/custom/tokenizer.json",
  "my-gpt-alias": "o200k_base",
  "another-model": false
}
```

Replace the sample provider IDs, model IDs, and paths. The plugin checks `provider ID/model ID` first, then the model ID alone, then the built-in rules. It also supports `cl100k_base`. Only reuse an alias if you know the underlying model uses the same encoding. Save, open a conversation with that model, and type `/ctx` to verify the result.

</details>

<details>
<summary>How do the context meter and /ctx count tokens?</summary>

When a tokenizer is available, the plugin supplies the readings for DSH’s built-in context meter and usage breakdown. The DeepSeek templates also estimate the cost in tokens of tool calls, tool results, retained reasoning, and attachments.

In `/ctx`, tokens are classified after tokenization as **汉字** (Chinese characters), **英文** (English), or **其他及格式** (other content and formatting). Punctuation, numbers, and mixed fragments in Chinese text may fall into the last group. The language breakdown and the breakdown by message source describe the same input. Don’t add them together.

For the built-in DeepSeek templates, the plugin first estimates the current input locally. For text-only requests, it can reserve extra space to cover an earlier underestimate if the previous API usage report matches the model, tools, history prefix, and other relevant conditions. For example, if the last estimate was 10,000 tokens and actual usage was 10,200, a new estimate of 11,000 becomes 11,200. Your provider’s figures determine actual usage and billing.

</details>

## Summary history and data retention

The built-in summarization guide asks the model to prioritize goals, the latest corrections, and firm constraints. It distinguishes verified results from suggestions and open questions. For conversations and creative writing, it also asks the model to keep track of who said what, how characters relate to each other, and how the plot has developed. Details such as proper names, the source of a quote, or the reason behind a decision can go into separate extended notes. If the model returns only a plain summary, the plugin tries to extract a title and notes from it.

- The **main summary** goes with subsequent requests in the conversation. **Extended notes** are stored separately for each conversation and retrieved as needed. Retrieved text stays in context until a later compression pass. It isn’t cleared at the end of each turn.
- **Each conversation has its own index.** Reopening a conversation restores access to its entries. New conversations and branches don’t inherit another conversation’s recall index. DSH’s own rules still govern which visible messages a branch inherits.
- Each conversation holds up to **12 entries** totaling at most **64 KiB**. Whenever a new compression record is saved, the plugin removes entries that haven’t been retrieved or edited in the last **6 archive cycles**. Browsing the list of titles doesn’t extend retention.
- Titles can be up to 80 characters long and extended notes up to 3,000 characters. The plugin saves summaries and references to positions in the same conversation. Removing an entry or letting it expire leaves the DSH transcript intact.
- When DSH’s JSON storage is available, summary history can survive a restart. If storage is unavailable or a write fails, updates may remain in memory only.

<details>
<summary>How does the model read older messages in parts?</summary>

`recall_context` is a read-only tool for the model. You can ask questions in plain language.

| Example arguments | Purpose |
| --- | --- |
| `{}` | List available entry IDs and titles |
| `{"query":"teal"}` | Search for the literal term in extended notes and accessible history |
| `{"query":"cover teal"}` | Search for the exact phrase first. If there are no matches, return messages or notes that each contain at least two of the words. The `matchedTerms` field lists the words found in each result. |
| `{"entry":42}` | Read a specific entry. Use the ID returned by the tool. |
| `{"entry":42,"query":"cover"}` | Search only within the specified entry |

Multiple matches usually come in pages of about 1,536 tokens. A single long result can expand to 4,096 tokens, subject to the space remaining in the current turn. The `partial` flag means the current excerpt is incomplete. The `more` flag means there’s more to read. The model can keep the original query parameters and pass the returned `next` value as `cursor` to continue, or use `focus` to jump close to a match.

</details>

## FAQ

**Why can’t I see the Summary history button after installation?**

Check that you installed Beta 1 or later, opened the same Web profile you used for installation, and restarted DSH Web. If the button is there but the list is empty, check whether this conversation has gone through a compression pass with archiving enabled.

**Why does the summary come back after I click Delete?**

**Delete** lets the model reread the original text for the next request only. The summary then returns. For a lasting correction, use **Edit summary**. To remove an entry containing extended notes, open **Summary history**.

**What if the model can’t find something I mentioned earlier?**

Check that the current mode allows `recall_context`, that `/ctx` shows **离线分词** (local tokenization), and that the entry still appears in **Summary history**. Try keywords from the original wording. For amounts, dates, or conditions involving a negation, ask the model to read the entire matching passage and quote it.

**Does compression guarantee a particular cache hit rate?**

The plugin tries to reuse request prefixes and retrieves extended notes only when needed. Compression, edits to the main summary, model changes, and changes to the tool list can all affect caching. I haven’t measured the overall hit rate on very long tasks yet. Check your provider’s dashboard for the actual rate.

## Uninstall

```sh
dsh plugin --profile web remove dsh-dedicated-autocompressor
```

Restart DSH Web after uninstalling.

## Feedback

Please report issues on [GitHub Issues](https://github.com/HPchick/dsh-dedicated-autocompressor/issues). Include your DSH and plugin versions, model, conversation mode, steps to reproduce, and actual results. **Redact API keys, private conversations, local paths, and other sensitive information** before sharing `/ctx` output or screenshots.
