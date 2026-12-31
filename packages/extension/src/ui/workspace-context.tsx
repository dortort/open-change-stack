import type { ParsedDiffFile } from "@open-changestack/schema";
import { createContext, useContext } from "react";
import type { FileLinesResult } from "../content/file-contents.ts";
import type { PrCoords } from "../shared/storage-keys.ts";

export interface WorkspaceActions {
  openLayer(layerId: string, hunkId?: string | null): void;
  focusHunk(hunkId: string): void;
  scrollToHunk(hunkId: string): void;
  commentOnHunk(hunkId: string): void;
  setHunksViewed(hunkIds: readonly string[], viewed: boolean): void;
}

export interface WorkspaceEnv {
  coords: PrCoords;
  liveHeadSha: string | null;
  filesByPath: ReadonlyMap<string, ParsedDiffFile>;
  layerOfHunk(hunkId: string): { id: string; order: number; title: string } | null;
  fetchFileLines(path: string): Promise<FileLinesResult>;
}

export const WorkspaceActionsContext = createContext<WorkspaceActions | null>(null);
export const WorkspaceEnvContext = createContext<WorkspaceEnv | null>(null);

export function useWorkspaceActions(): WorkspaceActions {
  const value = useContext(WorkspaceActionsContext);
  if (value === null) throw new Error("useWorkspaceActions must be used within a WorkspaceActionsContext provider");
  return value;
}

export function useWorkspaceEnv(): WorkspaceEnv {
  const value = useContext(WorkspaceEnvContext);
  if (value === null) throw new Error("useWorkspaceEnv must be used within a WorkspaceEnvContext provider");
  return value;
}

const noopActions: WorkspaceActions = {
  openLayer: () => {},
  focusHunk: () => {},
  scrollToHunk: () => {},
  commentOnHunk: () => {},
  setHunksViewed: () => {},
};

const noopEnv: WorkspaceEnv = {
  coords: { owner: "", repo: "", number: 0 },
  liveHeadSha: null,
  filesByPath: new Map(),
  layerOfHunk: () => null,
  fetchFileLines: async () => ({ ok: false, reason: "unavailable" }),
};

export function WorkspaceTestProvider({
  actions,
  env,
  children,
}: {
  actions?: Partial<WorkspaceActions>;
  env?: Partial<WorkspaceEnv>;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <WorkspaceActionsContext.Provider value={{ ...noopActions, ...actions }}>
      <WorkspaceEnvContext.Provider value={{ ...noopEnv, ...env }}>{children}</WorkspaceEnvContext.Provider>
    </WorkspaceActionsContext.Provider>
  );
}
