import { useEffect, useRef } from 'react'
import type { SettingsTab, UserSettingsItem } from '../types'

type UserMenuProps = {
  settings: UserSettingsItem
  initials: string
  onClose: () => void
  onOpenTab: (tab: SettingsTab) => void
  onLogout: () => void
}

export function UserMenu({
  settings,
  initials,
  onClose,
  onOpenTab,
  onLogout,
}: UserMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null)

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

  return (
    <div
      ref={menuRef}
      className="user-popover-menu"
      role="menu"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="user-popover-header"
        onClick={() => {
          onOpenTab('profile')
          onClose()
        }}
      >
        <div
          className="user-avatar small"
          style={{ backgroundColor: settings.avatar_color }}
        >
          {initials}
        </div>
        <div className="user-popover-meta">
          <strong className="truncate-text">{settings.display_name}</strong>
          <span className="truncate-text">
            {settings.email ? `${settings.email} · ${settings.plan}` : settings.plan}
          </span>
        </div>
        <span className="user-menu-chevron">›</span>
      </button>

      <div className="context-menu-divider" />

      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onOpenTab('personalization')
          onClose()
        }}
      >
        <span className="menu-icon">⏱️</span>
        <span>Personalization</span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onOpenTab('profile')
          onClose()
        }}
      >
        <span className="menu-icon">👤</span>
        <span>Profile</span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onOpenTab('settings')
          onClose()
        }}
      >
        <span className="menu-icon">⚙️</span>
        <span>Settings</span>
      </button>

      <div className="context-menu-divider" />

      <button
        type="button"
        className="context-menu-item"
        onClick={() => {
          onOpenTab('help')
          onClose()
        }}
      >
        <span className="menu-icon">🛟</span>
        <span>Help</span>
        <span className="user-menu-chevron">›</span>
      </button>

      <button
        type="button"
        className="context-menu-item danger"
        onClick={() => {
          onClose()
          onLogout()
        }}
      >
        <span className="menu-icon">🚪</span>
        <span>Log out</span>
      </button>
    </div>
  )
}
