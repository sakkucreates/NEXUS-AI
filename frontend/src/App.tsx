import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import './App.css'
import {
  ApiError,
  clearArchivedConversationsApi,
  createProjectApi,
  deleteConversationApi,
  deleteProjectApi,
  exportWorkspaceDataApi,
  fetchConversationMessages,
  fetchConversationsList,
  fetchCurrentUserApi,
  fetchProjectsList,
  fetchUserSettings,
  getStoredAuthToken,
  logoutAccountApi,
  sendChatMessage,
  sendChatWithFiles,
  setStoredAuthToken,
  updateConversationApi,
  updateProjectApi,
  updateUserSettingsApi,
} from './api'
import { AuthScreen } from './components/AuthScreen'
import { ConversationMenu } from './components/ConversationMenu'
import { LibraryModal } from './components/LibraryModal'
import { PlusMenu } from './components/PlusMenu'
import { SettingsModal } from './components/SettingsModal'
import { SketchModal } from './components/SketchModal'
import { UserMenu } from './components/UserMenu'
import type {
  AttachmentItem,
  AuthResponse,
  AuthUser,
  ChatMessage,
  ChatMode,
  ConversationItem,
  LibraryAttachmentItem,
  ProjectItem,
  SettingsTab,
  UserSettingsItem,
} from './types'

function convStorageKey(userId: string | null | undefined): string {
  return userId ? `nexus_conversation_id_${userId}` : 'nexus_conversation_id'
}

