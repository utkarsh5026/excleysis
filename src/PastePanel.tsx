import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { fromClipboard, type Pasted } from './paste'

interface Props {
  onOpen: (pasted: Pasted) => void
  onClose: () => void
}

/** A place to paste into. The page also accepts a paste anywhere, but not everyone knows the shortcut. */
export function PastePanel({ onOpen, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')

  useEffect(() => {
    dialog.current!.showModal()
    box.current!.focus()
  }, [])

  const finish = (pasted: Pasted | null) => {
    if (!pasted) return
    onOpen(pasted)
    dialog.current!.close()
  }

  return (
    <dialog ref={dialog} className="paste" aria-labelledby="paste-title" onClose={onClose}>
      <header>
        <h2 id="paste-title">Paste a table</h2>
        <button className="icon" aria-label="Close" onClick={() => dialog.current!.close()}>
          <Icon name="close" />
        </button>
      </header>
      <p>Copy cells from Excel or Google Sheets, a table on a web page, or CSV or JSON text, then paste here.</p>
      <textarea
        ref={box}
        aria-label="Pasted data"
        spellCheck={false}
        placeholder="Paste here"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          // Opening straight away keeps the HTML of a copied web table, which the text box would lose.
          if (text.trim()) return
          const pasted = fromClipboard({ text: e.clipboardData.getData('text/plain'), html: e.clipboardData.getData('text/html') })
          if (!pasted) return
          e.preventDefault()
          finish(pasted)
        }}
      />
      <footer>
        <span>Or type the data, then open it. It stays in your browser.</span>
        <button className="outline" onClick={() => dialog.current!.close()}>
          Cancel
        </button>
        <button className="solid" disabled={!text.trim()} onClick={() => finish(fromClipboard({ text, html: '' }))}>
          Open
        </button>
      </footer>
    </dialog>
  )
}
