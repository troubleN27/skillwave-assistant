import { EyeIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense, type CSSProperties } from "react";
import { AdminHomeLink, AdminSidebar } from "@/components/admin/admin-sidebar";
import { SignOutButton } from "@/components/admin/sign-out-button";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getAdminLang } from "@/lib/admin/page-lang";
import { isGuest, requireSession } from "@/lib/session";

async function CurrentAdmin() {
  const session = await requireSession();
  const t = await getTranslations("Admin.guest");
  if (isGuest(session)) {
    return (
      <div className="min-w-0 px-2 text-sm">
        <p className="truncate font-medium">{t("name")}</p>
        <p className="truncate text-xs text-muted-foreground">{t("mode")}</p>
      </div>
    );
  }
  return (
    <div className="min-w-0 px-2 text-sm">
      <p className="truncate font-medium">{session.user.name}</p>
      <p className="truncate text-xs text-muted-foreground">{session.user.email}</p>
    </div>
  );
}

/** Guest mode strip above the content; rendered only for the guest account. */
async function GuestBanner() {
  const session = await requireSession();
  if (!isGuest(session)) return null;
  const t = await getTranslations("Admin.guest");
  return (
    <div role="status" className="flex items-center gap-2 border-b-2 border-ink bg-white px-4 py-2 text-sm font-medium text-ink md:px-8">
      <EyeIcon className="size-4 shrink-0" aria-hidden />
      <span>{t("banner")}</span>
    </div>
  );
}

export default async function AdminPanelLayout({ children }: LayoutProps<"/admin/[lang]">) {
  await getAdminLang();
  const t = await getTranslations("Admin.common");
  return (
    <TooltipProvider>
      <SidebarProvider>
        <AdminSidebar
          footer={
            <>
              <Suspense fallback={<Skeleton className="mx-2 h-9" />}>
                <CurrentAdmin />
              </Suspense>
              <SignOutButton />
            </>
          }
        />
        <SidebarInset className="min-w-0 bg-sun">
          <header className="sticky top-0 z-10 flex h-14 items-center gap-2 bg-ink px-4 text-sun md:hidden">
            <SidebarTrigger aria-label={t("openMenu")} />
            <AdminHomeLink className="font-display font-black uppercase">Skillwave</AdminHomeLink>
          </header>
          <Suspense fallback={null}>
            <GuestBanner />
          </Suspense>
          <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 p-4 md:p-8">
            {children}
          </div>
        </SidebarInset>
      </SidebarProvider>
      {/* Notifications in the site style: black card, yellow text, hard shadow;
          errors are white with a black dashed frame so they stand apart. */}
      <Toaster
        position="top-center"
        style={
          {
            "--normal-bg": "var(--color-ink)",
            "--normal-text": "var(--color-sun)",
            "--normal-border": "var(--color-ink)",
            "--border-radius": "0px",
          } as CSSProperties
        }
        toastOptions={{
          classNames: {
            toast: "!border-2 !font-sans !font-semibold !shadow-[4px_4px_0_rgba(18,17,16,0.35)]",
            error: "!border-dashed !bg-white !text-ink",
          },
        }}
      />
    </TooltipProvider>
  );
}
