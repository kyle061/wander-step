# 步履寻味 (WanderStep)

跨平台（iOS / Android / Web）GPS 必吃榜 & 热门景点 AI 智能路线规划与步数统计应用，配套独立 Node.js 后端与可视化后台配置中心。

## 核心功能

1. **后台可视化配置中心 (`/admin`)**
   - 安全配置 **AI Token (API Key)**、Base URL、Model（内置 DeepSeek / 通义千问 / OpenAI / Gemini 预设及自定义 OpenAI 兼容接口）。
   - 安全配置 **高德地图 Web 服务 Key**、JS API Key 与安全密钥。
   - 一键测试 AI 连通性与高德 API 连通性，查看实时请求与规划日志。
   - 密钥仅保存在服务端 `server/data/config.json`，移动端不接触原始 Token。
2. **GPS 定位 & 附近必吃榜 / 景点推荐**
   - iOS / Android 真机自动获取实时 GPS 坐标（通过 `expo-location`），并内置成都、北京、上海一键切换，方便开发测试。
   - 接入高德地图周边搜索 API 检索高分「必吃榜」美食与热门景点；未配置高德 Key 时自动启用精选演示数据。
3. **多强度 AI 路线规划**
   - 支持自由选择出行强度：
     - **特种兵高强度**（6-7 站 · 约 18,000+ 步）
     - **经典平衡游**（4-5 站 · 约 10,000 - 14,000 步）
     - **轻松慢漫游**（3 站 · 约 5,000 - 8,500 步）
     - **必吃美食专享**（高分必吃餐厅 + 顺路消食街区）
   - 自动按地理顺路排序，计算每段步行距离、耗时与步数，结合 AI 生成推荐菜品/玩法亮点与避坑建议，并支持一键拉起 **高德地图步行导航**。
4. **步数统计与「当前还需走多少步」估算**
   - 真机自动接入 iOS CoreMotion / Android 硬件计步器（`expo-sensors`），模拟器与 Web 支持手动模拟步数。
   - 实时计算：**今日已走步数**、**路线预计总步数**、**当前还需约走多少步**、未打卡站点步数明细、里程与热量消耗，并支持步幅（cm）校准。

## 快速启动

### 1. 启动后端与管理后台

```bash
cd server
npm install
npm start
```

启动后访问管理后台配置 AI Token 与高德 Key：
- 管理后台：`http://localhost:3001/admin`
- 健康检查：`http://localhost:3001/api/health`

### 2. 启动跨平台移动端 (iOS / Android / Web)

```bash
cd mobile
npm install
npm start
```

- 按 `i` 启动 iOS 模拟器，按 `a` 启动 Android 模拟器，按 `w` 在浏览器预览。
- 使用 **Expo Go** 扫码在 iOS / Android 真机运行时，在 App 的「设置」页将后端地址修改为电脑局域网 IP（例如 `http://192.168.1.100:3001`）。
