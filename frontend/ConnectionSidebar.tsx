import { Fragment, ViewTransition, useState, useRef } from "react";
import { togglePin } from "./connectionList";

import {
  Plus,
  PanelLeft,
  Rows2,
  Rows3,
  CircleAlert,
  Radio,
  Server,
  ChevronRight,
  Search,
  Pin,
  PinOff,
  Copy,
  Link,
  SquarePen,
  FolderPlus,
  Trash2,
  X,
  FolderOpen,
  Ellipsis,
  Settings as SettingsIcon,
  Clock,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { BrandMark } from "./BrandMark";

import { ContextMenu, type MenuTarget, SubscriptionMenu } from "./SubscriptionMenu";

import { brokerAddress, validBrokerHost } from "./brokerAddress";
import { isDesktop } from "./desktop";

import { EmptyState } from "./EmptyState";

import i18n, { tr } from "./i18n";
import {
  sidebarRatioKey,
  minSectionHeight,
  sidebarSection,
  groupsKey,
  statusClass,
  pinsKey,
  Connection,
} from "./workspace";
import { Icon } from "./Icon";
import type { useMessageStream } from "./useMessageStream";
import type { useConnections } from "./useConnections";
import type { useDrafts } from "./useDrafts";
import type { usePublish } from "./usePublish";
import type { useSubscriptions } from "./useSubscriptions";
import type { useConnectionGroups } from "./useConnectionGroups";
type Props = {
  navMenu: (MenuTarget & ({ id: string } | { group: string })) | null;
  connections: Connection[];
  toggle: React.Dispatch<React.SetStateAction<boolean>>;
  open: (value: boolean) => void;
  profilesReady: boolean;
  setGroupTarget: (name: string) => void;
  dialog: (name: string) => void;
  switchTo: (id: string) => void;
  setCreatedGroups: React.Dispatch<React.SetStateAction<string[]>>;
  setNavMenu: (target: Props["navMenu"]) => void;
  setFolded: React.Dispatch<React.SetStateAction<string[]>>;
  c: Connection;
  patchProfile: (id: string, data: Partial<Connection>) => void;
  actualSubMap: Map<string, string>;
  skippedSubMap: Map<string, string>;
  setMessagePage: (page: "live" | "archive" | "events") => void;
  tell: (message: string) => void;
  simulate: React.Dispatch<React.SetStateAction<boolean>>;
  auto: boolean;
  openSettings: () => void;
  copyAddress: (value: string) => Promise<void>;
  cloneConnection: (profile: Connection) => Promise<void>;
  stream: ReturnType<typeof useMessageStream>;
  connectionActions: ReturnType<typeof useConnections>;
  drafts: ReturnType<typeof useDrafts>;
  publisher: ReturnType<typeof usePublish>;
  subscriptions: ReturnType<typeof useSubscriptions>;
  navigation: ReturnType<typeof useConnectionGroups>;
};

export function ConnectionSidebar({
  navMenu,
  connections,
  toggle,
  open,
  profilesReady,
  setGroupTarget,
  dialog,
  switchTo,
  setCreatedGroups,
  setNavMenu,
  setFolded,
  c,
  patchProfile,
  actualSubMap,
  skippedSubMap,
  setMessagePage,
  tell,
  simulate,
  auto,
  openSettings,
  copyAddress,
  cloneConnection,
  stream,
  connectionActions,
  drafts,
  publisher,
  subscriptions,
  navigation,
}: Props) {
  const { t } = useTranslation();
  const { filter, filterBy, statsStore } = stream;
  const { record } = connectionActions;
  const { patch } = drafts;
  const { scheduledByProfile } = publisher;
  const {
    compactSubs,
    subQuery,
    setSubQuery,
    setCompactSubs,
    edit,
    shownSubs,
    reorderSubscriptions,
    setSubscriptionMenu,
    subscriptionMenu,
    menuSub,
    menuIndex,
    saveSubscriptions,
  } = subscriptions;
  const {
    connectionQuery,
    updateSearch,
    filtering,
    rootDrop,
    showRoot,
    count,
    searchInput,
    results,
    highlighted,
    cursor,
    setCursor,
    sections,
    sortable,
    parentOf,
    groups,
    saveOrder,
    connectionRow,
    pins,
    setPins,
  } = navigation;
  const [sidebarRatio, setSidebarRatio] = useState(() => {
    const ratio = Number(localStorage.getItem(sidebarRatioKey));
    return ratio > 0 && ratio < 1 ? ratio : null;
  });
  const dragOffset = useRef(0);
  function resizeSidebar(bar: HTMLElement, delta: number) {
    const top = bar.previousElementSibling!.getBoundingClientRect().height;
    const bottom = bar.nextElementSibling!.getBoundingClientRect().height;
    const total = top + bottom;
    if (total <= 2 * minSectionHeight) return;
    const height = Math.max(minSectionHeight, Math.min(total - minSectionHeight, bottom - delta));
    const ratio = height / total;
    setSidebarRatio(ratio);
    localStorage.setItem(sidebarRatioKey, String(ratio));
  }

  const menuConnection =
    navMenu && "id" in navMenu ? connections.find((item) => item.id === navMenu.id) : undefined;
  return (
    <>
      <aside lang={i18n.language}>
        {!isDesktop && (
          <header className="brand">
            <span className="logo">
              <BrandMark />
            </span>
            MQ Desk
            <div className="grow" />
            <Icon
              title={tr("收起导航")}
              onClick={() => {
                toggle(true);
                open(false);
              }}
            >
              <PanelLeft />
            </Icon>
          </header>
        )}
        <section
          onKeyDown={(event) => {
            if (
              event.key === "Escape" &&
              connectionQuery !== null &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              updateSearch(null);
            }
          }}
          style={connections.length && sidebarRatio ? sidebarSection(1 - sidebarRatio) : undefined}
        >
          <header className="connections-heading" {...(!filtering && rootDrop)}>
            {showRoot && !filtering ? (
              tr("移到根目录")
            ) : (
              <>
                {t("connections")}
                <small aria-live="polite">{count}</small>
                <Icon
                  title={tr("搜索连接")}
                  active={connectionQuery !== null}
                  onClick={() => updateSearch(connectionQuery === null ? "" : null)}
                >
                  <Search />
                </Icon>
              </>
            )}
            <div className="grow" />
            {isDesktop && (
              <Icon
                title={tr("收起导航")}
                onClick={() => {
                  toggle(true);
                  open(false);
                }}
              >
                <PanelLeft />
              </Icon>
            )}
            <button
              className="icon create-trigger"
              title={tr("新建")}
              aria-label={tr("新建")}
              popoverTarget="create-menu"
              disabled={!profilesReady}
            >
              <Plus />
            </button>
            <div id="create-menu" className="create-menu" popover="auto">
              {["新建连接", "新建分组"].map((action) => (
                <button
                  key={action}
                  onClick={(event) => {
                    event.currentTarget.parentElement!.hidePopover();
                    setGroupTarget("");
                    dialog(action);
                  }}
                >
                  {action === "新建连接" ? <Server /> : <FolderOpen />} {tr(action)}
                </button>
              ))}
            </div>
            {connectionQuery !== null && (
              <label className="search connection-search">
                <input
                  autoFocus
                  ref={searchInput}
                  aria-label={tr("搜索连接")}
                  placeholder={tr("名称、主机或 Client ID")}
                  value={connectionQuery}
                  onChange={(event) => updateSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (results.length && event.key === "Enter") {
                      event.preventDefault();
                      switchTo(highlighted ?? results[0].id);
                    } else if (results.length && ["ArrowDown", "ArrowUp"].includes(event.key)) {
                      event.preventDefault();
                      const step = event.key === "ArrowDown" ? 1 : -1;
                      const start = cursor < 0 && step < 0 ? 0 : cursor;
                      setCursor((start + step + results.length) % results.length);
                    }
                  }}
                />
                <Icon
                  title={tr("清空搜索")}
                  onClick={() => {
                    updateSearch("");
                    searchInput.current?.focus();
                  }}
                >
                  <X />
                </Icon>
              </label>
            )}
          </header>
          {filtering && !count && <p role="status">{tr("没有匹配的连接")}</p>}
          {sections.map(({ group, pinned, collapsed, items }) => (
            <Fragment key={pinned ? "pins" : "group:" + group}>
              {group && (
                <button
                  className="folder"
                  {...(!filtering &&
                    sortable(
                      `folder:${parentOf(group)}`,
                      group,
                      groups,
                      (path) => path,
                      (next) => saveOrder(groupsKey, next, setCreatedGroups),
                      group,
                    ))}
                  style={{
                    paddingLeft: 7 + 16 * (group.split("/").length - 1),
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setGroupTarget(group);
                    setNavMenu({
                      group,
                      anchor: event.currentTarget,
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }}
                  aria-expanded={!collapsed}
                  aria-disabled={filtering}
                  onClick={() =>
                    !filtering &&
                    setFolded((current) =>
                      current.includes(group)
                        ? current.filter((name) => name !== group)
                        : [...current, group],
                    )
                  }
                >
                  <ChevronRight />
                  <FolderOpen /> <span title={group}>{group.split("/").at(-1)}</span>
                </button>
              )}
              <div className="group-connections" inert={collapsed} aria-hidden={collapsed}>
                <div>
                  {items.map((item) => {
                    const scheduledCount = (scheduledByProfile.get(item.id) ?? []).filter(
                      (task) => task.enabled,
                    ).length;
                    const unreadLabel = item.unread > 999 ? "999+" : String(item.unread);
                    return (
                      <button
                        key={item.id}
                        {...(!filtering && !pinned && connectionRow(item.id, group))}
                        aria-label={item.name}
                        aria-description={item.failure ? tr("失败详情") : undefined}
                        title={pinned ? item.group || tr("根目录") : undefined}
                        className={
                          "nav " +
                          (highlighted === item.id ? "search-hit " : "") +
                          (group ? "" : "root-connection ") +
                          (c.id === item.id ? "chosen" : "")
                        }
                        style={
                          group
                            ? {
                                paddingLeft: 7 + 16 * group.split("/").length,
                              }
                            : undefined
                        }
                        onContextMenu={(event) => {
                          event.preventDefault();
                          setNavMenu({
                            id: item.id,
                            anchor: event.currentTarget,
                            x: event.clientX,
                            y: event.clientY,
                          });
                        }}
                        onClick={() => {
                          switchTo(item.id);
                          if (item.failure) patchProfile(item.id, { failureHidden: false });
                        }}
                      >
                        {pinned ? <Pin /> : <Server />}
                        <span>
                          {item.name}
                          {pinned && (
                            <small className="pin-path">{item.group || tr("根目录")}</small>
                          )}
                        </span>
                        {item.unread > 0 && (
                          <small
                            className="unread-nav-badge"
                            title={tr("{{count}} 条未读消息", {
                              count: unreadLabel,
                            })}
                          >
                            {unreadLabel}
                          </small>
                        )}
                        {scheduledCount > 0 && (
                          <small
                            className={"scheduled-nav-badge" + (item.online ? " active" : "")}
                            title={
                              item.online
                                ? tr("{{count}} 个定时任务运行中", {
                                    count: scheduledCount,
                                  })
                                : tr("{{count}} 个定时任务等待连接", { count: scheduledCount })
                            }
                          >
                            <Clock />
                            {scheduledCount}
                          </small>
                        )}
                        {item.failure && <small className="failure-toggle">{tr("失败详情")}</small>}
                        <i className={statusClass(item)} />
                      </button>
                    );
                  })}
                </div>
              </div>
            </Fragment>
          ))}
        </section>
        {connections.length > 0 && (
          <>
            <div
              className="sidebar-splitter"
              role="separator"
              aria-label={tr("调整连接和订阅高度")}
              title={tr("拖动调整高度，双击恢复自动布局")}
              tabIndex={0}
              onPointerDown={(event) => {
                if (event.button !== 0 || !event.isPrimary) return;
                const bar = event.currentTarget;
                dragOffset.current = event.clientY - bar.getBoundingClientRect().top;
                bar.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                const bar = event.currentTarget;
                if (!bar.hasPointerCapture(event.pointerId)) return;
                const delta = event.clientY - bar.getBoundingClientRect().top - dragOffset.current;
                if (Math.abs(delta) >= 1) resizeSidebar(bar, delta);
              }}
              onKeyDown={(event) => {
                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                event.preventDefault();
                resizeSidebar(event.currentTarget, event.key === "ArrowUp" ? -16 : 16);
              }}
              onDoubleClick={() => {
                setSidebarRatio(null);
                localStorage.removeItem(sidebarRatioKey);
              }}
            />
            <section
              className="subs"
              data-compact={compactSubs}
              style={sidebarRatio ? sidebarSection(sidebarRatio) : undefined}
            >
              <header>
                {t("ui.subscriptions")}
                <small>{c.subscriptions.length}</small>
                <div className="grow" />
                <Icon
                  title={tr("搜索订阅")}
                  active={subQuery !== null}
                  onClick={() => setSubQuery(subQuery === null ? "" : null)}
                >
                  <Search />
                </Icon>
                <Icon
                  title={compactSubs ? tr("双行显示订阅") : tr("单行显示订阅")}
                  onClick={() => {
                    localStorage.setItem("mqdesk.compactSubs", compactSubs ? "0" : "1");
                    setCompactSubs(!compactSubs);
                  }}
                >
                  {compactSubs ? <Rows2 /> : <Rows3 />}
                </Icon>
                <Icon
                  title={tr("添加订阅")}
                  onClick={() => {
                    edit(-1);
                    dialog("添加订阅");
                  }}
                >
                  <Plus />
                </Icon>
                {subQuery !== null && (
                  <div className="search sub-search">
                    <input
                      type="search"
                      autoFocus
                      aria-label={tr("搜索订阅")}
                      placeholder={tr("主题或别名")}
                      value={subQuery}
                      onChange={(e) => setSubQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          e.stopPropagation();
                          setSubQuery(null);
                        }
                      }}
                    />
                    <Icon title={tr("关闭搜索")} onClick={() => setSubQuery(null)}>
                      <X />
                    </Icon>
                  </div>
                )}
              </header>
              {!!c.subscriptions.length && !shownSubs.length && (
                <EmptyState icon={Search} title={tr("没有匹配的订阅")}>
                  <button className="link" onClick={() => setSubQuery("")}>
                    {tr("清空搜索")}
                  </button>
                </EmptyState>
              )}
              {shownSubs.map((s) => (
                <ViewTransition key={s.topic} enter="side-row" exit="side-row" update="none">
                  <div
                    {...sortable(
                      `subscription:${c.id}`,
                      s.topic,
                      c.subscriptions,
                      (row) => row.topic,
                      reorderSubscriptions,
                    )}
                    className={"subscription " + (filter === s.topic ? "chosen" : "")}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      const anchor = event.currentTarget.querySelector("button")!;
                      const bounds = anchor.getBoundingClientRect();
                      setSubscriptionMenu({
                        topic: s.topic,
                        anchor,
                        x: event.clientX || bounds.left,
                        y: event.clientY || bounds.bottom,
                      });
                    }}
                  >
                    <button
                      className="grow"
                      title={
                        s.topic.includes("${")
                          ? `${s.topic} → ${actualSubMap.get(s.topic) ?? skippedSubMap.get(s.topic) ?? tr("请配置变量")}`
                          : s.topic
                      }
                      onClick={() => {
                        setMessagePage("live");
                        if (stream.conditions.only)
                          stream.setConditions({ ...stream.conditions, only: undefined });
                        filterBy(!stream.conditions.only && filter === s.topic ? "" : s.topic);
                        open(false);
                      }}
                    >
                      {s.enabled &&
                      c.rejectedTopics.includes(actualSubMap.get(s.topic) ?? s.topic) ? (
                        <CircleAlert className="sub-error" />
                      ) : (
                        <i
                          style={{ background: s.enabled ? s.color : "transparent" }}
                          data-disabled={!s.enabled}
                        />
                      )}
                      <span className="sub-name">
                        <bdi>{s.alias || s.topic}</bdi>
                      </span>
                      <small title={tr("QoS {{qos}}", { qos: s.qos })}>
                        {!s.enabled
                          ? tr("已禁用")
                          : c.rejectedTopics.includes(actualSubMap.get(s.topic) ?? s.topic)
                            ? tr("订阅失败")
                            : skippedSubMap.has(s.topic)
                              ? tr("待设变量")
                              : compactSubs
                                ? `Q${s.qos}`
                                : tr("QoS {{qos}}", { qos: s.qos })}
                      </small>
                    </button>
                    <button
                      className="icon"
                      title={tr("订阅操作 {{topic}}", {
                        topic: s.topic,
                      })}
                      aria-label={tr("订阅操作 {{topic}}", {
                        topic: s.topic,
                      })}
                      aria-haspopup="menu"
                      aria-expanded={subscriptionMenu?.topic === s.topic}
                      onClick={(event) => {
                        const anchor = event.currentTarget;
                        const bounds = anchor.getBoundingClientRect();
                        setSubscriptionMenu({
                          topic: s.topic,
                          anchor,
                          x: bounds.right,
                          y: bounds.bottom,
                        });
                      }}
                    >
                      <Ellipsis />
                    </button>
                  </div>
                </ViewTransition>
              ))}
              {!c.subscriptions.length && (
                <EmptyState icon={Radio} title={tr("暂无订阅")}>
                  <button
                    className="link"
                    onClick={() => {
                      edit(-1);
                      dialog("添加订阅");
                    }}
                  >
                    {tr("添加第一条订阅")}
                  </button>
                </EmptyState>
              )}
            </section>
            {!c.real && (
              <footer>
                <Radio /> <span>{tr("本地模拟")}</span>
                <div className="grow" />
                <button
                  className="link"
                  disabled={!c.online}
                  onClick={() => {
                    statsStore.recordUnexpectedDisconnect(c.id);
                    record(
                      c,
                      "警告",
                      c.autoReconnect
                        ? tr("模拟网络中断，{{interval}} 秒后重连", {
                            interval: c.interval,
                          })
                        : tr("模拟网络中断，自动重连已关闭"),
                    );
                    patch({
                      online: false,
                      retryAt: c.autoReconnect ? Date.now() + Number(c.interval) * 1000 : 0,
                    });
                    tell(
                      c.autoReconnect
                        ? tr("模拟网络中断，{{interval}} 秒后重连", {
                            interval: c.interval,
                          })
                        : tr("模拟网络中断，自动重连已关闭"),
                    );
                  }}
                >
                  {tr("模拟掉线")}
                </button>
                <button
                  className="link"
                  disabled={!c.online || !c.subscriptions.some((s) => s.enabled)}
                  onClick={() => simulate(!auto)}
                >
                  {auto ? tr("停止推送") : tr("模拟推送")}
                </button>
              </footer>
            )}
          </>
        )}
        <button className="sidebar-settings" title={t("settings")} onClick={openSettings}>
          <SettingsIcon /> {t("settings")}
        </button>
      </aside>
      {navMenu && "group" in navMenu && (
        <ContextMenu
          target={navMenu}
          label={tr("分组操作 {{group}}", { group: navMenu.group })}
          dismiss={() => setNavMenu(null)}
          items={[
            [<Server />, tr("新建连接"), () => dialog("新建连接")],
            [<FolderPlus />, tr("新建子分组"), () => dialog("新建子分组")],
            [<SquarePen />, tr("重命名"), () => dialog("重命名分组")],
            [<Trash2 />, tr("删除分组"), () => dialog("删除分组"), true],
          ]}
        />
      )}
      {navMenu && menuConnection && (
        <ContextMenu
          target={navMenu}
          label={tr("连接操作 {{name}}", { name: menuConnection.name })}
          dismiss={() => setNavMenu(null)}
          items={[
            [<Link />, `${tr("复制链接")} · MQTT ${menuConnection.version}`, () => copyAddress(brokerAddress(menuConnection))],
            [<Copy />, tr("复制Host"), () => copyAddress(validBrokerHost(menuConnection.host) ? menuConnection.host : "")],
            [
              pins.includes(menuConnection.id) ? <PinOff /> : <Pin />,
              pins.includes(menuConnection.id) ? tr("取消置顶") : tr("置顶"),
              () => saveOrder(pinsKey, togglePin(pins, menuConnection.id), setPins),
            ],
            [<Copy />, tr("复制配置"), () => cloneConnection(menuConnection)],
            [
              <SquarePen />,
              tr("编辑"),
              () => {
                switchTo(menuConnection.id);
                dialog("连接设置");
              },
            ],
            [
              <Trash2 />,
              tr("删除"),
              () => {
                switchTo(menuConnection.id);
                dialog("删除连接");
              },
              true,
            ],
          ]}
        />
      )}
      {subscriptionMenu && menuSub && (
        <SubscriptionMenu
          target={subscriptionMenu}
          enabled={menuSub.enabled}
          copy={() => void copyAddress(menuSub.topic)}
          dismiss={() =>
            setSubscriptionMenu((current) => (current === subscriptionMenu ? null : current))
          }
          edit={() => {
            edit(menuIndex);
            dialog("编辑订阅");
          }}
          toggle={() =>
            void saveSubscriptions(
              c.subscriptions.map((item) =>
                item === menuSub ? { ...item, enabled: !item.enabled } : item,
              ),
            )
          }
          remove={() => void saveSubscriptions(c.subscriptions.filter((item) => item !== menuSub))}
        />
      )}
    </>
  );
}
