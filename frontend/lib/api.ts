import type { WeeklyRankingItem, SeasonSettlement } from '@/types'

/** API调用封装 */
// 在浏览器环境中，使用相对路径（通过Next.js rewrites代理）
// 在服务器端渲染时，使用环境变量或默认值
const getAPIBaseURL = () => {
  if (typeof window !== 'undefined') {
    // 浏览器环境：使用相对路径，通过Next.js rewrites代理到后端
    return ''
  }
  // 服务器端渲染：优先使用环境变量
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || process.env.API_URL || 'http://localhost:8000'
  if (process.env.NODE_ENV === 'development') {
    console.log('[API] 使用后端地址:', apiUrl)
  }
  return apiUrl
}

const API_BASE_URL = getAPIBaseURL()

/** 管理密钥：admin 页保存到 localStorage，所有写请求自动携带 */
export const ADMIN_KEY_STORAGE = "admin_api_key"

function getAdminKey(): string | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage.getItem(ADMIN_KEY_STORAGE) || null
  } catch {
    return null
  }
}

async function fetchAPI<T>(endpoint: string, options?: RequestInit): Promise<T> {
  // 如果是相对路径，直接使用；如果是绝对路径，使用API_BASE_URL
  const url = endpoint.startsWith('http') 
    ? endpoint 
    : `${API_BASE_URL}${endpoint}`
  
  const adminKey = getAdminKey()

  let response: Response
  try {
    response = await fetch(url, {
      cache: 'no-store',
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(adminKey ? { 'X-Admin-Key': adminKey } : {}),
        ...options?.headers,
      },
    })
  } catch (fetchError: any) {
    // 处理网络错误（ECONNREFUSED, Failed to fetch 等）
    const errorMessage = fetchError.message || String(fetchError)
    if (
      errorMessage.includes('ECONNREFUSED') ||
      errorMessage.includes('Failed to fetch') ||
      errorMessage.includes('NetworkError') ||
      errorMessage.includes('ERR_CONNECTION_REFUSED')
    ) {
      const backendUrl = API_BASE_URL || 'http://localhost:8000'
      throw new Error(
        `无法连接到后端服务 (${backendUrl})。请确保后端服务正在运行。\n` +
        `错误详情: ${errorMessage}`
      )
    }
    throw fetchError
  }

  if (!response.ok) {
    let errorMessage = '请求失败'
    try {
      const errorData = await response.json()
      // 处理各种错误格式
      if (typeof errorData === 'string') {
        errorMessage = errorData
      } else if (errorData?.message) {
        errorMessage = errorData.message
      } else if (errorData?.detail) {
        // FastAPI 错误格式
        if (typeof errorData.detail === 'string') {
          errorMessage = errorData.detail
        } else if (Array.isArray(errorData.detail)) {
          // FastAPI 验证错误格式
          errorMessage = errorData.detail.map((e: any) => 
            `${e.loc?.join('.')}: ${e.msg}`
          ).join(', ')
        } else {
          errorMessage = JSON.stringify(errorData.detail)
        }
      } else if (errorData?.error) {
        errorMessage = errorData.error
      } else {
        // 尝试序列化整个错误对象
        errorMessage = JSON.stringify(errorData)
      }
    } catch (e) {
      // 如果 JSON 解析失败，尝试获取文本
      try {
        const text = await response.text()
        errorMessage = text || `HTTP ${response.status}: ${response.statusText}`
      } catch {
        errorMessage = `HTTP ${response.status}: ${response.statusText}`
      }
    }
    const error = new Error(errorMessage)
    ;(error as any).status = response.status
    ;(error as any).response = response
    throw error
  }

  return response.json()
}

/**
 * 检查后端服务健康状态
 * @returns Promise<boolean> 后端服务是否可用
 */
