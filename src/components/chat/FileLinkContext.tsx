import { createContext, useContext } from "react";

/** Dossier de la session affichée : sert à ouvrir les chemins relatifs cités par l'agent. `null` : chemins non cliquables. */
export const FileLinkContext = createContext<{ cwd: string | null }>({ cwd: null });

export function useFileLinkCwd(): string | null {
  return useContext(FileLinkContext).cwd;
}
