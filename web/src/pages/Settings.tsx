import { copy } from './../translations';
import AppPicker from '../components/AppPicker';
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ago, errorKey, errorText, fmtClock, dateKey } from '../api';
import { Icon, type IconName } from '../components/Icon';
import { useResource } from '../useResource';
import './Settings.css';

type SettingsData = {
  stealth: boolean;
  stealth_schedule: { start: string; end: string } | null;
  blacklist: string[];
  away_threshold_ms: number;
  hard_timeout_ms: number;
  member_see_live: boolean;
  member_see_history: boolean;
  refresh_seconds: number;
  pc_sample_ms: number;
  pc_upload_ms: number;
  pc_comms_visible: boolean;
  pc_comms_apps: string[];
  location_visible: boolean;
  location_source: string | null;
  phone_location_ms: number;
  location_motion_fast_ms: number;
  location_motion_hold_ms: number;
};
type Device = { id: string; name: string; type: string; online: boolean; lastSeen: number | null };
type Members = {
  members: { openId: string; name: string; aiUsage?: boolean }[];
  pending: { id: string; name: string; expires: number }[];
};
const choices: [IconName, string][] = [
  ['status', '状态'],
  ['shield', '隐私'],
  ['pc', '设备'],
  ['pin', '位置'],
  ['people', '家人'],
];
const contactApps: Record<string, string> = {
  'weixin.exe': '微信',
  'wechat.exe': '微信旧版',
  'qq.exe': 'QQ',
  'wxwork.exe': '企业微信',
  'feishu.exe': '飞书',
  'lark.exe': 'Lark',
  'dingtalk.exe': '钉钉',
  'telegram.exe': 'Telegram',
  'discord.exe': 'Discord',
  'teams.exe': 'Teams',
  'ms-teams.exe': '新版 Teams',
  'zoom.exe': 'Zoom',
};

