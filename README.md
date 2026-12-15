# 此刻 · Cike Dashboard

[**English**](README.en.md) · **中文**

**给家人一扇小窗：知道你在忙，也不用打断你。** 你决定谁能看、能看什么。

[**开始自托管 →**](docs/self-hosting.md#安装与配置) · [接入设备](docs/self-hosting.md#接入设备) · [English setup](docs/self-hosting.md#english-quick-start) · [源码导览](docs/project-guide.md)

![此刻界面插画：暮色下的实时状态、安静的水面和每日单词](docs/cike-overview.svg)

<sub>界面插画，不是实时画面，不含个人活动或位置数据。</sub>

### 开始使用

1. **搭建网页。** 准备 Node.js 24、HTTPS 域名和自己的飞书登录应用。首次安装可用 `npm --prefix server run init-config` 生成不覆盖旧文件的私有配置。[按步骤配置](docs/self-hosting.md#安装与配置)。
2. **接入设备。** 在「设置 → 设备」为每台设备单独登记，再用 [Windows 采集脚本](collectors/windows.py) 或 [Android 采集端](collectors/android/README.md) 连到自己的服务，切换一个应用看实时状态。两端都能从设备读取当前应用的图标；新安装没有预置记录。
3. **决定分享范围。** 家人申请、你审批；实时状态和历史默认不对家人开放。每日单词自动更新；一句话或心情只有你写了才显示。

这个仓库是**可独立部署的公开源码版**：包含网页、服务端、Windows 脚本和可自行构建的 Android 采集器。它不是私人部署的镜像，不含现成 Android 安装包、原更新通道或采集记录。[查看功能边界 →](docs/project-guide.md#公开版包含什么)

**English:** Cike is a self-hosted activity dashboard for the family members you approve. This repository includes the web app, server, Windows collector, and buildable Android collector. [Install Cike →](docs/self-hosting.md#english-quick-start)
