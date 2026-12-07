import { useCallback, useSyncExternalStore } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { useSysConfigFlags } from "@/hooks/useNode";

const PRICE_VISIBILITY_OVERRIDE_KEY = "komaritheme:price-visibility-override";

export type PriceVisibilityOverride = "visible" | "hidden" | null;

const listeners = new Set<() => void>();

export function resolvePriceVisibility(
  loggedIn: boolean,
  showPriceForGuests: boolean,
  override: PriceVisibilityOverride,
  showPrice = true,
): boolean {
  // 「临时显示价格」按钮（override === "visible"）是站长主动要求临时展开的明确意图，
  // 要能压过后台「显示价格」的全局关闭（否则按钮点了没反应）；访客永远不能借它偷看价格。
  if (override === "visible") return loggedIn || showPriceForGuests;

  // 主程序后台「显示价格」关掉时，其余所有情况（含默认态、临时隐藏）都彻底隐藏价格。
  if (!showPrice) return false;
  if (override === "hidden") return false;

  // 默认状态（未设置临时覆盖）：登录站长始终看得到；访客按「公开资产」开关。
  // SAO 原本对站长也默认隐藏、要在快捷栏里临时展开 —— 站长登录了还看到「保密」很别扭，改成默认可见；
  // 快捷栏的按钮留着，用来临时隐藏（比如截图前）。
  return loggedIn || showPriceForGuests;
}

function readStoredOverride(): PriceVisibilityOverride {
  if (typeof window === "undefined") return null;
  try {
    const value = sessionStorage.getItem(PRICE_VISIBILITY_OVERRIDE_KEY);
    if (value === "visible" || value === "hidden") return value;
    return null;
  } catch {
    return null;
  }
}

let currentOverride: PriceVisibilityOverride = readStoredOverride();

function emit() {
  for (const listener of listeners) listener();
}

function writeStoredOverride(value: PriceVisibilityOverride) {
  currentOverride = value;
  try {
    if (value == null) {
      sessionStorage.removeItem(PRICE_VISIBILITY_OVERRIDE_KEY);
    } else {
      sessionStorage.setItem(PRICE_VISIBILITY_OVERRIDE_KEY, value);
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

function getSnapshot(): PriceVisibilityOverride {
  return currentOverride;
}

export function usePriceVisibility() {
  const { data: me } = useAuth();
  const themeSettings = useThemeSettings();
  const override = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const { showPrice } = useSysConfigFlags();

  const loggedIn = Boolean(me?.logged_in);

  const isPriceVisible = resolvePriceVisibility(
    loggedIn,
    themeSettings.showPriceForGuests,
    override,
    showPrice,
  );

  const togglePriceVisibility = useCallback(() => {
    if (!loggedIn) return;
    const next = isPriceVisible ? "hidden" : "visible";
    writeStoredOverride(next);
  }, [loggedIn, isPriceVisible]);

  const setPriceVisible = useCallback(
    (visible: boolean) => {
      if (!loggedIn) return;
      writeStoredOverride(visible ? "visible" : "hidden");
    },
    [loggedIn],
  );

  const resetPriceVisibilityOverride = useCallback(() => {
    writeStoredOverride(null);
  }, []);

  return {
    isPriceVisible,
    canToggle: loggedIn,
    togglePriceVisibility,
    setPriceVisible,
    resetPriceVisibilityOverride,
  };
}
