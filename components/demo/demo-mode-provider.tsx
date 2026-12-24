"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { resetDemoStore } from "@/lib/demo/store";

const STORAGE_KEY = "applypilot:demo-mode";

type DemoModeContextValue = {
  enabled: boolean;
  ready: boolean;
  enable: () => void;
  disable: () => void;
  reset: () => void;
  resetCount: number;
};

const DemoModeContext = createContext<DemoModeContextValue | null>(null);

export function DemoModeProvider({ children }: { children: React.ReactNode }) {
  const [enabled, setEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const [resetCount, setResetCount] = useState(0);

  useEffect(() => {
    setEnabled(window.localStorage.getItem(STORAGE_KEY) === "1");
    setReady(true);
  }, []);

  const enable = useCallback(() => {
    window.localStorage.setItem(STORAGE_KEY, "1");
    setEnabled(true);
  }, []);
  const disable = useCallback(() => {
    window.localStorage.removeItem(STORAGE_KEY);
    setEnabled(false);
  }, []);
  const reset = useCallback(() => {
    resetDemoStore();
    setResetCount((c) => c + 1);
  }, []);

  return <DemoModeContext.Provider value={{ enabled, ready, enable, disable, reset, resetCount }}>{children}</DemoModeContext.Provider>;
}

export function useDemoMode() {
  const ctx = useContext(DemoModeContext);
  if (!ctx) throw new Error("useDemoMode must be used within DemoModeProvider");
  return ctx;
}
