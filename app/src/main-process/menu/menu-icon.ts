import { deflateSync } from 'zlib'
import { nativeImage, nativeTheme } from 'electron'
import { MenuIcon } from '../../lib/menu-item'
import { menuIconSymbols } from '../../lib/menu-icon-symbols'
import { OcticonSymbol, OcticonSymbolVariant } from '../../ui/octicons'

type Point = readonly [number, number]
type Polygon = ReadonlyArray<Point>
type RgbColor = readonly [number, number, number]

const cachedIcons = new Map<string, Electron.NativeImage | undefined>()

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.allocUnsafe(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcBuf = Buffer.allocUnsafe(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

function encodeRgbaPng(
  width: number,
  height: number,
  rgba: Uint8Array
): Buffer {
  const ihdr = Buffer.allocUnsafe(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type RGBA
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace

  const stride = width * 4 + 1
  const raw = Buffer.allocUnsafe(stride * height)
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride
    raw[rowStart] = 0 // filter type None
    raw.set(
      rgba.subarray(y * width * 4, (y + 1) * width * 4),
      rowStart + 1
    )
  }

  const compressed = deflateSync(raw)
  return Buffer.concat([
    pngSignature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ])
}

function isOcticonSymbolVariant(
  symbol: OcticonSymbol
): symbol is OcticonSymbolVariant {
  return 'p' in symbol && Array.isArray(symbol.p)
}

function getOcticonVariant(
  symbol: OcticonSymbol
): OcticonSymbolVariant | undefined {
  if (isOcticonSymbolVariant(symbol)) {
    return symbol
  }

  if (symbol['16'] !== undefined) {
    return symbol['16']
  }

  const firstKey = Object.keys(symbol).sort()[0]
  return firstKey !== undefined ? symbol[firstKey] : undefined
}

function tokenizePath(d: string): Array<string> {
  const tokens: Array<string> = []
  const re =
    /([a-zA-Z])|([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(d)) !== null) {
    tokens.push(match[0])
  }
  return tokens
}

function cubicPoint(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number
): number {
  const mt = 1 - t
  return (
    mt * mt * mt * p0 +
    3 * mt * mt * t * p1 +
    3 * mt * t * t * p2 +
    t * t * t * p3
  )
}

function quadPoint(p0: number, p1: number, p2: number, t: number): number {
  const mt = 1 - t
  return mt * mt * p0 + 2 * mt * t * p1 + t * t * p2
}

function vectorAngle(ux: number, uy: number, vx: number, vy: number): number {
  const dot = ux * vx + uy * vy
  const len = Math.hypot(ux, uy) * Math.hypot(vx, vy)
  if (len === 0) {
    return 0
  }
  const ratio = Math.max(-1, Math.min(1, dot / len))
  const angle = Math.acos(ratio)
  return ux * vy - uy * vx < 0 ? -angle : angle
}

function sampleArc(
  x0: number,
  y0: number,
  rxIn: number,
  ryIn: number,
  xAxisRotationDeg: number,
  largeArcFlag: number,
  sweepFlag: number,
  x: number,
  y: number
): Array<Point> {
  if (x0 === x && y0 === y) {
    return []
  }
  let rx = Math.abs(rxIn)
  let ry = Math.abs(ryIn)
  if (rx === 0 || ry === 0) {
    return [[x, y]]
  }

  const phi = (xAxisRotationDeg * Math.PI) / 180
  const cosPhi = Math.cos(phi)
  const sinPhi = Math.sin(phi)

  const dx2 = (x0 - x) / 2
  const dy2 = (y0 - y) / 2
  const x1p = cosPhi * dx2 + sinPhi * dy2
  const y1p = -sinPhi * dx2 + cosPhi * dy2

  const rxSq = rx * rx
  const rySq = ry * ry
  const x1pSq = x1p * x1p
  const y1pSq = y1p * y1p

  const lambda = x1pSq / rxSq + y1pSq / rySq
  if (lambda > 1) {
    const scale = Math.sqrt(lambda)
    rx *= scale
    ry *= scale
  }

  const rx2 = rx * rx
  const ry2 = ry * ry
  const num = Math.max(0, rx2 * ry2 - rx2 * y1pSq - ry2 * x1pSq)
  const den = rx2 * y1pSq + ry2 * x1pSq
  const factor = den === 0 ? 0 : Math.sqrt(num / den)
  const sign = largeArcFlag === sweepFlag ? -1 : 1
  const cxp = sign * factor * ((rx * y1p) / ry)
  const cyp = sign * factor * (-(ry * x1p) / rx)

  const cx = cosPhi * cxp - sinPhi * cyp + (x0 + x) / 2
  const cy = sinPhi * cxp + cosPhi * cyp + (y0 + y) / 2

  const ux = (x1p - cxp) / rx
  const uy = (y1p - cyp) / ry
  const vx = (-x1p - cxp) / rx
  const vy = (-y1p - cyp) / ry

  const theta1 = vectorAngle(1, 0, ux, uy)
  let dTheta = vectorAngle(ux, uy, vx, vy)

  if (sweepFlag === 0 && dTheta > 0) {
    dTheta -= 2 * Math.PI
  } else if (sweepFlag !== 0 && dTheta < 0) {
    dTheta += 2 * Math.PI
  }

  const steps = Math.max(4, Math.ceil((Math.abs(dTheta) / (Math.PI / 2)) * 8))
  const points: Array<Point> = []
  for (let i = 1; i <= steps; i++) {
    const theta = theta1 + (dTheta * i) / steps
    const cosT = Math.cos(theta)
    const sinT = Math.sin(theta)
    points.push([
      cx + cosPhi * rx * cosT - sinPhi * ry * sinT,
      cy + sinPhi * rx * cosT + cosPhi * ry * sinT,
    ])
  }
  return points
}

function parseSvgPathToPolygons(d: string): Array<Polygon> {
  const tokens = tokenizePath(d)
  const polygons: Array<Polygon> = []
  let current: Array<Point> = []

  let i = 0
  let cmd = ''
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  let lastCubicCtrl: Point | null = null
  let lastQuadCtrl: Point | null = null

  const isCommand = (token: string | undefined): boolean =>
    token !== undefined && /^[a-zA-Z]$/.test(token)

  const nextNum = (): number => parseFloat(tokens[i++])

  const finishSubpath = () => {
    if (current.length >= 3) {
      polygons.push(current)
    }
    current = []
  }

  while (i < tokens.length) {
    if (isCommand(tokens[i])) {
      cmd = tokens[i++]
    }

    if (cmd === 'Z' || cmd === 'z') {
      cx = sx
      cy = sy
      finishSubpath()
      lastCubicCtrl = null
      lastQuadCtrl = null
      continue
    }

    if (i >= tokens.length || isCommand(tokens[i])) {
      continue
    }

    const isRel = cmd === cmd.toLowerCase()
    const upper = cmd.toUpperCase()

    switch (upper) {
      case 'M': {
        finishSubpath()
        const nx = nextNum() + (isRel ? cx : 0)
        const ny = nextNum() + (isRel ? cy : 0)
        cx = nx
        cy = ny
        sx = nx
        sy = ny
        current.push([cx, cy])
        // Subsequent coordinate pairs after M/m are treated as L/l
        cmd = isRel ? 'l' : 'L'
        lastCubicCtrl = null
        lastQuadCtrl = null
        break
      }
      case 'L': {
        cx = nextNum() + (isRel ? cx : 0)
        cy = nextNum() + (isRel ? cy : 0)
        current.push([cx, cy])
        lastCubicCtrl = null
        lastQuadCtrl = null
        break
      }
      case 'H': {
        cx = nextNum() + (isRel ? cx : 0)
        current.push([cx, cy])
        lastCubicCtrl = null
        lastQuadCtrl = null
        break
      }
      case 'V': {
        cy = nextNum() + (isRel ? cy : 0)
        current.push([cx, cy])
        lastCubicCtrl = null
        lastQuadCtrl = null
        break
      }
      case 'C': {
        const x1 = nextNum() + (isRel ? cx : 0)
        const y1 = nextNum() + (isRel ? cy : 0)
        const x2 = nextNum() + (isRel ? cx : 0)
        const y2 = nextNum() + (isRel ? cy : 0)
        const x = nextNum() + (isRel ? cx : 0)
        const y = nextNum() + (isRel ? cy : 0)
        const steps = 12
        for (let s = 1; s <= steps; s++) {
          const t = s / steps
          current.push([
            cubicPoint(cx, x1, x2, x, t),
            cubicPoint(cy, y1, y2, y, t),
          ])
        }
        lastCubicCtrl = [x2, y2]
        lastQuadCtrl = null
        cx = x
        cy = y
        break
      }
      case 'S': {
        const x1 =
          lastCubicCtrl !== null ? 2 * cx - lastCubicCtrl[0] : cx
        const y1 =
          lastCubicCtrl !== null ? 2 * cy - lastCubicCtrl[1] : cy
        const x2 = nextNum() + (isRel ? cx : 0)
        const y2 = nextNum() + (isRel ? cy : 0)
        const x = nextNum() + (isRel ? cx : 0)
        const y = nextNum() + (isRel ? cy : 0)
        const steps = 12
        for (let s = 1; s <= steps; s++) {
          const t = s / steps
          current.push([
            cubicPoint(cx, x1, x2, x, t),
            cubicPoint(cy, y1, y2, y, t),
          ])
        }
        lastCubicCtrl = [x2, y2]
        lastQuadCtrl = null
        cx = x
        cy = y
        break
      }
      case 'Q': {
        const x1 = nextNum() + (isRel ? cx : 0)
        const y1 = nextNum() + (isRel ? cy : 0)
        const x = nextNum() + (isRel ? cx : 0)
        const y = nextNum() + (isRel ? cy : 0)
        const steps = 10
        for (let s = 1; s <= steps; s++) {
          const t = s / steps
          current.push([quadPoint(cx, x1, x, t), quadPoint(cy, y1, y, t)])
        }
        lastQuadCtrl = [x1, y1]
        lastCubicCtrl = null
        cx = x
        cy = y
        break
      }
      case 'T': {
        const x1: number = lastQuadCtrl !== null ? 2 * cx - lastQuadCtrl[0] : cx
        const y1: number = lastQuadCtrl !== null ? 2 * cy - lastQuadCtrl[1] : cy
        const x = nextNum() + (isRel ? cx : 0)
        const y = nextNum() + (isRel ? cy : 0)
        const steps = 10
        for (let s = 1; s <= steps; s++) {
          const t = s / steps
          current.push([quadPoint(cx, x1, x, t), quadPoint(cy, y1, y, t)])
        }
        lastQuadCtrl = [x1, y1]
        lastCubicCtrl = null
        cx = x
        cy = y
        break
      }
      case 'A': {
        const rx = nextNum()
        const ry = nextNum()
        const rot = nextNum()
        const largeArc = nextNum()
        const sweep = nextNum()
        const x = nextNum() + (isRel ? cx : 0)
        const y = nextNum() + (isRel ? cy : 0)
        const pts = sampleArc(cx, cy, rx, ry, rot, largeArc, sweep, x, y)
        for (const pt of pts) {
          current.push(pt)
        }
        lastCubicCtrl = null
        lastQuadCtrl = null
        cx = x
        cy = y
        break
      }
      default:
        i++
        break
    }
  }

  finishSubpath()
  return polygons
}

interface EdgeIntersection {
  readonly x: number
  readonly dir: number
}

function rasterizeVariantToPng(
  variant: OcticonSymbolVariant,
  size: number,
  color: RgbColor
): Buffer {
  const polygons: Array<Polygon> = []
  for (const d of variant.p) {
    polygons.push(...parseSvgPathToPolygons(d))
  }

  const subSamples = 4
  const superWidth = size * subSamples
  const superHeight = size * subSamples
  const scaleX = variant.w / superWidth
  const scaleY = variant.h / superHeight

  const coverage = new Uint8Array(size * size)

  for (let sy = 0; sy < superHeight; sy++) {
    const py = (sy + 0.5) * scaleY
    const intersections: Array<EdgeIntersection> = []

    for (const poly of polygons) {
      const len = poly.length
      for (let i = 0; i < len; i++) {
        const [x0, y0] = poly[i]
        const [x1, y1] = poly[(i + 1) % len]

        if ((y0 <= py && y1 > py) || (y1 <= py && y0 > py)) {
          const t = (py - y0) / (y1 - y0)
          intersections.push({
            x: (x0 + t * (x1 - x0)) / scaleX,
            dir: y1 > y0 ? 1 : -1,
          })
        }
      }
    }

    if (intersections.length === 0) {
      continue
    }

    intersections.sort((a, b) => a.x - b.x)

    let winding = 0
    const pixelY = Math.floor(sy / subSamples)

    for (let idx = 0; idx < intersections.length - 1; idx++) {
      winding += intersections[idx].dir
      if (winding !== 0) {
        const startX = Math.max(0, Math.ceil(intersections[idx].x - 0.5))
        const endX = Math.min(
          superWidth - 1,
          Math.floor(intersections[idx + 1].x - 0.5)
        )
        for (let sx = startX; sx <= endX; sx++) {
          const pixelX = Math.floor(sx / subSamples)
          coverage[pixelY * size + pixelX]++
        }
      }
    }
  }

  const rgba = new Uint8Array(size * size * 4)
  const [r, g, b] = color
  const maxSamples = subSamples * subSamples

  for (let i = 0; i < size * size; i++) {
    const cov = coverage[i]
    if (cov > 0) {
      const offset = i * 4
      rgba[offset] = r
      rgba[offset + 1] = g
      rgba[offset + 2] = b
      rgba[offset + 3] = Math.round((cov / maxSamples) * 255)
    }
  }

  return encodeRgbaPng(size, size, rgba)
}

/**
 * Rasterize a menu icon into an RGBA PNG buffer at the requested pixel size.
 */
export function rasterizeMenuIconToPng(
  icon: MenuIcon,
  size: number,
  color: RgbColor
): Buffer | undefined {
  const variant = getOcticonVariant(menuIconSymbols[icon])
  if (variant === undefined) {
    return undefined
  }
  return rasterizeVariantToPng(variant, size, color)
}

/**
 * Resolve a menu icon name to an Electron NativeImage for main-process menus.
 * Returns undefined if the current runtime cannot create a native image.
 */
export function getMainMenuIcon(
  icon: MenuIcon
): Electron.NativeImage | undefined {
  const isDark = !__DARWIN__ && Boolean(nativeTheme?.shouldUseDarkColors)
  const cacheKey = `${icon}:${__DARWIN__ ? 'template' : isDark ? 'dark' : 'light'}`

  if (cachedIcons.has(cacheKey)) {
    return cachedIcons.get(cacheKey)
  }

  if (typeof nativeImage?.createFromBuffer !== 'function') {
    cachedIcons.set(cacheKey, undefined)
    return undefined
  }

  const variant = getOcticonVariant(menuIconSymbols[icon])
  if (variant === undefined) {
    cachedIcons.set(cacheKey, undefined)
    return undefined
  }

  const color: RgbColor = __DARWIN__
    ? [0, 0, 0]
    : isDark
    ? [240, 246, 252]
    : [31, 35, 40]

  const png1x = rasterizeVariantToPng(variant, 16, color)
  const image = nativeImage.createFromBuffer(png1x, { scaleFactor: 1.0 })
  if (image.isEmpty()) {
    cachedIcons.set(cacheKey, undefined)
    return undefined
  }

  if (typeof image.addRepresentation === 'function') {
    const png2x = rasterizeVariantToPng(variant, 32, color)
    image.addRepresentation({ scaleFactor: 2.0, buffer: png2x })
  }

  if (__DARWIN__) {
    image.setTemplateImage(true)
  }

  cachedIcons.set(cacheKey, image)
  return image
}
