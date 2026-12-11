# GTM运营工作台1.1版本

生图费用：默认 image2 1k 每次 ¥0.10，image2.5 2k 每次 ¥0.30；每位用户每天限额 ¥5.00。产品海报与 DEMO 入口共享该用户额度，按北京时间换日，重启后保留记录。详细规则见 `PRICING_AND_LIMITS.md`。

当前可用的生图工具：

- 产品海报一键生成
- DEMO一键生成
- 落地页延展

工作台只展示以上三个入口；全渠道延展及京东大屏等其余分支暂时隐藏，代码和功能保留。

产品海报和 DEMO 均可选择 image2 1k（默认）或 image2.5 2k。DEMO 的 1.0、1.5、2.0 生成流程均使用所选生图模型；1.5「原图不变版」直接以原始参考 KV 为底图，使用局部产品替换约束，锁定参考图比例，标题留空保留原文；仍为 AI 编辑，无法保证其他区域逐像素一致。1.0、1.5 各调用一次生图；2.0 的两次图片生成按所选模型的单价计费，视觉分析配置沿用原设置。

所有人可从工作台顶部「过往生图查询」或 `/images` 直接进入图库，无需密码，默认查看全部用户的历史图片，也可按北京时间日期筛选，预览并下载。旧地址 `/admin/images` 仍可使用。图片保存在 `GENERATED_OUTPUT_ROOT`；Render 免费实例的临时磁盘无法保证跨重启或部署保留图片，图库不会恢复已丢失的文件。

运行：

```bash
npm start
```

主要环境变量：

- `WORKBENCH_ACCESS_PASSWORD`
- `WORKBENCH_OWNER_PASSWORD`
- `OPENAI_API_KEY`
- `OPENAI_BASE_URL`
- `OPENAI_IMAGE_MODEL`
- `CHATSHARE_IMAGE_25_API_KEY`
- `WORKBENCH_BUDGET_SECRET`，部署时保持稳定，用于签名额度凭据
- `EXTEND_DAILY_LIMIT`，默认 `1`
- `GENERATED_OUTPUT_ROOT`
