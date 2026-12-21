import { useEffect, useRef, useState } from 'react'
import type { ConversationItem, ProjectItem } from '../types'

type ConversationMenuProps = {
  conversation: ConversationItem
  projects: ProjectItem[]
  anchorRect: DOMRect
  onClose: () => void
  onTogglePin: (conversation: ConversationItem) => void
  onStartRename: (conversation: ConversationItem) => void
  onCopyLink: (conversation: ConversationItem) => void
  onMoveToProject: (conversation: ConversationItem, projectId: string) => void
  onRemoveFromProject: (conversation: ConversationItem) => void
  onCreateProjectForConversation: (conversation: ConversationItem) => void
  onToggleArchive: (conversation: ConversationItem) => void
  onRequestDelete: (conversation: ConversationItem) => void
}

export function ConversationMenu({
  conversation,
  projects,
  anchorRect,
  onClose,
  onTogglePin,
  onStartRename,
  onCopyLink,
  onMoveToProject,
  onRemoveFromProject,
  onCreateProjectForConversation,
  onToggleArchive,
  onRequestDelete,
}: ConversationMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [showProjects, setShowProjects] = useState(false)

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node)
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
  }, [onClose])

  const menuWidth = 236
  const estimatedHeight = showProjects ? 420 : 320
  const left = Math.min(
    Math.max(8, anchorRect.left),
    window.innerWidth - menuWidth - 12
  )
  const openUpwards = anchorRect.bottom + estimatedHeight > window.innerHeight - 12
  const top = openUpwards
    ? Math.max(12, anchorRect.top - estimatedHeight + 30)
    : Math.min(anchorRect.bottom + 6, window.innerHeight - estimatedHeight - 12)

  return (
    <div
      ref={menuRef}
      className="context-menu"
      style={{ top: `${top}px`, left: `${left}px`, width: `${menuWidth}px` }}
      role="menu"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onTogglePin(conversation)
          onClose()
        }}
      >
        <span className="menu-icon">📌</span>
        <span>{conversation.is_pinned ? 'Unpin' : 'Pin'}</span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onStartRename(conversation)
          onClose()
        }}
      >
        <span className="menu-icon">✏️</span>
        <span>Rename</span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onCopyLink(conversation)
          onClose()
        }}
      >
        <span className="menu-icon">🔗</span>
        <span>Copy link</span>
      </button>

      <div className="context-menu-divider" />

      <button
        type="button"
        className="context-menu-item has-submenu"
        onClick={() => setShowProjects((prev) => !prev)}
      >
        <span className="menu-icon">📁</span>
        <span>Move to project</span>
        <span className="submenu-chevron">{showProjects ? '▾' : '▸'}</span>
      </button>

      {showProjects && (
        <div className="context-submenu">
          {projects.length === 0 ? (
            <div className="context-submenu-empty">No projects yet</div>
          ) : (
            projects.map((project) => {
              const isCurrent = conversation.project_id === project.id
              return (
                <button
                  key={project.id}
                  type="button"
                  className={`context-menu-item submenu-item ${
                    isCurrent ? 'current' : ''
                  }`}
                  disabled={isCurrent}
                  onClick={() => {
                    onMoveToProject(conversation, project.id)
                    onClose()
                  }}
                >
                  <span className="menu-icon">{isCurrent ? '✓' : '📂'}</span>
                  <span className="truncate-text">{project.name}</span>
                </button>
              )
            })
          )}
          <button
            type="button"
            className="context-menu-item submenu-item create-project-inline"
            onClick={() => {
              onCreateProjectForConversation(conversation)
              onClose()
            }}
          >
            <span className="menu-icon">+</span>
            <span>New project</span>
          </button>
        </div>
      )}

      {conversation.project_id && (
        <button
          type="button"
          className="context-menu-item"
          onClick={() => {
            onRemoveFromProject(conversation)
            onClose()
          }}
        >
          <span className="menu-icon">📤</span>
          <span>Remove from project</span>
        </button>
      )}

      <div className="context-menu-divider" />

      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onToggleArchive(conversation)
          onClose()
        }}
      >
        <span className="menu-icon">🗄️</span>
        <span>{conversation.is_closed ? 'Unarchive' : 'Archive'}</span>
      </button>

      <button
        type="button"
        className="context-menu-item danger"
        onClick={() => {
          onRequestDelete(conversation)
          onClose()
        }}
      >
        <span className="menu-icon">🗑️</span>
        <span>Delete</span>
      </button>
    </div>
  )
}
