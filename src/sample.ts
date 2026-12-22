/** Invented orders, as CSV text, so the site can be tried without a file. */
export function sampleCsv(): string {
  let seed = 7
  const pick = <T,>(items: T[]): T => {
    seed = (seed * 48271) % 2147483647
    return items[seed % items.length]
  }
  const products: [string, number, number][] = [['Standing desk', 420, 250], ['Task chair', 260, 150], ['Desk lamp', 58, 24], ['Monitor arm', 95, 48], ['Cable tray', 22, 8]]
  const lines = ['Order,Date,Region,Rep,Product,Channel,Units,Price,Discount %,Revenue,Cost']
  for (let i = 0; i < 2000; i++) {
    const [product, price, cost] = pick(products)
    const units = 1 + pick([...Array(24).keys()])
    const discount = pick([0, 0, 5, 10, 15])
    const day = new Date(Date.UTC(2026, 0, 1 + Math.floor(i * 0.18))).toISOString().slice(0, 10)
    lines.push([`SO-${1001 + i}`, day, pick(['West', 'North', 'South', 'East']), pick(['A. Rao', 'J. Lindqvist', 'M. Okafor', 'S. Haddad', 'T. Nguyen']), product, pick(['Online', 'Retail', 'Partner']), units, price, discount, Math.round((units * price * (100 - discount)) / 100), units * cost].join(','))
  }
  return lines.join('\n')
}
