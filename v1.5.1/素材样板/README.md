# v1.5.1 核心图标集 · 旧城余烬

- 日期：2026-12-29（晚，按主人 4 项修改重画）
- 状态：**33 张 32px 核心图标已产出（32 张基础上按主人 4 项 + 补充 1 项修改重画 + 荒地/废墟拆分新增 1 张），主人 2026-12-30 已确认；2026-12-30 医院图标按主人新要求再改（去屋顶、整体白色、居中对称红十字），待主人复看；同日选 M4 方案 1：先补 16×16 小母版再接入**；未接入游戏、未改代码 / 数值；16×16 小母版待画（`16\`，见 `../美术贴图规范.md` §11），24×24 按需
- 规格依据：`../美术贴图规范.md`（15 色、32×32、1px 深描边、左上光源、3/4 俯视）
- 构成：状态 / 角标 5 + 资源 4 + 建筑 / 地形 20 + 敌人 3 + 商人 1 = **33**

## 文件

| 文件 | 说明 |
|---|---|
| `*.png`（33 张图标） | 32×32 RGBA，清单见下方映射表 |
| `预览.html` | 全量 33 个 1× 一览 + 逐个 1×/2×/4×/灰阶/剪影 + 状态条 + 调色板 + 地图格「完整 vs 破损」模拟（非实机） |
| `预览-1366x768.png` | 预览页在 1366×768 视口的截图（非游戏实机） |
| `预览-1578x846.png` | 预览页在 1578×846 视口的截图（非游戏实机） |
| `预览-1920x1080.png` | 预览页在 1920×1080 视口的截图（非游戏实机） |
| `build-samples.mjs` | 生成脚本：像素坐标即代码；`node build-samples.mjs [--ascii] [--only=key,key]` |
| `verify-samples.mjs` | 产物校验：33 张图标齐全、PNG 尺寸 / 调色板 / 透明度 / 截图尺寸 |
| `check-preview.mjs` | 真实 Chrome（CDP）三档检查：图片加载、横向溢出，并重拍三档截图 |
| `16\`（待画） | 16×16 小母版 33 张（同 key、单独画，不得由 32 缩放）；清单/画法/校验见 `../美术贴图规范.md` §11 |

## 主人 2026-12-29 的图标修改（已执行）

1. **医院、药品的十字改红**：`hospital` / `medical` 的十字改为语义红 `#c0504d`，外加 1px 白底衬（原白十字的位置与形状保留），形状仍可辨。
2. **荒地与废墟拆成两种**：
   - `ruins`（`ruins.png`，原 `ruin.png` 改名）：断墙残垣＝**废墟**（v1.5.0 的 `ruins` 地形：不可探索、搜刮建材）；
   - `wasteland`（`wasteland.png`，新增）：裸土空地块 + 内圈琥珀虚线＝**荒地**（对应 `BUILD_ICONS.ruin`：荒无一物、可建造其他）。
   - 规则不变，只拆图标与映射；图标 32 → 33。
3. **食物碗换木制黄色**（主人 2026-12-29 晚间二次调整，取代此前「亮白不锈钢」版本）：`food` 碗身与碗沿改为木黄（Y 高光 / A 主色 / M 暗部与木纹），白米饭仍为 W 并保灰阴影。
4. **建筑整体更暖**：`housing` / `school` / `hospital` / `police` / `lab` / `workshop` / `cityhall` / `outpost` / `police_hq` 的屋顶/山墙由铁灰蓝改暖棕 / 琥珀（A/Y/M 或 M/A/B）；保持 1px 描边、语义色与左上光源。金属器具（购物车、直升机、啤酒杯等）保持原色。
5. **敌人三张补充修改**：`enemy_fast`（快速）闪电改僵尸绿（N 主色 / V 暗部 / Y 金色高光）；`enemy_tank`（坦克）红盾的钢灰高光/暗部改僵尸绿（N/V），铆钉保持金色；`enemy_summon`（聚群）三张僵尸头的眼睛由 D 深墨改 R 红。形状与 1px 描边不变。
6. **医院图标再调整（2026-12-30，主人确认前的第二版）**：按主人「建筑风格和警局类似、去掉屋顶但高度和未去掉屋顶时一致、中间的盾换成红十字、红十字按画布中心上下左右对称」重画：楼体取警局 18×18 墙体比例（与警局屋顶+墙体总高 18px 一致），无屋顶，按画布中心放 y=7..24（中心 15.5,15.5）；主体近白，右侧/底部各留灰阴影；红十字宽 6、长 12（四臂等长），中心 (15.5,15.5)，上下左右对称。`hospital.png` 为 4 色（K/W/G/R）。**此版待主人复看确认，16×16 暂不画。**

