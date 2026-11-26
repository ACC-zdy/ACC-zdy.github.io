# Mobile Air Sensing Platform · Hong Kong

访问平台：**https://acc-zdy.github.io/**

全城道路估计：https://acc-zdy.github.io/#citywide

网站包含 Road Map、Sensor Fleet、District Dashboard 和 Citywide estimates 四个页面。前三页展示原平台的只读数据快照，其中包括已标注的演示数据；项目车载采集及道路估计结果位于 Citywide estimates，覆盖 2026 年 1—4 月的 97 个采集小时。

CO、NO₂、O₃ 显示为 ppb，CO₂ 显示为 ppm，颗粒物显示为 µg/m³。压缩数据文件保持原始分析结果和储存单位，网页与导出文件负责显示单位换算。

## 发布与维护

GitHub Pages 从 `main` 分支根目录发布，`.nojekyll` 用于直接发布静态文件。修改并推送文件后，由 GitHub 自动更新网站。无需安装 Node.js 或后端服务即可浏览公开页面。

本地预览可运行 `python -m http.server 8000`，然后访问 `http://localhost:8000/`。应通过 HTTP 服务预览，以便加载 Web Worker 和压缩数据文件。

这是可分享的只读网页版本。原平台的设备接入与数据写入功能位于另行提供的完整平台包中。

迁移前的个人主页保存在 `backup-before-platform-20261126` 分支。

地图使用 MapLibre GL JS 5.17.0、香港地政总署影像和 OpenFreeMap 标注与深浅色底图，无需 Mapbox 密钥。影像和底图署名在地图中显示，MapLibre 许可证随包提供。
