# Cike public source guide

[中文](project-guide.md) · [Project home](../README.en.md) · [Self-hosting](self-hosting.en.md)

## What's in the public edition

- **Live status, history, and viewing scopes.** Sign in with your own Feishu app. Family members receive no live or history access by default. Once a request is approved, choose sharing scopes separately.
- **A daily word and optional short post.** The word is independent. A blank post is not shown. Cike does not infer a private mood and publish a message on your behalf.
- **Basic Windows collection.** The Python script reports the foreground executable name and time since input. It can extract a foreground icon from the local executable. It does not send window titles, full executable paths, keystrokes, screenshots, or positions. It does not attribute ongoing media or remote-control sessions.
- **Basic Android collection.** [Build the Android collector](../collectors/android/README.en.md). After Usage Access is granted, it reports OS-visible foreground and interaction evidence. Optional icon uploads are limited to observed apps. It does not include media attribution, remote-control attribution, precise positioning, notification collection, or automatic updates.
- **Optional weather.** Supply an approved location source and provider credentials. Neither built-in collector sends location. External map tiles are not loaded by default. An external map link shares the location with the map provider if you open it.

This is not a mirror of the private hosted instance or its collector versions. There are no prebuilt Android packages, production update endpoints, bundled app-icon libraries, AI usage collectors, deployment credentials, or real activity records. Create your own configuration; do not reuse the running instance's credentials or version numbers.

## Where to start

| Want to find | Location |
| --- | --- |
| Hosting, Feishu sign-in, device setup | [Self-hosting guide](self-hosting.en.md) |
| Windows or Android entry point | [Windows script](../collectors/windows.py) · [Android build](../collectors/android/README.en.md) |
| Authentication, access, ingest, SQLite | [server/src/](../server/src/) |
| Live status, history, settings and UI | [web/src/](../web/src/) |
| Permission/date tests, icon behavior, day/night weather, AI summary | [server/test/](../server/test/) · [web/test/](../web/test/) |

## Verify your own installation

1. Open your HTTPS domain. A signed-out visitor should not be able to read live status. After sign-in, a new database has no device history.
2. [Register a device separately](self-hosting.en.md#connect-a-device), start its Windows or Android collector, then switch apps and check the live page.
3. Check the page as an approved family member. Items you did not grant should remain inaccessible. Return to the administrator's settings and verify exactly what is enabled.

After installing dependencies, run **npm --prefix server test** and **npm --prefix web test**. Build the web assets with **npm --prefix web run build**.
