# 生活小助手 PWA（极速离线网页 App）

完全免费、无需打包 `.apk`、Android 与 iPhone 通用、**彻底脱离电脑且飞行模式可用**的三合一生活工具：
1. **购物比价**：支持 `新加坡 (SGD)`、`马来西亚 (RM)` 与 `其他（填写）(SGD : Other)`，自动换算 SGD 单价排序并标出 **最便宜**，不同单位分开分组绝不混比。
2. **冰箱零食先吃清单**：首页只显示 **已过期** 与 **3 天内快到期** 食品并分开标示，支持一键「吃完了 / 丢掉了」与完整库存筛选。
3. **自订提醒**：支持自定义标题、正文、日期时间、提前提醒、附带截图与链接，并可一键导出 `.ics` 加入手机自带日历（锁屏 100% 准时响）或 Google 日历。

---

## 免费上线到 GitHub Pages（你和妻子 1 分钟就能用）
1. 登录你的 GitHub：https://github.com/chiapeikiak4658-cow
2. 新建一个 Public 仓库（例如 `life-helper`）。
3. 把 `life-helper-pwa` 文件夹里的全部文件（`index.html`、`manifest.webmanifest`、`sw.js`、`css/`、`js/`、`icons/`）上传并 **Commit changes**。
4. 在仓库 **Settings → Pages → Branch** 选 `main` 和 `/ (root)` 点 **Save**。
5. 等待 1～2 分钟得到专属 HTTPS 网址（例如 `https://chiapeikiak4658-cow.github.io/life-helper/`）：
   - **Android Chrome**：打开网址 → 点右上角 `⋮` → **添加到主屏幕 / 安装应用**。
   - **iPhone Safari**：打开网址 → 点底部 `分享` → **添加到主屏幕**。
   - 添加到桌面后，以后**关掉电脑、开飞行模式照样秒开使用**！

## 可选：开启夫妻共用 / 联网自动同步（Supabase 免费方案）
1. 在 Supabase **SQL Editor** 运行 `supabase-sync-setup.sql`。
2. 在 **Authentication → Users** 建一个账号邮箱和密码。
3. 点 App 右上角状态胶囊（「本地离线模式」）→ 填入 Supabase Project URL 和 Publishable Key → 登录。
4. 以后在超市没信号也能照常记账，回到有网环境自动合并同步。
