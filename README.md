# QL Script Hub - 青龙面板脚本集合

## 环境变量配置说明

以下为各脚本所需的环境变量，请在青龙面板「环境变量」页面中添加。

---

### 🎬 爱奇艺全功能签到 (`iqiyi.js`)

> cron: `0 1 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `IQIYI_COOKIE` | ✅ | 爱奇艺 Cookie，多账号用 `&` 或换行分隔 | `P00001=xxx;P00002=xxx;...` |
| `IQIYI_NOTIFY` | ❌ | 是否推送通知，默认 `true`，设为 `false` 关闭 | `false` |

---

### 💬 V2EX 论坛签到 (`v2ex.js`)

> cron: `8 5 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `V2EX_COOKIE` | ✅ | V2EX Cookie，多账号用 `&` 或换行分隔 | `_ga=xxx;A2=xxx;...` |
| `V2EX_PROXY` | ❌ | 代理地址（如需翻墙） | `http://127.0.0.1:7890` |

---

### 🛒 什么值得买签到 (`SMZDM_checkin.py`)

> cron: `39 7 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `SMZDM_COOKIE` | ✅ | 什么值得买 Cookie，多账号用 `&` 分隔 | `smzdm_id=xxx;sess=xxx;...` |
| `MAX_RANDOM_DELAY` | ❌ | 最大随机延迟秒数，默认 `3600` | `1800` |
| `RANDOM_SIGNIN` | ❌ | 是否启用随机延迟，默认 `true` | `false` |

---

### ☁️ 阿里云盘签到 (`aliyunpan_checkin.py`)

> cron: `3 8 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `ALIYUN_REFRESH_TOKEN` | ✅ | 阿里云盘 refresh_token，多账号用 `&` 分隔 | `abcdef1234...` |
| `AUTO_UPDATE_TOKEN` | ❌ | 自动更新 token，默认 `true` | `false` |
| `PRIVACY_MODE` | ❌ | 隐私保护模式（脱敏显示），默认 `true` | `false` |
| `SHOW_TOKEN_IN_NOTIFICATION` | ❌ | 通知中是否显示 token，默认 `false` | `true` |
| `MAX_RANDOM_DELAY` | ❌ | 最大随机延迟秒数，默认 `3600` | `1800` |
| `RANDOM_SIGNIN` | ❌ | 是否启用随机延迟，默认 `true` | `false` |

---

### 📁 百度网盘签到 (`baiduwangpan_checkin.py`)

> cron: `0 9 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `BAIDU_COOKIE` | ✅ | 百度网盘 Cookie，多账号用换行分隔 | `BDUSS=xxx;STOKEN=xxx;...` |
| `PRIVACY_MODE` | ❌ | 隐私保护模式，默认 `true` | `false` |
| `MAX_RANDOM_DELAY` | ❌ | 最大随机延迟秒数，默认 `3600` | `1800` |
| `RANDOM_SIGNIN` | ❌ | 是否启用随机延迟，默认 `true` | `false` |

---

### 🌐 ikuuu 签到 (`ikuuu_checkin.py`)

> cron: `0 5 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `IKUUU_BASE_URL` | ✅ | ikuuu 域名 | `https://ikuuu.nl` |
| `IKUUU_EMAIL` | ✅ | 邮箱地址，多账号用英文逗号 `,` 分隔 | `user1@mail.com,user2@mail.com` |
| `IKUUU_PASSWD` | ✅ | 对应密码，多账号用英文逗号 `,` 分隔（与邮箱一一对应） | `pass1,pass2` |
| `PRIVACY_MODE` | ❌ | 隐私保护模式，默认 `true` | `false` |
| `MAX_RANDOM_DELAY` | ❌ | 最大随机延迟秒数，默认 `3600` | `1800` |
| `RANDOM_SIGNIN` | ❌ | 是否启用随机延迟，默认 `true` | `false` |

---

### 🔍 NodeSeek 签到 (`nodeseek_checkin.py`)

> cron: `23 4 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `NODESEEK_COOKIE` | ✅ | NodeSeek Cookie，多账号用 `&` 分隔 | `session=xxx;...` |
| `NS_RANDOM` | ❌ | 签到随机模式，默认 `true` | `false` |
| `MAX_RANDOM_DELAY` | ❌ | 最大随机延迟秒数，默认 `3600` | `1800` |
| `RANDOM_SIGNIN` | ❌ | 是否启用随机延迟，默认 `true` | `false` |

---

### 🌐 NodeLoc 签到 (`nodeloc_checkin.py`)

> cron: `25 4 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `NODELOC_COOKIE` | ✅ | NodeLoc Cookie，多账号用 `&` 分隔 | `session=xxx;...` |
| `MAX_RANDOM_DELAY` | ❌ | 最大随机延迟秒数，默认 `3600` | `1800` |
| `RANDOM_SIGNIN` | ❌ | 是否启用随机延迟，默认 `true` | `false` |

