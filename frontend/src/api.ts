import {
  API_BASE_URL,
  type AttachmentItem,
  type AuthResponse,
  type AuthStatus,
  type AuthUser,
  type ChatMessage,
  type ChatMode,
  type ConversationItem,
  type LibraryAttachmentItem,
  type ProjectItem,
  type SavedAccountHint,
  type UserSettingsItem,
} from './types'

export const AUTH_TOKEN_KEY = 'nexus_auth_token'
const SAVED_ACCOUNTS_KEY = 'nexus_saved_accounts'

export class ApiError extends Error {
  status: number

  constructor(status: number, message?: string) {
    super(message || `API Error: ${status}`)
    this.status = status
  }
}

export function getStoredAuthToken(): string | null {
  return localStorage.getItem(AUTH_TOKEN_KEY)
}

export function setStoredAuthToken(token: string | null): void {
  if (token) {
    localStorage.setItem(AUTH_TOKEN_KEY, token)
  } else {
    localStorage.removeItem(AUTH_TOKEN_KEY)
  }
}

export function getSavedAccountHints(): SavedAccountHint[] {
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SavedAccountHint[]) : []
  } catch {
    return []
  }
}

export function rememberAccountHint(user: {
  email: string
  display_name: string
}): void {
  const existing = getSavedAccountHints().filter((a) => a.email !== user.email)
  const updated = [
    { email: user.email, display_name: user.display_name },
    ...existing,
  ].slice(0, 6)
  localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(updated))
}

async function parseError(response: Response): Promise<never> {
  let detail: string | undefined
  try {
    const body = (await response.json()) as { detail?: string }
    detail = body.detail
  } catch {
    // Ignore non-JSON error responses
  }
  if (!detail) {
    if (response.status === 413) {
      detail = 'Uploaded file is too large. Please try a smaller image or document.'
    } else if (response.status === 502 || response.status === 503 || response.status === 504) {
      detail = 'The AI server took too long or is temporarily unavailable. Please try again.'
    }
  }
  throw new ApiError(response.status, detail)
}

async function apiFetch(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const token = getStoredAuthToken()
  const headers = new Headers(init.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
    })
  } catch {
    throw new ApiError(
      0,
      'Could not reach the AI server (network or timeout error). Please try again.'
    )
  }
  if (!response.ok) {
    await parseError(response)
  }
  return response
}

// ===== Auth APIs =====

export async function fetchAuthStatus(): Promise<AuthStatus> {
  const response = await apiFetch('/auth/status')
  return (await response.json()) as AuthStatus
}

export async function continueWithGmailApi(payload: {
  email: string
  password: string
}): Promise<AuthResponse> {
  const response = await apiFetch('/auth/continue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return (await response.json()) as AuthResponse
}

export async function registerAccountApi(payload: {
  email: string
  password: string
  display_name?: string
}): Promise<AuthResponse> {
  const response = await apiFetch('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return (await response.json()) as AuthResponse
}

export async function loginAccountApi(payload: {
  email: string
  password: string
}): Promise<AuthResponse> {
  const response = await apiFetch('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return (await response.json()) as AuthResponse
}

export async function logoutAccountApi(): Promise<void> {
  try {
    await apiFetch('/auth/logout', { method: 'POST' })
  } catch {
    // Ignore network errors on logout; local token is cleared regardless
  }
}

export async function fetchCurrentUserApi(): Promise<AuthUser> {
  const response = await apiFetch('/auth/me')
  return (await response.json()) as AuthUser
}

// ===== Chat & Conversations APIs =====

export async function fetchConversationsList(): Promise<ConversationItem[]> {
  const response = await apiFetch('/conversations')
  const data = (await response.json()) as { conversations: ConversationItem[] }
  return data.conversations
}

export async function fetchConversationMessages(
  conversationId: string
): Promise<ChatMessage[]> {
  const response = await apiFetch(`/conversations/${conversationId}/messages`)
  const data = (await response.json()) as {
    conversation_id: string
    messages: ChatMessage[]
  }
  return data.messages
}

export async function sendChatMessage(payload: {
  message: string
  conversation_id: string | null
  project_id?: string | null
  mode?: ChatMode | null
  attachment_ids?: string[]
}): Promise<{
  response: string
  conversation_id: string
  attachments: AttachmentItem[]
  assistant_attachments: AttachmentItem[]
}> {
  const response = await apiFetch('/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return (await response.json()) as {
    response: string
    conversation_id: string
    attachments: AttachmentItem[]
    assistant_attachments: AttachmentItem[]
  }
}

async function compressImageIfNeeded(file: File): Promise<File> {
  const isImageByType = file.type.startsWith('image/')
  const isImageByExt = /\.(png|jpe?g|webp|bmp)$/i.test(file.name)
  const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name)
  if ((!isImageByType && !isImageByExt) || isGif || file.size <= 600 * 1024) {
    return file
  }
  return new Promise((resolve) => {
    const img = new Image()
    const objectUrl = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(objectUrl)
      const maxDim = 1280
      let { width, height } = img
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height)
        width = Math.max(32, Math.round(width * scale))
        height = Math.max(32, Math.round(height * scale))
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(file)
        return
      }
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(img, 0, 0, width, height)
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file)
            return
          }
          const jpgName = file.name.replace(/\.[^.]+$/, '') + '.jpg'
          resolve(new File([blob], jpgName, { type: 'image/jpeg' }))
        },
        'image/jpeg',
        0.82
      )
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(file)
    }
    img.src = objectUrl
  })
}

