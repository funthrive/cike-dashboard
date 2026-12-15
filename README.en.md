# Cike Dashboard

[中文](README.md) · **English**

**Let family know you're busy without interrupting you.** You choose who can see what.

[**Set up your own instance →**](docs/self-hosting.en.md#install-and-configure) · [Connect a device](docs/self-hosting.en.md#connect-a-device) · [Source guide](docs/project-guide.en.md)

![Illustration of the Cike dashboard at dusk, with a live status card, quiet water, and a daily word](docs/cike-overview.svg)

<sub>Interface illustration. It is not a live screenshot and contains no personal activity or location data.</sub>

### Getting started

1. **Host the dashboard.** Prepare Node.js 24, a dedicated HTTPS domain, and your own Feishu sign-in app. On a first install, the configuration command creates a private local file without overwriting an existing one. [Follow the setup guide](docs/self-hosting.en.md#install-and-configure).
2. **Connect a device.** Register each device separately under Settings → Devices (设置 → 设备). Start the [Windows script](collectors/windows.py) or [build the Android collector](collectors/android/README.en.md), then switch apps and check your dashboard. Both collectors can obtain icons from apps they actually observe. A new instance contains no activity.
3. **Choose what to share.** A family member requests access; you approve them and choose viewing scopes separately. Live status and history are not shared by default. The daily word works independently of the short post you choose to publish.

This is a **self-hostable public source edition**, not a copy of the private running service. It includes the web app, server, Windows script, and buildable Android collector. No private activity, official update channel, or prebuilt Android package is included. [See the exact feature boundaries](docs/project-guide.en.md#whats-in-the-public-edition).
