import { useCallback, useSyncExternalStore } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useSysConfigFlags } from "@/hooks/useNode";

const EXPIRE_VISIBILITY_OVERRIDE_KEY = "komaritheme:expire-visibility-override";

export type ExpireVisibilityOverride = "visible" | "hidden" | null;

const listeners = new Set<() => void>();

export function resolveExpireVisibility(
  loggedIn: boolean,
  override: ExpireVisibilityOverride,
  showExpire = true,
): boolean {
  // 「临时显示到期时间」按钮（override === "visible"）是站长主动要求临时展开的明确意图，
  // 要能压过后台「显示到期时间」的全局关闭（否则按钮点了没反应）；访客永远不能借它偷看到期时间。
  if (override === "visible") return loggedIn;

  // 主程序后台「显示到期时间」关掉时，其余所有情况（含默认态、临时隐藏）都彻底隐藏到期时间。
  if (!showExpire) return false;
  if (override === "hidden") return false;

  // 默认状态（未设置临时覆盖）：登录站长始终看得到；访客按后台全局开关（show_expire=true 时可见）。
  return loggedIn || showExpire;
}

function readStoredOverride(): ExpireVisibilityOverride {
  if (typeof window === "undefined") return null;
  try {
    const value = sessionStorage.getItem(EXPIRE_VISIBILITY_OVERRIDE_KEY);
    if (value === "visible" || value === "hidden") return value;
    return null;
  } catch {
    return null;
  }
}

let currentOverride: ExpireVisibilityOverride = readStoredOverride();

function emit() {
  for (const listener of listeners) listener();
}

function writeStoredOverride(value: ExpireVisibilityOverride) {
  currentOverride = value;
  try {
    if (value == null) {
      sessionStorage.removeItem(EXPIRE_VISIBILITY_OVERRIDE_KEY);
    } else {
      sessionStorage.setItem(EXPIRE_VISIBILITY_OVERRIDE_KEY, value);
    }
  } catch {
    // 忽略 sessionStorage 写入失败
  }
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ExpireVisibilityOverride {
  return currentOverride;
}

export function useExpireVisibility() {
  const { data: me } = useAuth();
  const override = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const { showExpire } = useSysConfigFlags();

  const loggedIn = Boolean(me?.logged_in);

  const isExpireVisible = resolveExpireVisibility(loggedIn, override, showExpire);

  const toggleExpireVisibility = useCallback(() => {
    if (!loggedIn) return;
    const next = isExpireVisible ? "hidden" : "visible";
    writeStoredOverride(next);
  }, [loggedIn, isExpireVisible]);

  return {
    isExpireVisible,
    canToggle: loggedIn,
    toggleExpireVisibility,
  };
}
