import { KEYCAP_PROFILES, type KeycapProfile } from '@/app/types'

/**
 * Keycap profiles. The choice is part of the document: it is an undo step,
 * autosaved and written to design files. The artwork exists for one profile
 * only, so the choice does not change what is drawn yet.
 */

export const DEFAULT_PROFILE: KeycapProfile = 'cherry'

export const PROFILE_LABELS: Record<KeycapProfile, string> = {
  cherry: 'Cherry',
  oem: 'OEM',
  dsa: 'DSA',
  xda: 'XDA',
  mda: 'MDA',
}

export function isKeycapProfile(value: unknown): value is KeycapProfile {
  return typeof value === 'string' && (KEYCAP_PROFILES as readonly string[]).includes(value)
}
