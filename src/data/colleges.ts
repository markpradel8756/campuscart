export const COLLEGES = ['CEd', 'CAA', 'CCIS', 'CHASS', 'CoFES', 'CEGS', 'CMNS'] as const

export type College = (typeof COLLEGES)[number]

export function isCollege(value: unknown): value is College {
  return COLLEGES.some((college) => college === value)
}
