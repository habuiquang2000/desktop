import { describe, it } from 'node:test'
import assert from 'node:assert'
import { menuIconSymbols } from '../../../src/lib/menu-icon-symbols'
import { MenuIcon } from '../../../src/lib/menu-item'
import { rasterizeMenuIconToPng } from '../../../src/main-process/menu/menu-icon'

describe('rasterizeMenuIconToPng', () => {
  it('renders a valid 16x16 and 32x32 PNG buffer for every MenuIcon', () => {
    const iconNames = Object.keys(menuIconSymbols) as Array<MenuIcon>
    assert.ok(iconNames.length > 0)

    for (const name of iconNames) {
      const darkPng1x = rasterizeMenuIconToPng(name, 16, [240, 246, 252])
      assert.ok(darkPng1x !== undefined, `Expected 1x PNG for '${name}'`)
      assert.deepStrictEqual(
        darkPng1x.subarray(0, 8),
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        `Expected PNG signature for '${name}'`
      )
      assert.strictEqual(darkPng1x.readUInt32BE(16), 16)
      assert.strictEqual(darkPng1x.readUInt32BE(20), 16)

      const darkPng2x = rasterizeMenuIconToPng(name, 32, [240, 246, 252])
      assert.ok(darkPng2x !== undefined, `Expected 2x PNG for '${name}'`)
      assert.strictEqual(darkPng2x.readUInt32BE(16), 32)
      assert.strictEqual(darkPng2x.readUInt32BE(20), 32)

      const lightPng1x = rasterizeMenuIconToPng(name, 16, [31, 35, 40])
      assert.ok(lightPng1x !== undefined, `Expected light 1x PNG for '${name}'`)
      assert.notStrictEqual(
        Buffer.compare(darkPng1x, lightPng1x),
        0,
        `Expected dark and light PNGs to differ for '${name}'`
      )
    }
  })
})
