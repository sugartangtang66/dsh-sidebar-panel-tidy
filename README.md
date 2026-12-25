# dsh-sidebar-panel-tidy

把 DeepSeek Harness（DSH）里越堆越多的入口收起来：侧栏「更多」菜单里的插件面板、侧栏底部那一行动作、以及输入框下面那一排插件按钮，各收成**一份可折叠清单**；设置面板左栏按**官方 / 插件**分组，组内还能拖动排序；给会话行加上**置顶与选中两种清晰的底色**。

装得越多越乱的时候，这三处最能腾出空间；而且以后新装的插件会**自动**进到收纳里，不用回来改配置。

> A DSH client plugin that folds the sidebar's plugin panels, sidebar footer actions and the input bar's plugin buttons into collapsible checklists, and groups the settings rail into Official / Plugins blocks with drag-to-reorder. New plugin entries fold automatically.

## 三个功能

### 1. 侧栏「更多」：面板入口收纳成一列

![侧栏：收纳前 / 点开「更多」 / 收纳后](docs/screenshots/sidebar-fold.png)

*左：装插件前，「更多」外面是一排插件面板；中：都收进了一份「入口收纳」清单，勾选框决定显隐；右：侧栏只剩「插件市场」和「更多」。*

- 「更多」菜单里只剩一个「入口收纳 n/m」折叠行，展开后分「显示中」和「已收起」两组，每个入口一个勾选框。
- 勾掉的行从侧栏隐藏，随时勾回来；本插件自己的「更多」菜单里不再重复出现第二条清单。
- 侧栏底部的动作行（如远程主机入口）不是面板，也一并收进同一份清单，点名称就能打开原面板。
- **兼容**：清单是按插件注册的槽位实时读出来的，插件新增、更新、改名后新入口会自己出现在清单里，插件本体不需要任何改动。

### 2. 设置面板左栏：官方 / 插件分组 + 拖动排序

![设置左栏：官方 / 插件分组，可上下拖动顺序](docs/screenshots/settings-groups.png)

*红箭头指的两个小标题就是分组（收纳前左栏是一列平铺、没有分组）；绿箭头是拖动把手，按住能在本组内上下移动。*

- 设置左栏分「官方」和「插件」两组，两组之间各有一行小标题。
- 左栏里直接拖动某一行即可在**本组内**调整顺序，也可以聚焦后按 `Alt+↑` / `Alt+↓`；组别边界固定，拖不过去。
- 排序只改视觉顺序，不改 DOM 顺序，键盘 `Tab` 顺序仍是 DSH 原本的顺序；随时可以恢复默认。

### 3. 输入框：插件按钮折叠成一个 `⋯`

![输入框：收纳前 / 收纳后](docs/screenshots/composer-fold.png)

*左：插件往输入框里加的按钮（AI 控制电脑、记忆 · 智能、暂停会话、周末等）并排占地方；右：只剩一个「⋯ 4」，点开就原位展开、原生可点。*

- 输入框下面那一排插件按钮（例如「AI 控制电脑」「记忆 · 智能」「暂停会话」等）收进一个 `⋯` 按钮，数字是收起的数量。
- 点 `⋯` 所有按钮原位展开、原生可点（不是代理点击，也不搬位置）；再点一次收回。
- `⋯` 贴在发送按钮一侧，展开和收起时它自己不移动。
- **兼容**：新插件往输入框加按钮，会自动计入折叠，不需要更新本插件；找不到输入框结构时**什么都不藏**（fail-open），避免把按钮藏没。

> 输入框三个核心按钮（附件 `+`、权限、模型、发送）不归插件管，本插件也不碰。

### 4. 会话列表：置顶有底色，选中是浅蓝

- 普通会话保持侧栏原底色；置顶会话垫一层略深的柔灰底，仍保留原来的置顶图标。紧挨着的置顶行会合成一整块，只在整块外侧保留圆角。
- 当前选中的会话用低饱和的浅蓝底、稍重的标题；没有贴着色块时再加一圈同色系细描边。同时置顶且选中时，以选中蓝为准。
- 悬停或打开行菜单时，底色略有变化，不遮住原来的行操作。深色主题和自定义主题会自动跟随底色调整，不写死白底蓝字。
- 只改变官方会话行的样式，不改行高、置顶/归档状态、排序和鼠标操作，也不接管设置或其他插件。移除插件或停用后即恢复官方外观；不保证旧版或大幅改版的 DSH 仍匹配行结构。

## 安装

需要 DSH 0.2.x 及以上（Web 端，`platform: web`；已在 0.3.0-rc.1 上验证）。

从 GitHub 安装（不依赖 npm 发布，仓库里就是可直接运行的 ESM 源码，没有构建步骤）：

```sh
dsh plugin --profile desktop add github:sugartangtang66/dsh-sidebar-panel-tidy
```

或先把仓库 clone 到本地再链接：

```sh
git clone https://github.com/sugartangtang66/dsh-sidebar-panel-tidy.git
dsh plugin --profile desktop add ./dsh-sidebar-panel-tidy
```

安装后重启 DSH，在「插件管理」里确认 `dsh-sidebar-panel-tidy` 已启用。

卸载：

```sh
dsh plugin --profile desktop remove dsh-sidebar-panel-tidy
```

> 本插件最初以 `@local/sidebar-panel-tidy` 在本地开发。如果你机器上还留着那一份，请先卸载它再装这一份，两者模块 id 不同、同时启用会重复注入。

## 状态存在哪

全部存在浏览器 `localStorage`，无需后端、无需配置文件：

| 键 | 作用 |
| --- | --- |
| `dsh.sidebar-panel-tidy.hidden` | 已收起的面板入口 id |
| `dsh.sidebar-panel-tidy.open` | 入口收纳区是否展开 |
| `dsh.sidebar-panel-tidy.settings-order` | 设置左栏的组内顺序 |
| `dsh.sidebar-panel-tidy.composer-open` | 输入框的 `⋯` 是否处于展开态 |

## 兼容性

- DSH `0.2.x` 及以上，客户端插件（client-only：`index.js` 是空的 Host 壳，只为让 Loader 能挂载并在插件管理里列出）。1.8 起兼容 0.3.0 把列表条目包进 `[data-slot-item]` 的渲染方式。
- 不引入任何第三方运行时依赖，`require('react')` 由宿主提供。
- 收纳靠的是 DSH 自己声明出来的槽位（`sidebar.panellist`、`conversation.input.left` / `.right`，开关本身在 `conversation.input.activity`），不是类名哈希或条目序号；结构对不上时不动任何东西。
- 所有改动都是可逆的样式与 `localStorage`，不回写 DSH 文件。

## 实现说明

- `cordis.patch.yml` 往组合里插入一行 `sidebar-panel-tidy`。
- `client.js` 注入 `sidebar.panellist` 槽位接管「更多」菜单的面板清单，读取 `settings.section` 账本给设置左栏的既有单元格画 `order`，并在输入框的 `⋯` 位置上挂一个折叠开关。
- 会话配色另挂一份可移除的样式：通过官方行的选中属性/状态类、非归档置顶图标和 `session:` 行键识别，不依赖构建后的类名哈希。底色由当前侧栏底色、主文字色与品牌状态色实时混合，不会因主题切换需要刷新。外层锚点一起着色并补齐行间空隙，避免连续色块露出透明缝或圆角缺口。
- 语言文案内嵌在 `client.js`，`locale/*.json` 提供插件管理里显示的名称与简介（中/英）。

## License

MIT
