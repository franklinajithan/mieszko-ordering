"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useState } from "react";
import {
  SidebarBrand,
  SidebarNav,
  toggleCompactNavigation,
  useNavigationPreferences,
} from "@/components/layout/sidebar-nav";
import { useNavigationProfile } from "./navigation-profile";
import { cn } from "@/utils/cn";

export function MobileSidebar() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" aria-label="Open menu"
          className="inline-flex items-center justify-center rounded-lg border border-zinc-200 bg-white p-2 text-zinc-700 shadow-sm lg:hidden">
          <Menu aria-hidden="true" className="size-5" />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" />
        <Dialog.Content className="fixed inset-y-0 left-0 z-50 flex h-dvh w-72 max-w-[85vw] flex-col overflow-hidden bg-sidebar shadow-2xl">
          <Dialog.Title className="sr-only">Mieszko navigation</Dialog.Title>
          <Dialog.Description className="sr-only">Find and open an application page.</Dialog.Description>
          <div className="flex shrink-0 items-center justify-between border-b border-sidebar-border p-4">
            <SidebarBrand />
            <Dialog.Close asChild>
              <button type="button" aria-label="Close menu"
                className="rounded-lg p-2 text-sidebar-muted hover:bg-sidebar-hover hover:text-white">
                <X aria-hidden="true" className="size-5" />
              </button>
            </Dialog.Close>
          </div>
          <SidebarNav onNavigate={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function DesktopSidebar() {
  const { compact } = useNavigationPreferences();
  const navigation = useNavigationProfile();
  const Icon = compact ? PanelLeftOpen : PanelLeftClose;
  // Reserve the column in the document layout, but anchor the actual navigation
  // to the viewport. Its position no longer depends on sticky ancestors, table
  // widths, or the height of the current route.
  const width = compact ? "w-16" : "w-[17rem]";
  return (
    <div className={cn("hidden shrink-0 lg:block", width)}>
    <aside aria-label="Desktop sidebar" className={cn("fixed inset-y-0 left-0 z-20 flex h-dvh flex-col overflow-hidden border-r border-sidebar-border bg-sidebar", width)}>
      <div className={cn("flex shrink-0 items-center justify-between gap-2 border-b border-sidebar-border p-3",
        compact && "flex-col")}>
        <SidebarBrand compact={compact} />
        <button type="button" onClick={() => navigation ? navigation.update({ preference: "compact", enabled: !compact }) : toggleCompactNavigation()}
          aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
          title={compact ? "Expand sidebar" : "Collapse sidebar"}
          className="rounded-md p-2 text-sidebar-muted hover:bg-sidebar-hover hover:text-white">
          <Icon aria-hidden="true" className="size-4" />
        </button>
      </div>
      <SidebarNav compact={compact} />
      {!compact && <div className="shrink-0 border-t border-sidebar-border px-4 py-3 text-xs text-sidebar-muted">MRMS 2.0 <span aria-hidden="true">·</span> Office workspace</div>}
    </aside>
    </div>
  );
}
