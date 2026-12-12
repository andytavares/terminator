/** True when `dir` is `folder` or inside it; a sibling that only shares a prefix is not. */
export const folderHolds = (folder: string, dir: string): boolean =>
  dir === folder || dir.startsWith(`${folder}/`)
