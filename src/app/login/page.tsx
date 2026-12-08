import { ArrowRight } from "lucide-react";

export const dynamic = "force-dynamic";
const ERR: Record<string, string> = {
  "1": "Das Passwort ist nicht korrekt.",
  rate: "Zu viele Versuche. Bitte warten Sie einige Minuten.",
  config: "Der Zugang ist auf diesem Server noch nicht eingerichtet.",
};

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <main className="gate">
      <form className="gate-card" method="post" action="/api/auth/login">
        <div className="wordmark">cogniiq<i>.</i></div>
        <h1 className="serif">Private Präsentation</h1>
        <p>{sp.admin ? "Dieser Bereich erfordert das Administrator-Passwort." : "Bitte geben Sie das Zugangspasswort ein."}</p>
        <input type="hidden" name="next" value={sp.next ?? "/"} />
        <div className="field">
          <label htmlFor="pw">Passwort</label>
          <input id="pw" name="password" type="password" autoComplete="current-password" required autoFocus />
        </div>
        <button className="btn btn-primary" type="submit">Öffnen <ArrowRight className="arrow" /></button>
        {sp.error && <p className="form-error" role="alert">{ERR[sp.error] ?? ERR["1"]}</p>}
      </form>
    </main>
  );
}
