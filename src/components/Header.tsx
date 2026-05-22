import Link from "next/link";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { isCurrentUserAdmin } from "@/lib/auth";

export async function Header() {
  const isAdmin = await isCurrentUserAdmin();
  return (
    <header className="border-b border-[--color-border] bg-[--color-background]/80 backdrop-blur-sm sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2 group">
          <span className="size-6 rounded-sm bg-[--color-accent]/20 border border-[--color-accent]/40 flex items-center justify-center text-[--color-accent] text-xs font-bold tracking-tighter">
            Au
          </span>
          <span className="text-sm font-semibold tracking-tight">
            Ore<span className="text-[--color-accent]">Charts</span>
          </span>
        </Link>

        <nav className="flex items-center gap-1 text-xs sm:text-sm">
          <NavLink href="/">Leaderboard</NavLink>
          <NavLink href="/funds">Portfolio</NavLink>
          <NavLink href="/promo">PromoScore</NavLink>
          <Show when="signed-in">
            <NavLink href="/watchlist">Watchlist</NavLink>
            <NavLink href="/portfolios">Portfolios</NavLink>
            <NavLink href="/settings">Settings</NavLink>
          </Show>
          {isAdmin && <NavLink href="/admin/promo-firms">Admin</NavLink>}
        </nav>

        <div className="flex items-center gap-2">
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button className="px-3 py-1.5 rounded-md bg-[--color-accent] text-black text-xs sm:text-sm font-medium hover:bg-[--color-accent]/90 transition-colors">
                Sign in
              </button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <UserButton
              appearance={{
                elements: {
                  avatarBox: "size-7",
                },
              }}
            />
          </Show>
        </div>
      </div>
    </header>
  );
}

function NavLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="px-3 py-1.5 rounded-md hover:bg-[--color-muted] text-neutral-300 hover:text-white transition-colors"
    >
      {children}
    </Link>
  );
}