---

### 📦 夸克网盘签到 (`quark_signin.py`)

> cron: `13 3 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `QUARK_COOKIE` | ✅ | 夸克网盘 Cookie，多账号用换行 `\n` 或 `&&` 分隔 | `__pus=xxx;__kp=xxx;...` |
| `MAX_RANDOM_DELAY` | ❌ | 最大随机延迟秒数，默认 `3600` | `1800` |
| `RANDOM_SIGNIN` | ❌ | 是否启用随机延迟，默认 `true` | `false` |

---

### ☁️ 天翼云盘签到 (`ty_netdisk_checkin.py`)

> cron: `1 2 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `TY_USERNAME` | ✅ | 天翼云盘手机号/用户名，多账号用 `&` 分隔 | `13800138000` |
| `TY_PASSWORD` | ✅ | 对应密码，多账号用 `&` 分隔（与用户名一一对应） | `mypassword` |
| `MAX_RANDOM_DELAY` | ❌ | 最大随机延迟秒数，默认 `3600` | `1800` |
| `RANDOM_SIGNIN` | ❌ | 是否启用随机延迟，默认 `true` | `false` |

---

### 📝 有道云笔记签到 (`youdao.py`)

> cron: `01 5 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `YOUDAO_COOKIE` | ✅ | 有道云笔记 Cookie，多账号用 `&` 或换行分隔 | `YNOTE_PERS=xxx;...` |

---

### 💾 www 目录备份 (`backup.py`)

> cron: `0 2 * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `S3_BUCKET` | ✅ | S3 存储桶名称 | `kite` |
| `S3_REGION` | ✅ | S3 区域 | `us-003` |
| `S3_ENDPOINT` | ✅ | S3 端点地址 | `us-003.s3.synologyc2.net` |
| `S3_ACCESS_KEY` | ✅ | S3 访问密钥 | `ushSyCwS...` |
| `S3_SECRET_KEY` | ✅ | S3 密钥 | `xZ2ue6Wx...` |
| `S3_DIR` | ❌ | S3 目录前缀，默认 `www-backups` | `my-backups` |
| `WWW_PATH` | ❌ | 备份源目录，默认 `/ql/backup/www` | `/data/www` |
| `BACKUP_PATH` | ❌ | 本地备份目录，默认 `/ql/backup` | `/data/backup` |
| `KEEP_DAYS_LOCAL` | ❌ | 本地保留天数，默认 `5` | `7` |
| `KEEP_DAYS_S3` | ❌ | S3 保留天数，默认等于 `KEEP_DAYS_LOCAL` | `30` |
| `BACKUP_PREFIX` | ❌ | 备份文件名前缀，默认 `www_backup` | `site_backup` |

---

### 🌐 Vortexa Free Hosting 领取 (`vortexa_free_claim.js`)

> cron: `1,11,21,31,41,51 * * * *`

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `VORTEXA_LOGIN` | ✅ | 登录邮箱/账号和密码，用最后一个 `@` 隔开 | `user@qq.com@password` |
| `VORTEXA_ACCOUNT` | ❌ | 登录邮箱/账号（备用） | `user@qq.com` |
| `VORTEXA_PASSWORD` | ❌ | 登录密码（备用） | `mypassword` |
| `VORTEXA_TOKEN` | ❌ | Authorization: Bearer 后面的 access token（备用） | `eyJhbGciOi...` |
| `VORTEXA_REFRESH` | ❌ | openbot_refresh 的值（备用） | `abc123...` |
| `VORTEXA_COOKIE` | ❌ | 完整 Cookie，包含 openbot_refresh 也可以 | `openbot_refresh=xxx;...` |
| `VORTEXA_FINGERPRINT` | ❌ | X-Fingerprint 的值，不填时自动生成 32 位十六进制 | `a1b2c3d4...` |
| `VORTEXA_USER_AGENT` | ❌ | 浏览器 UA，不填时自动生成 Windows Chrome UA | `Mozilla/5.0 ...` |
| `VORTEXA_LOGIN_FIELD` | ❌ | 登录字段名，邮箱用 `email`，非邮箱用 `username`；也可设 `login` / `identifier` | `email` |
| `VORTEXA_PRODUCT_ID` | ❌ | 指定产品 ID | `123` |
| `VORTEXA_PLAN_ID` | ❌ | 指定套餐 ID | `456` |
| `VORTEXA_PRODUCT_SLUG` | ❌ | 按 slug 选择产品 | `free-nodejs` |
| `VORTEXA_PRODUCT_NAME` | ❌ | 按名称模糊选择产品 | `node` 或 `python` |
| `VORTEXA_LIST_PRODUCTS` | ❌ | 设为 `true` 只列出免费产品 ID 和 plan_id，不领取 | `true` |
| `VORTEXA_DRY_RUN` | ❌ | 设为 `true` 只检查，不提交领取 | `true` |
| `VORTEXA_LOOP` | ❌ | 默认 `true`，库存满时循环等待继续扫；设为 `false` 只扫一次 | `false` |
| `VORTEXA_INTERVAL_MIN_SECONDS` | ❌ | 循环最短等待秒数，默认 `30` | `30` |
| `VORTEXA_INTERVAL_MAX_SECONDS` | ❌ | 循环最长等待秒数，默认 `60` | `60` |
| `VORTEXA_CONFIRM_DELAY_SECONDS` | ❌ | 领取后等待几秒再确认，默认 `5` | `5` |