export async function checkBackendHealth(): Promise<boolean> {
  try {
    const baseUrl = getAPIBaseURL()
    const healthUrl = baseUrl ? `${baseUrl}/api/health` : '/api/health'
    
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 5000) // 5秒超时
    
    try {
      const response = await fetch(healthUrl, {
        method: 'GET',
        signal: controller.signal,
      })
      clearTimeout(timeoutId)
      return response.ok
    } catch (fetchError: any) {
      clearTimeout(timeoutId)
      if (fetchError.name === 'AbortError') {
        console.error('[API] 后端健康检查超时')
      } else {
        throw fetchError
      }
      return false
    }
  } catch (error: any) {
    console.error('[API] 后端服务不可用:', error.message || error)
    return false
  }
}

// 用户API
export const userAPI = {
  getAll: () => fetchAPI<any[]>('/api/users'),
  getById: (id: number) => fetchAPI<any>(`/api/users/${id}`),
  create: (data: any) => fetchAPI<any>('/api/users', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  update: (id: number, data: any) => fetchAPI<any>(`/api/users/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  delete: (id: number) => fetchAPI<any>(`/api/users/${id}`, {
    method: 'DELETE',
  }),
  uploadAvatar: async (id: number, file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    const url = typeof window !== 'undefined'
      ? `/api/users/${id}/avatar`
      : `${API_BASE_URL}/api/users/${id}/avatar`
    const response = await fetch(url, {
      method: 'POST',
      body: formData,
      headers: getAdminKey() ? { 'X-Admin-Key': getAdminKey()! } : undefined,
    })
    if (!response.ok) {
      // 尝试从响应中提取错误信息
      let errorMessage = '上传失败'
      try {
        const errorData = await response.json()
        errorMessage = errorData.detail || errorData.message || errorMessage
      } catch {
        // 如果响应不是JSON，使用状态文本
        errorMessage = response.statusText || errorMessage
      }
      throw new Error(errorMessage)
    }
    return response.json()
  },
}

// 资产API
export const assetAPI = {
  getAll: (params?: { user_id?: number; asset_type?: string }) => {
    const query = new URLSearchParams()
    if (params?.user_id) query.append('user_id', params.user_id.toString())
    if (params?.asset_type) query.append('asset_type', params.asset_type)
    return fetchAPI<any[]>(`/api/assets?${query}`)
  },
  getById: (id: number) => fetchAPI<any>(`/api/assets/${id}`),
  create: (data: any) => fetchAPI<any>('/api/assets', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  update: (id: number, data: any) => fetchAPI<any>(`/api/assets/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  delete: (id: number) => fetchAPI<any>(`/api/assets/${id}`, {
    method: 'DELETE',
  }),
}

// 数据API
export const dataAPI = {
  getAssetData: (assetId: number, params?: { start_date?: string; end_date?: string }) => {
    const query = new URLSearchParams()
    if (params?.start_date) query.append('start_date', params.start_date)
    if (params?.end_date) query.append('end_date', params.end_date)
    return fetchAPI<any[]>(`/api/data/assets/${assetId}?${query}`)
  },
  getLatestData: (assetId: number) => fetchAPI<any>(`/api/data/assets/${assetId}/latest`),
  getBaselinePrice: (assetId: number) => fetchAPI<any>(`/api/data/assets/${assetId}/baseline`),
  getAllAssetsChartData: (params?: { start_date?: string; end_date?: string }) => {
    const query = new URLSearchParams()
    if (params?.start_date) query.append('start_date', params.start_date)
    if (params?.end_date) query.append('end_date', params.end_date)
    return fetchAPI<any[]>(`/api/data/charts/all?${query}`)
  },
  getWeeklyChartData: () => fetchAPI<any[]>('/api/data/charts/weekly'),
  getSnapshotData: () => fetchAPI<any[]>('/api/data/snapshot'),
  update: (assetIds?: number[], force?: boolean) => {
    // 构建请求体，确保格式正确
    const requestBody: { asset_ids?: number[] | null; force: boolean } = {
      force: force ?? false
    }
    
    // 只有在 assetIds 存在且是数组时才添加
    if (assetIds && Array.isArray(assetIds) && assetIds.length > 0) {
      requestBody.asset_ids = assetIds
    } else {
      // 明确设置为 null（而不是 undefined）
      requestBody.asset_ids = null
    }
    
    const bodyString = JSON.stringify(requestBody)
    console.log('[API] Sending data:', bodyString)
    console.log('[API] 发送数据更新请求 (对象):', requestBody)
    
    return fetchAPI<{
      task_id: string;
      message: string;
      status: 'processing' | 'success' | 'partial' | 'failed' | 'skipped';
      result?: any;
      error_msg?: string | null;
    }>('/api/data/update', {
      method: 'POST',
      body: bodyString,
    })
  },
  getTaskStatus: (taskId: string) => {
    return fetchAPI<{
      id: string;
      status: 'processing' | 'success' | 'partial' | 'failed';
      progress: { completed: number; total: number };
      error_msg?: string | null;
      result?: any;
      created_at: string;
    }>(`/api/data/task/${taskId}`)
  },
  customUpdate: (assetId: number, targetDate: string) => {
    return fetchAPI<{
      success: boolean;
      message: string;
      data?: {
        date: string;
        close_price: number;
        volume?: number;
        turnover_rate?: number;
        pe_ratio?: number;
        pb_ratio?: number;
        market_cap?: number;
        eps_forecast?: number;
      };
    }>('/api/data/custom-update', {
      method: 'POST',
      body: JSON.stringify({
        asset_id: assetId,
        target_date: targetDate,
      }),
    })
  },
}

// 排名API
export const rankingAPI = {
  getAll: (date?: string) => {
    const query = date ? `?ranking_date=${date}` : ''
    return fetchAPI<any>(`/api/ranking${query}`)
  },
  getAssetRankings: (date?: string) => {
    const query = date ? `?ranking_date=${date}` : ''
    return fetchAPI<any[]>(`/api/ranking/assets${query}`)
  },
  getUserRankings: (date?: string) => {
    const query = date ? `?ranking_date=${date}` : ''
    return fetchAPI<any[]>(`/api/ranking/users${query}`)
  },
  getHistory: (params?: { asset_id?: number; user_id?: number }) => {
    const query = new URLSearchParams()
    if (params?.asset_id) query.append('asset_id', params.asset_id.toString())
    if (params?.user_id) query.append('user_id', params.user_id.toString())
    return fetchAPI<any[]>(`/api/ranking/history?${query}`)
  },
  getUserHistory: (userId: number) => fetchAPI<any[]>(`/api/ranking/users/${userId}`),
  getWeekly: () => fetchAPI<{ items: WeeklyRankingItem[] }>('/api/ranking/weekly'),
}

// PK 池 API
export const pkPoolAPI = {
  getAll: () => fetchAPI<any[]>('/api/pk-pools'),
  getById: (id: number) => fetchAPI<any>(`/api/pk-pools/${id}`),
  create: (data: { name: string; description?: string; asset_ids: number[]; start_date?: string | null; end_date?: string | null }) =>
    fetchAPI<any>('/api/pk-pools', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  update: (id: number, data: { name?: string; description?: string; asset_ids?: number[]; start_date?: string | null; end_date?: string | null }) =>
    fetchAPI<any>(`/api/pk-pools/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  delete: (id: number) => fetchAPI<any>(`/api/pk-pools/${id}`, {
    method: 'DELETE',
  }),
  getDetail: (id: number, params?: { start_date?: string; end_date?: string }) => {
    const query = new URLSearchParams()
    if (params?.start_date) query.append('start_date', params.start_date)
    if (params?.end_date) query.append('end_date', params.end_date)
    return fetchAPI<any>(`/api/pk-pools/${id}/detail?${query}`)
  },
}

export const seasonAPI = {
  get2026: () => fetchAPI<SeasonSettlement>('/api/season/2026'),
}
