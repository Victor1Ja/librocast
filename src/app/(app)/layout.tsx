import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { logout } from "../actions";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  await requireUser();
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">
          librocast
        </Link>
        <nav>
          <Link href="/">Library</Link>
          <Link href="/queue">Queue</Link>
          <Link href="/progress">Progress</Link>
          <Link href="/notes">Notes</Link>
          <Link href="/settings">Settings</Link>
        </nav>
        <form action={logout}>
          <button className="btn-link small">Sign out</button>
        </form>
      </header>
      <main className="page">{children}</main>
    </>
  );
}