---

### ☁️ Oracle Cloud Free Tier 自动抢机 (`oci_free_grab.js`)

> cron: `1,11,21,31,41,51 * * * *`

纯 Node.js 内置模块实现（零第三方依赖），默认针对新加坡区域 (`ap-singapore-1`) 自动重试创建 Always Free 实例。

> 💡 **429 限流说明**：OCI 的 `CreateInstance` 是**租户级**限流，实测同一租户两次创建请求间隔低于 ~90 秒会返回 `Too many requests for the tenant`，且不同机型、不同可用域共享同一份额度。脚本默认把创建间隔控制在 `135-155` 秒；若仍触发 429，会自动在失败间隔上再加 60 秒作为本次运行的最小间隔，避免把 9 分钟窗口浪费在无效请求上。

> ⚠️ **Always Free 额度说明（免费号 vs 升级 PAYG 订阅）**：
> - `VM.Standard.A1.Flex`（ARM）：
>   - **纯免费账号 (Free Tier)**：每月 **1,500 OCPU 小时 + 9,000 GB 小时**（相当于全月 **`2 OCPU / 12 GB`**）。
>   - **升级即用即付订阅 (Pay-As-You-Go)**：保留每月 **3,000 OCPU 小时 + 18,000 GB 小时**（相当于全月 **`4 OCPU / 24 GB`**），且硬件优先级更高、不受低负载闲置回收影响；设置 `OCI_TIER=payg` 即可按 `4C24G` 抢机（注意超额会真实扣费，建议开启 1 美元预算告警）。
> - `VM.Standard.E2.1.Micro`（AMD）：最多 **2 台**（每台 `1/8 OCPU / 1 GB` 内存）。
> - **块存储 / 启动卷**：总免费池 **200 GB**（所有实例共享）；**出站流量**：每月 **10 TB**。

