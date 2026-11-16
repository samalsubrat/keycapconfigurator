/**
 * Where the artwork's keys are on a standard keyboard: design key id → ISO
 * 9995 position (D13 is the ANSI backslash key). Only the 47 keys that type
 * characters are listed; a language changes their legends, and they carry
 * sub-legends. A test checks every entry against the artwork's own US legends.
 */

const row = (r: number, firstCol: number, positions: string[]): [string, string][] =>
  positions.map((position, i) => [`key-r${r}c${String(firstCol + i).padStart(2, '0')}`, position])

const seq = (prefix: string, from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${String(from + i).padStart(2, '0')}`)

export const KEY_POSITIONS: ReadonlyMap<string, string> = new Map([
  ...row(2, 1, seq('E', 0, 12)),          // ` 1 2 … 0 - =
  ...row(3, 2, [...seq('D', 1, 13)]),     // Q … P [ ] \
  ...row(4, 2, seq('C', 1, 11)),          // A … L ; '
  ...row(5, 2, seq('B', 1, 10)),          // Z … M , . /
])

/** The ISO position of a design key, if it is one that types a character. */
export function positionOfKey(keyId: string): string | undefined {
  return KEY_POSITIONS.get(keyId)
}
