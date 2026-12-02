# 运营聚合海报生成器

## 本地双模型版本（2026-12-02）

页面的「生图模型」可以切换：

- `image2.5 4k`：对应 `gpt-image-2.5`，使用服务端 `CHATSHARE_IMAGE_25_API_KEY`，固定接入 `https://api.chatshare.hk/v1`。按画面比例请求长边 4096 px；结果预览下方显示实际返回尺寸。密钥不与旧模型混用，失败后不自动降级或重发。
- `image1 1K`：沿用原有 `gpt-image-2-1K` 接口、`OPENAI_API_KEY` 和 `OPENAI_BASE_URL`，保留原有尺寸设置。

页面每次打开默认选择 `image1 1K`，可以手动切换到 `image2.5 4k`，历史模型选择不会覆盖默认值。服务端根据所选模型决定尺寸，不接受旧页面残留的尺寸覆盖。

费用规则：image1 1K ¥0.10/次，image2.5 4k ¥0.30/次；每位工作台用户每日额度 ¥5.00，按北京时间零点换日。费用在工作台服务端统一校验与保存，生成按钮旁显示本次费用和剩余额度。

在工作区根目录运行 `node _tools/start-gtm-model-preview.mjs`，启动本地工作台 `http://127.0.0.1:10125/#aggregate`。启动器从原有 `.env` 加载旧接口配置，从已保存的私有配置读取 2.5 密钥，仅传入服务进程环境，不复制到项目文件。

运行 `npm test` 验证两套凭据、所有比例、参考图和请求流程；测试使用模拟接口，不消耗生图额度。

主标题、副标题、悬浮元素可以独立留空。空字符串、只有空格或未传入时，服务端在横版、竖版提示词中分别写入“没有主标题”“没有副标题”“没有额外悬浮装饰元素”。两个标题都空时，同时移除文字配色和标题分区要求；只有副标题时，副标题独立排版。浏览器与服务端只保留一套提示词来源。

上传区新增「去除小度机器人」，默认不勾选。勾选后仅发送产品参考图，不读取或发送机器人参考图，并从横版、竖版提示词中移除全部机器人外观、位置、服饰和尾焰描述。用户填写的标题等文案保持原样。两个模型使用相同规则。

界面排版参考现有 Figma 单品图输入端：标签 12px/600、输入文字 13px/400、辅助文字 11px/400、分区标题 18px/500，统一 40px 控件高度与 12px 控件圆角；外层卡片圆角为 20px。示例按钮独立成行，模型与画面比例并排，移除整页灰底和多余嵌套边框。规则集中在 `form-ui.css`。

实测记录：2026-12-02，`gpt-image-2.5` 图片编辑接口按 `3072x4096` 请求成功，实际返回 `1086x1448`。页面显示真实尺寸，低于 4K 时明确提示“接口未返回 4K”，不拉伸或放大冒充原生 4K。

一个本地运行、也可部署到服务器上的网页版小工具。填写运营变量，上传产品白底图，然后通过内置小度机器人参考图和 OpenAI Image API 生成 3:4 商业广告海报。

## 运行

```powershell
& 'C:\Users\panyan05\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' server.js
```

打开：

```text
http://127.0.0.1:4173
```

页面里可以填写 OpenAI API Key；如果不填，则使用服务端 `.env` 里的 key。在项目根目录创建 `.env`：

```text
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.chatshare.hk/v1
OPENAI_IMAGE_MODEL=gpt-image-2-1K
ACCESS_PASSWORD=<your-access-password>
DAILY_LIMIT=10
```

如果使用第三方 OpenAI 兼容服务，需要把 `OPENAI_BASE_URL` 改成第三方提供的 Base URL，或在页面里填写“API 接口地址”。

## 默认设置

- 默认模型：`gpt-image-1.5`
- 默认尺寸：`auto`
- 默认质量：`medium`
- 生成结果会保存到本地 `outputs/` 文件夹，并在页面右侧显示预览

## 文件结构

- `server.js`：本地服务和 OpenAI API 转发
- `public/index.html`：页面结构
- `public/styles.css`：界面样式
- `public/app.js`：表单、上传预览、提示词生成和请求逻辑
- `public/assets/robot-reference.png`：内置机器人参考图