| 变量名 | 必填 | 说明 | 示例 |
|--------|:----:|------|------|
| `OCI_TENANCY_OCID` | ✅ | 租户 OCID | `ocid1.tenancy.oc1..aaaa...` |
| `OCI_USER_OCID` | ✅ | 用户 OCID | `ocid1.user.oc1..aaaa...` |
| `OCI_PRIVATE_KEY` | ✅ | API 私钥 PEM 内容、单行 `\n` 文本、Base64 或文件路径（也可用 `OCI_KEY_FILE` 或 `OCI_CONFIG`） | `-----BEGIN PRIVATE KEY-----\n...` |
| `OCI_SSH_PUBLIC_KEY` | ✅ | 登录实例用的 SSH 公钥（或 `.pub` 文件路径） | `ssh-ed25519 AAAA...` |
| `OCI_FINGERPRINT` | ❌ | API 密钥指纹，不填则从私钥自动计算 | `aa:bb:cc:dd:...` |
| `OCI_KEY_PASSPHRASE` | ❌ | 私钥加密密码（如设置） | `mypassphrase` |
| `OCI_REGION` | ❌ | 区域代码，默认 `ap-singapore-1` | `ap-singapore-1` |
| `OCI_COMPARTMENT_ID` | ❌ | 区间 OCID，默认同 `OCI_TENANCY_OCID` | `ocid1.compartment.oc1..aaaa...` |
| `OCI_SHAPE` | ❌ | 单个目标机型，默认 `VM.Standard.A1.Flex` | `VM.Standard.E2.1.Micro` |
| `OCI_TIER` | ❌ | 账号类型：`free`（默认，`2C12G`）或 `payg`（升级订阅，`4C24G`；也可用 `OCI_PAID=true`） | `payg` |
| `OCI_OCPUS` | ❌ | Flex 机型 CPU 核数，默认随 `OCI_TIER`（`free` 为 `2`，`payg` 为 `4`） | `4` |
| `OCI_MEMORY_GB` | ❌ | Flex 机型内存 (GB)，默认随 `OCI_TIER`（`free` 为 `12`，`payg` 为 `24`） | `24` |
| `OCI_SHAPES` | ❌ | 多机型候选顺序（优先于 `OCI_SHAPE`，支持第 4 段可选启动卷 GB） | `VM.Standard.A1.Flex:4:24:100,VM.Standard.E2.1.Micro:::50` |
| `OCI_OS` | ❌ | 自动选镜像的操作系统，默认 `Canonical Ubuntu` | `Oracle Linux` |
| `OCI_OS_VERSION` | ❌ | 指定系统版本（兼容匹配 Minimal 与标准版） | `24.04` |
| `OCI_IMAGE_ID` | ❌ | 手动指定镜像 OCID（覆盖自动选镜像） | `ocid1.image.oc1...` |
| `OCI_IMAGE_PREFER_MINIMAL` | ❌ | Minimal 精简系统策略：`auto`（低配自动用 Minimal）/ `true` / `false`，默认 `auto` | `true` |
| `OCI_PRESET` | ❌ | 快捷预设：`micro2`（2台 `E2.1.Micro`）、`all`（抢满 3 台：1台 ARM `100G` + 2台 AMD `50G`） | `all` |
| `OCI_STRICT_FREE_QUOTA` | ❌ | 免费配额/存储硬守卫，默认 `true`（防 PAYG 多开或超 `200GB` 扣费；超额且剩余 `>=47GB` 时自动缩容） | `true` |
| `OCI_INIT_OPT` | ❌ | 首启自动优化（Swap + BBR + 限制 journald）：`auto`（低配开启）/ `true` / `false`，默认 `auto` | `true` |
| `OCI_SWAP_MB` | ❌ | 自动创建 Swap 大小 (MB)，默认 `2048`，设为 `0` 关闭 | `2048` |
| `OCI_ENABLE_BBR` | ❌ | 首启优化中是否开启 TCP BBR，默认 `true` | `false` |
| `OCI_USER_DATA` | ❌ | 自定义 `cloud-init` 脚本（文本、文件路径或 Base64，覆盖内置优化脚本） | `/ql/data/scripts/init.sh` |
| `OCI_SUBNET_ID` | ❌ | 手动指定子网 OCID（不填则自动选用公有子网，无子网时自动创建免费 VCN） | `ocid1.subnet.oc1...` |
| `OCI_BOOT_VOLUME_SIZE_GB` | ❌ | 全局启动卷大小 (GB)，默认 `50`（`OCI_PRESET=all` 下 `A1.Flex` 默认 `100`、`E2.1.Micro` 默认 `50`） | `50` |
| `OCI_A1_BOOT_VOLUME_GB` | ❌ | 单独指定 `A1.Flex` (ARM) 启动卷大小 (GB) | `100` |
| `OCI_E2_BOOT_VOLUME_GB` | ❌ | 单独指定 `E2.1.Micro` (AMD) 启动卷大小 (GB) | `50` |
| `OCI_DISPLAY_NAME` | ❌ | 实例名称，默认 `oci-free-sg` | `oci-free-sg` |
| `OCI_TARGET_COUNT` | ❌ | 达到几台匹配实例后停止（默认：`all` 为 `3`，`micro2` 为 `2`，其余为 `1`） | `3` |
| `OCI_LOOP` | ❌ | 缺货时是否循环重试，默认 `true` | `false` |
| `OCI_INTERVAL_MIN_SECONDS` | ❌ | 每轮最小间隔秒数，默认 `135`（低于 ~90 秒会触发 429 限流） | `135` |
| `OCI_INTERVAL_MAX_SECONDS` | ❌ | 每轮最大间隔秒数，默认 `155` | `155` |
| `OCI_RATE_LIMIT_WAIT_SECONDS` | ❌ | 触发 429 限流后的退避秒数，默认 `120` | `120` |
| `OCI_MAX_RUN_MINUTES` | ❌ | 单次任务最长运行分钟数，默认 `9`（配合 10 分钟 cron 防重入；`0` 为无限） | `9` |
| `OCI_DRY_RUN` | ❌ | 设为 `true` 仅校验配置与输出请求体，不创建实例 | `true` |
| `OCI_LIST_RESOURCES` | ❌ | 设为 `true` 仅列出可用域、现有实例、子网与推荐镜像 | `true` |
| `OCI_NOTIFY` | ❌ | 是否在成功/异常终止时通过青龙通知推送，默认 `true` | `false` |
| `OCI_PROXY` | ❌ | 可选 HTTP/HTTPS 代理地址 | `http://127.0.0.1:7890` |

---

## 通用环境变量

以下变量对大部分 Python 脚本通用：

| 变量名 | 说明 | 默认值 |
|--------|------|--------|
| `MAX_RANDOM_DELAY` | 最大随机延迟秒数 | `3600`（1小时） |
| `RANDOM_SIGNIN` | 是否启用随机延迟执行 | `true` |
| `PRIVACY_MODE` | 是否启用隐私保护模式（脱敏显示敏感信息） | `true` |
