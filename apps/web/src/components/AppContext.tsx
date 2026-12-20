"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  COMPARE_STORAGE_KEY,
  DEFAULT_PROFILE_STORAGE_KEY,
  HOME_FLOW_STORAGE_KEY,
} from "@/lib/config";
import {
  createEmptyProfile,
  normalizeStudentProfile,
} from "@/lib/client-profile";
import type { EvidenceKind, SourceRecord, StudentProfile } from "@/lib/types";

export interface HomeFlowProgress {
  stage: "A" | "B" | "C";
  stepA: 1 | 2 | 3;
  selectedRouteId: string | null;
  askedKeys: string[];
  dialogueLog: {
    id: string;
    role: "agent" | "user";
    text: string;
    changeNote?: string;
    createdAt: number;
  }[];
  lastChangeSummary: string | null;
}

export const DEFAULT_HOME_FLOW: HomeFlowProgress = {
  stage: "A",
  stepA: 1,
  selectedRouteId: null,
  askedKeys: [],
  dialogueLog: [],
  lastChangeSummary: null,
};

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
  homeFlow: HomeFlowProgress;
  setHomeFlow: React.Dispatch<React.SetStateAction<HomeFlowProgress>>;
  resetHomeFlow: () => void;
  hydrated: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfileState] = useState<StudentProfile>(createEmptyProfile());
  const [hasSavedProfile, setHasSavedProfile] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [evidence, setEvidence] = useState<EvidencePayload | null>(null);
  const [homeFlow, setHomeFlowState] = useState<HomeFlowProgress>(DEFAULT_HOME_FLOW);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const savedP = localStorage.getItem(DEFAULT_PROFILE_STORAGE_KEY);
      if (savedP) {
        const parsed = normalizeStudentProfile(JSON.parse(savedP));
        setProfileState(parsed);
        setHasSavedProfile(Boolean(parsed.confirmed));
      }
      const savedC = localStorage.getItem(COMPARE_STORAGE_KEY);
      if (savedC) {
        setCompareIds(JSON.parse(savedC));
      }
      const savedF = localStorage.getItem(HOME_FLOW_STORAGE_KEY);
      if (savedF) {
        const parsedF = JSON.parse(savedF) as Partial<HomeFlowProgress>;
        setHomeFlowState({
          ...DEFAULT_HOME_FLOW,
          ...parsedF,
          askedKeys: Array.isArray(parsedF.askedKeys) ? parsedF.askedKeys : [],
          dialogueLog: Array.isArray(parsedF.dialogueLog) ? parsedF.dialogueLog : [],
        });
      }
    } catch {
      // ignore storage errors
    } finally {
      setHydrated(true);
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
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const setProfile = useCallback((p: StudentProfile) => {
    const next = { ...p, updatedAt: new Date().toISOString() };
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
    setCompareIds((prev) => {
      let next: string[];
      if (prev.includes(id)) {
        next = prev.filter((x) => x !== id);
      } else if (prev.length >= 4) {
        next = [...prev.slice(1), id];
      } else {
        next = [...prev, id];
      }
      try {
        localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const clearCompare = useCallback(() => {
    setCompareIds([]);
    setCompareOpen(false);
    try {
      localStorage.removeItem(COMPARE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const setHomeFlow: React.Dispatch<React.SetStateAction<HomeFlowProgress>> =
    useCallback((updater) => {
      setHomeFlowState((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        try {
          localStorage.setItem(HOME_FLOW_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }, []);

  const resetHomeFlow = useCallback(() => {
    setHomeFlowState(DEFAULT_HOME_FLOW);
    try {
      localStorage.removeItem(HOME_FLOW_STORAGE_KEY);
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
        homeFlow,
        setHomeFlow,
        resetHomeFlow,
        hydrated,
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
