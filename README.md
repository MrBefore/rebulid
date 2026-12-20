# 重建僵尸大陆（Rebuild Zombie Land）

9×9 单文件 HTML 小镇重建生存游戏，三种结局：逃离 / 武力 / 科技。

## 版本一览

每个版本单独一个目录，互不覆盖；每个版本都打了同名 Git tag（如 `v1.3.2`）。用浏览器直接打开对应 html 即可游玩（推荐 Chrome）。

| 版本 | 目录 | 主文件 |
|---|---|---|
| v1.0 | `v1.0/` | `game_v1.html` |
| v1.1 | `v1.1/` | `game_v1.1.html` |
| v1.2 | `v1.2/` | `game_v1.2.html` |
| v1.2.1 | `v1.2.1/` | `game_v1.2.1.html` |
| v1.2.2 | `v1.2.2/` | `game_v1.2.2-final.html`（`game_v1.2.2.html` 为过程版） |
| v1.3 | `v1.3/` | `game_v1.3.html` |
| v1.3.1 | `v1.3.1/` | `game_v1.3.1.html` |
| v1.3.2 | `v1.3.2/` | `game_v1.3.2.html`（当前版本） |
| v2.0 | `v2.0/` | `game_v2.html` |

## 其他目录

- `设计文档/`：项目设计文档与数值规划
- `测试工具/gameAutomation/`：Chrome CDP 自动化测试脚本与清图 bot（`scripts/lib/clearAllBot.js`）；`npm install` 后使用，`node_modules` 与驱动二进制不入库
- `测试与截图/`：测试日志、截图与数据
- `历史版本/`：早期草稿与废弃版本

## 文档

- `交接.md`：项目现状与交接
- `优化.md`：问题与优化记录
- `代码索引.md`：代码结构与测试口令
- 各版本目录内另有设计文档、测试交接、游戏说明
