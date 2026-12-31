"use client";

import { initialSnapshot, type Account, type Snapshot } from "@/lib/account-snapshot";
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { COMPARE_STORAGE_KEY, DEFAULT_PROFILE_STORAGE_KEY } from "@/lib/config";
import { createEmptyProfile, mergeProfileWithDefaults, normalizeProfile } from "@/lib/client-profile";
import type { EvidenceKind, SourceRecord, StudentProfile } from "@/lib/types";

export interface EvidencePayload {
  title: string;
  kind: EvidenceKind;
  excerpt?: string;
  sourceIds: string[];
  sources: SourceRecord[];
  note?: string;
}

interface Session {
  account: Account;
  initial: Snapshot;
}

interface AppContextValue {
  account: Account | null;
  enterAccount: (account: Account, importGuest: boolean) => void;
  leaveAccount: () => void;

  profile: StudentProfile;
  setProfile: (p: StudentProfile) => void;
  resetProfile: () => void;
  hasSavedProfile: boolean;
  profileReady: boolean;
  compareIds: string[];
  toggleCompare: (id: string) => void;
  clearCompare: () => void;
  compareOpen: boolean;
  setCompareOpen: (open: boolean) => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  evidence: EvidencePayload | null;
  openEvidence: (payload: EvidencePayload) => void;
  closeEvidence: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [session, changeSession] = useState<Session | null>(null);
  // Remount all consumers so an old tab's form, shortlist and pending callbacks
  // cannot supply data to a different identity.
  return (
    <ProfileScope key={session?.account.id ?? "guest"} session={session} changeSession={changeSession}>
      {children}
    </ProfileScope>
  );
}

function ProfileScope({ children, session, changeSession }: {
  children: React.ReactNode;
  session: Session | null;
  changeSession: (value: Session | null) => void;
}) {
  const account = session?.account ?? null;
  const [profile, setProfileState] = useState<StudentProfile>(session?.initial.profile ?? createEmptyProfile());
  const [profileReady, setProfileReady] = useState(false);
  const [hasSavedProfile, setHasSavedProfile] = useState(Boolean(session?.initial.profile));
  const [compareIds, setCompareIds] = useState<string[]>(session?.initial.compareIds ?? []);
  const [compareOpen, setCompareOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [evidence, setEvidence] = useState<EvidencePayload | null>(null);

  useEffect(() => {
    try {
      if (account) return;
      const savedP = localStorage.getItem(DEFAULT_PROFILE_STORAGE_KEY);
      if (savedP) {
        setProfileState(mergeProfileWithDefaults(JSON.parse(savedP)));
        setHasSavedProfile(true);
      }
      const savedC = localStorage.getItem(COMPARE_STORAGE_KEY);
      if (savedC) {
        setCompareIds(JSON.parse(savedC));
      }
    } catch {
      // ignore storage errors
    } finally {
      setProfileReady(true);
    }
  }, [account]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
      if (e.key === "Escape") {
        setPaletteOpen(false);
        setEvidence(null);
        setCompareOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [account]);

  const setProfile = useCallback((p: StudentProfile) => {
    const next = normalizeProfile({ ...p, updatedAt: new Date().toISOString() });
    setProfileState(next);
    setHasSavedProfile(true);
    try {
      if (!account) localStorage.setItem(DEFAULT_PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, [account]);

  const resetProfile = useCallback(() => {
    const blank = createEmptyProfile();
    setProfileState(blank);
    setHasSavedProfile(false);
    try {
      if (!account) localStorage.removeItem(DEFAULT_PROFILE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, [account]);

  const toggleCompare = useCallback((id: string) => {
    const selected = compareIds.includes(id);
    if (!selected && compareIds.length >= 4) {
      setCompareOpen(true);
      return;
    }
    const next = selected ? compareIds.filter((x) => x !== id) : [...compareIds, id];
    setCompareIds(next);
    try {
      if (!account) localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Keep the selection in memory when storage is unavailable.
    }
  }, [account, compareIds]);

  const clearCompare = useCallback(() => {
    setCompareIds([]);
    setCompareOpen(false);
    try {
      if (!account) localStorage.removeItem(COMPARE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, [account]);

  return (
    <AppContext.Provider
      value={{
        account,
        enterAccount: (next, importGuest) => {
          const guest = importGuest ? { profile: hasSavedProfile ? profile : null, compareIds } : undefined;
          changeSession({ account: next, initial: initialSnapshot(next.saved, guest) });
        },
        leaveAccount: () => {
          changeSession(null);
          void account?.signOut().catch(() => {});
        },
        profile,
        setProfile,
        resetProfile,
        hasSavedProfile,
        profileReady,
        compareIds,
        toggleCompare,
        clearCompare,
        compareOpen,
        setCompareOpen,
        paletteOpen,
        setPaletteOpen,
        evidence,
        openEvidence: setEvidence,
        closeEvidence: () => setEvidence(null),
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
