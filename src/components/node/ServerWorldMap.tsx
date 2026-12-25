import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  WORLD_CITIES,
  WORLD_CITY_SEARCH,
  WORLD_COUNTRY_MAP,
  CITY_NAME_EN,
  type WorldCitySearch,
} from "@/utils/worldMapData";
import { getCountryCodeFromRegion } from "@/utils/geo";
import type { HomeNodeSummary } from "@/services/wsStore";
import { t, useLang, type Lang } from "@/i18n";
import { useAppearance } from "@/hooks/useAppearance";
import { nodeDetailPath } from "./useNodeDetailClick";
import worldMapSvg from "@/assets/world-map.svg";

const MAP_W = 1280;
const MAP_H = 621;

interface PlacedNode {
  key: string;
  code: string;
  x: number;
  y: number;
  labelX: number;
  labelY: number;
  boxW: number;
  boxH: number;
  name: string;
  servers: { node: HomeNodeSummary; displayName: string }[];
  online: number;
  total: number;
}

interface ServerWorldMapProps {
  nodes: HomeNodeSummary[];
  nameByUuid?: Map<string, string>;
  className?: string;
}

/** 文本宽高估算：中文约 1 字宽，英文约 0.62 字宽（14px 字号粗略值）。 */
function estimateTextSize(text: string): { w: number; h: number } {
  if (!text) return { w: 40, h: 22 };
  let w = 0;
  for (const ch of text) {
    w += ch.charCodeAt(0) > 255 ? 13 : 7.5;
  }
  return { w: w + 20, h: 22 };
}

/** 矩形碰撞检测（带间距 padding）。 */
function intersects(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  pad: number,
): boolean {
  return (
    ax < bx + bw + pad &&
    ax + aw + pad > bx &&
    ay < by + bh + pad &&
    ay + ah + pad > by
  );
}

/** 把节点匹配到城市，并计算不重叠的标签位置。 */
function buildPlacedNodes(
  nodes: HomeNodeSummary[],
  nameByUuid: Map<string, string> | undefined,
  lang: Lang,
): PlacedNode[] {
  // 1. 按城市聚合
  const byCode = new Map<
    string,
    { node: HomeNodeSummary; displayName: string }[]
  >();

  for (const node of nodes) {
    const rawName = nameByUuid?.get(node.uuid) || node.region || node.uuid;
    const region = node.region || "";
    const countryCode = getCountryCodeFromRegion(region)?.toUpperCase();

    let matched: WorldCitySearch | undefined;

    // 先用名字/region 匹配关键词（城市名、服务商名等）
    const haystack = `${rawName} ${region}`.toLowerCase();
    for (const item of WORLD_CITY_SEARCH) {
      if (
        item.phrases.some((p) => p && haystack.includes(p.toLowerCase()))
      ) {
        matched = item;
        break;
      }
    }

    // 机场代码匹配（codes 字段，如 sea/lax/hkg/sin）：用词边界避免短代码误匹配
    // 例如 "Crunchbits SEA EPYC" 里的 SEA 应匹配西雅图，而不是被忽略后兜底到洛杉矶。
    if (!matched) {
      for (const item of WORLD_CITY_SEARCH) {
        const hit = item.codes.some((c) => {
          if (!c) return false;
          const re = new RegExp(`(^|[^a-z0-9])${c.toLowerCase()}([^a-z0-9]|$)`, "i");
          return re.test(haystack);
        });
        if (hit) {
          matched = item;
          break;
        }
      }
    }

    // 兜底：国家代码映射
    if (!matched && countryCode) {
      const code = WORLD_COUNTRY_MAP[countryCode];
      if (code) {
        matched = WORLD_CITY_SEARCH.find((s) => s.code === code);
      }
    }

    // 再兜底：直接查 region 是否就是城市代码
    if (!matched) {
      const upper = region.toUpperCase();
      matched = WORLD_CITY_SEARCH.find((s) => s.code === upper);
    }

    if (!matched) continue;

    const list = byCode.get(matched.code) ?? [];
    list.push({ node, displayName: rawName });
    byCode.set(matched.code, list);
  }

  // 2. 为每个城市计算标签位置（防重叠）
  const placed: PlacedNode[] = [];
  const order = Array.from(byCode.entries()).sort(
    (a, b) => a[0].localeCompare(b[0]),
  );

  for (const [code, servers] of order) {
    const city = WORLD_CITIES[code];
    if (!city) continue;
    const searchItem = WORLD_CITY_SEARCH.find((s) => s.code === code);
    const cityName =
      lang === "en" ? CITY_NAME_EN[code] ?? city.name : city.name;
    const { w: boxW, h: boxH } = estimateTextSize(cityName);

    // 初始标签位置：按 pos 方向偏移
    let labelX = city.x;
    let labelY = city.y;
    const pos = searchItem?.pos ?? "right";
    const off = 40;
    if (pos === "top") labelY -= off;
    else if (pos === "bottom") labelY += off;
    else if (pos === "left") labelX -= off;
    else labelX += off;

    // 碰撞检测：若与已放置的标签或节点重叠，逐步微调
    let ok = true;
    for (const p of placed) {
      if (
        intersects(labelX, labelY, boxW, boxH, p.labelX, p.labelY, p.boxW, p.boxH, 6) ||
        intersects(labelX, labelY, boxW, boxH, p.x, p.y, 22, 22, 6)
      ) {
        ok = false;
        break;
      }
    }

    if (!ok) {
      // 尝试向四周微调
      const tries = [off * 1.5, -off * 1.5, off * 2, -off * 2];
      for (const delta of tries) {
        const candidates = [
          { x: city.x + delta, y: city.y },
          { x: city.x, y: city.y + delta },
        ];
        for (const cand of candidates) {
          const clash = placed.some(
            (p) =>
              intersects(cand.x, cand.y, boxW, boxH, p.labelX, p.labelY, p.boxW, p.boxH, 6) ||
              intersects(cand.x, cand.y, boxW, boxH, p.x, p.y, 22, 22, 6),
          );
          if (!clash) {
            labelX = cand.x;
            labelY = cand.y;
            ok = true;
            break;
          }
        }
        if (ok) break;
      }
    }

    const online = servers.filter((s) => s.node.online === true).length;
    placed.push({
      key: code,
      code,
      x: city.x,
      y: city.y,
      labelX: Math.max(boxW / 2 + 8, Math.min(MAP_W - boxW / 2 - 8, labelX)),
      labelY: Math.max(44 + boxH / 2, Math.min(MAP_H - boxH / 2 - 8, labelY)),
      boxW,
      boxH,
      name: cityName,
      servers,
      online,
      total: servers.length,
    });
  }

  return placed;
}