export async function sendChatWithFiles(payload: {
  message: string
  conversation_id: string | null
  project_id?: string | null
  mode?: ChatMode | null
  attachment_ids?: string[]
  files: File[]
}): Promise<{
  response: string
  conversation_id: string
  attachments: AttachmentItem[]
  assistant_attachments: AttachmentItem[]
}> {
  const formData = new FormData()
  formData.append('message', payload.message)
  if (payload.conversation_id) {
    formData.append('conversation_id', payload.conversation_id)
  }
  if (payload.project_id) {
    formData.append('project_id', payload.project_id)
  }
  if (payload.mode) {
    formData.append('mode', payload.mode)
  }
  if (payload.attachment_ids && payload.attachment_ids.length > 0) {
    formData.append('attachment_ids', JSON.stringify(payload.attachment_ids))
  }
  for (const file of payload.files) {
    const prepared = await compressImageIfNeeded(file)
    formData.append('files', prepared)
  }

  const response = await apiFetch('/chat/upload', {
    method: 'POST',
    body: formData,
  })
  return (await response.json()) as {
    response: string
    conversation_id: string
    attachments: AttachmentItem[]
    assistant_attachments: AttachmentItem[]
  }
}

export async function fetchAttachmentLibrary(
  query = ''
): Promise<LibraryAttachmentItem[]> {
  const path = query.trim()
    ? `/attachments?q=${encodeURIComponent(query.trim())}`
    : '/attachments'
  const response = await apiFetch(path)
  const data = (await response.json()) as {
    attachments: LibraryAttachmentItem[]
  }
  return data.attachments
}

export async function updateConversationApi(
  conversationId: string,
  payload: {
    title?: string
    project_id?: string | null
    is_pinned?: boolean
    is_closed?: boolean
  }
): Promise<ConversationItem> {
  const response = await apiFetch(`/conversations/${conversationId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return (await response.json()) as ConversationItem
}

export async function deleteConversationApi(
  conversationId: string
): Promise<void> {
  await apiFetch(`/conversations/${conversationId}`, { method: 'DELETE' })
}

// ===== Projects APIs =====

export async function fetchProjectsList(): Promise<ProjectItem[]> {
  const response = await apiFetch('/projects/')
  const data = (await response.json()) as { projects: ProjectItem[] }
  return data.projects
}

export async function createProjectApi(payload: {
  name: string
  description?: string | null
}): Promise<ProjectItem> {
  const response = await apiFetch('/projects/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return (await response.json()) as ProjectItem
}

export async function updateProjectApi(
  projectId: string,
  payload: { name: string; description?: string | null }
): Promise<ProjectItem> {
  const response = await apiFetch(`/projects/${projectId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return (await response.json()) as ProjectItem
}

export async function deleteProjectApi(projectId: string): Promise<void> {
  await apiFetch(`/projects/${projectId}`, { method: 'DELETE' })
}

// ===== User Settings APIs =====

export async function fetchUserSettings(): Promise<UserSettingsItem> {
  const response = await apiFetch('/settings/')
  return (await response.json()) as UserSettingsItem
}

export async function updateUserSettingsApi(
  payload: Partial<Omit<UserSettingsItem, 'id' | 'updated_at'>>
): Promise<UserSettingsItem> {
  const response = await apiFetch('/settings/', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return (await response.json()) as UserSettingsItem
}

export async function exportWorkspaceDataApi(): Promise<unknown> {
  const response = await apiFetch('/settings/export')
  return response.json()
}

export async function clearArchivedConversationsApi(): Promise<{
  deleted: number
}> {
  const response = await apiFetch('/settings/archived', { method: 'DELETE' })
  return (await response.json()) as { deleted: number }
}
