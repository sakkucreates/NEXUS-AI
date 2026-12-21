export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || 'http://localhost:8000'
).replace(/\/+$/, '')

export type ConversationItem = {
  id: string
  title: string
  created_at: string
  project_id: string | null
  is_pinned: boolean
  is_closed: boolean
}

export type ProjectItem = {
  id: string
  name: string
  description: string | null
  created_at: string
}

export type ChatMode = 'think' | 'web_search' | 'deep_research' | 'create_image'

export type AttachmentItem = {
  id: string
  filename: string
  content_type: string
  file_kind: 'image' | 'document' | string
  file_size: number
  image_data_url?: string | null
}

export type LibraryAttachmentItem = AttachmentItem & {
  conversation_id: string
  conversation_title: string
  created_at: string
}

export type SettingsTab =
  | 'profile'
  | 'personalization'
  | 'settings'
  | 'help'
  | 'plan'

export type UserSettingsItem = {
  id: string
  display_name: string
  email: string | null
  workspace_label: string
  avatar_color: string
  plan: string
  theme: 'midnight' | 'obsidian' | 'indigo' | string
  response_style: 'Balanced' | 'Concise' | 'Detailed' | 'Friendly' | 'Technical' | string
  about_user: string | null
  custom_instructions: string | null
  default_model: 'openai/gpt-oss-20b' | 'openai/gpt-oss-120b' | 'qwen/qwen3.8-27b' | string
  temperature: number
  auto_title: boolean
  updated_at: string
}

export type AuthUser = {
  id: string
  email: string
  display_name: string
  created_at: string
}

export type AuthResponse = {
  access_token: string
  token_type: string
  user: AuthUser
  claimed_legacy_chats: number
  is_new_user?: boolean
}

export type AuthStatus = {
  has_users: boolean
  unclaimed_conversations: number
}

export type SavedAccountHint = {
  email: string
  display_name: string
}

export type ChatMessage = {
  role: 'user' | 'assistant'
  content: string
  attachments?: AttachmentItem[]
}
