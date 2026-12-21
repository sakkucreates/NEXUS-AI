import { useState } from 'react'
import type { SettingsTab, UserSettingsItem } from '../types'

type SettingsModalProps = {
  initialTab: SettingsTab
  settings: UserSettingsItem
  archivedCount: number
  onClose: () => void
  onSaveSettings: (
    patch: Partial<Omit<UserSettingsItem, 'id' | 'updated_at'>>
  ) => Promise<void>
  onExportData: () => Promise<void>
  onClearArchived: () => Promise<void>
}

const AVATAR_COLORS = [
  '#6d4acb',
  '#2563eb',
  '#059669',
  '#d97706',
  '#db2777',
  '#475569',
]

const TABS: { id: SettingsTab; icon: string; label: string }[] = [
  { id: 'personalization', icon: '⏱️', label: 'Personalization' },
  { id: 'profile', icon: '👤', label: 'Profile' },
  { id: 'settings', icon: '⚙️', label: 'Settings' },
  { id: 'plan', icon: '✦', label: 'Plan & Upgrade' },
  { id: 'help', icon: '🛟', label: 'Help' },
]

export function SettingsModal({
  initialTab,
  settings,
  archivedCount,
  onClose,
  onSaveSettings,
  onExportData,
  onClearArchived,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab)
  const [saving, setSaving] = useState(false)

  // Profile fields
  const [displayName, setDisplayName] = useState(settings.display_name)
  const [email, setEmail] = useState(settings.email ?? '')
  const [workspaceLabel, setWorkspaceLabel] = useState(settings.workspace_label)
  const [avatarColor, setAvatarColor] = useState(settings.avatar_color)

  // Personalization fields
  const [responseStyle, setResponseStyle] = useState(settings.response_style)
  const [aboutUser, setAboutUser] = useState(settings.about_user ?? '')
  const [customInstructions, setCustomInstructions] = useState(
    settings.custom_instructions ?? ''
  )

  // App & Model settings
  const [theme, setTheme] = useState(settings.theme)
  const [defaultModel, setDefaultModel] = useState(settings.default_model)
  const [temperature, setTemperature] = useState(settings.temperature)
  const [autoTitle, setAutoTitle] = useState(settings.auto_title)
  const [plan, setPlan] = useState(settings.plan)

  const handleSave = async (
    patch: Partial<Omit<UserSettingsItem, 'id' | 'updated_at'>>
  ) => {
    setSaving(true)
    try {
      await onSaveSettings(patch)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card settings-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-modal-header">
          <h3>Workspace Settings</h3>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="settings-layout">
          <aside className="settings-tabs-nav">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`settings-tab-btn ${
                  activeTab === tab.id ? 'active' : ''
                }`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </aside>

          <div className="settings-tab-content">
            {activeTab === 'profile' && (
              <div className="settings-section">
                <h4>Profile</h4>
                <label className="settings-label">
                  Display Name
                  <input
                    type="text"
                    className="modal-input"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your name"
                  />
                </label>

                <label className="settings-label">
                  Email (optional)
                  <input
                    type="email"
                    className="modal-input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                  />
                </label>

                <label className="settings-label">
                  Workspace Subtitle
                  <input
                    type="text"
                    className="modal-input"
                    value={workspaceLabel}
                    onChange={(e) => setWorkspaceLabel(e.target.value)}
                    placeholder="Personal Workspace"
                  />
                </label>

                <div className="settings-label">
                  Avatar Color
                  <div className="avatar-color-row">
                    {AVATAR_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`sketch-swatch ${
                          avatarColor === color ? 'active' : ''
                        }`}
                        style={{ backgroundColor: color }}
                        onClick={() => setAvatarColor(color)}
                        aria-label={`Avatar color ${color}`}
                      />
                    ))}
                  </div>
                </div>

                <div className="settings-save-row">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={saving || !displayName.trim()}
                    onClick={() =>
                      handleSave({
                        display_name: displayName.trim(),
                        email: email.trim() || null,
                        workspace_label:
                          workspaceLabel.trim() || 'Personal Workspace',
                        avatar_color: avatarColor,
                      })
                    }
                  >
                    {saving ? 'Saving...' : 'Save Profile'}
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'personalization' && (
              <div className="settings-section">
                <h4>Personalization</h4>
                <p className="settings-hint">
                  These preferences are injected into every chat so NEXUS AI
                  adapts to you automatically.
                </p>

                <label className="settings-label">
                  Response Style
                  <select
                    className="modal-input"
                    value={responseStyle}
                    onChange={(e) => setResponseStyle(e.target.value)}
                  >
                    <option value="Balanced">Balanced (Default)</option>
                    <option value="Concise">Concise & Direct</option>
                    <option value="Detailed">Detailed & Thorough</option>
                    <option value="Friendly">Friendly & Conversational</option>
                    <option value="Technical">Technical & Code-Focused</option>
                  </select>
                </label>

                <label className="settings-label">
                  What should NEXUS AI know about you?
                  <textarea
                    className="modal-textarea"
                    rows={3}
                    value={aboutUser}
                    onChange={(e) => setAboutUser(e.target.value)}
                    placeholder="e.g. Full-stack developer working with FastAPI, React, and LangChain..."
                  />
                </label>

                <label className="settings-label">
                  How would you like NEXUS AI to respond?
                  <textarea
                    className="modal-textarea"
                    rows={3}
                    value={customInstructions}
                    onChange={(e) => setCustomInstructions(e.target.value)}
                    placeholder="e.g. Use clear bullet points, explain trade-offs, and keep examples practical..."
                  />
                </label>

                <div className="settings-save-row">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={saving}
                    onClick={() =>
                      handleSave({
                        response_style: responseStyle,
                        about_user: aboutUser.trim() || null,
                        custom_instructions: customInstructions.trim() || null,
                      })
                    }
                  >
                    {saving ? 'Saving...' : 'Save Personalization'}
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'settings' && (
              <div className="settings-section">
                <h4>General & AI Settings</h4>

                <label className="settings-label">
                  Appearance Theme
                  <select
                    className="modal-input"
                    value={theme}
                    onChange={(e) => setTheme(e.target.value)}
                  >
                    <option value="midnight">Midnight Slate (Default)</option>
                    <option value="obsidian">Obsidian Dark</option>
                    <option value="indigo">Deep Indigo</option>
                  </select>
                </label>

                <label className="settings-label">
                  Default Chat Model (Groq)
                  <select
                    className="modal-input"
                    value={defaultModel}
                    onChange={(e) => setDefaultModel(e.target.value)}
                  >
                    <option value="openai/gpt-oss-20b">
                      openai/gpt-oss-20b (Fast)
                    </option>
                    <option value="openai/gpt-oss-120b">
                      openai/gpt-oss-120b (High Reasoning)
                    </option>
                    <option value="qwen/qwen3.8-27b">
                      qwen/qwen3.8-27b (Multimodal Vision)
                    </option>
                  </select>
                </label>

                <label className="settings-label">
                  Creativity (Temperature: {temperature.toFixed(1)})
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.1}
                    value={temperature}
                    onChange={(e) => setTemperature(Number(e.target.value))}
                  />
                </label>

                <label className="settings-checkbox-row">
                  <input
                    type="checkbox"
                    checked={autoTitle}
                    onChange={(e) => setAutoTitle(e.target.checked)}
                  />
                  <span>Auto-generate smart titles for new chats</span>
                </label>

                <div className="settings-save-row">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={saving}
                    onClick={() =>
                      handleSave({
                        theme,
                        default_model: defaultModel,
                        temperature,
                        auto_title: autoTitle,
                      })
                    }
                  >
                    {saving ? 'Saving...' : 'Save Settings'}
                  </button>
                </div>

                <div className="settings-divider" />

                <h4>Data Controls</h4>
                <div className="settings-data-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={onExportData}
                  >
                    Export All Chats (JSON)
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={archivedCount === 0}
                    onClick={onClearArchived}
                  >
                    Clear Archived ({archivedCount})
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'plan' && (
              <div className="settings-section">
                <h4>Workspace Plan</h4>
                <p className="settings-hint">
                  NEXUS AI is running locally with your Groq API key and SQLite
                  persistence.
                </p>

                <div className="plan-cards-grid">
                  <div
                    className={`plan-card ${plan === 'Free' ? 'current' : ''}`}
                  >
                    <strong>Free (Local)</strong>
                    <p>Standard workspace with Groq chat, projects & uploads.</p>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={plan === 'Free' || saving}
                      onClick={() => {
                        setPlan('Free')
                        handleSave({ plan: 'Free' })
                      }}
                    >
                      {plan === 'Free' ? 'Current Plan' : 'Switch to Free'}
                    </button>
                  </div>

                  <div
                    className={`plan-card ${
                      plan === 'Pro Workspace' ? 'current' : ''
                    }`}
                  >
                    <strong>Pro Workspace</strong>
                    <p>
                      Sets 120B reasoning model as default + Pro badge in
                      sidebar.
                    </p>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={plan === 'Pro Workspace' || saving}
                      onClick={() => {
                        setPlan('Pro Workspace')
                        setDefaultModel('openai/gpt-oss-120b')
                        handleSave({
                          plan: 'Pro Workspace',
                          default_model: 'openai/gpt-oss-120b',
                        })
                      }}
                    >
                      {plan === 'Pro Workspace'
                        ? 'Current Plan'
                        : 'Enable Pro Workspace'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'help' && (
              <div className="settings-section">
                <h4>Help & Keyboard Shortcuts</h4>
                <div className="help-shortcuts-list">
                  <div className="shortcut-row">
                    <span>Send message</span>
                    <kbd>Enter</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>New line</span>
                    <kbd>Shift + Enter</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Upload files / PDFs / images</span>
                    <kbd>Ctrl + U</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Paste screenshot directly</span>
                    <kbd>Ctrl + V</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Open tools & modes menu</span>
                    <kbd>@</kbd>
                  </div>
                </div>

                <div className="settings-divider" />

                <h4>Supported Formats & Capabilities</h4>
                <p className="settings-hint">
                  Images (PNG, JPG, WEBP, GIF), PDFs, Word (.docx), Excel
                  (.xlsx), CSV, Markdown, JSON, and source code files up to 10 MB
                  each, plus live Web Search, Deep Research, Sketchpad, and SVG
                  visual creation.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
