# App Store & Google Play 上架指南

本项目已按 **Apple App Store 审核规范** 与 **Expo EAS 云构建流程** 完成生产级配置。按照以下步骤即可正式打包并提交审核。

---

## 第一步：部署 HTTPS 后端服务（必须）

Apple iOS 默认开启 ATS（App Transport Security），上架 App Store 的正式包必须请求 **HTTPS** 接口，不能使用 `localhost` 或纯 HTTP。

1. 使用 [server/Dockerfile](server/Dockerfile) 部署到任意云服务器（阿里云 ECS、腾讯云、Railway、Render、Fly.io 等）并绑定 HTTPS 域名，例如 `https://api.your-domain.com`。
2. 设置环境变量保护管理后台（强烈建议）：
   ```bash
   PORT=3001
   ADMIN_PASSWORD=你的强密码
   ```
3. 部署完成后可获得三个关键地址：
   - **后台配置中心**：`https://api.your-domain.com/admin`（配置 AI Token 与高德地图 Key）
   - **隐私政策 URL**（App Store Connect 必填）：`https://api.your-domain.com/privacy`
   - **技术支持 URL**（App Store Connect 必填）：`https://api.your-domain.com/support`

---

## 第二步：配置 App Store 身份信息

1. 准备 **Apple Developer Program** 账号（年费 $99）。
2. 修改 `mobile/app.json` 中的 `ios.bundleIdentifier` 和 `android.package` 为你自己的唯一包名（如 `com.yourcompany.wanderstep`）。
3. 修改 `mobile/eas.json`：
   - 将 `EXPO_PUBLIC_API_URL` 改为你的正式 HTTPS 后端域名。
   - 在 `submit.production.ios` 中填入你的 `appleId`、`ascAppId`（App Store Connect 中新建 App 后获得）和 `appleTeamId`。

---

## 第三步：云端打包 iOS `.ipa` 并提交 App Store

在 `mobile/` 目录下执行：

```bash
cd /Users/cz/.gemini/antigravity/scratch/wander-step/mobile

# 1. 登录 Expo 账号
npx eas-cli login

# 2. 绑定项目（首次执行）
npx eas-cli init

# 3. 云端构建 App Store 正式 iOS 包 (.ipa)
npx eas-cli build --platform ios --profile production

# 4. 自动上传至 App Store Connect / TestFlight
npx eas-cli submit --platform ios --profile production
```

如需同时构建 Android 上架包（Google Play `.aab`）：
```bash
npx eas-cli build --platform android --profile production
```

---

## 已内置的 App Store 审核合规项

- **App 图标与启动页**：已生成 1024×1024 无透明通道 `icon.png`、`adaptive-icon.png` 与 `splash-icon.png`。
- **iOS 隐私清单 (`PrivacyInfo.xcprivacy`)**：已在 `app.json` 中配置 `privacyManifests`，声明 `UserDefaults (CA92.1)`、精确位置与健身步数用途，且 `NSPrivacyTracking: false`。
- **出口合规声明**：已设置 `usesNonExemptEncryption: false`，上传 TestFlight 无需每次手动填写加密问卷。
- **高德导航白名单**：已配置 `LSApplicationQueriesSchemes: ["iosamap", "baidumap"]`，真机可正常检测并唤起高德地图步行导航。
- **权限优雅降级**：若审核员拒绝 GPS 或运动权限，App 仍可切换预设城市浏览与规划，不会闪退或卡死。
- **应用内隐私与支持入口**：已在「设置」页提供「隐私政策」与「技术支持」入口。
