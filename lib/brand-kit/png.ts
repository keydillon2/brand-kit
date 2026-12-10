import { deflateSync } from 'node:zlib'

/** PNG encoder so picture pages can be sent to the model without a native graphics library. */
export function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  if (width < 1 || height < 1) throw new Error('Image has no size.')
  if (rgba.length < width * height * 4) throw new Error('Image data is incomplete.')

  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1)
    raw[rowStart] = 0
    rgba.subarray(y * width * 4, (y + 1) * width * 4).forEach((byte, index) => {
      raw[rowStart + 1 + index] = byte
    })
  }
  const compressed = deflateSync(raw)
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

export function shrinkRgba(
  width: number,
  height: number,
  rgba: Uint8Array,
  maxEdge = 1400,
): { width: number; height: number; rgba: Uint8Array } {
  const edge = Math.max(width, height)
  if (edge <= maxEdge) return { width, height, rgba }
  const scale = maxEdge / edge
  const nextWidth = Math.max(1, Math.round(width * scale))
  const nextHeight = Math.max(1, Math.round(height * scale))
  const next = new Uint8Array(nextWidth * nextHeight * 4)
  for (let y = 0; y < nextHeight; y += 1) {
    const sourceY = Math.min(height - 1, Math.floor((y / nextHeight) * height))
    for (let x = 0; x < nextWidth; x += 1) {
      const sourceX = Math.min(width - 1, Math.floor((x / nextWidth) * width))
      const from = (sourceY * width + sourceX) * 4
      const to = (y * nextWidth + x) * 4
      next.set(rgba.subarray(from, from + 4), to)
    }
  }
  return { width: nextWidth, height: nextHeight, rgba: next }
}

function chunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])) >>> 0, 0)
  return Buffer.concat([length, typeBuf, data, crc])
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff
  for (const byte of buf) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}
