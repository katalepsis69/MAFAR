import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Camera, ScanLine } from "lucide-react";
import { navFor, ROLE_NAMES } from "@/nav";
import { go } from "@/router";
import { extractDocumentCode } from "@/shared/grammar";
import { logout, markAllRead, markRead, poll, type NotificationItem, type SessionUser } from "@/api";
import { manilaStamp } from "@/clock";
import { Button } from "@/components/ui/button";
import { QrScannerDialog } from "@/components/qr-scanner";

/**
 * S-01, the app shell: sidebar navigation, and a topbar holding the code search (which is
 * also the scanner target, FR-QR-05), the notification bell, the account chip and sign out.
 * The sidebar carries only the destinations that have no other home; notifications open from
 * the bell (S-13 is "the alert list behind the bell") and the account from the identity chip,
 * as the S-01 wireframe's [search] [bell] [JT] row already drew it.
 *
 * The bell polls `/api/notifications/poll`, a path the server deliberately excludes from
 * session activity so a background poll cannot keep a session alive forever (FR-AUTH-06).
 * The polled unread items are the same list the panel shows, so opening the panel makes no
 * second request.
 */
export function Shell({
  user,
  current,
  children,
}: {
  user: SessionUser;
  /** The active location as `path?query`, matched against each nav href. */
  current: string;
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [unread, setUnread] = useState(0);
  const [unreadItems, setUnreadItems] = useState<NotificationItem[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const items = navFor(user.role);

  useEffect(() => {
    // Keyboard-wedge scanner stations use a mouse/pointer; touch phones keep focus clear so
    // the on-screen keyboard does not jump up on arrival (FR-QR-05).
    if (typeof window !== "undefined" && (window.matchMedia?.("(pointer: fine)")?.matches ?? true)) {
      searchRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    let live = true;
    const tick = async () => {
      try {
        const r = await poll();
        if (live) {
          setUnread(r.unread);
          setUnreadItems(r.items ?? []);
        }
      } catch {
        if (live) {
          setUnread(0);
          setUnreadItems([]);
        }
      }
    };
    void tick();
    const timer = setInterval(tick, 30000);
    const onPoll = () => void tick();
    window.addEventListener("mafar:poll", onPoll);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("mafar:poll", onPoll);
    };
  }, []);

  // Both topbar popovers close on Escape and on any click outside them (R-32: triggers stay
  // plain buttons, panels are non-modal, so focus ordering needs no management).
  useEffect(() => {
    if (!bellOpen && !accountOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setBellOpen(false);
        setAccountOpen(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (bellOpen && bellRef.current && !bellRef.current.contains(target)) setBellOpen(false);
      if (accountOpen && accountRef.current && !accountRef.current.contains(target)) setAccountOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [bellOpen, accountOpen]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const term = query.trim();
    if (!term) return;
    // A complete code (bare or inside an app record URL) goes straight to the record.
    // Anything else stays an ordinary search, so a foreign QR degrades to text (FR-QR-05).
    const code = extractDocumentCode(term);
    if (code) {
      go(`/documents/${code}?preview=1`);
      setQuery("");
      return;
    }
    go(`/documents?view=all&q=${encodeURIComponent(term)}`);
    // Cleared like the code path above, so the field cannot hold a stale term that makes the
    // next Enter a silent no-op against an unchanged address.
    setQuery("");
  }

  async function openItem(n: NotificationItem) {
    setBellOpen(false);
    try {
      await markRead(n.id);
    } catch {
      // Reading the document matters more than recording the read flag (FR-NOT-06).
    }
    setUnread((c) => Math.max(0, c - 1));
    setUnreadItems((list) => list.filter((i) => i.id !== n.id));
    if (n.doc_code) go(`/documents/${n.doc_code}`);
  }

  const initials = user.full_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#main"
        onClick={(e) => {
          // Hash links trigger router.ts; move focus directly instead of changing location.hash.
          e.preventDefault();
          const el = document.getElementById("main");
          el?.focus();
          el?.scrollIntoView?.();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-20 focus:rounded-md focus:bg-card focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      <header className="z-10 border-b bg-background shadow-xs print:hidden md:sticky md:top-0">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 md:px-6 md:py-3">
          <Button
            variant="outline"
            className="min-h-11 shrink-0 px-2.5 sm:px-3 md:hidden"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            Menu
          </Button>

          <div className="flex min-w-0 flex-1 items-center gap-2 leading-tight sm:flex-initial sm:gap-2.5">
            <img
              src="/mafar-seal.jpg"
              alt=""
              width={36}
              height={36}
              className="size-9 shrink-0 rounded-full border border-border bg-card object-cover"
            />
            <div className="min-w-0">
              <p className="sr-only sm:not-sr-only sm:truncate sm:text-sm sm:font-semibold">
                MAFAR Document Management
              </p>
              <p className="hidden truncate text-xs text-muted-foreground sm:block">
                {user.full_name} · {ROLE_NAMES[user.role] ?? user.role}
              </p>
            </div>
          </div>

          <form
            onSubmit={submit}
            className="order-last flex w-full min-w-0 basis-full items-center gap-2 md:order-none md:w-auto md:min-w-56 md:max-w-xl md:basis-auto md:flex-1"
          >
            <div className="relative min-w-0 flex-1">
              <label htmlFor="global-search" className="sr-only">
                Scan or type a document code, or search by keyword
              </label>
              <ScanLine aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                ref={searchRef}
                id="global-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search code or keyword"
                className="min-h-11 w-full rounded-md border bg-card pl-9 pr-3 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              aria-label="Scan QR code"
              className="min-h-11 min-w-11 shrink-0 gap-2 px-3"
              onClick={() => setScanOpen(true)}
            >
              <Camera aria-hidden className="size-4" />
              <span className="hidden sm:inline">Scan QR</span>
            </Button>
          </form>

          {/* ml-auto pins the bell, account chip and sign out to the right edge; without it
              the whole row packs left once the viewport outruns the search's max width. */}
          <div className="relative ml-auto shrink-0" ref={bellRef}>
            <Button
              variant="outline"
              aria-label="Notifications"
              className="min-h-11 gap-2"
              aria-expanded={bellOpen}
              onClick={() => {
                setAccountOpen(false);
                setBellOpen((v) => !v);
              }}
            >
              <Bell aria-hidden className="size-4" />
              <span className="hidden sm:inline">Notifications</span>
              {/* The count is real or it is absent, never a placeholder (R-17). */}
              {unread > 0 && (
                <span className="rounded-full bg-primary px-1.5 py-0.5 text-xs tabular-nums text-primary-foreground">
                  {unread}
                </span>
              )}
            </Button>

            {bellOpen && (
              <div
                aria-label="Unread notifications"
                className="fixed inset-x-4 top-16 z-20 overflow-hidden rounded-md border bg-card shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
              >
                <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
                  <p className="text-sm font-semibold">Unread</p>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="min-h-11 sm:min-h-9"
                      onClick={async () => {
                        try {
                          await markAllRead();
                          setUnread(0);
                          setUnreadItems([]);
                        } catch {
                          // The next poll re-renders the true count; the panel stays open.
                        }
                      }}
                    >
                      Mark all read
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 sm:min-h-9"
                      onClick={() => {
                        setBellOpen(false);
                        go("/notifications");
                      }}
                    >
                      See all
                    </Button>
                  </div>
                </div>
                {unreadItems.length === 0 ? (
                  <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                    Nothing unread. Everything addressed to you has been opened.
                  </p>
                ) : (
                  <ul className="max-h-96 divide-y overflow-y-auto overscroll-contain">
                    {unreadItems.map((n) => (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => void openItem(n)}
                          className="flex w-full items-start gap-3 px-3 py-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm">{n.message}</span>
                            <span className="block text-xs text-muted-foreground tabular-nums">
                              {manilaStamp(n.created_at_utc)}
                              {n.doc_code ? ` · ${n.doc_code}` : ""}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="relative shrink-0" ref={accountRef}>
            <Button
              variant="ghost"
              className="min-h-11 gap-2 px-2"
              aria-label="My account"
              title="My account"
              aria-expanded={accountOpen}
              onClick={() => {
                setBellOpen(false);
                setAccountOpen((v) => !v);
              }}
            >
              {user.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt=""
                  className="size-7 rounded-full object-cover outline-1 -outline-offset-1 outline-black/10"
                />
              ) : (
                <span
                  aria-hidden
                  className="grid size-7 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
                >
                  {initials}
                </span>
              )}
            </Button>

            {accountOpen && (
              <div
                aria-label="My account"
                className="fixed inset-x-4 top-16 z-20 overflow-hidden rounded-md border bg-card shadow-lg overscroll-contain sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-72"
              >
                <div className="flex items-center gap-3 border-b px-3 py-2.5">
                  {user.avatar_url ? (
                    <img
                      src={user.avatar_url}
                      alt=""
                      className="size-10 shrink-0 rounded-full object-cover outline-1 -outline-offset-1 outline-black/10"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
                    >
                      {initials}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{user.full_name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {ROLE_NAMES[user.role] ?? user.role} · {user.username}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {user.office ?? "No office assigned"}
                    </p>
                  </div>
                </div>
                <p className="px-3 py-3 text-xs text-muted-foreground">
                  Sessions end after 15 minutes without an action you took.
                </p>
                <div className="flex items-center justify-end gap-2 border-t px-3 py-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="min-h-11 sm:min-h-9"
                    onClick={() => {
                      setAccountOpen(false);
                      go("/account");
                    }}
                  >
                    My account
                  </Button>
                </div>
              </div>
            )}
          </div>

          <Button
            variant="ghost"
            className="min-h-11 shrink-0 px-2.5 sm:px-3"
            onClick={async () => {
              // A session that already expired answers 401 here; the reload is what matters.
              try {
                await logout();
              } catch {
                // Already signed out server-side.
              }
              window.location.hash = "/";
              window.location.reload();
            }}
          >
            Sign out
          </Button>
        </div>
      </header>

      <div className="flex flex-col gap-6 px-4 py-6 md:flex-row md:px-6">
        <nav
          aria-label="Main"
          className={(menuOpen ? "block" : "hidden md:block") + " print:hidden md:sticky md:top-20 md:self-start"}
        >
          <ul className="space-y-1 md:w-52">
            {items.map((item) => {
              // Matched on the path part only, so Documents stays the current page across
              // every view tab, and the dashboard's "/" still matches only itself.
              const active = item.href.split("?")[0] === current.split("?")[0];
              return (
                <li key={item.href}>
                  <a
                    href={`#${item.href}`}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMenuOpen(false)}
                    className={
                      "block min-h-11 rounded-md px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40 " +
                      (active
                        ? "bg-primary font-medium text-primary-foreground"
                        : "border border-transparent hover:bg-muted")
                    }
                  >
                    {item.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <main id="main" tabIndex={-1} className="min-w-0 flex-1 space-y-6 outline-none">
          {children}
        </main>
      </div>

      {scanOpen && (
        <QrScannerDialog
          onClose={() => setScanOpen(false)}
          onDetected={(code) => {
            setScanOpen(false);
            go(`/documents/${code}?preview=1`);
          }}
        />
      )}
    </div>
  );
}
