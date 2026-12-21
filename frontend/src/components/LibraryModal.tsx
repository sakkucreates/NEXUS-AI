import { useEffect, useState } from 'react'
import { fetchAttachmentLibrary } from '../api'
import type { LibraryAttachmentItem } from '../types'

type LibraryModalProps = {
  onClose: () => void
  onSelectAttachment: (item: LibraryAttachmentItem) => void
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function LibraryModal({
  onClose,
  onSelectAttachment,
}: LibraryModalProps) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<LibraryAttachmentItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setLoading(true)
      try {
        const res = await fetchAttachmentLibrary(query)
        if (!cancelled) setItems(res)
      } catch (err) {
        console.error('Library fetch error:', err)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 150)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query])

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card library-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="library-modal-header">
          <h3>Your File Library</h3>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>

        <input
          type="text"
          className="modal-input"
          placeholder="Search uploaded images, PDFs, or documents..."
          value={query}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className="library-list">
          {loading ? (
            <div className="library-empty">Loading your files...</div>
          ) : items.length === 0 ? (
            <div className="library-empty">
              {query.trim()
                ? 'No matching files found.'
                : 'No uploaded files yet. Upload an image, PDF, or document first!'}
            </div>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                className="library-row"
                onClick={() => {
                  onSelectAttachment(item)
                  onClose()
                }}
              >
                {item.file_kind === 'image' && item.image_data_url ? (
                  <img
                    src={item.image_data_url}
                    alt={item.filename}
                    className="library-thumb"
                  />
                ) : (
                  <span className="library-doc-icon">📄</span>
                )}
                <div className="library-meta">
                  <strong className="truncate-text">{item.filename}</strong>
                  <small className="truncate-text">
                    {formatSize(item.file_size)} • From "{item.conversation_title}"
                  </small>
                </div>
                <span className="library-use-pill">Attach</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
