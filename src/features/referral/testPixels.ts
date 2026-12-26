import QRCode from 'qrcode'
export function pixels(text: string) {
  const matrix = QRCode.create(text).modules
  const width = (matrix.size + 8) * 6
  const data = new Uint8ClampedArray(width * width * 4).fill(255)
  for (let y = 0; y < matrix.size; y++)
    for (let x = 0; x < matrix.size; x++) {
      if (!matrix.get(y, x)) continue
      for (let row = 0; row < 6; row++)
        for (let col = 0; col < 6; col++) {
          const i = ((6 * (y + 4) + row) * width + 6 * (x + 4) + col) * 4
          data.fill(0, i, i + 3)
        }
    }
  return { data, width, height: width }
}
