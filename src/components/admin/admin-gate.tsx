import { useTranslations } from "next-intl";
import { Suspense, type ReactNode } from "react";
import { GuestModeProvider } from "@/components/admin/guest-gate";
import { Skeleton } from "@/components/ui/skeleton";
import { isGuest, requireSession } from "@/lib/session";

export function SectionSkeleton() {
  const t = useTranslations("Admin.common");
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label={t("loading")}>
      <Skeleton className="h-9 w-72 max-w-full" />
      <Skeleton className="h-64 w-full rounded-md" />
    </div>
  );
}

async function Gate({ children }: { children: ReactNode }) {
  const session = await requireSession();
  return <GuestModeProvider isGuest={isGuest(session)}>{children}</GuestModeProvider>;
}

/**
 * Renders request-dependent admin content behind a Suspense boundary, so the
 * page header stays in the static shell and navigations between sections are
 * instant (Next.js Cache Components). The session is verified before children,
 * and client components below can ask `useIsGuest()` for guest mode.
 */
export function AdminGate({
  children,
  fallback = <SectionSkeleton />,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return (
    <Suspense fallback={fallback}>
      <Gate>{children}</Gate>
    </Suspense>
  );
}
