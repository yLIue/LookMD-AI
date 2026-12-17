# LookMD Android

LookMD 是一个离线优先的 Markdown 阅读器。工程以 Kotlin 承载 Android 生命周期、文件和网络操作，以应用内 WebView 运行本地阅读器与 Git 客户端。界面从原型的分文件实现演进而来，首次启动没有示例项目。

## 运行

用 Android Studio 打开此目录，选择 JDK 17 或 Android Studio 自带的 JBR，安装 Android SDK Platform 36.1、Build Tools 36.0.0。目标 API 36，最低 API 28。手机应更新 Android System WebView，编辑器使用现代 Chromium 的选择区、输入法和指针事件接口。

```powershell
.\gradlew.bat assembleDebug testDebugUnitTest lintDebug
```

安装包在 `app/build/outputs/apk/debug/app-debug.apk`。Gradle 构建直接使用随工程提供的前端资源。修改 `web/` 后，在工程根目录用 Node.js 20、Git 和本机 Chrome 执行以下命令。

```powershell
npm ci
npm run bundle
npm test
```

## 项目别称

在首页点项目右侧的「更多」→「修改项目别称」，输入别称并保存。留空保存可恢复原名。别称仅保存在本机，不会重命名文件夹或修改 Git 仓库。首页搜索和侧栏筛选都支持别称和原名。

## 账号和同步

公开仓库可直接输入完整 HTTPS 克隆地址。私有仓库输入服务账号及访问令牌。凭据由 Android Keystore 管理的 AES-GCM 密钥加密，按主机、端口及账号保存。仓库地址不能包含用户名或口令。服务需支持 Git Smart HTTP，使用最终地址，客户端不会跟随重定向。

GitHub 登录采用设备授权流程。首次从旧版升级时，在设置里退出 GitHub 并重新登录一次，获取续期令牌。之后查看仓库、拉取或推送时，LookMD 会在访问令牌剩余不足 5 分钟或已过期时自动续期。两个令牌一起加密保存在本机。退出登录或清除账号令牌会一并移除它们。授权被撤销或续期令牌失效时需要重新登录。手动填写的访问令牌仍需自行更新。

工程的 `gradle.properties` 已配置 LookMD 的公开 Client ID。若要使用自己的 GitHub OAuth App，请开启 Device Flow，在用户目录下的 `.gradle/gradle.properties` 中覆盖该配置后重新构建。

```properties
lookmd.githubClientId=替换为自己的ClientID
```

无需在项目中放置 Client Secret。未配置 Client ID 时可使用 HTTPS 入口。登录后在系统浏览器输入设备码，再回到应用选择仓库。提交优先使用仓库内的 Git 身份，缺省名称取账号或 LookMD，缺省邮箱为 `reader@lookmd.local`。自动保存、提交和推送互相独立。

## 恢复单个文件

在 Git 项目的文件菜单或阅读页「文档更多」中打开「文件历史」，选择一次提交，核对从当前内容到所选版本的差异后点「确认恢复」。也可以在「版本管理」的本地修改列表点「历史」，找回尚未提交删除的文件。

历史按当前分支查询，每次显示 20 条。改名或移动前的版本会标出原路径。恢复只会把所选版本的内容写到当前路径，保留当前文件名和目录。二进制文件或过大的差异仅显示目标大小。恢复会覆盖该文件未提交的内容，保留分支、暂存区和其他文件。需要同步时再手动提交和推送。若有未保存草稿、目标文件有暂存改动或文件在预览后发生变化，应用会暂停恢复。

应用优先按完全相同的内容追溯改名。如果改名时还编辑了正文，会在同一次提交删除的文件中寻找相似度至少为 50% 的唯一最佳匹配。候选超过 64 个或文件超过 512 KiB 时只匹配完全相同的内容。无法确定来源时停止追溯。

## 代码位置

| 相对路径 | 职责 |
| --- | --- |
| `app/src/main/java/dev/lookmd/MainActivity.kt` | 系统选择器、窗口、返回手势和生命周期 |
| `app/src/main/java/dev/lookmd/host/` | 限制 WebView 资源来源，串行分发异步请求 |
| `app/src/main/java/dev/lookmd/storage/` | Workspace 接口、内部目录、SAF 文档树、授权关联、路径和保存校验 |
| `app/src/main/java/dev/lookmd/network/` | HTTPS 传输、凭据和 GitHub 设备授权 |
| `app/src/main/assets/library/` | 项目、目录树、文件管理和引用更新 |
| `app/src/main/assets/reader/` | Markdown 分块、就地编辑、代码块、光标和草稿 |
| `app/src/main/assets/sync/` | 账号及版本管理界面 |
| `web/git.js`、`web/transport.js` | Git 操作、文件系统及网络适配。打包产物在 `assets/vendor/git.js` |
| `app/src/test/`、`tests/` | Kotlin 单测、临时仓库和移动尺寸界面测试 |

## 存储与已知边界

- 应用内部仓库在持久文件目录，卸载会删除。公共项目通过系统目录授权访问原件，不推测路径，不初始化现有文件夹。目录提供方必须可见并可操作 `.git` 才能使用 Git。隐藏点文件的提供方可能只显示普通目录。Git 写入前探测锁文件、重命名和读回能力。
- 首版扫描整个项目供搜索，支持 UTF-8，单项目 Markdown 总量上限 16 MiB。Git 包和图片会读入内存，推荐先用小型文档库。暂不支持符号链接、SSH、LFS 和子模块工作流。
- 正文改动先在 WebView 本地存储保留草稿和基线，空闲 400 毫秒后写入。草稿受 WebView 存储配额限制。内部文件通过临时文件原子替换。公共提供方写入前比较原文，写入后校验，缺少跨应用的原子写入保证。避免两个 Git 客户端同时修改同一工作区。
- 移动时支持常规行内 Markdown 相对链接和图片。复杂嵌套、跨行、引用式链接需人工核对。多个文件的更新不具备事务性。若某个引用文件在确认期间发生变化，会列出未更新项。
- Git 测试通过本机 Git 的 upload-pack 和 receive-pack 访问临时仓库，再用 git fsck 检查。界面测试使用 Chrome 和测试文件接口。它们不覆盖实际设备的目录提供方、网络服务、OAuth 和软键盘。

## 真机验收

1. 在可丢弃的仓库中分别克隆到内部及公共目录。重启、断网、读图、跳转、编辑、提交，确认手动推送前远端不变。用另一 Git 客户端检查分支、日志和工作树。
2. 打开已有仓库和普通文件夹，核对分支及未提交内容。用另一编辑器并发修改同一文件，检查草稿比较与另存。撤销权限后重新选择原目录。
3. 用中文输入法在长文中滑动、停滚、选词、双击、切换源码及收起键盘。检查只读文档保持只读，未修改的段落和换行符保持原样。
4. 在测试账号中验证 GitHub 授权、只读私库、令牌过期及重新授权。确认冲突停止拉取，未推送的提交仍在本机。
