"use client";

import { useTranslations } from "next-intl";
import { createContext, useContext, type ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const GuestModeContext = createContext(false);

/** Set by `AdminGate` after the session check; true for the guest account. */
export function GuestModeProvider({ isGuest, children }: { isGuest: boolean; children: ReactNode }) {
  return <GuestModeContext value={isGuest}>{children}</GuestModeContext>;
}

export function useIsGuest(): boolean {
  return useContext(GuestModeContext);
}

/**
 * Wraps an action reserved for administrators. For guests the control is
 * rendered disabled with a "not available in guest mode" tooltip; the server
 * rejects the action anyway (`requireAdmin`).
 */
export function GuestGate({ children }: { children: (locked: boolean) => ReactNode }) {
  const isGuest = useIsGuest();
  const t = useTranslations("Admin.guest");
  if (!isGuest) return children(false);

  return (
    <Tooltip>
      {/* Disabled buttons get no pointer events, so the wrapper shows the hint. */}
      <TooltipTrigger
        render={<span tabIndex={0} className="inline-flex cursor-not-allowed" />}
        aria-label={t("unavailable")}
      >
        {children(true)}
      </TooltipTrigger>
      <TooltipContent>{t("unavailable")}</TooltipContent>
    </Tooltip>
  );
}
