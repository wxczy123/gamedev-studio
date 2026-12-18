import { mkdir, writeFile } from 'node:fs/promises'
import { PNG } from 'pngjs'

// Draw on a 100×100 grid and supersample so the diagonals stay sharp in the task bar.
const mint = [108, 224, 189]
const teal = [43, 128, 109]
const side = [57, 168, 142]
function sample(x, y) {
  const dx = Math.abs(x - 50)
  if (dx > 46) return null
  const halfHeight = (46 - dx) * 0.47
  for (const center of [26, 47, 68]) {
    const dy = y - center
    if (Math.abs(dy) <= halfHeight) return mint
    if (dy > halfHeight && dy <= halfHeight + 6) return x > 50 ? teal : side
  }
  return null
}

function icon(size) {
  const png = new PNG({ width: size, height: size })
  const steps = 6
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = 4 * (y * size + x)
      const sum = [0, 0, 0]
      let count = 0
      for (let i = 0; i < steps; i++) {
        for (let j = 0; j < steps; j++) {
          const color = sample(
            ((x + (i + 0.5) / steps) * 100) / size,
            ((y + (j + 0.5) / steps) * 100) / size,
          )
          if (!color) continue
          count++
          for (let c = 0; c < 3; c++) sum[c] += color[c]
        }
      }
      if (count === 0) continue
      for (let c = 0; c < 3; c++) png.data[index + c] = Math.round(sum[c] / count)
      png.data[index + 3] = Math.round((255 * count) / (steps * steps))
    }
  }
  return PNG.sync.write(png)
}

const sizes = [16, 24, 32, 48, 64, 128, 256]
const images = sizes.map(icon)
const header = Buffer.alloc(6 + sizes.length * 16)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let offset = header.length
for (let i = 0; i < sizes.length; i++) {
  const entry = 6 + i * 16
  header[entry] = header[entry + 1] = sizes[i] % 256
  header.writeUInt16LE(1, entry + 4)
  header.writeUInt16LE(32, entry + 6)
  header.writeUInt32LE(images[i].length, entry + 8)
  header.writeUInt32LE(offset, entry + 12)
  offset += images[i].length
}

await mkdir('assets', { recursive: true })
await writeFile('assets/icon.png', images.at(-1))
await writeFile('assets/icon.ico', Buffer.concat([header, ...images]))
