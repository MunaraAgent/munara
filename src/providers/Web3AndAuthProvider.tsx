"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SOLANA_MAINNET_DEFAULTS, type RuntimeDiagnostics } from "@/config/env";
import { buildSiweMessage } from "@/lib/siwe";
import {
  connectSolanaProvider,
  detectSolanaWallets,
  getPreferredSolanaProvider,
  signSolanaUtf8Message,
  type DetectedSolanaWallet,
  type InjectedSolanaProvider,
} from "@/lib/solana";
import type { SlotQuotaState, TokenAccessRecord, UserRecord } from "@/lib/types";

interface AuthSessionState {
  loading: boolean;
  authenticated: boolean;
  user: UserRecord | null;
  quota: SlotQuotaState | null;
  tokenAccess: TokenAccessRecord | null;
  diagnostics: RuntimeDiagnostics | null;
  walletModalOpen: boolean;
  setWalletModalOpen: (open: boolean) => void;
  detectedWallets: DetectedSolanaWallet[];
  activeProvider: InjectedSolanaProvider | null;
  refreshSession: () => Promise<void>;
  signInWithBrowserWallet: (walletId?: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthSessionState | null>(null);

export function useMunaraAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useMunaraAuth must be used inside Web3AndAuthProvider");
  }
  return ctx;
}

export const useMunaraAuth = useMunaraAuth;

function AuthSessionManager({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [user, setUser] = useState<UserRecord | null>(null);
  const [quota, setQuota] = useState<SlotQuotaState | null>(null);
  const [tokenAccess, setTokenAccess] = useState<TokenAccessRecord | null>(null);
  const [diagnostics, setDiagnostics] = useState<RuntimeDiagnostics | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [detectedWallets, setDetectedWallets] = useState<DetectedSolanaWallet[]>([]);
  const [selectedWalletId, setSelectedWalletId] = useState<string | undefined>(undefined);

  useEffect(() => {
    const refreshWallets = () => {
      setDetectedWallets(detectSolanaWallets());
    };
    refreshWallets();
    const timer = window.setTimeout(refreshWallets, 500);
    return () => window.clearTimeout(timer);
  }, [walletModalOpen]);

  const activeProvider = useMemo(
    () => getPreferredSolanaProvider(selectedWalletId),
    [selectedWalletId, detectedWallets]
  );

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      const data = await res.json();
      setDiagnostics(data.diagnostics ?? null);
      if (data.authenticated && data.user) {
        setAuthenticated(true);
        setUser(data.user);
        setQuota(data.quota ?? null);
        setTokenAccess(data.tokenAccess ?? null);
      } else {
        setAuthenticated(false);
        setUser(null);
        setQuota(null);
        setTokenAccess(null);
      }
    } catch {
      setAuthenticated(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    const provider = getPreferredSolanaProvider(selectedWalletId);
    if (!provider?.on) return;

    const handleAccountChanged = (newPubkey: unknown) => {
      if (!user) return;
      const nextAddr =
        newPubkey &&
        typeof newPubkey === "object" &&
        typeof (newPubkey as { toBase58?: () => string }).toBase58 === "function"
          ? (newPubkey as { toBase58: () => string }).toBase58()
          : typeof newPubkey === "string"
          ? newPubkey
          : "";
      if (!nextAddr || nextAddr.trim() !== user.walletAddress.trim()) {
        void fetch("/api/auth/session", { method: "DELETE" }).then(() => refreshSession());
      }
    };

    provider.on("accountChanged", handleAccountChanged);
    return () => {
      provider.removeListener?.("accountChanged", handleAccountChanged);
    };
  }, [user, selectedWalletId, refreshSession]);

  const signInWithBrowserWallet = useCallback(
    async (walletId?: string) => {
      try {
        const provider = getPreferredSolanaProvider(walletId || selectedWalletId);
        if (!provider) {
          return {
            ok: false,
            error:
              "No Solana wallet detected in browser. Install Phantom, Solflare, or Backpack to sign in on Solana Mainnet.",
          };
        }

        if (walletId) setSelectedWalletId(walletId);

        const address = await connectSolanaProvider(provider);

        const nonceRes = await fetch("/api/auth/nonce", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            walletAddress: address,
            chainId: SOLANA_MAINNET_DEFAULTS.chainId,
          }),
        });
        const nonceData = await nonceRes.json();
        if (!nonceRes.ok || !nonceData.nonce) {
          return { ok: false, error: nonceData.error || "Failed to request SIWS nonce." };
        }

        const now = new Date();
        const message = buildSiweMessage({
          domain: window.location.host,
          address,
          statement:
            "Authenticate with Munara OTC Protocol on Solana Mainnet. Signing this message proves account ownership and never authorizes token transfers.",
          uri: window.location.origin,
          version: "1",
          chainId: SOLANA_MAINNET_DEFAULTS.chainId,
          nonce: nonceData.nonce,
          issuedAt: now.toISOString(),
          expirationTime: nonceData.expiresAt,
        });

        const signature = await signSolanaUtf8Message(provider, message);

        const verifyRes = await fetch("/api/auth/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message,
            signature,
            nonce: nonceData.nonce,
          }),
        });
        const verifyData = await verifyRes.json();
        if (!verifyRes.ok) {
          return { ok: false, error: verifyData.error || "SIWS signature verification rejected." };
        }

        await refreshSession();
        setWalletModalOpen(false);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Solana signature cancelled or failed.",
        };
      }
    },
    [refreshSession, selectedWalletId]
  );

  const signOut = useCallback(async () => {
    try {
      const provider = getPreferredSolanaProvider(selectedWalletId);
      await provider?.disconnect?.();
    } catch {
      // Optional wallet disconnect
    }
    await fetch("/api/auth/session", { method: "DELETE" });
    await refreshSession();
  }, [refreshSession, selectedWalletId]);

  const value = useMemo<AuthSessionState>(
    () => ({
      loading,
      authenticated,
      user,
      quota,
      tokenAccess,
      diagnostics,
      walletModalOpen,
      setWalletModalOpen,
      detectedWallets,
      activeProvider,
      refreshSession,
      signInWithBrowserWallet,
      signOut,
    }),
    [
      loading,
      authenticated,
      user,
      quota,
      tokenAccess,
      diagnostics,
      walletModalOpen,
      detectedWallets,
      activeProvider,
      refreshSession,
      signInWithBrowserWallet,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function Web3AndAuthProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <AuthSessionManager>{children}</AuthSessionManager>
    </QueryClientProvider>
  );
}
