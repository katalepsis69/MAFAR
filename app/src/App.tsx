import { Component, useCallback, useEffect, useState, type ReactNode } from "react";
import { me, type SessionUser } from "@/api";
import { go, useRoute } from "@/router";
import { Shell } from "@/components/shell";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Empty, Failed } from "@/components/states";
import { Login } from "@/screens/Login";
import { Dashboard } from "@/screens/Dashboard";
import { DocumentList } from "@/screens/DocumentList";
import { CreateFile } from "@/screens/CreateFile";
import { Record } from "@/screens/Record";
import { Reports } from "@/screens/Reports";
import { Notifications } from "@/screens/Notifications";
import { Users } from "@/screens/Users";
import { Maintenance } from "@/screens/Maintenance";
import { Audit } from "@/screens/Audit";
import { Account } from "@/screens/Account";
import { Intake } from "@/screens/Intake";
import { PublicTrack } from "@/screens/PublicTrack";
import { VIEWS, type View } from "@/nav";

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/**
 * The shell decides one thing: is there a session. The server answers that, never a client
 * flag (FR-AUTH-03). Screens the role cannot use are refused here for the same reason they are
 * refused by the API: this is courtesy, not the control.
 */
const GUARDS: Record<string, string[]> = {
  "/create": ["R1"],
  "/intake": ["R1", "R2", "R4", "R6"],
  "/users": ["R2"],
  "/maintenance": ["R2"],
  "/audit": ["R2", "R6"],
};

class ScreenErrorBoundary extends Component<
  { children: ReactNode },
  { message: string | null }
> {
  state: { message: string | null } = { message: null };

  static getDerivedStateFromError(error: Error): { message: string } {
    return { message: error.message || "This screen failed to display." };
  }

  render() {
    if (this.state.message) {
      return (
        <Card>
          <CardContent className="py-8">
            <Failed
              message={this.state.message}
              onRetry={() => this.setState({ message: null })}
            />
          </CardContent>
        </Card>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [session, setSession] = useState<SessionUser | null | undefined>(undefined);
  const route = useRoute();
  const check = useCallback(async () => {
    try {
      setSession(await me());
    } catch {
      setSession(null);
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  // Any 401 from the api module means the session is gone (idle expiry, deactivation),
  // so the shell gives way to the sign-in screen rather than piling errors on a dead page.
  useEffect(() => {
    const drop = () => setSession(null);
    window.addEventListener("mafar:unauthorised", drop);
    return () => window.removeEventListener("mafar:unauthorised", drop);
  }, []);

  useEffect(() => {
    if (session) {
      const allowed = GUARDS[route.path];
      if (allowed && !allowed.includes(session.role)) go("/");
    }
  }, [session, route.path]);

  if (route.path === "/track") {
    return (
      <PublicTrack
        initialCode={route.query.get("code") ?? undefined}
        signedIn={Boolean(session)}
      />
    );
  }

  if (session === undefined) {
    return (
      <p className="p-6 text-muted-foreground" role="status">
        Checking your session.
      </p>
    );
  }

  if (session === null) {
    return <Login onSignedIn={() => void check()} />;
  }

  // Rebuilt in nav-table order so an href and the active location compare equal.
  const viewParam = route.query.get("view");
  const current = `${route.path}${viewParam ? `?view=${viewParam}` : ""}`;
  const code = route.path.startsWith("/documents/") ? safeDecode(route.path.slice("/documents/".length)) : null;
  const rawView = route.query.get("view") ?? "all";
  const view: View = VIEWS.includes(rawView as View) ? (rawView as View) : "all";
  const rawStatus = route.query.get("status");
  const status =
    rawStatus === "approved" || rawStatus === "pending" || rawStatus === "disapproved"
      ? rawStatus
      : undefined;
  const allowed = GUARDS[route.path];
  const refused = allowed && !allowed.includes(session.role);

  return (
    <Shell user={session} current={current === "/" ? "/" : current}>
      <ScreenErrorBoundary key={current}>
        {refused ? (
          <Card>
            <CardHeader>
              <h1 className="text-2xl font-semibold">Not available to your role</h1>
              <CardDescription className="mt-1">This screen belongs to a different role.</CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              <Empty
                title="Your role cannot open this screen."
                next="Ask IT Personnel if you believe you should be able to."
                action={{ label: "Back to dashboard", onClick: () => go("/") }}
              />
            </CardContent>
          </Card>
        ) : route.path === "/" ? (
          <Dashboard user={session} />
        ) : code ? (
          <Record key={code} user={session} code={code} autoPreview={route.query.get("preview") === "1"} />
        ) : route.path === "/documents" ? (
          <DocumentList
            user={session}
            view={view}
            q={route.query.get("q") ?? ""}
            status={status}
            from={route.query.get("from") ?? ""}
            to={route.query.get("to") ?? ""}
            tag={route.query.get("tag") ?? ""}
            typeCode={route.query.get("type") ?? ""}
            classification={route.query.get("classification") ?? ""}
            officeId={route.query.get("office_id") ?? ""}
            nav={route.nav}
          />
        ) : route.path === "/create" ? (
          <CreateFile user={session} intakeCode={route.query.get("intake") ?? undefined} />
        ) : route.path === "/intake" ? (
          <Intake user={session} />
        ) : route.path === "/reports" ? (
          <Reports />
        ) : route.path === "/notifications" ? (
          <Notifications />
        ) : route.path === "/users" ? (
          <Users currentUserId={session.id} />
        ) : route.path === "/maintenance" ? (
          <Maintenance />
        ) : route.path === "/audit" ? (
          <Audit />
        ) : route.path === "/account" ? (
          <Account user={session} onProfileUpdated={() => void check()} />
        ) : (
          <Card>
            <CardHeader>
              <h1 className="text-2xl font-semibold">No such screen</h1>
              <CardDescription className="mt-1">The address {current} does not exist in this application.</CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              <Empty
                title="That address is not a screen."
                next="Use the menu to one side, or go back to the dashboard."
                action={{ label: "Back to dashboard", onClick: () => go("/") }}
              />
            </CardContent>
          </Card>
        )}
      </ScreenErrorBoundary>
    </Shell>
  );
}