function Toggle({
  title,
  note,
  value,
  onChange,
}: {
  title: string;
  note?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="toggle-line">
      <span>
        <b>{title}</b>
        {note && <small>{note}</small>}
      </span>
      <input role="switch" type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
function Block({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="card setting-block">
      <h2>{title}</h2>
      {note && <p className="hint">{note}</p>}
      {children}
    </section>
  );
}
function Pick({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className={'pick' + (active ? ' on' : '')} aria-pressed={active} onClick={onClick}>
      {children}
    </button>
  );
}
function Numeric({
  label,
  unit = copy("秒"),
  value,
  min,
  max,
  step = 1,
  change,
}: {
  label: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  change: (v: number) => void;
}) {
  return (
    <label className="num-field">
      <span>{label}</span>
      <input
        type="number"
        inputMode={step < 1 ? 'decimal' : 'numeric'}
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => change(e.currentTarget.valueAsNumber)}
      />
      {unit}
    </label>
  );
}

function Family({ range, dirty }: { range: ReactNode; dirty: boolean }) {
  const { data: loaded, error, retry } = useResource<Members>('/api/members');
  const [savedMembers, setSavedMembers] = useState<Members>();
  const data = savedMembers ?? loaded;
  const refresh = () => {
    setSavedMembers(undefined);
    retry();
  };
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [membershipMessage, setMembershipMessage] = useState('');
  const decide = async (action: string, id: string, name: string) => {
    if (action === 'revoke' && !confirm(copy("停止「{0}」的查看权限？已登录的设备也会失效。", [name]))) return;
    if (action === 'approve' && !confirm(copy("确认允许「{0}」成为观察成员？请先核对申请编号。", [name]))) return;
    setBusy(true);
    setMembershipMessage('');
    try {
      await api('/api/members', { method: 'POST', body: JSON.stringify({ id, action }) });
      setMembershipMessage(action === 'approve' ? copy("已通过，请对方重新登录") : action === 'revoke' ? copy("已停止共享") : copy("已拒绝"));
      refresh();
    } catch (e) {
      setMembershipMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const changeAi = async (id: string, name: string, enabled: boolean) => {
    setBusy(true);
    setMessage('');
    try {
      const next = await api<Members>('/api/members/ai-usage', { method: 'PUT', body: JSON.stringify({ id, enabled }) });
      setSavedMembers(next);
      setMessage(enabled ? copy("已向「{0}」开放 AI 用量汇总", [name]) : copy("已停止向「{0}」共享 AI 用量", [name]));
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Block title={copy("家人查看范围")} note={copy("仅已授权的家人可以查看，不能更改设置。")}>
        {range}
        <div className="family-ai-scope">
          <h3>{copy("AI 用量")}</h3>
          <p className="hint">{copy("按人开启，只显示每日 token 总量和趋势。")}</p>
          {error && <p className="error">{error}</p>}
          {!data && !error && <p className="hint">{copy("正在读取家人…")}</p>}
          {data && !data.members.length && <p className="hint">{copy("授权家人后，就可以在这里为对方开启 AI 用量。")}</p>}
          {data?.members.map((r) => {
            const name = r.name || copy("家人");
            const suffix = r.openId.slice(-5);
            return (
              <div className="family-scope-member" key={r.openId}>
                <label className="toggle-line">
                  <span><b>{name}</b><small>{copy("尾号")} {suffix}</small></span>
                  <input role="switch" type="checkbox"
                    aria-label={copy("向「{0}」（尾号 {1}）共享 AI 用量", [name, suffix])}
                    checked={r.aiUsage === true}
                    disabled={busy}
                    onChange={(e) => void changeAi(r.openId, name, e.target.checked)}
                  />
                </label>
                <button className="btn" type="button" disabled={busy || dirty}
                  aria-label={copy("预览「{0}」（尾号 {1}）的实际视角", [name, suffix])}
                  onClick={() => window.location.assign(import.meta.env.BASE_URL + 'auth/preview-member?member=' + encodeURIComponent(r.openId))}>
                  <Icon name="eye" size={15} />{copy("预览视角")}
                </button>
              </div>
            );
          })}
          {dirty && !!data?.members.length && <p className="hint">{copy("保存或还原上方更改后，就能按实际权限预览。")}</p>}
          {message && <p role="status">{message}</p>}
        </div>
      </Block>
      <Block title={copy("家人管理")} note={copy("新账号用飞书登录后，申请会出现在这里。")}>
      <div className="manage-row">
        <span className="hint">{copy("成员变动立即生效")}</span>
        <button className="btn" onClick={refresh} disabled={busy}>
          <Icon name="refresh" size={15} />
          {copy("刷新申请")}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {!data && !error && <p>{copy("正在读取成员…")}</p>}
      {data?.pending.map((r) => (
        <div key={r.id} className="manage-row">
          <span>
            {r.name}
            <small>
              {copy("申请编号")} {r.id.slice(0, 6)} · {fmtClock(r.expires)} {copy("到期")}
            </small>
          </span>
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => decide('reject', r.id, r.name)}>
              {copy("拒绝")}
            </button>
            <button className="btn primary" disabled={busy} onClick={() => decide('approve', r.id, r.name)}>
              {copy("通过")}
            </button>
          </div>
        </div>
      ))}
      {data?.members.map((r) => (
        <div className="manage-row" key={r.openId}>
          <span>
            {r.name || copy("家人")}
            <small>{copy("已授权 · 尾号")} {r.openId.slice(-5)}</small>
          </span>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() => decide('revoke', r.openId, r.name || copy("家人"))}
            >
              {copy("停止共享")}
            </button>
        </div>
      ))}
      {data && !data.pending.length && !data.members.length && <p className="hint">{copy("目前仅自己可见")}</p>}
      {membershipMessage && <p role="status">{membershipMessage}</p>}
      </Block>
    </>
  );
}

function Devices({
  items,
  refresh,
  error,
  onPair,
}: {
  onPair: (value: boolean) => void;
  items?: Device[];
  refresh: () => void;
  error?: string;
}) {
  const [name, setName] = useState('');
  const [type, setType] = useState('phone');
  const [added, setAdded] = useState<(Device & { key: string }) | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await api<{ device: Device & { key: string } }>('/api/devices', {
        method: 'POST',
        body: JSON.stringify({ type, name: name.trim() }),
      });
      setAdded(result.device);
      onPair(true);
      setName('');
      refresh();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (d: Device) => {
    if (!confirm(copy("停用「{0}」的上传权限？原密钥会失效，历史记录全部保留。", [d.name || d.id]))) return;
    setBusy(true);
    setMessage('');
    try {
      await api('/api/devices/' + encodeURIComponent(d.id), { method: 'DELETE' });
      refresh();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Block title={copy("我的设备")} note={copy("新增和停用立即生效。停用只撤销上传权限，历史记录保持不变。")}>
      <div className="manage-row">
        <span className="hint">{error || (!items ? copy("正在读取…") : copy("已登记 {0} 台", [items.length]))}</span>
        <button className="btn" onClick={refresh}>
          <Icon name="refresh" size={15} />
          {copy("刷新")}
        </button>
      </div>
      {items?.map((d) => (
        <div className="manage-row" key={d.id}>
          <span>
            <b>{d.name || d.id}</b>
            <small>
              {d.id} ·{' '}
              {d.online
                ? copy("在线")
                : d.lastSeen
                  ? copy("{0}联络 · {1} {2}", [ago(Date.now() - d.lastSeen), dateKey(d.lastSeen), fmtClock(d.lastSeen)])
                  : copy("从未连接")}
            </small>
          </span>
          <button className="btn danger" disabled={busy || !!added} onClick={() => remove(d)}>
            {copy("停用")}
          </button>
        </div>
      ))}
      {added ? (
        <div className="pairing">
          <b>{copy("请在新设备上填写，密钥仅本次显示")}</b>
          <p>
            {copy("服务器")} <code>{location.origin + import.meta.env.BASE_URL.replace(/\/$/, '')}</code>
          </p>
          <p>
            {copy("设备标识")} <code>{added.id}</code>
          </p>
          <p>
            {copy("设备密钥")} <code>{added.key}</code>
          </p>
          <button
            className="btn"
            onClick={() => {
              setAdded(null);
              onPair(false);
            }}
          >
            {copy("我已保存")}
          </button>
        </div>
      ) : (
        <details className="add-device">
          <summary>{copy("＋ 添加设备")}</summary>
          <div className="pick-row">
            <Pick active={type === 'phone'} onClick={() => setType('phone')}>
              {copy("手机 / 平板")}
            </Pick>
            <Pick active={type === 'pc'} onClick={() => setType('pc')}>
              {copy("电脑")}
            </Pick>
          </div>
          <div className="row input-row">
            <input
              placeholder={copy("设备名称")}
              aria-label={copy("设备名称")}
              value={name}
              maxLength={50}
              onChange={(e) => setName(e.target.value)}
            />
            <button className="btn primary" disabled={!name.trim() || busy} onClick={add}>
              {copy("登记设备")}
            </button>
          </div>
        </details>
      )}
      {message && (
        <p role="alert" className="error">
          {message}
        </p>
      )}
    </Block>
  );
}

function Panel({ initial }: { initial: SettingsData }) {
  const [saved, setSaved] = useState(initial);
  const [s, set] = useState(initial);
  const [params, setParams] = useSearchParams();
  const tab = choices.find(([id]) => id === params.get('tab'))?.[0] ?? 'status';
  const [busy, setBusy] = useState(false);
  const [errorKeyValue, setError] = useState('');
  const [noticeKey, setNotice] = useState('');
  const devices = useResource<{ devices: Device[] }>('/api/devices');
  const error = errorKeyValue ? copy(errorKeyValue) : '';
  const notice = noticeKey ? copy(noticeKey) : '';
  const patch = (updates: Partial<SettingsData>) => {
    set({ ...s, ...updates });
    setNotice('');
    setError('');
  };
  const saveList = async (key: 'blacklist' | 'pc_comms_apps', values: string[]) => {
    const next = await api<SettingsData>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ [key]: values }),
    });
    setSaved((prev) => ({ ...prev, [key]: next[key] }));
    set((prev) => ({ ...prev, [key]: next[key] }));
  };
  const changes = Object.fromEntries(
    (Object.keys(s) as (keyof SettingsData)[])
      .filter((k) => JSON.stringify(s[k]) !== JSON.stringify(saved[k]))
      .map((k) => [k, s[k]])
  );
  const dirty = Object.keys(changes).length > 0;
  const [freshDevice, setFreshDevice] = useState(false);
  useEffect(() => {
    if (!dirty && !freshDevice) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    const guard = (e: Event) => {
      if (!confirm(freshDevice ? copy("新设备密钥仅显示一次，确认已保存并离开？") : copy("修改还没有保存，确认离开？")))
        e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('before-navigate', guard);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('before-navigate', guard);
    };
  }, [dirty, freshDevice]);
  const save = async () => {
    if (!dirty || busy) return;
    if (Object.values(s).some((v) => typeof v === 'number' && !Number.isFinite(v))) {
      setError("请补全数值");
      return;
    }
    const ranges: [keyof SettingsData, number, number, string][] = [
      ['away_threshold_ms', 30000, 3600000, "交互窗口应为 0.5–60 分钟"],
      ['hard_timeout_ms', 60000, 86400000, "离开时间应为 1–1440 分钟"],
      ['refresh_seconds', 1, 60, "同步间隔应为 1–60 秒"],
      ['pc_sample_ms', 1000, 60000, "电脑采样应为 1–60 秒"],
      ['pc_upload_ms', 3000, 300000, "电脑上传应为 3–300 秒"],
      ['phone_location_ms', 60000, 1800000, "定位间隔应为 1–30 分钟"],
      ['location_motion_hold_ms', 30000, 1800000, "运动保持应为 0.5–30 分钟"],
    ];
    for (const [key, min, max, reason] of ranges) {
      const value = Number(s[key]);
      if (key in changes && (value < min || value > max || !Number.isInteger(value))) {
        setError(reason);
        return;
      }
    }
    if (s.hard_timeout_ms < s.away_threshold_ms) {
      setError("离开时间不能短于交互窗口");
      return;
    }
    if (
      s.stealth_schedule &&
      (!s.stealth_schedule.start || !s.stealth_schedule.end || s.stealth_schedule.start === s.stealth_schedule.end)
    ) {
      setError("请设置不同的起止时间");
      return;
    }
    setBusy(true);
    try {
      const next = await api<SettingsData>('/api/settings', { method: 'PUT', body: JSON.stringify(changes) });
      set(next);
      setSaved(next);
      setError('');
      setNotice("已保存，采集端将在下次同步时生效");
    } catch (e) {
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  };
  const pc = (pc_sample_ms: number, pc_upload_ms: number) => patch({ pc_sample_ms, pc_upload_ms });
  const timing = (a: number, b: number) => patch({ away_threshold_ms: a * 60000, hard_timeout_ms: b * 60000 });
  const sch = s.stealth_schedule;
  return (
    <>
      <div className="page-heading"><h1>{copy("设置")}</h1></div>
      <div className="settings">
        <div className="settings-menu card">
          {choices.map(([id, name]) => (
            <button
              key={id}
              aria-pressed={tab === id}
              onClick={() => {
                if (tab === id) return;
                if (freshDevice && !confirm(copy("新设备密钥仅显示一次，确认已保存？"))) return;
                setFreshDevice(false);
                setParams(id === 'status' ? {} : { tab: id }, { replace: true });
                setNotice('');
                window.scrollTo(0, 0);
              }}
            >
              <Icon name={id} />
              {copy(name)}
            </button>
          ))}
        </div>
        <div className="settings-body">
          <fieldset className="stack" key={tab} disabled={busy}>
            {tab === 'status' && <DailyShareSettings />}
            {tab === 'status' && (
              <>
                <Block
                  title={copy("交互与离开")}
                  note={copy("交互窗口决定实时状态和复盘里的交互估算。超出窗口显示空闲，超过离开时间后不再显示为主活动。")}
                >
                  <div className="pick-row">
                    {(
                      [
                        [1, 8, "灵敏"],
                        [3, 15, "标准"],
                        [5, 30, "宽松"],
                      ] as const
                    ).map(([a, b, label]) => (
                      <Pick
                        key={a}
                        active={s.away_threshold_ms === a * 60000 && s.hard_timeout_ms === b * 60000}
                        onClick={() => timing(a, b)}
                      >
                        {label} · {a} / {b} {copy("分钟")}
                      </Pick>
                    ))}
                  </div>
                  <div className="num-fields">
                    <Numeric
                      label={copy("交互窗口")}
                      unit={copy("分钟")}
                      value={s.away_threshold_ms / 60000}
                      min={0.5}
                      max={60}
                      step={0.5}
                      change={(v) => patch({ away_threshold_ms: v * 60000 })}
                    />
                    <Numeric
                      label={copy("离开时间")}
                      unit={copy("分钟")}
                      value={s.hard_timeout_ms / 60000}
                      min={1}
                      max={1440}
                      change={(v) => patch({ hard_timeout_ms: v * 60000 })}
                    />
                  </div>
                </Block>
                <Block title={copy("网页同步")} note={copy("只影响实时状态页。AI 用量保持手动更新。")}>
                  <div className="pick-row">
                    {[3, 5, 15].map((v) => (
                      <Pick key={v} active={s.refresh_seconds === v} onClick={() => patch({ refresh_seconds: v })}>
                        {v} {copy("秒")}
                      </Pick>
                    ))}
                  </div>
                  <Numeric
                    label={copy("同步间隔")}
                    value={s.refresh_seconds}
                    min={1}
                    max={60}
                    change={(v) => patch({ refresh_seconds: v })}
                  />
                </Block>
                <Block title={copy("历史记录")}>
                  <div className="permanent">
                    <Icon name="shield" />
                    <div>
                      <b>{copy("永久保留")}</b>
                      <p>{copy("活动、心跳、通知、步数和轨迹均保留，不按时间清理。")}</p>
                    </div>
                  </div>
                </Block>
              </>
            )}
            {tab === 'shield' && (
              <>
                <Block title={copy("隐身")} note={copy("隐身期间只显示设备状态，隐藏应用、位置和步数。历史记录不受影响。")}>
                  <Toggle title={copy("立即隐身")} value={s.stealth} onChange={(stealth) => patch({ stealth })} />
                  <Toggle
                    title={copy("定时隐身")}
                    note={copy("按北京时间每天生效，可跨午夜")}
                    value={!!sch}
                    onChange={(on) => patch({ stealth_schedule: on ? { start: '23:00', end: '07:00' } : null })}
                  />
                  {sch && (
                    <div className="row">
                      <input
                        type="time"
                        aria-label={copy("隐身开始")}
                        value={sch.start}
                        onChange={(e) => patch({ stealth_schedule: { ...sch, start: e.target.value } })}
                      />
                      {copy("至")}
                      <input
                        type="time"
                        aria-label={copy("隐身结束")}
                        value={sch.end}
                        onChange={(e) => patch({ stealth_schedule: { ...sch, end: e.target.value } })}
                      />
                    </div>
                  )}
                </Block>
                <Block title={copy("不记录的应用")} note={copy("仅影响今后的前台记录，已有历史保留。")}>
                  <AppPicker selected={s.blacklist} save={(v) => saveList('blacklist', v)} />
                </Block>
                <Block title={copy("联系软件")}>
                  <Toggle
                    title={copy("显示运行中的联系软件")}
                    value={s.pc_comms_visible}
                    onChange={(pc_comms_visible) => patch({ pc_comms_visible })}
                  />
                  {s.pc_comms_visible && (
                    <AppPicker
                      contacts={contactApps}
                      selected={s.pc_comms_apps}
                      save={(v) => saveList('pc_comms_apps', v)}
                    />
                  )}
                </Block>
              </>
            )}
            {tab === 'pc' && (
              <>
                <Devices
                  items={devices.data?.devices}
                  refresh={devices.retry}
                  error={devices.error}
                  onPair={setFreshDevice}
                />
                <Block title={copy("电脑采集频率")} note={copy("手机应用的采样频率在手机端单独设置。")}>
                  <div className="pick-row">
                    {(
                      [
                        [1, 3, "跟手"],
                        [5, 15, "标准"],
                        [10, 30, "省电"],
                      ] as const
                    ).map(([a, b, name]) => (
                      <Pick
                        key={name}
                        active={s.pc_sample_ms === a * 1000 && s.pc_upload_ms === b * 1000}
                        onClick={() => pc(a * 1000, b * 1000)}
                      >
                        {name} · {a} {copy("秒")}
                      </Pick>
                    ))}
                  </div>
                  <div className="num-fields">
                    <Numeric
                      label={copy("采样间隔")}
                      value={s.pc_sample_ms / 1000}
                      min={1}
                      max={60}
                      change={(v) => patch({ pc_sample_ms: v * 1000 })}
                    />
                    <Numeric
                      label={copy("上传间隔")}
                      value={s.pc_upload_ms / 1000}
                      min={3}
                      max={300}
                      change={(v) => patch({ pc_upload_ms: v * 1000 })}
                    />
                  </div>
                </Block>
              </>
            )}
            {tab === 'pin' && (
              <>
                <Block title={copy("位置展示")}>
                  <Toggle
                    title={copy("显示位置和轨迹")}
                    note={copy("仅控制展示。关闭采集需在手机上关闭位置检测。")}
                    value={s.location_visible}
                    onChange={(location_visible) => patch({ location_visible })}
                  />
                  <p className="hint">{copy("优先使用的定位设备")}</p>
                  <div className="pick-row">
                    <Pick active={!s.location_source} onClick={() => patch({ location_source: null })}>
                      {copy("自动选择")}
                    </Pick>
                    {devices.data?.devices
                      .filter((d) => d.type !== 'pc')
                      .map((d) => (
                        <Pick
                          key={d.id}
                          active={s.location_source === d.id}
                          onClick={() => patch({ location_source: d.id })}
                        >
                          {d.name || d.id}
                        </Pick>
                      ))}
                  </div>
                </Block>
                <Block title={copy("手机定位频率")} note={copy("静止时低频采集，检测到运动后可短时提高频率。需要手机端已授权。")}>
                  <div className="pick-row">
                    {[1, 5, 15].map((n) => (
                      <Pick
                        key={n}
                        active={s.phone_location_ms === n * 60000}
                        onClick={() => patch({ phone_location_ms: n * 60000 })}
                      >
                        {n} {copy("分钟")}
                      </Pick>
                    ))}
                  </div>
                  <Numeric
                    label={copy("常规间隔")}
                    unit={copy("分钟")}
                    min={1}
                    max={30}
                    value={s.phone_location_ms / 60000}
                    change={(v) => patch({ phone_location_ms: v * 60000 })}
                  />
                  <Toggle
                    title={copy("运动时加速")}
                    value={!!s.location_motion_fast_ms}
                    onChange={(on) => patch({ location_motion_fast_ms: on ? 10000 : 0 })}
                  />
                  {!!s.location_motion_fast_ms && (
                    <>
                      <div className="pick-row">
                        {[1, 5, 10, 30].map((n) => (
                          <Pick
                            key={n}
                            active={s.location_motion_fast_ms === n * 1000}
                            onClick={() => patch({ location_motion_fast_ms: n * 1000 })}
                          >
                            {n} {copy("秒")}
                          </Pick>
                        ))}
                      </div>
                      <Numeric
                        label={copy("运动停止后保持")}
                        unit={copy("分钟")}
                        min={0.5}
                        step={0.5}
                        max={30}
                        value={s.location_motion_hold_ms / 60000}
                        change={(v) => patch({ location_motion_hold_ms: v * 60000 })}
                      />
                    </>
                  )}
                </Block>
              </>
            )}
            {tab === 'people' && (
              <Family dirty={dirty} range={<>
                  <Toggle
                    title={copy("实时状态")}
                    note={copy("包括当前应用、设备状态和已开启的位置展示")}
                    value={s.member_see_live}
                    onChange={(member_see_live) => patch({ member_see_live })}
                  />
                  <Toggle
                    title={copy("历史复盘")}
                    note={copy("包括应用、窗口标题和已开启的历史轨迹")}
                    value={s.member_see_history}
                    onChange={(member_see_history) => patch({ member_see_history })}
                  />
              </>} />
            )}
          </fieldset>
          {(dirty || notice || error) && (
            <div className="save-bar card" role="status">
              <span className={error ? 'error' : ''}>{error || (dirty ? copy("有未保存的更改") : notice)}</span>
              {dirty ? (
                <div className="row">
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => {
                      set(saved);
                      setError('');
                    }}
                  >
                    {copy("还原")}
                  </button>
                  <button className="btn primary" disabled={busy} onClick={save}>
                    {busy ? copy("保存中…") : copy("保存更改")}
                  </button>
                </div>
              ) : (
                <button
                  aria-label={copy("关闭提示")}
                  className="icon-btn"
                  onClick={() => {
                    setNotice('');
                    setError('');
                  }}
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

import { DailyShareSettings } from '../components/DailyShareSettings';
export default function Settings() {
  const { data, error, retry } = useResource<SettingsData>('/api/settings');
  if (error)
    return (
      <div className="card feedback">
        {error}
        <button className="btn" onClick={retry}>
          {copy("重试")}
        </button>
      </div>
    );
  return data ? <Panel initial={data} /> : <div className="card skeleton" aria-label={copy("正在读取设置")} />;
}
