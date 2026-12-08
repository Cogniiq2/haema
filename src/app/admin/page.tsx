import AdminPanel from "@/components/AdminPanel";
import { allAttendeeProfiles, presenterProfiles } from "@/lib/server/profile";

export const dynamic = "force-dynamic";

// Presenter command center. The middleware admits the admin role only.
export default function Admin() {
  return (
    <main className="dark" style={{ minHeight: "100svh" }}>
      <div className="admin">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span className="wordmark">cogniiq<i>.</i></span>
          <span className="disclosure" style={{ color: "var(--muted-dark)" }}>Private Demo · Synthetische Daten</span>
        </div>
        <h1 className="serif">Demonstrationssteuerung</h1>
        <p style={{ color: "var(--muted-dark)" }}>Nur für die Moderation. Nicht während der Bildschirmfreigabe öffnen.</p>
        <AdminPanel presenterDonors={presenterProfiles()} attendeeDonors={allAttendeeProfiles()} />
        <form method="post" action="/api/auth/logout" style={{ marginTop: 48 }}><button className="btn btn-ghost btn-sm" type="submit">Abmelden</button></form>
      </div>
    </main>
  );
}
