import { useEffect, useRef, useState } from 'react'
import { Code } from './Code'
import { Icon } from './Icon'
import { markNewsRead, NEWS, unreadNews } from './news'

const showDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** Opens the list of new features. A dot marks it until the newest one has been seen. */
export function WhatsNewButton({ labelled = false }: { labelled?: boolean }) {
  const [fresh, setFresh] = useState(unreadNews)
  const [open, setOpen] = useState(false)
  const label = `What's new${fresh.length ? ` (${fresh.length} unread)` : ''}`
  return (
    <>
      <button
        className={labelled ? 'plain news-button' : 'icon news-button'}
        aria-label={label}
        data-tip={labelled ? undefined : label}
        onClick={() => {
          markNewsRead()
          setOpen(true)
        }}
      >
        <Icon name="news" />
        {labelled && "What's new"}
        {fresh.length > 0 && <span className="news-dot" />}
      </button>
      {open && (
        <WhatsNewPanel
          fresh={fresh}
          onClose={() => {
            setOpen(false)
            setFresh([])
          }}
        />
      )}
    </>
  )
}

function WhatsNewPanel({ fresh, onClose }: { fresh: string[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current!.showModal(), [])
  const dates = [...new Set(NEWS.map((n) => n.date))]
  return (
    <dialog ref={dialog} className="convert news" aria-labelledby="news-title" onClose={onClose}>
      <header>
        <h2 id="news-title">What's new</h2>
        <button className="icon" aria-label="Close" onClick={() => dialog.current!.close()}>
          <Icon name="close" />
        </button>
      </header>
      <div className="news-body" role="region" tabIndex={0} aria-labelledby="news-title">
        {dates.map((date) => (
          <section key={date}>
            <time dateTime={date}>{showDate(date)}</time>
            <ul>
              {NEWS.filter((n) => n.date === date).map((n) => (
                <li key={n.id}>
                  <h3>
                    {n.title}
                    {fresh.includes(n.id) && <span className="news-tag">New</span>}
                  </h3>
                  <p>{n.text}</p>
                  {n.sample && (
                    <pre>
                      <Code {...n.sample} />
                    </pre>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </dialog>
  )
}
