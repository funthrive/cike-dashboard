import { copy } from './../translations';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { errorText } from '../api';
import { useResource } from '../useResource';
import { Icon } from './Icon';
import { AppIcon } from './AppIcon';
import './AppPicker.css';

type Choice = { app: string; label: string; icon?: string | null; sources?: { type: string; name: string }[] };
type Options = { selected: string[]; save: (apps: string[]) => Promise<void>; contacts?: Record<string, string> };
const normalize = (s: string) => s.normalize('NFKC').trim().toLowerCase();
const device = (c: Choice, pc: boolean) => !!c.sources?.some((d) => (d.type === 'pc') === pc);
const rawId = (v: string) => v.trim().toLowerCase();

function PickerSheet({ selected, save, contacts, close }: Options & { close: () => void }) {
  const [draft, setDraft] = useState(() => new Map(selected.map((v) => [rawId(v), v])));
  const [text, setText] = useState('');
  const [filter, setFilter] = useState('all');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const [leaving, setLeaving] = useState(false);
  const closing = useRef(close);
  closing.current = close;
  const dialog = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const grip = useRef<number | null>(null);
  const { data, error, retry } = useResource<{ apps: Choice[] }>('/api/apps');
  const limit = contacts ? 50 : 200;
  const changed = draft.size !== selected.length || selected.some((v) => !draft.has(rawId(v)));
  const term = normalize(text);
  const custom = contacts && term ? term.replace(/(?:\.exe)?$/i, '.exe') : text.trim();
  const choices = useMemo(() => {
    const map = new Map<string, Choice>();
    const images = new Map((data?.apps ?? []).map((c) => [rawId(c.app), c.icon]));
    if (contacts) {
      for (const [app, label] of Object.entries(contacts))
        map.set(rawId(app), { app, label, icon: images.get(rawId(app)) });
    } else {
      for (const c of data?.apps ?? []) {
        const id = rawId(c.app);
        const prev = map.get(id);
        if (prev) prev.sources = [...(prev.sources || []), ...(c.sources || [])];
        else map.set(id, { ...c });
      }
    }
    for (const value of [...selected, ...draft.values()]) {
      const id = rawId(value);
      if (!map.has(id)) map.set(id, { app: value, label: contacts?.[id] || value, icon: images.get(id) });
    }
    return [...map.values()];
  }, [data, contacts, draft, selected]);

  // Keep desktop and mobile separate. In the main list combine aliases
  // such as 微信/WeChat on the same platform. The selected tab always shows
  // the exact rules so a single alias can be removed independently.
  const groups = new Map<string, Choice[]>();
  for (const c of choices) {
    if (filter === 'selected' && !draft.has(rawId(c.app))) continue;
    if ((filter === 'pc' || filter === 'phone') && !device(c, filter === 'pc')) continue;
    const key =
      contacts || filter === 'selected' || !c.sources?.length
        ? 'raw/' + rawId(c.app)
        : [normalize(c.label), device(c, true), device(c, false)].join('/');
    const group = groups.get(key) ?? [];
    group.push(c);
    groups.set(key, group);
  }
  const visible = [...groups.values()].filter(
    (group) =>
      !term ||
      group.some((c) =>
        normalize([c.label, c.app, ...(c.sources?.map((d) => d.name) ?? [])].join(' ')).includes(term)
      )
  );
  const canAdd = custom && !choices.some((c) => rawId(c.app) === rawId(custom)) && draft.size < limit;
  const toggle = (names: string[]) => {
    const next = new Map(draft);
    const all = names.every((name) => next.has(rawId(name)));
    for (const name of names) {
      if (all) next.delete(rawId(name));
      else next.set(rawId(name), name);
    }
    if (next.size > limit) {
      setFailure(copy("超出上限，请先移除部分已选名称"));
      return;
    }
    setDraft(next);
    setFailure('');
  };
  useLayoutEffect(() => {
    const modal = dialog.current!;
    const y = window.scrollY;
    const previous = document.body.style.cssText;
    document.body.style.cssText += ';position:fixed;left:0;right:0;top:-' + y + 'px;overflow:hidden;';
    modal.showModal();
    const adjust = () => {
      if (!window.visualViewport) return;
      modal.style.setProperty('--sheet-h', window.visualViewport.height + 'px');
      modal.style.setProperty('--sheet-y', window.visualViewport.offsetTop + 'px');
    };
    adjust();
    window.visualViewport?.addEventListener('resize', adjust);
    window.visualViewport?.addEventListener('scroll', adjust);
    return () => {
      window.visualViewport?.removeEventListener('resize', adjust);
      window.visualViewport?.removeEventListener('scroll', adjust);
      modal.close();
      document.body.style.cssText = previous;
      window.scrollTo(0, y);
    };
  }, []);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [filter, term]);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(
      () => closing.current(),
      matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 170
    );
    return () => clearTimeout(timer);
  }, [leaving]);
  const cancel = () => {
    if (!saving && !leaving) setLeaving(true);
  };
  const confirm = async () => {
    if (saving || leaving) return;
    if (!changed) {
      cancel();
      return;
    }
    setSaving(true);
    try {
      await save([...draft.values()]);
      setLeaving(true);
    } catch (e) {
      setSaving(false);
      setFailure(errorText(e));
    }
  };
  const endDrag = (ev: PointerEvent) => {
    if (grip.current != null && ev.clientY - grip.current > 82) cancel();
    grip.current = null;
    dialog.current?.style.removeProperty('--drag');
  };
  return createPortal(
    <dialog
      className={'picker-dialog' + (leaving ? ' closing' : '')}
      aria-labelledby="picker-title"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <div className="picker-panel">
        <div
          className="sheet-grip"
          onPointerDown={(e) => {
            grip.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (grip.current != null)
              dialog.current?.style.setProperty('--drag', Math.max(0, e.clientY - grip.current) + 'px');
          }}
          onPointerUp={endDrag}
          onPointerCancel={() => {
            grip.current = null;
            dialog.current?.style.removeProperty('--drag');
          }}
        />
        <div className="picker-head">
          <h2 id="picker-title">{contacts ? copy("联系软件") : copy("不记录的应用")}</h2>
          <button className="icon-btn" aria-label={copy("取消选择")} disabled={saving} onClick={cancel}>
            <Icon name="close" />
          </button>
        </div>
        <div className="picker-tools">
          <div className="search">
            <Icon name="search" size={19} />
            <input
              type="search"
              ref={input}
              placeholder={contacts ? copy("软件名或进程名") : copy("搜应用、进程名或设备")}
              aria-label={copy("搜索应用")}
              autoComplete="off"
              spellCheck={false}
              maxLength={contacts ? 116 : 200}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  input.current?.blur();
                }
              }}
            />
            {text && (
              <button
                aria-label={copy("清空搜索")}
                onClick={() => {
                  setText('');
                  input.current?.focus();
                }}
              >
                <Icon name="close" size={16} />
              </button>
            )}
          </div>
          <div className="filter-tabs">
            {[
              ['all', copy("全部")],
              ['selected', (copy("已选") + " ") + draft.size],
              ...(contacts
                ? []
                : [
                    ['pc', copy("电脑")],
                    ['phone', copy("移动端")],
                  ]),
            ].map(([id, label]) => (
              <button key={id} aria-pressed={id === filter} onClick={() => setFilter(id)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div ref={scroller} className="picker-list" aria-label={copy("应用候选")}>
          {!data && !error && !contacts && <p role="status">{copy("正在读取应用…")}</p>}
          {error && !contacts && (
            <button className="more" onClick={retry}>
              {copy("重试读取应用")}
            </button>
          )}
          {visible.map((group) => {
            const c = group[0];
            const names = group.map((item) => item.app);
            const checked = names.every((name) => draft.has(rawId(name)));
            const partial = !checked && names.some((name) => draft.has(rawId(name)));
            const source = [
              ...new Set(group.flatMap((x) => x.sources?.map((d) => d.name) ?? []).filter(Boolean)),
            ].join('、');
            const desc =
              [source, names.length > 1 || c.app !== c.label ? names.join(' / ') : '']
                .filter(Boolean)
                .join(' · ') || copy("手动添加");
            return (
              <button
                className="picker-item"
                aria-pressed={partial ? 'mixed' : checked}
                key={c.app}
                disabled={saving || (!partial && !checked && draft.size >= limit)}
                onClick={() => toggle(names)}
              >
                <AppIcon label={c.label} hash={group.find((x) => x.icon)?.icon} />
                <span>
                  <b>{c.label}</b>
                  <small>{desc}</small>
                </span>
                <i aria-hidden="true">{checked ? <Icon name="check" size={16} /> : partial ? '−' : null}</i>
              </button>
            );
          })}
          {!visible.length && (data || contacts) && (
            <p>{filter === 'selected' && !term ? copy("还没有选中应用") : copy("没有匹配的应用")}</p>
          )}
          {canAdd && (
            <button
              className="manual-app"
              disabled={saving}
              onClick={() => {
                toggle([custom]);
                setText('');
                setFilter('selected');
                input.current?.blur();
              }}
            >
              <Icon name="plus" />
              {copy("手动添加「")}{custom}」
            </button>
          )}
        </div>
        <div className="picker-footer">
          <div role="status">
            {failure ? (
              <span className="error">{failure}</span>
            ) : (
              <>
                <b>
                  {copy("已选")} {draft.size} / {limit}
                </b>
                <small>
                  {draft.size >= limit
                    ? copy("已达到上限")
                    : contacts
                      ? copy("按电脑进程匹配")
                      : copy("按名称匹配，可在「已选」逐个移除")}
                </small>
              </>
            )}
          </div>
          <button className="btn primary" disabled={saving} onClick={confirm}>
            {saving ? copy("保存中…") : changed ? copy("保存名单") : copy("完成")}
          </button>
        </div>
      </div>
    </dialog>,
    document.body
  );
}

export default function AppPicker(props: Options) {
  const [open, setOpen] = useState(false);
  const [updated, setUpdated] = useState(false);
  const { selected, contacts } = props;
  const label = contacts ? copy("管理联系软件") : copy("搜索和选择应用");
  return (
    <>
      <button
        className="picker-entry"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setUpdated(false);
          setOpen(true);
        }}
      >
        <span className="picker-symbol">
          <Icon name={contacts ? 'grid' : 'search'} size={20} />
        </span>
        <span className="picker-label">
          <b>{label}</b>
          <small>
            {updated ? (copy("已保存 ·") + " ") : ''}
            {selected.length ? (copy("已选") + " ") + selected.length + (" " + copy("项")) : copy("未选择")}
            {!contacts ? (" " + copy("· 支持手动添加")) : ''}
          </small>
        </span>
        <Icon name="right" />
      </button>
      {open && (
        <PickerSheet
          {...props}
          save={async (items) => {
            await props.save(items);
            setUpdated(true);
          }}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}
