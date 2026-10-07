import { describe, expect, it } from 'vitest'
import pkg from '../package.json'

describe('package', () => {
  it('has main entry', () => {
    expect(pkg.main).toBe('./out/main/index.js')
  })
})