const DEFAULT_USER_SETTINGS: UserSettingsItem = {
  id: 'default',
  display_name: 'NEXUS User',
  email: null,
  workspace_label: 'Personal Workspace',
  avatar_color: '#6d4acb',
  plan: 'Free',
  theme: 'midnight',
  response_style: 'Balanced',
  about_user: null,
  custom_instructions: null,
  default_model: 'openai/gpt-oss-20b',
  temperature: 0.3,
  auto_title: true,
  updated_at: '',
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'N'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

const MAX_FILES = 5
const MAX_FILE_BYTES = 10 * 1024 * 1024
const ACCEPTED_FILE_TYPES =
  'image/*,.pdf,.docx,.xlsx,.xlsm,.csv,.txt,.md,.json,.py,.js,.ts,.tsx,.jsx,.html,.css,.sql,.log,.yaml,.yml,.xml'

const MODE_LABELS: Record<ChatMode, { icon: string; label: string; placeholder: string }> = {
  think: {
    icon: '🧠',
    label: 'Think',
    placeholder: 'Ask a question for detailed reasoning...',
  },
  web_search: {
    icon: '🌐',
    label: 'Search',
    placeholder: 'Search real-time news & web info...',
  },
  deep_research: {
    icon: '🔭',
    label: 'Deep research',
    placeholder: 'Enter a topic for a detailed report...',
  },
  create_image: {
    icon: '🖼️',
    label: 'Create image',
    placeholder: 'Describe an illustration or diagram...',
  },
}

type StagedFile =
  | {
      id: string
      source: 'local'
      file: File
      filename: string
      fileSize: number
      previewUrl: string | null
      isImage: boolean
    }
  | {
      id: string
      source: 'library'
      libraryId: string
      filename: string
      fileSize: number
      previewUrl: string | null
      isImage: boolean
    }

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

type OpenMenuState = {
  conversation: ConversationItem
  anchorRect: DOMRect
} | null

type ProjectModalState =
  | { mode: 'create'; assignConversation?: ConversationItem }
  | { mode: 'edit'; project: ProjectItem }
  | null

type DeleteTarget =
  | { type: 'conversation'; conversation: ConversationItem }
  | { type: 'project'; project: ProjectItem }
  | null

function App() {
  const [message, setMessage] = useState('')
  const [conversations, setConversations] = useState<ConversationItem[]>([])
  const [projects, setProjects] = useState<ProjectItem[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])

  const [conversationId, setConversationId] = useState<string | null>(null)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)
  const [authReady, setAuthReady] = useState(false)

  const [newChatProjectId, setNewChatProjectId] = useState<string | null>(null)
  const [expandedProjects, setExpandedProjects] = useState<
    Record<string, boolean>
  >({})
  const [showArchived, setShowArchived] = useState(false)
  const [isTyping, setIsTyping] = useState(false)

  // Menus, modals, and toast feedback
  const [openMenu, setOpenMenu] = useState<OpenMenuState>(null)
  const [openProjectMenuId, setOpenProjectMenuId] = useState<string | null>(
    null
  )
  const [renameTarget, setRenameTarget] = useState<ConversationItem | null>(
    null
  )
  const [renameValue, setRenameValue] = useState('')
  const [projectModal, setProjectModal] = useState<ProjectModalState>(null)
  const [projectNameInput, setProjectNameInput] = useState('')
  const [projectDescInput, setProjectDescInput] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const [activeMode, setActiveMode] = useState<ChatMode | null>(null)
  const [plusMenuOpen, setPlusMenuOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [sketchOpen, setSketchOpen] = useState(false)
  const [userSettings, setUserSettings] = useState<UserSettingsItem>(
    DEFAULT_USER_SETTINGS
  )
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [settingsModalTab, setSettingsModalTab] = useState<SettingsTab | null>(
    null
  )
  const [previewImage, setPreviewImage] = useState<{
    url: string
    name: string
  } | null>(null)

  const bottomRef = useRef<HTMLDivElement | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const docFileInputRef = useRef<HTMLInputElement | null>(null)
  const stagedFilesRef = useRef<StagedFile[]>([])

  useEffect(() => {
    stagedFilesRef.current = stagedFiles
  }, [stagedFiles])

  useEffect(() => {
    return () => {
      for (const item of stagedFilesRef.current) {
        if (item.source === 'local' && item.previewUrl) {
          URL.revokeObjectURL(item.previewUrl)
        }
      }
    }
  }, [])

  useEffect(() => {
    const handleGlobalKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'u') {
        event.preventDefault()
        docFileInputRef.current?.click()
      }
    }
    document.addEventListener('keydown', handleGlobalKey)
    return () => document.removeEventListener('keydown', handleGlobalKey)
  }, [])

  const showToast = useCallback((text: string) => {
    setToast(text)
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
    }, 2600)
  }, [])

  const projectMap = useMemo(() => {
    const map = new Map<string, ProjectItem>()
    for (const p of projects) {
      map.set(p.id, p)
    }
    return map
  }, [projects])

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === conversationId) ?? null,
    [conversations, conversationId]
  )

  const activeConversations = useMemo(
    () => conversations.filter((c) => !c.is_closed),
    [conversations]
  )

  const archivedConversations = useMemo(
    () => conversations.filter((c) => c.is_closed),
    [conversations]
  )

  const refreshAllLists = useCallback(async () => {
    try {
      const [convList, projList] = await Promise.all([
        fetchConversationsList(),
        fetchProjectsList(),
      ])
      setConversations(convList)
      setProjects(projList)
    } catch (error) {
      console.error('Data loading error:', error)
    }
  }, [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isTyping])

  useEffect(() => {
    const handleOutsideClick = () => setOpenProjectMenuId(null)
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  const loadUserWorkspace = useCallback(async (userId: string) => {
    setExpandedProjects({})
    setShowArchived(false)
    setActiveMode(null)
    setNewChatProjectId(null)

    const [convList, projList, loadedSettings] = await Promise.all([
      fetchConversationsList(),
      fetchProjectsList(),
      fetchUserSettings(),
    ])
    setConversations(convList)
    setProjects(projList)
    setUserSettings(loadedSettings)

    const urlConv = new URLSearchParams(window.location.search).get(
      'conversation'
    )
    const initialId = urlConv || localStorage.getItem(convStorageKey(userId))
    if (!initialId) {
      setConversationId(null)
      setMessages([])
      return
    }

    try {
      const loadedMessages = await fetchConversationMessages(initialId)
      setConversationId(initialId)
      setMessages(loadedMessages)
      localStorage.setItem(convStorageKey(userId), initialId)
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        localStorage.removeItem(convStorageKey(userId))
        setConversationId(null)
        setMessages([])
      } else {
        console.error('Conversation history error:', error)
      }
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    const bootstrapAuth = async () => {
      const token = getStoredAuthToken()
      if (!token) {
        if (!cancelled) setAuthReady(true)
        return
      }

      try {
        const user = await fetchCurrentUserApi()
        if (cancelled) return
        setCurrentUser(user)
        await loadUserWorkspace(user.id)
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          setStoredAuthToken(null)
        } else {
          console.error('Initial auth bootstrap error:', error)
        }
      } finally {
        if (!cancelled) setAuthReady(true)
      }
    }

    bootstrapAuth()
    return () => {
      cancelled = true
    }
  }, [loadUserWorkspace])

  const handleSelectConversation = async (selectedId: string) => {
    try {
      const loadedMessages = await fetchConversationMessages(selectedId)
      setMessages(loadedMessages)
      setConversationId(selectedId)
      setNewChatProjectId(null)
      localStorage.setItem(convStorageKey(currentUser?.id), selectedId)
      await refreshAllLists()
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        if (conversationId === selectedId) {
          localStorage.removeItem(convStorageKey(currentUser?.id))
          setConversationId(null)
          setMessages([])
        }
        await refreshAllLists()
        showToast('Conversation no longer exists')
        return
      }
      console.error('Conversation selection error:', error)
      showToast('Could not load conversation')
    }
  }

  const clearStagedFiles = useCallback(() => {
    setStagedFiles((prev) => {
      for (const item of prev) {
        if (item.source === 'local' && item.previewUrl) {
          URL.revokeObjectURL(item.previewUrl)
        }
      }
      return []
    })
  }, [])

  const removeStagedFile = useCallback((id: string) => {
    setStagedFiles((prev) => {
      const target = prev.find((f) => f.id === id)
      if (target?.source === 'local' && target.previewUrl) {
        URL.revokeObjectURL(target.previewUrl)
      }
      return prev.filter((f) => f.id !== id)
    })
  }, [])

  const addFilesToStage = useCallback(
    (incoming: FileList | File[]) => {
      const filesArray = Array.from(incoming)
      if (filesArray.length === 0) return

      setStagedFiles((prev) => {
        const next = [...prev]
        for (const file of filesArray) {
          if (next.length >= MAX_FILES) {
            showToast(`You can attach up to ${MAX_FILES} files per message`)
            break
          }
          if (file.size > MAX_FILE_BYTES) {
            showToast(`"${file.name}" exceeds the 10 MB limit`)
            continue
          }
          const isImage = file.type.startsWith('image/')
          next.push({
            id: `${file.name}-${file.size}-${crypto.randomUUID()}`,
            source: 'local',
            file,
            filename: file.name,
            fileSize: file.size,
            isImage,
            previewUrl: isImage ? URL.createObjectURL(file) : null,
          })
        }
        return next
      })
    },
    [showToast]
  )

  const addLibraryAttachmentToStage = useCallback(
    (item: LibraryAttachmentItem) => {
      setStagedFiles((prev) => {
        if (prev.length >= MAX_FILES) {
          showToast(`You can attach up to ${MAX_FILES} files per message`)
          return prev
        }
        if (prev.some((s) => s.source === 'library' && s.libraryId === item.id)) {
          return prev
        }
        return [
          ...prev,
          {
            id: `lib-${item.id}-${crypto.randomUUID()}`,
            source: 'library',
            libraryId: item.id,
            filename: item.filename,
            fileSize: item.file_size,
            isImage: item.file_kind === 'image',
            previewUrl: item.image_data_url ?? null,
          },
        ]
      })
      showToast(`Attached "${item.filename}" from library`)
    },
    [showToast]
  )

  const handleToggleMode = useCallback((mode: ChatMode) => {
    setActiveMode((prev) => (prev === mode ? null : mode))
  }, [])

  const handleNewChat = (projectId: string | null = null) => {
    setMessages([])
    setConversationId(null)
    setNewChatProjectId(projectId)
    clearStagedFiles()
    localStorage.removeItem(convStorageKey(currentUser?.id))
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname)
    }
  }

  const handleSend = async () => {
    const trimmedMessage = message.trim()
    if ((!trimmedMessage && stagedFiles.length === 0) || isTyping) return

    const filesToSend = stagedFiles
      .filter((s): s is Extract<StagedFile, { source: 'local' }> => s.source === 'local')
      .map((s) => s.file)
    const libraryIds = stagedFiles
      .filter((s): s is Extract<StagedFile, { source: 'library' }> => s.source === 'library')
      .map((s) => s.libraryId)

    const optimisticAttachments: AttachmentItem[] = stagedFiles.map((s) => ({
      id: s.id,
      filename: s.filename,
      content_type: s.source === 'local' ? s.file.type || 'application/octet-stream' : 'application/octet-stream',
      file_kind: s.isImage ? 'image' : 'document',
      file_size: s.fileSize,
      image_data_url: s.previewUrl,
    }))
    const localUrlsToRevoke = stagedFiles
      .filter((s) => s.source === 'local' && s.previewUrl)
      .map((s) => s.previewUrl!)

    const displayMessage =
      trimmedMessage || 'Please analyze the attached file(s).'
    const isNewConversation = conversationId === null
    const selectedMode = activeMode

    setMessages((prev) => [
      ...prev,
      {
        role: 'user',
        content: displayMessage,
        attachments: optimisticAttachments,
      },
    ])
    setMessage('')
    setStagedFiles([])
    setIsTyping(true)

    try {
      const data =
        filesToSend.length > 0
          ? await sendChatWithFiles({
              message: trimmedMessage,
              conversation_id: conversationId,
              project_id: isNewConversation ? newChatProjectId : undefined,
              mode: selectedMode,
              attachment_ids: libraryIds,
              files: filesToSend,
            })
          : await sendChatMessage({
              message: trimmedMessage,
              conversation_id: conversationId,
              project_id: isNewConversation ? newChatProjectId : undefined,
              mode: selectedMode,
              attachment_ids: libraryIds,
            })

      for (const url of localUrlsToRevoke) {
        URL.revokeObjectURL(url)
      }

      setConversationId(data.conversation_id)
      setNewChatProjectId(null)
      localStorage.setItem(convStorageKey(currentUser?.id), data.conversation_id)

      setMessages((prev) => {
        const updated = [...prev]
        if (data.attachments.length > 0 && updated.length > 0) {
          const lastIdx = updated.length - 1
          updated[lastIdx] = {
            ...updated[lastIdx],
            attachments: data.attachments,
          }
        }
        updated.push({
          role: 'assistant',
          content: data.response,
          attachments: data.assistant_attachments,
        })
        return updated
      })

      if (isNewConversation) {
        await refreshAllLists()
      }
    } catch (error) {
      console.error('Chat API Error:', error)
      const errText =
        error instanceof ApiError
          ? error.message
          : 'Sorry, something went wrong. Please try again.'
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: errText,
        },
      ])
    } finally {
      setIsTyping(false)
    }
  }

  // ===== Conversation Menu Actions =====

  const handleTogglePin = async (conv: ConversationItem) => {
    try {
      await updateConversationApi(conv.id, { is_pinned: !conv.is_pinned })
      await refreshAllLists()
      showToast(conv.is_pinned ? 'Conversation unpinned' : 'Conversation pinned')
    } catch (error) {
      console.error('Pin error:', error)
      showToast('Failed to update pin status')
    }
  }

  const handleOpenRename = (conv: ConversationItem) => {
    setRenameTarget(conv)
    setRenameValue(conv.title)
  }

  const handleSaveRename = async () => {
    if (!renameTarget) return
    const trimmed = renameValue.trim()
    if (!trimmed) {
      showToast('Title cannot be empty')
      return
    }
    try {
      await updateConversationApi(renameTarget.id, { title: trimmed })
      setRenameTarget(null)
      await refreshAllLists()
      showToast('Conversation renamed')
    } catch (error) {
      console.error('Rename error:', error)
      showToast('Failed to rename conversation')
    }
  }

  const handleCopyLink = async (conv: ConversationItem) => {
    const shareUrl = `${window.location.origin}/?conversation=${conv.id}`
    try {
      await navigator.clipboard.writeText(shareUrl)
      showToast('Link copied to clipboard')
    } catch {
      showToast(`Link: ${shareUrl}`)
    }
  }

  const handleMoveToProject = async (
    conv: ConversationItem,
    projectId: string
  ) => {
    try {
      await updateConversationApi(conv.id, { project_id: projectId })
      setExpandedProjects((prev) => ({ ...prev, [projectId]: true }))
      await refreshAllLists()
      const targetName = projectMap.get(projectId)?.name ?? 'project'
      showToast(`Moved to "${targetName}"`)
    } catch (error) {
      console.error('Move to project error:', error)
      showToast('Failed to move conversation')
    }
  }

  const handleRemoveFromProject = async (conv: ConversationItem) => {
    try {
      await updateConversationApi(conv.id, { project_id: null })
      await refreshAllLists()
      showToast('Removed from project')
    } catch (error) {
      console.error('Remove from project error:', error)
      showToast('Failed to remove from project')
    }
  }

  const handleToggleArchive = async (conv: ConversationItem) => {
    try {
      const nextClosed = !conv.is_closed
      await updateConversationApi(conv.id, { is_closed: nextClosed })
      await refreshAllLists()
      showToast(nextClosed ? 'Conversation archived' : 'Conversation unarchived')
    } catch (error) {
      console.error('Archive error:', error)
      showToast('Failed to update archive status')
    }
  }

  // ===== Project Actions =====

  const openCreateProjectModal = (assignConversation?: ConversationItem) => {
    setProjectNameInput('')
    setProjectDescInput('')
    setProjectModal({ mode: 'create', assignConversation })
  }

  const openEditProjectModal = (project: ProjectItem) => {
    setProjectNameInput(project.name)
    setProjectDescInput(project.description ?? '')
    setProjectModal({ mode: 'edit', project })
  }

  const handleSaveProjectModal = async () => {
    if (!projectModal) return
    const trimmedName = projectNameInput.trim()
    if (!trimmedName) {
      showToast('Project name cannot be empty')
      return
    }
    const desc = projectDescInput.trim() || null

    try {
      if (projectModal.mode === 'create') {
        const created = await createProjectApi({
          name: trimmedName,
          description: desc,
        })
        setExpandedProjects((prev) => ({ ...prev, [created.id]: true }))
        if (projectModal.assignConversation) {
          await updateConversationApi(projectModal.assignConversation.id, {
            project_id: created.id,
          })
          showToast(`Created "${created.name}" & moved chat`)
        } else {
          showToast(`Project "${created.name}" created`)
        }
      } else {
        await updateProjectApi(projectModal.project.id, {
          name: trimmedName,
          description: desc,
        })
        showToast('Project updated')
      }
      setProjectModal(null)
      await refreshAllLists()
    } catch (error) {
      console.error('Project save error:', error)
      showToast('Could not save project')
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    try {
      if (deleteTarget.type === 'conversation') {
        const deletedId = deleteTarget.conversation.id
        await deleteConversationApi(deletedId)
        if (conversationId === deletedId) {
          handleNewChat()
        }
        showToast('Conversation deleted')
      } else {
        const deletedProjId = deleteTarget.project.id
        await deleteProjectApi(deletedProjId)
        if (newChatProjectId === deletedProjId) {
          setNewChatProjectId(null)
        }
        showToast('Project deleted (chats kept)')
      }
      setDeleteTarget(null)
      await refreshAllLists()
    } catch (error) {
      console.error('Delete error:', error)
      showToast('Failed to delete item')
    }
  }

  const openConversationMenu = (
    event: React.MouseEvent<HTMLButtonElement>,
    conv: ConversationItem
  ) => {
    event.stopPropagation()
    const rect = event.currentTarget.getBoundingClientRect()
    setOpenProjectMenuId(null)
    setOpenMenu((prev) =>
      prev?.conversation.id === conv.id ? null : { conversation: conv, anchorRect: rect }
    )
  }

  const renderConversationRow = (
    conv: ConversationItem,
    options?: { showProjectBadge?: boolean; indented?: boolean }
  ) => {
    const isActive = conversationId === conv.id
    const isMenuOpen = openMenu?.conversation.id === conv.id
    const projectName = conv.project_id
      ? projectMap.get(conv.project_id)?.name
      : undefined

    return (
      <div
        key={`${options?.indented ? 'proj-' : 'recent-'}${conv.id}`}
        className={`nav-item conversation-item ${isActive ? 'active' : ''} ${
          isMenuOpen ? 'menu-open' : ''
        } ${options?.indented ? 'nested-item' : ''}`}
        onClick={() => handleSelectConversation(conv.id)}
      >
        <span className="conv-icon">{conv.is_closed ? '🗄️' : '💬'}</span>
        <div className="conv-text-group">
          <span className="conv-title" title={conv.title}>
            {conv.title}
          </span>
          {options?.showProjectBadge && projectName && (
            <span className="conv-project-pill">📁 {projectName}</span>
          )}
        </div>
        {conv.is_pinned && (
          <span className="pin-indicator" title="Pinned">
            📌
          </span>
        )}
        <button
          type="button"
          className="conv-menu-trigger"
          aria-label={`Options for ${conv.title}`}
          onClick={(e) => openConversationMenu(e, conv)}
        >
          ⋯
        </button>
      </div>
    )
  }

  const handleSaveUserSettings = async (
    patch: Partial<Omit<UserSettingsItem, 'id' | 'updated_at'>>
  ) => {
    try {
      const updated = await updateUserSettingsApi(patch)
      setUserSettings(updated)
      showToast('Settings saved')
    } catch (error) {
      console.error('Settings update error:', error)
      showToast('Could not save settings')
    }
  }

  const handleExportWorkspaceData = async () => {
    try {
      const payload = await exportWorkspaceDataApi()
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `nexus-ai-export-${new Date().toISOString().slice(0, 10)}.json`
      anchor.click()
      URL.revokeObjectURL(url)
      showToast('Workspace data exported')
    } catch (error) {
      console.error('Export error:', error)
      showToast('Failed to export data')
    }
  }

  const handleClearArchivedChats = async () => {
    try {
      const res = await clearArchivedConversationsApi()
      if (activeConversation?.is_closed) {
        handleNewChat()
      }
      await refreshAllLists()
      showToast(`Cleared ${res.deleted} archived chat(s)`)
    } catch (error) {
      console.error('Clear archived error:', error)
      showToast('Failed to clear archived chats')
    }
  }

  const handleAuthenticated = async (auth: AuthResponse) => {
    setStoredAuthToken(auth.access_token)
    setCurrentUser(auth.user)
    try {
      await loadUserWorkspace(auth.user.id)
    } catch (error) {
      console.error('Workspace load error:', error)
    }
    if (auth.claimed_legacy_chats > 0) {
      showToast(
        `Signed in & linked ${auth.claimed_legacy_chats} existing chat(s)`
      )
    } else {
      showToast(`Signed in as ${auth.user.email}`)
    }
  }

  const handleLogoutSession = async () => {
    await logoutAccountApi()
    setStoredAuthToken(null)
    setUserMenuOpen(false)
    setPlusMenuOpen(false)
    setOpenMenu(null)
    setOpenProjectMenuId(null)
    setSettingsModalTab(null)
    setRenameTarget(null)
    setProjectModal(null)
    setDeleteTarget(null)
    setLibraryOpen(false)
    setSketchOpen(false)
    setPreviewImage(null)
    setExpandedProjects({})
    setShowArchived(false)
    setActiveMode(null)
    setNewChatProjectId(null)
    clearStagedFiles()
    setMessage('')
    setConversationId(null)
    setMessages([])
    setConversations([])
    setProjects([])
    setUserSettings(DEFAULT_USER_SETTINGS)
    setCurrentUser(null)
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname)
    }
  }

  if (!authReady) {
    return (
      <div className="auth-screen">
        <div className="auth-loading">Loading NEXUS AI...</div>
      </div>
    )
  }

  if (!currentUser) {
    return (
      <>
        <AuthScreen onAuthenticated={handleAuthenticated} />
        {toast && <div className="toast-banner">{toast}</div>}
      </>
    )
  }

  const userInitials = getInitials(userSettings.display_name)
  const pendingProject = newChatProjectId
    ? projectMap.get(newChatProjectId)
    : undefined
  const activeConvProject = activeConversation?.project_id
    ? projectMap.get(activeConversation.project_id)
    : undefined

  return (
    <div className="nexus-app" data-theme={userSettings.theme}>
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <h2>
            NEXUS <span>AI</span>
          </h2>
          <p>Intelligence Platform</p>
        </div>

        <nav className="sidebar-nav">
          <p className="nav-heading">WORKSPACE</p>

          <div
            className={`nav-item ${
              conversationId === null && newChatProjectId === null
                ? 'active'
                : ''
            }`}
            onClick={() => handleNewChat(null)}
          >
            <span>💬</span> New Chat
          </div>

          {/* Projects Section */}
          <div className="nav-heading-row">
            <p className="nav-heading">PROJECTS</p>
            <button
              type="button"
              className="heading-action-btn"
              title="New Project"
              onClick={() => openCreateProjectModal()}
            >
              +
            </button>
          </div>

          {projects.length === 0 ? (
            <button
              type="button"
              className="empty-projects-hint"
              onClick={() => openCreateProjectModal()}
            >
              + Create a project
            </button>
          ) : (
            projects.map((project) => {
              const projectChats = activeConversations.filter(
                (c) => c.project_id === project.id
              )
              const isExpanded = Boolean(expandedProjects[project.id])
              const isProjectMenuOpen = openProjectMenuId === project.id

              return (
                <div key={project.id} className="project-group">
                  <div
                    className={`nav-item project-row ${
                      newChatProjectId === project.id ? 'active' : ''
                    }`}
                    onClick={() =>
                      setExpandedProjects((prev) => ({
                        ...prev,
                        [project.id]: !prev[project.id],
                      }))
                    }
                  >
                    <span className="project-caret">
                      {isExpanded ? '▾' : '▸'}
                    </span>
                    <span>📁</span>
                    <span className="conv-title" title={project.name}>
                      {project.name}
                    </span>
                    <span className="project-count">{projectChats.length}</span>
                    <button
                      type="button"
                      className="conv-menu-trigger"
                      aria-label={`Project options for ${project.name}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        setOpenMenu(null)
                        setOpenProjectMenuId((prev) =>
                          prev === project.id ? null : project.id
                        )
                      }}
                    >
                      ⋯
                    </button>

                    {isProjectMenuOpen && (
                      <div
                        className="project-inline-menu"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="context-menu-item"
                          onClick={() => {
                            setOpenProjectMenuId(null)
                            setExpandedProjects((prev) => ({
                              ...prev,
                              [project.id]: true,
                            }))
                            handleNewChat(project.id)
                          }}
                        >
                          <span className="menu-icon">💬</span>
                          <span>New chat here</span>
                        </button>
                        <button
                          type="button"
                          className="context-menu-item"
                          onClick={() => {
                            setOpenProjectMenuId(null)
                            openEditProjectModal(project)
                          }}
                        >
                          <span className="menu-icon">✏️</span>
                          <span>Rename project</span>
                        </button>
                        <button
                          type="button"
                          className="context-menu-item danger"
                          onClick={() => {
                            setOpenProjectMenuId(null)
                            setDeleteTarget({ type: 'project', project })
                          }}
                        >
                          <span className="menu-icon">🗑️</span>
                          <span>Delete project</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {isExpanded && (
                    <div className="project-children">
                      {projectChats.length === 0 ? (
                        <div className="project-empty-chats">
                          No chats in this project
                        </div>
                      ) : (
                        projectChats.map((conv) =>
                          renderConversationRow(conv, { indented: true })
                        )
                      )}
                    </div>
                  )}
                </div>
              )
            })
          )}

          {/* Recent Chats Section */}
          <p className="nav-heading">RECENT CHATS</p>

          {activeConversations.length === 0 ? (
            <div className="empty-chats-hint">
              No chats yet — start a conversation below
            </div>
          ) : (
            activeConversations.map((conversation) =>
              renderConversationRow(conversation, { showProjectBadge: true })
            )
          )}

          {/* Archived Chats Section */}
          {archivedConversations.length > 0 && (
            <>
              <button
                type="button"
                className="nav-heading archived-toggle"
                onClick={() => setShowArchived((prev) => !prev)}
              >
                <span>{showArchived ? '▾' : '▸'}</span> ARCHIVED (
                {archivedConversations.length})
              </button>
              {showArchived &&
                archivedConversations.map((conversation) =>
                  renderConversationRow(conversation, {
                    showProjectBadge: true,
                  })
                )}
            </>
          )}
        </nav>

        <div className="sidebar-footer-wrap">
          {userMenuOpen && (
            <UserMenu
              settings={userSettings}
              initials={userInitials}
              onClose={() => setUserMenuOpen(false)}
              onOpenTab={(tab) => setSettingsModalTab(tab)}
              onLogout={handleLogoutSession}
            />
          )}

          <div className="sidebar-footer">
            <button
              type="button"
              className="user-profile-trigger"
              onClick={() => setUserMenuOpen((prev) => !prev)}
              aria-expanded={userMenuOpen}
            >
              <div
                className="user-avatar"
                style={{ backgroundColor: userSettings.avatar_color }}
              >
                {userInitials}
              </div>
              <div className="user-footer-text">
                <strong className="truncate-text">
                  {userSettings.display_name}
                </strong>
                <p className="truncate-text">
                  {userSettings.workspace_label || userSettings.plan}
                </p>
              </div>
            </button>

            <button
              type="button"
              className="upgrade-pill-btn"
              onClick={() => setSettingsModalTab('plan')}
            >
              {userSettings.plan === 'Pro Workspace' ? 'Pro' : 'Upgrade'}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Dashboard */}
      <div className="dashboard">
        <header className="navbar">
          <h2>Welcome to NEXUS AI</h2>
          <span>AI Workspace</span>
        </header>

        <main
          className={`chat-workspace ${isDragging ? 'drag-active' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setIsDragging(true)
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setIsDragging(false)
            }
          }}
          onDrop={(e) => {
            e.preventDefault()
            setIsDragging(false)
            if (e.dataTransfer.files.length > 0) {
              addFilesToStage(e.dataTransfer.files)
            }
          }}
        >
          {isDragging && (
            <div className="drop-overlay">
              <div className="drop-overlay-box">
                <span>📎</span>
                <strong>Drop images, screenshots, PDFs, or documents</strong>
                <p>Up to 5 files, 10 MB each</p>
              </div>
            </div>
          )}
          {/* Chat Header */}
          <div className="chat-header">
            <div className="chat-header-title-group">
              <h1>
                {activeConversation ? activeConversation.title : 'NEXUS Assistant'}
              </h1>
              <div className="chat-header-subtitle">
                <p>
                  {activeConversation
                    ? 'Active conversation'
                    : 'Your intelligent AI workspace'}
                </p>
                {activeConvProject && (
                  <span className="header-badge">
                    📁 {activeConvProject.name}
                  </span>
                )}
                {pendingProject && !activeConversation && (
                  <span className="header-badge">
                    New chat in 📁 {pendingProject.name}
                    <button
                      type="button"
                      className="badge-clear-btn"
                      onClick={() => setNewChatProjectId(null)}
                      title="Remove project assignment"
                    >
                      ×
                    </button>
                  </span>
                )}
                {activeConversation?.is_pinned && (
                  <span className="header-badge">📌 Pinned</span>
                )}
                {activeConversation?.is_closed && (
                  <span className="header-badge archived">🗄️ Archived</span>
                )}
              </div>
            </div>

            <div className="chat-header-actions">
              {activeConversation && (
                <button
                  type="button"
                  className="header-menu-btn"
                  aria-label="Current conversation options"
                  onClick={(e) => openConversationMenu(e, activeConversation)}
                >
                  ⋯
                </button>
              )}
              <span className="online-status">● System Ready</span>
            </div>
          </div>

          {/* Messages Display */}
          {(messages.length > 0 || isTyping) && (
            <div className="messages-list">
              {messages.map((msg, index) => (
                <div key={index} className={`message-bubble ${msg.role}`}>
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="message-attachments">
                      {msg.attachments.map((att) =>
                        att.file_kind === 'image' && att.image_data_url ? (
                          <button
                            key={att.id}
                            type="button"
                            className="message-image-btn"
                            onClick={() =>
                              setPreviewImage({
                                url: att.image_data_url!,
                                name: att.filename,
                              })
                            }
                            title={`Preview ${att.filename}`}
                          >
                            <img
                              src={att.image_data_url}
                              alt={att.filename}
                              className="message-image-thumb"
                            />
                          </button>
                        ) : (
                          <div key={att.id} className="message-doc-pill">
                            <span>📄</span>
                            <span className="truncate-text">{att.filename}</span>
                            <span className="doc-size">
                              {formatFileSize(att.file_size)}
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  )}
                  <div className="message-text">{msg.content}</div>
                </div>
              ))}

              {isTyping && (
                <div className="message-bubble assistant typing-indicator">
                  <span></span>
                  <span></span>
                  <span></span>
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          )}

          {/* Chat Welcome Section */}
          {messages.length === 0 && !isTyping && (
            <div className="chat-welcome">
              <div className="ai-avatar">✦</div>

              <h2>
                {conversations.length === 0
                  ? `Welcome, ${userSettings.display_name}!`
                  : 'How can I help you today?'}
              </h2>

              <p>
                {conversations.length === 0
                  ? 'Your fresh workspace is ready. Ask a question, upload a PDF or screenshot, or create a project.'
                  : 'Ask questions, organize chats into projects, or explore your ideas with NEXUS AI.'}
              </p>

              <div className="suggestion-grid">
                <div
                  className="suggestion-card"
                  onClick={() =>
                    setMessage('Summarize key points and action items from my notes.')
                  }
                >
                  📄
                  <h3>Analyze Documents</h3>
                  <p>Upload and understand your documents.</p>
                </div>

                <div
                  className="suggestion-card"
                  onClick={() =>
                    setMessage('Research the best architecture for an AI workspace.')
                  }
                >
                  🌐
                  <h3>Deep Research</h3>
                  <p>Explore topics and gather information.</p>
                </div>

                <div
                  className="suggestion-card"
                  onClick={() =>
                    setMessage('Help me analyze and structure a dataset.')
                  }
                >
                  📊
                  <h3>Analyze Data</h3>
                  <p>Understand your CSV and Excel files.</p>
                </div>

                <div
                  className="suggestion-card"
                  onClick={() =>
                    setMessage('Help me plan my tasks and priorities for today.')
                  }
                >
                  🤖
                  <h3>AI Assistance</h3>
                  <p>Get help with your everyday tasks.</p>
                </div>
              </div>
            </div>
          )}

          {/* Message Composer */}
          <div className="chat-composer pill-composer">
            {stagedFiles.length > 0 && (
              <div className="staged-files-bar">
                {stagedFiles.map((item) => (
                  <div key={item.id} className="staged-file-chip">
                    {item.isImage && item.previewUrl ? (
                      <img
                        src={item.previewUrl}
                        alt={item.filename}
                        className="staged-thumb"
                      />
                    ) : (
                      <span className="staged-doc-icon">📄</span>
                    )}
                    <div className="staged-file-meta">
                      <span className="truncate-text" title={item.filename}>
                        {item.filename}
                      </span>
                      <small>{formatFileSize(item.fileSize)}</small>
                    </div>
                    <button
                      type="button"
                      className="staged-remove-btn"
                      aria-label={`Remove ${item.filename}`}
                      onClick={() => removeStagedFile(item.id)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            <input
              ref={docFileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_FILE_TYPES}
              className="hidden-file-input"
              onChange={(e) => {
                if (e.target.files) addFilesToStage(e.target.files)
                e.target.value = ''
              }}
            />

            <div className="composer-main-row">
              <PlusMenu
                isOpen={plusMenuOpen}
                activeMode={activeMode}
                onToggleOpen={() => setPlusMenuOpen((prev) => !prev)}
                onClose={() => setPlusMenuOpen(false)}
                onUploadFiles={() => docFileInputRef.current?.click()}
                onOpenLibrary={() => setLibraryOpen(true)}
                onSelectMode={handleToggleMode}
                onOpenSketch={() => setSketchOpen(true)}
              />

              <textarea
                className="composer-textarea"
                placeholder={
                  activeMode
                    ? MODE_LABELS[activeMode].placeholder
                    : 'Ask NEXUS AI...'
                }
                rows={1}
                value={message}
                onChange={(event) => {
                  const val = event.target.value
                  if (val === '@') {
                    setPlusMenuOpen(true)
                    setMessage('')
                    return
                  }
                  setMessage(val)
                }}
                onPaste={(event) => {
                  const items = event.clipboardData?.items
                  if (!items) return
                  const pastedImages: File[] = []
                  for (const item of items) {
                    if (item.type.startsWith('image/')) {
                      const blob = item.getAsFile()
                      if (blob) {
                        const ext = item.type.split('/')[1] || 'png'
                        pastedImages.push(
                          new File(
                            [blob],
                            `screenshot-${Date.now()}.${ext}`,
                            { type: item.type }
                          )
                        )
                      }
                    }
                  }
                  if (pastedImages.length > 0) {
                    addFilesToStage(pastedImages)
                    showToast('Screenshot attached')
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    handleSend()
                  }
                }}
              />

              <div className="composer-right-controls">
                {activeMode && activeMode !== 'think' && (
                  <button
                    type="button"
                    className="mode-active-pill"
                    onClick={() => setActiveMode(null)}
                    title="Click to disable mode"
                  >
                    <span>{MODE_LABELS[activeMode].icon}</span>
                    <span>{MODE_LABELS[activeMode].label}</span>
                    <span className="mode-pill-close">×</span>
                  </button>
                )}

                <button
                  type="button"
                  className={`think-quick-btn ${
                    activeMode === 'think' ? 'active' : ''
                  }`}
                  onClick={() => handleToggleMode('think')}
                  title="Toggle Thinking mode for detailed answers"
                >
                  <span>🧠</span>
                  <span>Think</span>
                </button>

                <button
                  type="button"
                  className="send-button"
                  onClick={handleSend}
                  disabled={
                    isTyping || (!message.trim() && stagedFiles.length === 0)
                  }
                  aria-label="Send message"
                >
                  ↑
                </button>
              </div>
            </div>
          </div>

          <p className="chat-disclaimer">
            NEXUS AI can make mistakes. Verify important information.
          </p>
        </main>
      </div>

      {/* Floating Conversation Context Menu */}
      {openMenu && (
        <ConversationMenu
          conversation={openMenu.conversation}
          projects={projects}
          anchorRect={openMenu.anchorRect}
          onClose={() => setOpenMenu(null)}
          onTogglePin={handleTogglePin}
          onStartRename={handleOpenRename}
          onCopyLink={handleCopyLink}
          onMoveToProject={handleMoveToProject}
          onRemoveFromProject={handleRemoveFromProject}
          onCreateProjectForConversation={(conv) => openCreateProjectModal(conv)}
          onToggleArchive={handleToggleArchive}
          onRequestDelete={(conv) =>
            setDeleteTarget({ type: 'conversation', conversation: conv })
          }
        />
      )}

      {/* Rename Conversation Modal */}
      {renameTarget && (
        <div
          className="modal-backdrop"
          onClick={() => setRenameTarget(null)}
        >
          <div
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Rename Conversation</h3>
            <input
              type="text"
              className="modal-input"
              value={renameValue}
              autoFocus
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveRename()
                if (e.key === 'Escape') setRenameTarget(null)
              }}
              placeholder="Enter conversation title"
            />
            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setRenameTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={handleSaveRename}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Project Modal */}
      {projectModal && (
        <div
          className="modal-backdrop"
          onClick={() => setProjectModal(null)}
        >
          <div
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>
              {projectModal.mode === 'create'
                ? 'Create Project'
                : 'Rename Project'}
            </h3>
            <input
              type="text"
              className="modal-input"
              value={projectNameInput}
              autoFocus
              onChange={(e) => setProjectNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveProjectModal()
                if (e.key === 'Escape') setProjectModal(null)
              }}
              placeholder="Project name (e.g. RAG Pipeline)"
            />
            <textarea
              className="modal-textarea"
              rows={2}
              value={projectDescInput}
              onChange={(e) => setProjectDescInput(e.target.value)}
              placeholder="Optional description"
            />
            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setProjectModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={handleSaveProjectModal}
              >
                {projectModal.mode === 'create' ? 'Create' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="modal-backdrop"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>
              {deleteTarget.type === 'conversation'
                ? 'Delete conversation?'
                : 'Delete project?'}
            </h3>
            <p className="modal-description">
              {deleteTarget.type === 'conversation'
                ? `This will permanently delete "${deleteTarget.conversation.title}" and all of its messages.`
                : `This will delete the project "${deleteTarget.project.name}". Its conversations will remain in Recent Chats.`}
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={handleConfirmDelete}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Library Modal */}
      {libraryOpen && (
        <LibraryModal
          onClose={() => setLibraryOpen(false)}
          onSelectAttachment={addLibraryAttachmentToStage}
        />
      )}

      {/* Sketchpad Modal */}
      {sketchOpen && (
        <SketchModal
          onClose={() => setSketchOpen(false)}
          onAttachSketch={(file) => {
            addFilesToStage([file])
            showToast('Sketch attached')
          }}
        />
      )}

      {/* Image Preview Lightbox */}
      {previewImage && (
        <div
          className="modal-backdrop"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="lightbox-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lightbox-header">
              <span className="truncate-text">{previewImage.name}</span>
              <div className="lightbox-actions">
                <a
                  href={previewImage.url}
                  download={previewImage.name}
                  className="btn-secondary download-link-btn"
                >
                  Download
                </a>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setPreviewImage(null)}
                >
                  Close
                </button>
              </div>
            </div>
            <img
              src={previewImage.url}
              alt={previewImage.name}
              className="lightbox-image"
            />
          </div>
        </div>
      )}

      {/* User Settings / Profile / Personalization / Help Modal */}
      {settingsModalTab && (
        <SettingsModal
          initialTab={settingsModalTab}
          settings={userSettings}
          archivedCount={archivedConversations.length}
          onClose={() => setSettingsModalTab(null)}
          onSaveSettings={handleSaveUserSettings}
          onExportData={handleExportWorkspaceData}
          onClearArchived={handleClearArchivedChats}
        />
      )}

      {/* Toast Notification */}
      {toast && <div className="toast-banner">{toast}</div>}
    </div>
  )
}

export default App
