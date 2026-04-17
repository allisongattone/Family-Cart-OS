import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { api, type AuthResponse, type SignupInput } from "@/lib/api";

const AUTH_KEY = "fco.auth.v1";

export type HouseholdAuthState = {
  token: string;
  householdId: string;
  memberId: string;
  code: string; // invite code used to join (server-generated for new households)
};

type Ctx = {
  ready: boolean;
  auth: HouseholdAuthState | null;
  // Create a new household. Returns the server response (including the
  // generated invite credential) WITHOUT yet committing the auth state, so
  // the caller can show the invite credential to the owner before navigating
  // away from the sign-in screen.
  createHousehold: (input: SignupInput) => Promise<AuthResponse>;
  // Commit a previously fetched signup result, persisting the session and
  // letting downstream gates navigate the owner into their household.
  commitAuth: (result: AuthResponse) => Promise<void>;
  signIn: (input: { code: string; memberName: string }) => Promise<void>;
  signOut: () => Promise<void>;
};

const HouseholdAuthContext = createContext<Ctx | null>(null);

export const HouseholdAuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [auth, setAuth] = useState<HouseholdAuthState | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(AUTH_KEY);
        if (raw && mounted) setAuth(JSON.parse(raw) as HouseholdAuthState);
      } catch {
        // ignore
      } finally {
        if (mounted) setReady(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const persist = useCallback(async (next: HouseholdAuthState | null) => {
    setAuth(next);
    if (next) {
      await AsyncStorage.setItem(AUTH_KEY, JSON.stringify(next));
    } else {
      await AsyncStorage.removeItem(AUTH_KEY);
    }
  }, []);

  const createHousehold = useCallback<Ctx["createHousehold"]>(
    async (input) => api.signup(input),
    [],
  );

  const commitAuth = useCallback<Ctx["commitAuth"]>(
    async (result) => {
      await persist({
        token: result.token,
        householdId: result.householdId,
        memberId: result.memberId,
        code: result.inviteCode,
      });
    },
    [persist],
  );

  const signIn = useCallback<Ctx["signIn"]>(
    async ({ code, memberName }) => {
      const res = await api.login({ code, memberName });
      await persist({
        token: res.token,
        householdId: res.householdId,
        memberId: res.memberId,
        code: res.inviteCode,
      });
    },
    [persist],
  );

  const signOut = useCallback<Ctx["signOut"]>(async () => {
    const current = auth;
    await persist(null);
    if (current) {
      try {
        await api.logout(current.token);
      } catch {
        // best effort
      }
    }
  }, [auth, persist]);

  const value = useMemo<Ctx>(
    () => ({
      ready,
      auth,
      createHousehold,
      commitAuth,
      signIn,
      signOut,
    }),
    [ready, auth, createHousehold, commitAuth, signIn, signOut],
  );

  return (
    <HouseholdAuthContext.Provider value={value}>
      {children}
    </HouseholdAuthContext.Provider>
  );
};

export const useHouseholdAuth = (): Ctx => {
  const ctx = useContext(HouseholdAuthContext);
  if (!ctx) throw new Error("useHouseholdAuth must be used inside HouseholdAuthProvider");
  return ctx;
};