## 图标映射（33 个）

全部为 32×32，来源均为自绘（无外部素材，随本项目使用）。

| key | 名称 | 文件 | 用途 | 色数 |
|---|---|---|---|---|
| `farm` | 农田 | `farm.png` | 地形 / 田地 | 6 |
| `warehouse` | 仓库 | `warehouse.png` | 建筑 | 7 |
| `housing` | 住宿 | `housing.png` | 建筑 | 7 |
| `bar` | 酒吧 | `bar.png` | 建筑 | 6 |
| `watchtower` | 瞭望塔 | `watchtower.png` | 建筑 | 6 |
| `school` | 学校 | `school.png` | 建筑 | 6 |
| `hospital` | 医院 | `hospital.png` | 建筑 | 4 |
| `police` | 警局 | `police.png` | 建筑 | 7 |
| `lab` | 研究所 | `lab.png` | 建筑 | 7 |
| `workshop` | 工作间 | `workshop.png` | 建筑 | 7 |
| `pond` | 池塘 | `pond.png` | 地形 | 7 |
| `forest` | 树林 | `forest.png` | 地形 | 4 |
| `river` | 河流 | `river.png` | 地形 | 5 |
| `supermarket` | 超市 | `supermarket.png` | 建筑 | 5 |
| `cityhall` | 市政厅 | `cityhall.png` | 建筑 | 7 |
| `outpost` | 前哨站 | `outpost.png` | 建筑 | 7 |
| `evac` | 撤离点 | `evac.png` | 建筑 | 6 |
| `police_hq` | 警局总部 | `police_hq.png` | 建筑 | 5 |
| `ruins` | 废墟 | `ruins.png` | 地形（不可探索、搜刮建材） | 4 |
| `wasteland` | 荒地 | `wasteland.png` | 地形（空地块，可建造其他） | 5 |
| `damaged` | 破损徽标 | `damaged.png` | 状态 / 地图角标 | 3 |
| `lootable` | 可搜刮 | `lootable.png` | 状态（对应 🔎） | 5 |
| `emptied` | 已搜空 | `emptied.png` | 状态（对应 📭） | 5 |
| `scouted` | 已侦察 | `scouted.png` | 状态（v1.5.1 预留） | 5 |
| `unscouted` | 未侦察 | `unscouted.png` | 状态（v1.5.1 预留） | 3 |
| `food` | 食物 | `food.png` | 资源 | 7 |
| `medical` | 医疗（药品） | `medical.png` | 资源 | 8 |
| `ammo` | 子弹 | `ammo.png` | 资源 | 5 |
| `material` | 建材 | `material.png` | 资源 | 5 |
| `enemy_fast` | 敌人 · 快速 | `enemy_fast.png` | 敌人 / 攻城（辅助 `fast` 色点） | 4 |
| `enemy_tank` | 敌人 · 坦克 | `enemy_tank.png` | 敌人 / 攻城（辅助 `tank` 色点） | 5 |
| `enemy_summon` | 敌人 · 聚群 | `enemy_summon.png` | 敌人 / 攻城（辅助 `summon` 色点） | 3 |
| `merchant` | 商人 | `merchant.png` | 商人 / 角色 | 6 |

- 33 张合计用到 13 色，全部在 15 色板内（未用 P `#1c1f24` / Q `#23262c`）；无纯白、无纯黑、无半透明。
- 调色板：`#131518 #1c1f24 #23262c #34352e #e6e2d8 #9a9486 #d9a441 #e8c07a #5aa9a3 #7fae5c #c0504d #1b1a14 #4e6049 #3a4f55 #6b5a45`。
- 接入对应：`BUILD_ICONS` 的 18 个 key（housing / warehouse / bar / police / watchtower / hospital / school / farm / lab / workshop / pond / forest / supermarket / cityhall / outpost / evac / ruin / police_hq）全部有对应图标，其中 `BUILD_ICONS.ruin`（名「荒地」、可改建）→ `wasteland`；`ruins` 是 v1.5.0 的格子类型「废墟」；`river` 同为格子类型，单列一个 key；`fast / tank / summon` 三个敌人色点照旧显示，图标只做辅助；资源 food / 药品(med) / 子弹(ammo) / 建材(mat) 对应 food / medical / ammo / material。

## 规格落实

