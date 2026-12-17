type RiskGrade = 'Low' | 'Medium' | 'High'

export interface PrSize {
  additions: number
  deletions: number
  fileCount: number
}

export interface ReviewEffort {
  risk: RiskGrade
  readingTime: string
}

// A reviewer reads about 40 changed lines a minute. Low is at most 100 lines in at most 5 files;
// High is over 400 lines or over 20 files; everything between is Medium.
const LINES_PER_MINUTE = 40
const LOW_MAX = { lines: 100, files: 5 }
const MEDIUM_MAX = { lines: 400, files: 20 }

function riskOf(lines: number, fileCount: number): RiskGrade {
  if (lines <= LOW_MAX.lines && fileCount <= LOW_MAX.files) return 'Low'
  if (lines <= MEDIUM_MAX.lines && fileCount <= MEDIUM_MAX.files) return 'Medium'
  return 'High'
}

/** How risky a pull request is and how long it takes to read, from its size alone. */
export function reviewEffort(size: PrSize): ReviewEffort {
  const lines = size.additions + size.deletions
  const minutes = Math.max(1, Math.ceil(lines / LINES_PER_MINUTE))
  return { risk: riskOf(lines, size.fileCount), readingTime: `~${minutes} min read` }
}
