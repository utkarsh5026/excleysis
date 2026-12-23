import { memo } from 'react'
import type { Format } from './convert'
import { highlight } from './highlight'

/** Converted text with its names, text, numbers and tags colored. Goes inside a <pre>. */
export const Code = memo(function Code({ text, format }: { text: string; format: Format }) {
  return highlight(text, format).map((t, i) =>
    t.kind ? (
      <span key={i} className={`code-${t.kind}`}>
        {t.text}
      </span>
    ) : (
      t.text
    ),
  )
})
