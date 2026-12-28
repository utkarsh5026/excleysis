/** How the sheet is drawn. None of this changes the data or what is exported. */
export const CHOICES = {
  spacing: { label: 'Row spacing', options: { tight: 'Tight', normal: 'Normal', roomy: 'Roomy', extra: 'Extra' } },
  widths: { label: 'Column width', options: { narrow: 'Narrow', normal: 'Normal', wide: 'Wide' } },
  size: { label: 'Text size', options: { small: 'Small', normal: 'Normal', large: 'Large' } },
  lines: { label: 'Lines of text in a cell', options: { '1': '1', '2': '2', '3': '3', '4': '4', all: 'All' } },
  gridlines: { label: 'Gridlines', options: { none: 'None', rows: 'Rows', all: 'All' } },
  freeze: { label: 'Freeze first columns', options: { '0': 'None', '1': '1', '2': '2', '3': '3' } },
} as const

type Choices = typeof CHOICES
export type ChoiceKey = keyof Choices
export type Settings = { [K in ChoiceKey]: keyof Choices[K]['options'] } & {
  /** Shade every other row. */
  stripes: boolean
  /** Show numbers below zero in red. */
  negatives: boolean
  /** Show the list of columns beside the sheet, where there is room for it. */
  sidebar: boolean
}

export const defaults: Settings = { spacing: 'normal', widths: 'normal', size: 'normal', lines: '1', gridlines: 'rows', freeze: '0', stripes: false, negatives: false, sidebar: true }

const KEY = 'excleysis.settings.v1'

/** Reads settings back from storage. Anything missing or unknown falls back to its default. */
export function parseSettings(json: string | null): Settings {
  let saved: unknown
  try {
    saved = JSON.parse(json ?? '')
  } catch {
    return defaults
  }
  if (typeof saved !== 'object' || saved === null) return defaults
  const known = Object.entries(saved).filter(([key, value]) => {
    if (key === 'stripes' || key === 'negatives' || key === 'sidebar') return typeof value === 'boolean'
    return Object.hasOwn(CHOICES, key) && typeof value === 'string' && Object.hasOwn(CHOICES[key as ChoiceKey].options, value)
  })
  return { ...defaults, ...Object.fromEntries(known) }
}

export function savedSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(KEY))
  } catch {
    return defaults
  }
}

export function saveSettings(settings: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Storage can be off in private windows; the settings still apply until the page closes.
  }
}

const FONT = { small: 12, normal: 14, large: 17 }
/** Space above and below the text of a row, together. */
const PADDING = { tight: 7, normal: 17, roomy: 29, extra: 43 }
const WIDTH = { narrow: 0.7, normal: 1, wide: 1.5 }

/** The sizes in pixels that the settings add up to. */
export function layoutOf(s: Settings) {
  const font = FONT[s.size]
  const fit = s.lines === 'all'
  const lines = fit ? 1 : Number(s.lines)
  const lineHeight = Math.round(font * 1.45)
  return {
    font,
    lineHeight,
    padding: PADDING[s.spacing],
    /** Each row is as tall as its own text needs, and `rowHeight` is the height of one with a single line. */
    fit,
    rowHeight: lineHeight * lines + PADDING[s.spacing],
    /** Column widths are worked out for normal text, so they grow and shrink with it. */
    textScale: font / FONT.normal,
    widthScale: (WIDTH[s.widths] * font) / FONT.normal,
    freeze: Number(s.freeze),
  }
}
