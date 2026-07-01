import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

// In-memory-only admin token lifecycle (R4/D8). The write-capable PAT is held
// in React state — never localStorage/sessionStorage, never persisted, never
// in the build output — so a page reload clears it and the admin re-enters it
// each session. Unit 10 consumes this to make Contents API writes.
interface TokenContextValue {
  token: string;
  setToken: (token: string) => void;
  clearToken: () => void;
  hasToken: boolean;
}

const TokenContext = createContext<TokenContextValue | null>(null);

export function TokenProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState("");
  const value = useMemo<TokenContextValue>(
    () => ({
      token,
      setToken,
      clearToken: () => setToken(""),
      hasToken: token.length > 0,
    }),
    [token],
  );
  return <TokenContext.Provider value={value}>{children}</TokenContext.Provider>;
}

export function useToken(): TokenContextValue {
  const ctx = useContext(TokenContext);
  if (!ctx) throw new Error("useToken must be used within a TokenProvider");
  return ctx;
}