export function ServerWorldMap({
  nodes,
  nameByUuid,
  className = "",
}: ServerWorldMapProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const navigate = useNavigate();
  const appearance = useAppearance();
  const isDark = appearance === "dark";
  const lang = useLang();

  const placed = useMemo(
    () => buildPlacedNodes(nodes, nameByUuid, lang),
    [nodes, nameByUuid, lang],
  );
  const onlineCount = nodes.filter((n) => n.online === true).length;
  const regionCount = placed.length;

  // 地图配色：深色沿用 tz 站的深蓝黑底 + 青色光晕；浅色改为浅色玻璃卡片 + 柔和光晕。
  const cardBg = isDark
    ? "radial-gradient(circle at 50% 120%, rgba(14, 165, 233, 0.18) 0%, rgba(10, 16, 30, 0.86) 75%)"
    : "radial-gradient(circle at 50% 120%, rgba(59, 130, 246, 0.1) 0%, rgba(255, 255, 255, 0.84) 75%)";
  const cardBorder = isDark
    ? "1px solid rgba(255, 255, 255, 0.1)"
    : "1px solid rgba(255, 255, 255, 0.8)";
  const cardShadow = isDark
    ? "inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 12px 32px -10px rgba(0, 0, 0, 0.72)"
    : "inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 8px 24px -10px rgba(15, 23, 42, 0.1)";
  const titleColor = isDark ? "#ffffff" : "var(--text-primary)";
  const subColor = isDark ? "rgba(255,255,255,0.6)" : "var(--text-tertiary)";

  return (
    <div
      className={`server-world-map-card relative overflow-hidden select-none flex flex-col justify-between w-full h-full rounded-3xl ${className}`}
      style={{
        background: cardBg,
        border: cardBorder,
        boxShadow: cardShadow,
        backdropFilter: "blur(14px) saturate(140%)",
        WebkitBackdropFilter: "blur(14px) saturate(140%)",
        transition: "background 0.25s ease, border-color 0.25s ease, box-shadow 0.25s ease",
      }}
      onClick={() => setActiveKey(null)}
    >
      <div className="server-world-map-head flex items-center justify-between px-4 pt-3 pb-1 z-20 pointer-events-none gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className="w-2.5 h-2.5 rounded-full bg-[#facc15] shadow-[0_0_8px_#facc15] shrink-0"
          />
          <span
            className="server-world-map-title text-[14px] font-bold tracking-wide uppercase whitespace-nowrap"
            style={{ color: titleColor }}
          >
            {t("全球节点分布")} ({nodes.length}{t("台")})
          </span>
        </div>
        <div
          className="server-world-map-meta text-[12px] font-medium whitespace-nowrap shrink-0"
          style={{ color: subColor, fontVariantNumeric: "tabular-nums" }}
        >
          {t("已覆盖")} {regionCount} {t("个地区")} · {onlineCount} {t("在线")}
        </div>
      </div>

      <div className="relative w-full flex-1 flex items-center justify-center p-3 overflow-hidden min-h-0">
        <div
          className="relative max-w-full max-h-full"
          style={{ aspectRatio: "1280 / 621", height: "100%", width: "auto" }}
        >
          <img
            src={worldMapSvg}
            alt="World Map"
            className="w-full h-full object-contain pointer-events-none opacity-85 select-none"
            style={{
              // 深色：浅灰点阵；浅色：反转为深灰点阵，保持世界轮廓清晰
              filter: isDark
                ? "drop-shadow(0 0 1px rgba(255,255,255,0.15))"
                : "invert(1) brightness(0.4) opacity(0.6)",
            }}
          />

          {/* 虚线连线 */}
          <svg
            viewBox="0 0 1280 621"
            className="absolute inset-0 w-full h-full pointer-events-none z-10"
          >
            {placed.map((e) =>
              Math.hypot(e.labelX - e.x, e.labelY - e.y) <= 28 ? null : (
                <line
                  key={`line-${e.key}`}
                  x1={e.x}
                  y1={e.y}
                  x2={e.labelX}
                  y2={e.labelY}
                  stroke={isDark ? "rgba(250, 204, 21, 0.45)" : "rgba(202, 138, 4, 0.5)"}
                  strokeWidth="1.2"
                  strokeDasharray="3 2"
                />
              ),
            )}
          </svg>

          {/* 城市标记点 + 标签 + 悬浮详情 */}
          <div className="absolute inset-0 w-full h-full pointer-events-none">
            {placed.map((e) => {
              const px = (e.x / MAP_W) * 100;
              const py = (e.y / MAP_H) * 100;
              const lx = (e.labelX / MAP_W) * 100;
              const ly = (e.labelY / MAP_H) * 100;
              const isActive = activeKey === e.key;
              // 悬浮详情在定位点左侧还是右侧：点位靠右（>62%）时放左边，避免溢出。
              const tipOnLeft = px > 62;
              const offlineCount = e.total - e.online;
              return (
                <div key={e.key}>
                  {/* 定位点 */}
                  <div
                    className="absolute group z-20 pointer-events-auto"
                    style={{
                      left: `${px}%`,
                      top: `${py}%`,
                      transform: "translate(-50%, -50%)",
                    }}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setActiveKey(isActive ? null : e.key);
                    }}
                    onMouseEnter={() => setActiveKey(e.key)}
                    onMouseLeave={() => setActiveKey(null)}
                  >
                    <div className="relative flex items-center justify-center cursor-pointer">
                      <span
                        className="absolute rounded-full border animate-ping pointer-events-none"
                        style={{
                          width: "18px",
                          height: "18px",
                          opacity: 0.65,
                          borderColor: isDark ? "#facc15" : "#d97706",
                        }}
                      />
                      <span
                        className="absolute rounded-full border-[1.5px] pointer-events-none"
                        style={{
                          width: "13px",
                          height: "13px",
                          borderColor: isDark ? "#facc15" : "#d97706",
                        }}
                      />
                      <span
                        className="w-1.5 h-1.5 rounded-full pointer-events-none"
                        style={{ background: isDark ? "#facc15" : "#d97706" }}
                      />
                    </div>

                    {/* 悬浮详情浮层 */}
                    {isActive && (
                      <div
                        className="absolute top-1/2 -translate-y-1/2 z-30 pointer-events-auto w-max max-w-[260px]"
                        style={tipOnLeft ? { right: "calc(100% + 14px)" } : { left: "calc(100% + 14px)" }}
                        onClick={(ev) => ev.stopPropagation()}
                      >
                        <div
                          className="rounded-xl px-3 py-2.5 shadow-lg"
                          style={{
                            background: isDark ? "rgba(15, 23, 42, 0.82)" : "rgba(255, 255, 255, 0.88)",
                            backdropFilter: "blur(16px) saturate(180%)",
                            WebkitBackdropFilter: "blur(16px) saturate(180%)",
                            border: isDark
                              ? "1px solid rgba(255, 255, 255, 0.14)"
                              : "1px solid rgba(255, 255, 255, 0.9)",
                            color: isDark ? "rgba(255,255,255,0.92)" : "var(--text-primary)",
                            boxShadow: isDark
                              ? "inset 0 1px 0 rgba(255,255,255,0.1), 0 16px 36px -8px rgba(0,0,0,0.75)"
                              : "inset 0 1px 0 #ffffff, 0 14px 32px -10px rgba(15, 23, 42, 0.18)",
                          }}
                        >
                          {/* 头部：城市 + 总数/在线统计 */}
                          <div className="flex items-center justify-between gap-3 mb-1.5">
                            <span className="text-[13px] font-bold whitespace-nowrap">
                              {e.name}
                            </span>
                            <span
                              className="text-[11px] font-mono whitespace-nowrap"
                              style={{ color: isDark ? "rgba(255,255,255,0.6)" : "var(--text-tertiary)" }}
                            >
                              {e.total} {t("台")} · {e.online} {t("在线")}
                              {offlineCount > 0 && (
                                <span style={{ color: isDark ? "#f87171" : "#dc2626" }}>
                                  {" / "}
                                  {offlineCount} {t("离线")}
                                </span>
                              )}
                            </span>
                          </div>
                          {/* 设备列表 */}
                          <div className="flex flex-col gap-0.5 max-h-[220px] overflow-y-auto -mx-1">
                            {e.servers.map((s) => {
                              const isOnline = s.node.online === true;
                              return (
                                <button
                                  key={s.node.uuid}
                                  type="button"
                                  className="flex items-center gap-2 text-[12px] leading-5 whitespace-nowrap w-full text-left px-1.5 py-0.5 rounded-md transition-colors hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    setActiveKey(null);
                                    navigate(nodeDetailPath(s.node.uuid));
                                  }}
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{
                                      background: isOnline
                                        ? "#22c55e"
                                        : isDark
                                          ? "#f87171"
                                          : "#dc2626",
                                      boxShadow: isOnline ? "0 0 5px rgba(34,197,94,0.7)" : "none",
                                    }}
                                  />
                                  <span
                                    className="truncate"
                                    style={{
                                      color: isOnline
                                        ? isDark
                                          ? "rgba(255,255,255,0.88)"
                                          : "var(--text-primary)"
                                        : isDark
                                          ? "rgba(255,255,255,0.45)"
                                          : "var(--text-tertiary)",
                                    }}
                                  >
                                    {s.displayName}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 标签（支持直接点击/悬停展开详情） */}
                  <div
                    className="absolute z-10 pointer-events-auto cursor-pointer"
                    style={{
                      left: `${lx}%`,
                      top: `${ly}%`,
                      transform: "translate(-50%, -50%)",
                    }}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setActiveKey(isActive ? null : e.key);
                    }}
                    onMouseEnter={() => setActiveKey(e.key)}
                    onMouseLeave={() => setActiveKey(null)}
                  >
                    <div
                      className="px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap transition-all duration-150"
                      style={{
                        background: isDark ? "rgba(15, 23, 42, 0.62)" : "rgba(255, 255, 255, 0.78)",
                        backdropFilter: "blur(8px) saturate(150%)",
                        WebkitBackdropFilter: "blur(8px) saturate(150%)",
                        border: isActive
                          ? isDark
                            ? "1px solid rgba(250, 204, 21, 0.55)"
                            : "1px solid rgba(59, 130, 246, 0.45)"
                          : isDark
                            ? "1px solid rgba(255, 255, 255, 0.14)"
                            : "1px solid rgba(255, 255, 255, 0.85)",
                        color: isDark ? "rgba(255,255,255,0.9)" : "var(--text-primary)",
                        boxShadow: isActive
                          ? isDark
                            ? "inset 0 1px 0 rgba(255,255,255,0.14), 0 0 12px rgba(250, 204, 21, 0.25)"
                            : "inset 0 1px 0 #ffffff, 0 4px 12px rgba(59, 130, 246, 0.18)"
                          : isDark
                            ? "inset 0 1px 0 rgba(255,255,255,0.08), 0 2px 8px rgba(0,0,0,0.35)"
                            : "inset 0 1px 0 #ffffff, 0 2px 6px rgba(15, 23, 42, 0.1)",
                      }}
                    >
                      {e.name}
                      {e.total > 1 && (
                        <span
                          className="ml-1"
                          style={{ color: isDark ? "#facc15" : "#b45309" }}
                        >
                          ×{e.total}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
