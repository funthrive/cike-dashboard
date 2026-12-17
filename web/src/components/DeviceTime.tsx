import { bilingual } from '../locale';
import { copy } from './../translations';
import { useState } from 'react';
import { Icon } from './Icon';
import { AppIcon } from './AppIcon';
import './DeviceTime.css';

export type DeviceTime = {
  id: string;
  type: string;
  name: string;
  icon?: string | null;
  rawMs: number;
  rawForegroundMs: number;
  ms: number;
  foregroundMs: number;
};
export type Timing = {
  devices: DeviceTime[];
  activeMs: number;
  foregroundMs: number;
  uniqueMs?: number;
  uniqueForegroundMs?: number;
};
const ordered = (devices: DeviceTime[]) =>
  devices
    .slice()
    .sort((a, b) => Number(b.type === 'pc') - Number(a.type === 'pc') || a.name.localeCompare(b.name, 'zh-CN'));
function kind(d: DeviceTime) {
  return d.type === 'pc' ? 'pc' : /tablet|pad|平板/i.test(d.name) ? 'tablet' : 'mobile';
}
function time(ms: number) {
  const n = Math.floor(ms / 1000),
    h = Math.floor(n / 3600),
    m = Math.floor((n % 3600) / 60),
    s = n % 60;
  if (ms === 0) return copy("0 秒");
  if (ms < 1000) return copy("不到 1 秒");
  return (h ? h + bilingual(' 时 ', ' hr ') : '') + (m ? m + bilingual(' 分 ', ' min ') : '') + (s ? s + (" " + copy("秒")) : '') || copy("0 秒");
}

export function Breakdown({ timing, front, full = false, iconLabel }: {
  timing: Timing; front: boolean; full?: boolean; iconLabel?: string;
}) {
  const data = ordered(timing.devices);
  const total = front ? timing.foregroundMs : timing.activeMs;
  const unique = (front ? timing.uniqueForegroundMs : timing.uniqueMs) ?? total;
  const credited = (d: DeviceTime) => (front ? d.foregroundMs : d.ms);
  const raw = (d: DeviceTime) => (front ? d.rawForegroundMs : d.rawMs);
  const sum = data.reduce((t, d) => t + raw(d), 0);
  const max = Math.max(...data.map(raw), 1);
  const deducted = Math.max(0, sum - unique);
  const other = Math.max(0, unique - total);
  return (
    <div className="breakdown">
      <div className="device-key">
        <span>{front ? copy("前台记录") : copy("交互估算")}</span>
        <span>
          <i />
          {full ? copy("计入总时长") : copy("计入排行")}
          <i />
          {copy("重叠未计")}
        </span>
      </div>
      {data.map((d) => (
        <div key={d.id} className={'device-contribution ' + kind(d)}>
          <div className="device-amounts">
            <span>
              {iconLabel && d.icon
                ? <AppIcon hash={d.icon} label={iconLabel} size={24} />
                : <Icon name={kind(d)} size={16} />}
              <b>{d.name}</b>
            </span>
            <span>
              {time(credited(d))}
              {raw(d) > credited(d) && <small> / {time(raw(d))}</small>}
            </span>
          </div>
          <div className="time-track" aria-label={copy("{0}原始{1}，计入{2}", [d.name, time(raw(d)), time(credited(d))])}>
            <span style={{ width: (raw(d) / max) * 100 + '%' }}>
              <i style={{ width: (credited(d) / (raw(d) || 1)) * 100 + '%' }} />
            </span>
          </div>
        </div>
      ))}
      <div className="math-line">
        <div>
          <span>{copy("各端合计")}</span>
          <b>{time(sum)}</b>
        </div>
        {deducted > 0 && (
          <div>
            <span>{full ? copy("跨端重叠扣除") : copy("同应用重叠扣除")}</span>
            <b>− {time(deducted)}</b>
          </div>
        )}
        {other > 0 && (
          <div>
            <span>{copy("其他应用为主")}</span>
            <b>− {time(other)}</b>
          </div>
        )}
        <div>
          <span>{full ? copy("去重总时长") : copy("计入排行")}</span>
          <b>{time(total)}</b>
        </div>
      </div>
      {(deducted || other) > 0 && <small>{copy("同时使用只计一次，优先计入最近有操作的设备。浅色部分已扣除。")}</small>}
    </div>
  );
}

export function TotalsByDevice({ timing }: { timing: Timing }) {
  const [open, setOpen] = useState(false);
  const [front, setFront] = useState(false);
  if (!timing.devices?.length) return null;
  const data = ordered(timing.devices);
  const total = front ? timing.foregroundMs : timing.activeMs;
  return (
    <div className="device-analysis">
      <button className="split-entry" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="split-name">{copy("按设备查看")}</span>
        <span className="split-track">
          {data.map((d) => (
            <i
              className={kind(d)}
              key={d.id}
              style={{ width: ((front ? d.foregroundMs : d.ms) / (total || 1)) * 100 + '%' }}
            />
          ))}
        </span>
        <span className="split-total">{copy("{0} 台 · 已去重", [data.length])}</span>
        <Icon name="down" size={16} />
      </button>
      <div className={'reveal' + (open ? ' open' : '')} inert={!open}>
        <div>
          <div className="switcher small" aria-label={copy("设备统计依据")}>
            <button aria-pressed={!front} onClick={() => setFront(false)}>
              {copy("交互")}
            </button>
            <button aria-pressed={front} onClick={() => setFront(true)}>
              {copy("前台")}
            </button>
          </div>
          <Breakdown timing={timing} front={front} full />
        </div>
      </div>
    </div>
  );
}
