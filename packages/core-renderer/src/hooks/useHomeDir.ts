import { useEffect, useState } from 'react'

/** Home directory, from main, so a path reads as `~/repos/app` rather than in full. */
export function useHomeDir(): string | undefined {
  const [homeDir, setHomeDir] = useState<string | undefined>(undefined)
  useEffect(() => {
    void window.electronAPI?.app
      ?.getInfo?.()
      .then((info) => setHomeDir(info.homeDir))
      .catch(() => setHomeDir(undefined))
  }, [])
  return homeDir
}
