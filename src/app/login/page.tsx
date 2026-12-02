import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/session";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return (
    <main className="login">
      <div className="card">
        <div className="stack">
          <h1>librocast</h1>
          <p className="muted">Your books, as a private podcast.</p>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
