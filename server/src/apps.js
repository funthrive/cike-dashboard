// 进程名 → 用户看得懂的应用名。展示层统一走 appLabel()，历史数据同样生效。
const FRIENDLY = new Map(
  Object.entries({
    'code.exe': 'VS Code',
    'chrome.exe': 'Chrome 浏览器',
    'msedge.exe': 'Edge 浏览器',
    'edge.exe': 'Edge 浏览器',
    'microsoft edge.exe': 'Edge 浏览器',
    'google chrome.exe': 'Chrome 浏览器',
    'chrome浏览器.exe': 'Chrome 浏览器',
    'wecom.exe': '企业微信',
    'wps.exe': 'WPS Office',
    'wps office.exe': 'WPS Office',
    'chatgpt.exe': 'ChatGPT',
    'deepseek.exe': 'DeepSeek',
    'alipay.exe': '支付宝',
    'qq music.exe': 'QQ音乐',
    'qq 音乐.exe': 'QQ音乐',
    'music.163.exe': '网易云音乐',
    'jd.com.exe': '京东',
    '系统设置.exe': '设置',
    'settings.exe': '设置',
    'honor home.exe': '荣耀桌面',
    'huawei home.exe': '华为桌面',
    'system ui.exe': '系统用户界面',
    'starrail.exe': '崩坏：星穹铁道',
    'yuanshen.exe': '原神',
    'dwrg.exe': '第五人格',
    'workbuddyai.exe': 'WorkBuddy',
    'zcode.exe': 'ZCode',
    'taskmgr.exe': '任务管理器',
    'firefox.exe': 'Firefox 浏览器',
    'wechat.exe': '微信',
    'weixin.exe': '微信',
    'qq.exe': 'QQ',
    'qqmusic.exe': 'QQ音乐',
    'cloudmusic.exe': '网易云音乐',
    'bilibili.exe': '哔哩哔哩',
    'potplayer.exe': 'PotPlayer 播放器',
    'potplayer64.exe': 'PotPlayer 播放器',
    'vlc.exe': 'VLC 播放器',
    'idea64.exe': 'IntelliJ IDEA',
    'pycharm64.exe': 'PyCharm',
    'webstorm64.exe': 'WebStorm',
    'devecostudio64.exe': 'DevEco Studio',
    'explorer.exe': '文件资源管理器',
    'winword.exe': 'Word',
    'excel.exe': 'Excel',
    'powerpnt.exe': 'PowerPoint',
    'onenote.exe': 'OneNote',
    'outlook.exe': '邮件',
    'notepad.exe': '记事本',
    'notepad++.exe': 'Notepad++',
    'cmd.exe': '终端',
    'powershell.exe': '终端',
    'windowsterminal.exe': '终端',
    'wt.exe': '终端',
    'docker desktop.exe': 'Docker',
    'postman.exe': 'Postman',
    'navicat.exe': 'Navicat',
    'typora.exe': 'Typora',
    'obsidian.exe': 'Obsidian',
    'snipaste.exe': 'Snipaste',
    'everything.exe': 'Everything',
    'utools.exe': 'uTools',
    'dingtalk.exe': '钉钉',
    'feishu.exe': '飞书',
    'lark.exe': '飞书',
    'telegram.exe': 'Telegram',
    'discord.exe': 'Discord',
    'spotify.exe': 'Spotify',
    'steam.exe': 'Steam',
    'epicgameslauncher.exe': 'Epic 游戏',
    'mstsc.exe': '远程桌面',
    'baidunetdisk.exe': '百度网盘',
    'qoder cn.exe': 'Qoder 编辑器',
    'cursor.exe': 'Cursor 编辑器',
    'trae.exe': 'Trae 编辑器',
  })
);

export function appLabel(raw) {
  if (!raw) return '未知应用';
  const s = String(raw).trim();
  const key = s.toLowerCase();
  const hit = FRIENDLY.get(key) ?? FRIENDLY.get(key.endsWith('.exe') ? key : `${key}.exe`);
  if (hit) return hit;
  const base = s.replace(/\.exe$/i, '').trim();
  if (!base) return '未知应用';
  return base.charAt(0).toUpperCase() + base.slice(1);
}

// Presentation aliases only. Capture filters continue to use exact source IDs.
export function appKey(raw) {
  return appLabel(raw).normalize('NFKC').toLowerCase();
}