- 32×32 RGBA，透明背景；预览按 1× / 2× / 4× 整数倍，`image-rendering: pixelated`。
- 统一 1px 深墨描边（`#131518`），左上光源，3/4 俯视（梯形田块 / 坡屋顶 / 杯口 / 车篮 / 柱廊 / 塔顶）。
- 状态不只靠颜色：破损 = 红色盾面 + 白色裂缝 + 右上缺口；可搜刮 = 放大镜 + 金色闪光；已搜空 = 掀盖空箱；已侦察 = 白眼睛 + 绿勾；未侦察 = 灰眼睛 + 黑斜杠；医院 = 警局式白色墙体无屋顶楼体（18×18，与警局总高一致）+ 居中对称红十（2026-12-30 第二版），药品 = 十字红 + 白底衬（形状不只靠色）；均配文字说明。
- 灰阶 / 剪影 / 1× 尺寸在预览页里给出。
- 16×16 小母版**待画** 33 张（规范要求单独画；本批只出 32px）；24×24 当前无槽位、按需。清单、画法、校验见 `../美术贴图规范.md` §11。

## 2026-12-30 医院图标重画后复跑

```text
$ node build-samples.mjs --ascii --only=hospital
... 33 张 .png (32x32) + 预览.html 重写；调色板 13 色
hospital: 32x32 警局式白色墙体无屋顶楼体（18×18，与警局总高一致）+ 居中对称红十字（K/W/G/R）
$ node verify-samples.mjs
hospital.png: 32x32 OK, 4 色, 不透明 324px, 透明 700px
...
VERIFY OK
$ node check-preview.mjs
1366x768 / 1578x846 / 1920x1080: images=207 badImages=0 overflowX=false
PREVIEW CHECK OK
```

（三档预览截图已重拍；医院第二版仅通过像素视图与自动校验核对，观感待主人确认，确认前不画 16×16。）

## 校验记录（2026-12-29 晚实跑）

```text
$ node build-samples.mjs
wrote ... 33 张 .png (32x32)
调色板检查: 用了 13 色 (A B D G K M N R S T V W Y)
wrote 预览.html
done

$ node verify-samples.mjs
ammo.png: 32x32 OK, 5 色, 不透明 294px, 透明 730px
...
wasteland.png: 32x32 OK, 5 色, 不透明 361px, 透明 663px
...
（33 张图标全部 "32x32 OK, N 色"）
预览-1366x768.png: 1366x768 OK
预览-1578x846.png: 1578x846 OK
预览-1920x1080.png: 1920x1080 OK
VERIFY OK

$ node check-preview.mjs
1366x768: innerWidth=1366 scrollWidth=1351 scrollHeight=3184 images=207 badImages=0 overflowX=false
  自然尺寸: 32x32
1578x846: innerWidth=1578 scrollWidth=1563 scrollHeight=2735 images=207 badImages=0 overflowX=false
  自然尺寸: 32x32
1920x1080: innerWidth=1920 scrollWidth=1905 scrollHeight=2455 images=207 badImages=0 overflowX=false
  自然尺寸: 32x32
PREVIEW CHECK OK
```

## 未验证 / 未做

- **本会话模型不能看图**：只做了像素级核对（生成源、--ascii 视图、PNG 校验、浏览器加载 / 溢出检查），没有人工观感验收（剪影、灰阶、1:1 观感）——需要主人看预览与三张截图。
- **未接入游戏**：`game_v1.5.1.html` 未创建，v1.5.0 未动；未做实机 1:1 试装。
- **16×16 小母版待画**（33 张，规范要求单独画）；24×24 当前无槽位、按需。
- 三档截图是**预览页**，不是游戏实机；预览里的地图格是近似模拟（取 v1.5.0 `.cell` 的底色 / 边框感觉），不是实机 DOM。
- 图标风格统一仍待人工验收；本次修改（红十字符号、木制黄色碗、暖色屋顶、荒地 / 废墟拆分、敌人僵尸绿与聚群红眼）请主人重点看。

## 下一步

1. 主人已于 2026-12-30 确认 33 张图标（含 `wasteland` 荒地、红十字符号、暖色屋顶等修改），并选定 M4 方案 1：先补 16×16 小母版再接入。
2. 新会话先按 `../美术贴图规范.md` §11 补 33 张 16×16 小母版（`16\`）、扩校验/预览并让主人复看；再按 `../v1.5.1-开发执行方案.md` 等主人明确开工后另建 `../game_v1.5.1.html`（不覆盖 v1.5.0），先修 P0（G1/G2/G3/G10/G11/G12）+ G18，再推进图标层与其余项。
