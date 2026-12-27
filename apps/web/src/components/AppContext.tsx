"use client";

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

interface AppContextValue {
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
  const [profile, setProfileState] = useState<StudentProfile>(createEmptyProfile());
  const [profileReady, setProfileReady] = useState(false);
  const [hasSavedProfile, setHasSavedProfile] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [evidence, setEvidence] = useState<EvidencePayload | null>(null);

  useEffect(() => {
    try {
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
  }, []);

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
  }, []);

  const setProfile = useCallback((p: StudentProfile) => {
    const next = normalizeProfile({ ...p, updatedAt: new Date().toISOString() });
    setProfileState(next);
    setHasSavedProfile(true);
    try {
      localStorage.setItem(DEFAULT_PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const resetProfile = useCallback(() => {
    const blank = createEmptyProfile();
    setProfileState(blank);
    setHasSavedProfile(false);
    try {
      localStorage.removeItem(DEFAULT_PROFILE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const toggleCompare = useCallback((id: string) => {
    const selected = compareIds.includes(id);
    if (!selected && compareIds.length >= 4) {
      setCompareOpen(true);
      return;
    }
    const next = selected ? compareIds.filter((x) => x !== id) : [...compareIds, id];
    setCompareIds(next);
    try {
      localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Keep the selection in memory when storage is unavailable.
    }
  }, [compareIds]);

  const clearCompare = useCallback(() => {
    setCompareIds([]);
    setCompareOpen(false);
    try {
      localStorage.removeItem(COMPARE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  return (
    <AppContext.Provider
      value={{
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
