import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import type { Access } from "@/lib/nexora/access";
import { fetchAccess } from "@/lib/nexora/api";
import { getSupabase } from "@/lib/supabase/client";
import { isSupabaseConfigured, supabaseUrl } from "@/lib/supabase/env";

type SessionState = {
  ready: boolean;
  configured: boolean;
  session: Session | null;
  access: Access | null;
  refreshAccess: () => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

function storedSession(): Session | null {
  if (typeof window === "undefined" || !isSupabaseConfigured()) return null;
  try {
    const ref = new URL(supabaseUrl()).hostname.split(".")[0];
    const raw = window.localStorage.getItem(`sb-${ref}-auth-token`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    if (!parsed.user) return null;
    if (parsed.expires_at && parsed.expires_at * 1000 < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const configured = isSupabaseConfigured();
  const [session, setSession] = useState<Session | null>(storedSession);
  const [ready, setReady] = useState(!configured || session !== null);
  const [access, setAccess] = useState<Access | null>(null);

  const refreshAccess = useCallback(async () => {
    if (!getSupabase()?.auth) return;
    setAccess(await fetchAccess());
  }, []);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setReady(true);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [configured]);

  useEffect(() => {
    if (!session) {
      setAccess(null);
      return;
    }
    let active = true;
    void fetchAccess()
      .then((next) => {
        if (active) setAccess(next);
      })
      .catch(() => {
        if (active) setAccess({ isAdmin: false, claimOpen: false });
      });
    return () => {
      active = false;
    };
  }, [session]);

  const value = useMemo(
    () => ({ ready, configured, session, access, refreshAccess }),
    [ready, configured, session, access, refreshAccess],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside SessionProvider");
  return value;
}
