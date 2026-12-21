import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChatMode } from '../types'

type PlusMenuProps = {
  isOpen: boolean
  activeMode: ChatMode | null
  onToggleOpen: () => void
  onClose: () => void
  onUploadFiles: () => void
  onOpenLibrary: () => void
  onSelectMode: (mode: ChatMode) => void
  onOpenSketch: () => void
}

type MenuActionItem = {
  id: string
  icon: string
  label: string
  subtitle: string
  shortcut?: string
  mode?: ChatMode
  onRun: () => void
}

export function PlusMenu({
  isOpen,
  activeMode,
  onToggleOpen,
  onClose,
  onUploadFiles,
  onOpenLibrary,
  onSelectMode,
  onOpenSketch,
}: PlusMenuProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const [searchQuery, setSearchQuery] = useState('')

  useEffect(() => {
    if (!isOpen) return

    const handlePointerDown = (event: MouseEvent) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        onClose()
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  const items: MenuActionItem[] = useMemo(
    () => [
      {
        id: 'upload',
        icon: '📎',
        label: 'Add photos & files',
        subtitle: 'Upload from computer',
        shortcut: 'Ctrl+U',
        onRun: onUploadFiles,
      },
      {
        id: 'library',
        icon: '🗂️',
        label: 'Add from library',
        subtitle: 'Browse and search your files',
        onRun: onOpenLibrary,
      },
      {
        id: 'create_image',
        icon: '🖼️',
        label: 'Create image',
        subtitle: 'Visualize anything',
        mode: 'create_image',
        onRun: () => onSelectMode('create_image'),
      },
      {
        id: 'web_search',
        icon: '🌐',
        label: 'Web search',
        subtitle: 'Find real-time news and info',
        mode: 'web_search',
        onRun: () => onSelectMode('web_search'),
      },
      {
        id: 'deep_research',
        icon: '🔭',
        label: 'Deep research',
        subtitle: 'Get a detailed report',
        mode: 'deep_research',
        onRun: () => onSelectMode('deep_research'),
      },
      {
        id: 'sketch',
        icon: '〰️',
        label: 'Sketch',
        subtitle: 'Draw and attach an image',
        onRun: onOpenSketch,
      },
      {
        id: 'think',
        icon: '🧠',
        label: 'Thinking',
        subtitle: 'For detailed answers',
        mode: 'think',
        onRun: () => onSelectMode('think'),
      },
    ],
    [onOpenLibrary, onOpenSketch, onSelectMode, onUploadFiles]
  )

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
    )
  }, [items, searchQuery])

  const handleToggle = () => {
    if (!isOpen) {
      setSearchQuery('')
    }
    onToggleOpen()
  }

  return (
    <div ref={wrapperRef} className="plus-menu-anchor">
      {/* Hover Tooltip matching screenshot ("Add files and more @") */}
      {!isOpen && (
        <div className="plus-hover-tooltip" role="tooltip">
          <span>Add files and more</span>
          <span className="tooltip-at-badge">@</span>
        </div>
      )}

      <button
        type="button"
        className={`composer-plus-btn ${isOpen ? 'open' : ''}`}
        aria-label="Add files and more"
        aria-expanded={isOpen}
        onClick={handleToggle}
      >
        +
      </button>

      {isOpen && (
        <div className="plus-popover-menu" role="menu">
          <div className="plus-popover-list">
            {filteredItems.length === 0 ? (
              <div className="plus-popover-empty">No matching options</div>
            ) : (
              filteredItems.map((item) => {
                const isSelected = Boolean(item.mode && activeMode === item.mode)
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    className={`plus-popover-item ${
                      isSelected ? 'selected' : ''
                    }`}
                    onClick={() => {
                      item.onRun()
                      onClose()
                    }}
                  >
                    <span className="plus-item-icon">{item.icon}</span>
                    <span className="plus-item-label">{item.label}</span>
                    <span className="plus-item-subtitle">{item.subtitle}</span>
                    {item.shortcut && (
                      <span className="plus-item-shortcut">{item.shortcut}</span>
                    )}
                    {isSelected && <span className="plus-item-check">✓</span>}
                  </button>
                )
              })
            )}
          </div>

          <div className="plus-popover-search-wrap">
            <input
              ref={searchInputRef}
              type="text"
              className="plus-popover-search"
              placeholder="Type to search tools & files"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filteredItems.length > 0) {
                  e.preventDefault()
                  filteredItems[0].onRun()
                  onClose()
                }
              }}
            />
          </div>
        </div>
      )}
    </div>
  )
}
