# Codex Reset · 重置预测

[打开网页](https://zhou1eezzz.github.io/codex-reset/) · [深色预览](./docs/desktop-dark.png) · [grow-ui](https://github.com/Zhou1eezZZ/grow-ui) · [数据来源 Codex Resets](https://codex-resets.com/)

下一次 Codex 额度重置大概在什么时候？这个小页面把公开安排、预警和历史间隔放在一起。日期、星期、今天与明天的分界，以及时段分布都按北京时间（UTC+8）计算。无需登录或提供令牌，不读取个人额度。

[![北京时间下的公开重置安排、倒计时、原帖与时段分布](./docs/desktop.png)](https://zhou1eezzz.github.io/codex-reset/)

截图记录的是 2026 年 12 月 29 日的一次本地验证。最新状态请以网页实际加载的数据为准。这是独立工具，无法保证某个账户的到账时间。

## 怎么判断

| 优先级 | 页面展示 | 依据 |
| --- | --- | --- |
| 1 | 已安排、时间待公布或等待执行确认 | `scheduled_reset`。有截止时间才显示倒计时。时间到达后等待执行记录，绝不自动把它加进历史。备用额度发放单独标注 |
| 2 | AI 预警 | `active_watch` 仍有效且晚于最近常规重置。概率来自数据源，预警过期只代表信号失效 |
| 3 | 推算日期范围 | 最近 30 个完整常规间隔的条件分位数。可比样本不足时只说明原因 |
| 4 | 等待数据更新 | 过期或断网时保留可核对的历史记录，避免用过期数据作出新判断 |

[接口文档](https://codex-resets.com/api/docs) · [OpenAPI](https://codex-resets.com/api/openapi.json) · [计算逻辑](./src/forecast.js)

举个例子，假如上次重置后已经过了 2 天，历史中 1 天就重置的间隔不再可比。取**严格长于当前已等待时间**的间隔，样本至少 8 个时计算第 25 和 75 百分位，分别加到上次常规重置时刻。页面显示这两个时刻覆盖的北京时间日期，避免给出虚假的分钟精度。这个历史范围不代表未来命中概率。既往节奏可能随发布和运营安排改变。

记录区可以筛选常规重置和备用额度，点按记录查看公开消息，箭头直接指向来源原帖。有些记录是数据源的首次观测，未必附有博文。原文中提到的日期与时区沿用作者写法。

统计区只看常规重置。时段图将最近 30 次记录按北京时间每 3 小时分组。间隔图采用最近 30 个完整间隔，每天按 24 小时计，分箱含左边界、不含右边界。两种统计都不把备用额度当成一次常规重置。

## 数据时效与隐私

- 浏览器直接访问 [status](https://codex-resets.com/api/v1/status) 与 [resets](https://codex-resets.com/api/v1/resets?limit=100)。公开接口支持跨域，无需密钥。当前取最近 100 条以内的记录并合并最新状态。按记录标识和同类时间去重。
- 前台每 5 分钟刷新，可手动刷新。使用 `cache: 'no-store'` 避免浏览器长期复用旧排期。遇到 HTTP 429 遵守 `Retry-After`，缺少可用响应头时退避 5 分钟。
- 浏览器本机仅保存公开响应缓存、限流时间和外观偏好。数据源的生成时间超过 15 分钟时，该响应不再用于新的预测。设备时钟需要准确。
- 带 `--snapshot` 的发布构建保留一份公开时间与来源链接的备用快照，不含帖子正文。实时请求失败才读取这份文件。快照同样受时效限制，不能替代实时接口。
- 所有站点脚本、字体和图标本地托管，无访问统计、站内账号、点赞、分享或订阅。接口正文作为纯文本展示，只允许跳转到支持的 HTTPS 原帖地址。

## 使用 grow-ui

使用 [grow-ui 1.0.0](https://github.com/Zhou1eezZZ/grow-ui/releases/tag/v1.0.0) 的 GitHub Pages 固定版本归档。`package-lock.json` 记录了安装来源和完整性。应用只注册需要的 Web Components，包括按钮、分段选择、分页、倒计时、对话框、徽标和布局。扩展图标从 Grow Icons 单枚引入。图标动作按需加载。

[时间环](./src/orbit.js)用 SVG 绘制，排期状态下的弧长表示从消息首次公布到截止点已经经过的时间比例。系统启用减少动态时不播放转场。默认跟随系统明暗，主动切换到与系统相同的外观即恢复跟随。

| iOS Safari 浅色 | iOS Safari 深色 |
| --- | --- |
| ![iPhone 16 Pro 模拟器浅色首屏](./docs/ios-day-sm.png) | ![iPhone 16 Pro 模拟器深色首屏](./docs/ios-night-sm.png) |

iOS 截图来自 iPhone 16 Pro 模拟器、iOS 26.3 Safari 对本地构建的验证，未使用实体设备。

## 本地运行

需要 Node.js 22 或更高版本及 npm。依赖通过 GitHub Pages 和 npm 官方源安装，项目自身不发布为 npm 包。

```sh
npm ci
npm run dev
```

预览地址为 `http://127.0.0.1:4173/codex-reset/`。修改源码后重新构建。`npm run build` 本身不需要在线拉取重置数据，生成的网站运行时再请求接口。

## 验收和发布

```sh
npm test
npx playwright install chromium webkit firefox
BROWSERS=chromium,webkit,firefox npm run check
BROWSERS=chromium,webkit,firefox npm run test:live
SITE_URL=https://zhou1eezzz.github.io/codex-reset/ BROWSERS=chromium,webkit,firefox npm run test:live
```

`npm run check` 使用可复现的固定时钟和模拟响应，覆盖时区、跨年、倒计时、确认与去重、断网、限流、键盘、触摸、窄屏、主题和内容安全。Chromium 另用 axe-core 检查多个页面状态。`test:live` 需要能访问真实接口，按即时数据检查页面时效、来源与时间，不依赖某个固定日期或记录数。

`npm run build:release` 生成含备用快照的发布目录 `dist/`。确认源码已推送到 `main` 后，用 `npm run deploy -- --dry-run` 预检文件树，再运行 `npm run deploy` 发布到本项目的 `gh-pages` 分支。脚本只追加静态产物提交，不切换工作区，也不强制推送。

## 来源与许可

数据和原帖归对应权利人，来源为 [Codex Resets](https://codex-resets.com/)。grow-ui 与 Grow Icons 由其作者以 [MIT 许可](https://github.com/Zhou1eezZZ/grow-ui/blob/v1.0.0/LICENSE)提供。Manrope 由其项目作者按 [SIL OFL 1.1](./static/manrope-OFL.txt) 提供。站点所用依赖声明随构建写入 [NOTICE.txt](https://zhou1eezzz.github.io/codex-reset/NOTICE.txt)。
