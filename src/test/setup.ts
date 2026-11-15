import { cleanup } from '@testing-library/react'
import { afterEach, beforeAll } from 'vitest'
import { resetFonts, setFontFetcher } from '@/lib/fonts/font-store'
import { installFixtureFonts } from './fixture-font'

beforeAll(() => {
  // Tests never fetch fonts; the fixture fonts stand in for Google Fonts.
  setFontFetcher(null)
  resetFonts()
  installFixtureFonts()
})

afterEach(() => {
  cleanup()
})
