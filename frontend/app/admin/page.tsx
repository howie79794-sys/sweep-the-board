"use client"

import { useState, useEffect, useRef } from "react"
import { userAPI, assetAPI, dataAPI } from "@/lib/api"
import { invalidateAfterDataUpdate, invalidateUsersAndAssets, useSeason } from "@/lib/hooks"
import { type User, type Asset } from "@/types"
import { UserAvatar } from "@/components/UserAvatar"
import { CustomUpdateModal } from "@/components/CustomUpdateModal"
import { AdminKeyBar } from "@/components/AdminKeyBar"
import { cn } from "@/lib/utils"

export default function AdminPage() {
  const { data: season } = useSeason()
  const metadataLocked = season?.metadata_locked ?? true
  const marketLocked = season?.market_updates_paused ?? true
  const [activeTab, setActiveTab] = useState<"users" | "assets" | "data">("users")
  const [users, setUsers] = useState<User[]>([])
  const [assets, setAssets] = useState<Asset[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showUserDialog, setShowUserDialog] = useState(false)
  const [showAssetDialog, setShowAssetDialog] = useState(false)
  const [editingUser, setEditingUser] = useState<User | null>(null)
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null)
  const [userForm, setUserForm] = useState({ name: "" })
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const [selectedAvatarFile, setSelectedAvatarFile] = useState<File | null>(null)
  const [assetForm, setAssetForm] = useState({
    user_id: "",
    asset_type: "stock",
    market: "",
    code: "",
    name: "",
    is_core: false,
  })
  const [updating, setUpdating] = useState(false)
  const [updateProgress, setUpdateProgress] = useState<{ completed: number; total: number } | null>(null)
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null)
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const timeoutRef = useRef<NodeJS.Timeout | null>(null)
  const [showCustomUpdateModal, setShowCustomUpdateModal] = useState(false)
  
  // 清理定时器
  useEffect(() => {
    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current)
      }
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [])

  // 打开单点数据校准弹窗时，确保资产数据已加载
  const handleOpenCustomUpdateModal = () => {
    if (!assets || assets.length === 0) {
      loadAssets()
    }
    setShowCustomUpdateModal(true)
  }

  useEffect(() => {
    if (activeTab === "users") {
      loadUsers()
    } else if (activeTab === "assets") {
      loadAssets()
    }
  }, [activeTab])

  const loadUsers = async () => {
    try {
      setLoading(true)
      const data = await userAPI.getAll()
      setUsers(data)
      setError(null)
    } catch (err: any) {
      setError(err.message || "加载用户失败")
    } finally {
      setLoading(false)
    }
  }

  const loadAssets = async () => {
    try {
      setLoading(true)
      const data = await assetAPI.getAll()
      setAssets(data)
      setError(null)
    } catch (err: any) {
      setError(err.message || "加载资产失败")
    } finally {
      setLoading(false)
    }
  }

  const finishDataUpdate = (result: any) => {
    setUpdating(false)
    setUpdateProgress(null)

    let message = result?.message || "数据更新完成"
    if (result?.total !== undefined) {
      message += `\n总计: ${result.total}，成功: ${result.success}，失败: ${result.failed}`
      if (result.details && result.details.length > 0) {
        const failedDetails = result.details
          .filter((d: any) => !d.result?.success)
          .map((d: any) => `${d.asset_name}: ${d.result?.message || "失败"}`)
        if (failedDetails.length > 0) {
          message += `\n\n失败详情:\n${failedDetails.join('\n')}`
        }
      }
    }

    if (result?.error) message += `\n${result.error}`
    const hasFailure = result?.failed > 0 || !!result?.error || !result?.total
    setToastMessage({ type: hasFailure ? 'error' : 'success', message })
    loadAssets()
    void invalidateAfterDataUpdate()
    setTimeout(() => setToastMessage(null), hasFailure ? 15000 : 5000)
  }

  const handleUpdateData = async () => {
    try {
      setUpdating(true)
      setError(null)
      setUpdateProgress(null)
      
      // 启动更新任务
      const response = await dataAPI.update()
      if (response.status === 'skipped') {
        setUpdating(false)
        setToastMessage({ type: 'info', message: response.message })
        return
      }
      const taskId = response.task_id

      // Vercel 无状态运行模式会在同一次请求中完成任务并直接返回结果。
      if (response.status === 'success' || response.status === 'partial' || (response.status === 'failed' && response.result)) {
        finishDataUpdate(response.result)
        return
      }
      if (response.status === 'failed') {
        throw new Error(response.error_msg || response.message || "数据更新失败")
      }
      
      if (!taskId) {
        throw new Error("未收到任务ID")
      }
      
      // 清理之前的定时器
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current)
      }
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
      
      // 开始轮询任务状态
      pollIntervalRef.current = setInterval(async () => {
        try {
          const taskStatus = await dataAPI.getTaskStatus(taskId)
          
          // 更新进度
          if (taskStatus.progress) {
            setUpdateProgress(taskStatus.progress)
          }
          
          // 检查任务状态
          if (taskStatus.status === 'success' || taskStatus.status === 'partial' || (taskStatus.status === 'failed' && taskStatus.result)) {
            if (pollIntervalRef.current) clearInterval(pollIntervalRef.current)
            if (timeoutRef.current) clearTimeout(timeoutRef.current)
            pollIntervalRef.current = null
            timeoutRef.current = null
            setUpdating(false)
            setUpdateProgress(null)
            
            finishDataUpdate(taskStatus.result)
          } else if (taskStatus.status === 'failed') {
            if (pollIntervalRef.current) clearInterval(pollIntervalRef.current)
            if (timeoutRef.current) clearTimeout(timeoutRef.current)
            pollIntervalRef.current = null
            timeoutRef.current = null
            setUpdating(false)
            setUpdateProgress(null)
            
            const errorMsg = taskStatus.error_msg || "数据更新失败"
            setError(errorMsg)
            setToastMessage({ type: 'error', message: errorMsg })
            
            // 3秒后清除提示
            setTimeout(() => setToastMessage(null), 3000)
          }
        } catch (err: any) {
          console.error("轮询任务状态错误:", err)
          // 轮询错误不中断，继续尝试
        }
      }, 3000) // 每3秒轮询一次
      
      // 设置超时（30分钟后停止轮询）
      timeoutRef.current = setTimeout(() => {
        if (pollIntervalRef.current) clearInterval(pollIntervalRef.current)
        pollIntervalRef.current = null
        timeoutRef.current = null
        setUpdating(false)
        setUpdateProgress(null)
        setError("任务超时，请刷新页面查看状态")
      }, 30 * 60 * 1000)
      
    } catch (err: any) {
      // 确保显示真实的错误信息
      const errorMsg = err?.message || err?.toString() || "更新数据失败"
      console.error("更新数据错误:", err)
      setError(errorMsg)
      setUpdating(false)
      setUpdateProgress(null)
      setToastMessage({ type: 'error', message: errorMsg })
      setTimeout(() => setToastMessage(null), 3000)
    }
  }

  const handleCreateUser = async () => {
    if (!userForm.name.trim()) {
      setError("用户名不能为空")
      return
    }
    try {
      setLoading(true)
      setError(null)
      
      // 先创建用户
      const newUser = await userAPI.create({ name: userForm.name.trim() })
      
      // 如果选择了头像，上传头像
      if (selectedAvatarFile && newUser.id) {
        try {
          await handleAvatarUpload(newUser.id)
        } catch (avatarErr: any) {
          // 头像上传失败不影响用户创建，但显示错误提示
          console.error("头像上传失败:", avatarErr)
          setError(`用户创建成功，但头像上传失败：${avatarErr?.message || "未知错误"}`)
        }
      }
      
      // 清理状态
      setShowUserDialog(false)
      setUserForm({ name: "" })
      setEditingUser(null)
      clearAvatarSelection()
      
      await loadUsers()
    } catch (err: any) {
      setError(err.message || "创建用户失败")
    } finally {
      setLoading(false)
    }
  }

  const handleEditUser = (user: User) => {
    setEditingUser(user)
    setUserForm({ name: user.name })
    
    // 清理之前可能存在的blob URL
    if (avatarPreview && avatarPreview.startsWith('blob:')) {
      URL.revokeObjectURL(avatarPreview)
    }
    
    // 加载当前头像预览（如果存在）
    if (user.avatar_url) {
      setAvatarPreview(user.avatar_url)
    } else {
      setAvatarPreview(null)
    }
    
    // 清空选中的新文件
    setSelectedAvatarFile(null)
    setShowUserDialog(true)
  }

  const handleUpdateUser = async () => {
    if (!editingUser || !userForm.name.trim()) {
      setError("用户名不能为空")
      return
    }
    try {
      setLoading(true)
      setError(null)
      
      // 先更新用户信息
      await userAPI.update(editingUser.id, { name: userForm.name.trim() })
      
      // 如果选择了新头像，上传头像
      if (selectedAvatarFile) {
        try {
          await handleAvatarUpload(editingUser.id)
        } catch (avatarErr: any) {
          // 头像上传失败不影响用户更新，但显示错误提示
          console.error("头像上传失败:", avatarErr)
          setError(`用户信息更新成功，但头像上传失败：${avatarErr?.message || "未知错误"}`)
        }
      }
      
      // 清理状态
      setShowUserDialog(false)
      setUserForm({ name: "" })
      setEditingUser(null)
      clearAvatarSelection()
      
      await loadUsers()
    } catch (err: any) {
      setError(err.message || "更新用户失败")
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteUser = async (id: number) => {
    if (!confirm("确定要删除这个用户吗？")) return
    try {
      setLoading(true)
      setError(null)
      await userAPI.delete(id)
      await loadUsers()
      await loadAssets() // 重新加载资产列表
    } catch (err: any) {
      setError(err.message || "删除用户失败")
    } finally {
      setLoading(false)
    }
  }

  const handleAvatarSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    // 验证文件类型
    const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp']
    const fileExtension = '.' + file.name.split('.').pop()?.toLowerCase()
    if (!allowedExtensions.includes(fileExtension)) {
      setError(`不支持的文件格式。支持格式：${allowedExtensions.join(', ')}`)
      event.target.value = '' // 清空input
      return
    }

    // 验证文件大小（5MB）
    const maxSize = 5 * 1024 * 1024 // 5MB
    if (file.size > maxSize) {
      setError(`文件大小超过限制。最大大小：5MB`)
      event.target.value = '' // 清空input
      return
    }

    // 存储文件并生成预览
    setSelectedAvatarFile(file)
    setError(null)
    
    // 创建预览URL
    const previewUrl = URL.createObjectURL(file)
    setAvatarPreview(previewUrl)
  }

  const handleAvatarUpload = async (userId: number) => {
    if (!selectedAvatarFile) {
      setError("请先选择头像文件")
      return
    }

    try {
      setUploadingAvatar(true)
      setError(null)
      const result = await userAPI.uploadAvatar(userId, selectedAvatarFile)
      
      // 清理预览URL（如果是新选择的文件）
      if (avatarPreview && avatarPreview.startsWith('blob:')) {
        URL.revokeObjectURL(avatarPreview)
      }
      
      // 更新预览为上传后的头像URL
      if (result.avatar_url) {
        setAvatarPreview(result.avatar_url)
      }
      
      // 重置选中的文件（但保留预览）
      setSelectedAvatarFile(null)
      
      // 刷新用户列表
      await loadUsers()
    } catch (err: any) {
      const errorMessage = err?.message || "上传头像失败，请检查网络连接或文件格式"
      setError(errorMessage)
      throw err // 重新抛出以便调用者处理
    } finally {
      setUploadingAvatar(false)
    }
  }

  const clearAvatarSelection = () => {
    // 清理预览URL（只清理blob URL，不清理服务器URL）
    if (avatarPreview && avatarPreview.startsWith('blob:')) {
      URL.revokeObjectURL(avatarPreview)
    }
    setAvatarPreview(null)
    setSelectedAvatarFile(null)
  }

  const handleCreateAsset = async () => {
    if (!assetForm.user_id || !assetForm.market.trim() || !assetForm.code.trim() || !assetForm.name.trim()) {
      setError("请填写所有必填字段")
      return
    }
    try {
      setLoading(true)
      setError(null)
      await assetAPI.create({
        user_id: parseInt(assetForm.user_id),
        asset_type: assetForm.asset_type,
        market: assetForm.market.trim(),
        code: assetForm.code.trim(),
        name: assetForm.name.trim(),
        is_core: assetForm.is_core,
      })
      setShowAssetDialog(false)
      setAssetForm({ user_id: "", asset_type: "stock", market: "", code: "", name: "", is_core: false })
      setEditingAsset(null)
      await loadAssets()
    } catch (err: any) {
      setError(err.message || "创建资产失败")
    } finally {
      setLoading(false)
    }
  }

  const handleEditAsset = (asset: Asset) => {
    setEditingAsset(asset)
    setAssetForm({
      user_id: asset.user_id.toString(),
      asset_type: asset.asset_type,
      market: asset.market,
      code: asset.code,
      name: asset.name,
      is_core: asset.is_core,
    })
    setShowAssetDialog(true)
  }

  const handleUpdateAsset = async () => {
    if (!editingAsset || !assetForm.user_id || !assetForm.market.trim() || !assetForm.code.trim() || !assetForm.name.trim()) {
      setError("请填写所有必填字段")
      return
    }
    try {
      setLoading(true)
      setError(null)
      await assetAPI.update(editingAsset.id, {
        user_id: parseInt(assetForm.user_id),
        asset_type: assetForm.asset_type,
        market: assetForm.market.trim(),
        code: assetForm.code.trim(),
        name: assetForm.name.trim(),
        is_core: assetForm.is_core,
      })
      setShowAssetDialog(false)
      setAssetForm({ user_id: "", asset_type: "stock", market: "", code: "", name: "", is_core: false })
      setEditingAsset(null)
      await loadAssets()
    } catch (err: any) {
      setError(err.message || "更新资产失败")
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteAsset = async (id: number) => {
    if (!confirm("确定要删除这个资产吗？")) return
    try {
      setLoading(true)
      setError(null)
      await assetAPI.delete(id)
      await loadAssets()
    } catch (err: any) {
      setError(err.message || "删除资产失败")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">管理界面</h1>
        <p className="text-muted-foreground">管理用户、资产和数据</p>
      </div>

      {/* 管理密钥：写操作（增删改/触发更新）需要携带 X-Admin-Key */}
      <AdminKeyBar />

      {/* 标签页 */}
      <div className="flex gap-4 border-b">
        <button
          onClick={() => setActiveTab("users")}
          className={cn(
            "px-4 py-2 font-medium border-b-2 transition-colors",
            activeTab === "users"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          用户管理
        </button>
        <button
          onClick={() => setActiveTab("assets")}
          className={cn(
            "px-4 py-2 font-medium border-b-2 transition-colors",
            activeTab === "assets"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          资产管理
        </button>
        <button
          onClick={() => setActiveTab("data")}
          className={cn(
            "px-4 py-2 font-medium border-b-2 transition-colors",
            activeTab === "data"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          数据管理
        </button>
      </div>

      {error && (
        <div className="p-4 bg-destructive/10 text-destructive rounded-lg">
          {error}
        </div>
      )}

      {(metadataLocked || marketLocked) && <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        2026 年度收官：选手与核心资产名单已锁定。{marketLocked ? "行情更新已暂停，等待新赛季规则。" : "最后交易日的行情仍可完成核验。"}
      </div>}

      {/* 用户管理 */}
      {activeTab === "users" && (
        <div>
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-2xl font-bold">用户列表</h2>
            <button
              onClick={() => setShowUserDialog(true)}
              disabled={metadataLocked}
              className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              添加用户
            </button>
          </div>
          
          {/* 添加/编辑用户对话框 */}
          {showUserDialog && (
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
              <div className="bg-background border rounded-lg p-6 w-full max-w-md">
                <h3 className="text-xl font-bold mb-4">{editingUser ? "编辑用户" : "添加用户"}</h3>
                <div className="space-y-4">
                  {/* 头像上传区域 */}
                  <div>
                    <label className="block text-sm font-medium mb-2">头像</label>
                    <div className="flex items-center gap-4">
                      {/* 头像预览 */}
                      <div className="flex-shrink-0">
                        {avatarPreview ? (
                          <img
                            src={avatarPreview}
                            alt="头像预览"
                            className="w-20 h-20 rounded-full object-cover border-2 border-border"
                          />
                        ) : (
                          <div className="w-20 h-20 rounded-full bg-muted flex items-center justify-center border-2 border-border">
                            <span className="text-muted-foreground text-sm">无头像</span>
                          </div>
                        )}
                      </div>
                      
                      {/* 文件选择和上传按钮 */}
                      <div className="flex-1 space-y-2">
                        <div className="flex gap-2">
                          <label className="px-4 py-2 border rounded hover:bg-secondary cursor-pointer text-sm">
                            选择文件
                            <input
                              type="file"
                              accept=".jpg,.jpeg,.png,.webp"
                              onChange={handleAvatarSelect}
                              className="hidden"
                              disabled={metadataLocked || loading || uploadingAvatar}
                            />
                          </label>
                          {selectedAvatarFile && editingUser && (
                            <button
                              onClick={() => handleAvatarUpload(editingUser.id)}
                              disabled={metadataLocked || loading || uploadingAvatar}
                              className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50 text-sm"
                            >
                              {uploadingAvatar ? "上传中..." : "上传头像"}
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          支持格式: jpg, jpeg, png, webp | 最大大小: 5MB
                        </p>
                        {selectedAvatarFile && (
                          <p className="text-xs text-muted-foreground">
                            已选择: {selectedAvatarFile.name} ({(selectedAvatarFile.size / 1024 / 1024).toFixed(2)} MB)
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                  
                  {/* 用户名输入 */}
                  <div>
                    <label className="block text-sm font-medium mb-2">用户名</label>
                    <input
                      type="text"
                      value={userForm.name}
                      onChange={(e) => setUserForm({ name: e.target.value })}
                      className="w-full px-3 py-2 border rounded-md"
                      placeholder="请输入用户名"
                      autoFocus
                      disabled={metadataLocked || loading || uploadingAvatar}
                    />
                  </div>
                  
                  {/* 操作按钮 */}
                  <div className="flex gap-2 justify-end">
                    <button
                      onClick={() => {
                        setShowUserDialog(false)
                        setUserForm({ name: "" })
                        setEditingUser(null)
                        setError(null)
                        clearAvatarSelection()
                      }}
                      className="px-4 py-2 border rounded hover:bg-secondary"
                      disabled={metadataLocked || loading || uploadingAvatar}
                    >
                      取消
                    </button>
                    <button
                      onClick={editingUser ? handleUpdateUser : handleCreateUser}
                      className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50"
                      disabled={metadataLocked || loading || uploadingAvatar}
                    >
                      {loading || uploadingAvatar
                        ? (editingUser ? "更新中..." : "创建中...")
                        : (editingUser ? "更新" : "创建")}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
          {loading ? (
            <div className="text-center py-12">
              <p className="text-muted-foreground">加载中...</p>
            </div>
          ) : (
            <div className="grid gap-4">
              {users.map((user) => (
                <div
                  key={user.id}
                  className="border rounded-lg p-4 flex items-center justify-between"
                >
                  <div className="flex items-center gap-4">
                    <UserAvatar user={user} size="md" />
                    <div>
                      <div className="font-semibold">{user.name}</div>
                      <div className="text-sm text-muted-foreground">
                        ID: {user.id} | 创建于: {new Date(user.created_at).toLocaleDateString("zh-CN")}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleEditUser(user)}
                      className="px-4 py-2 border rounded hover:bg-secondary disabled:opacity-50"
                      disabled={metadataLocked || loading}
                    >
                      编辑
                    </button>
                    <button
                      onClick={() => handleDeleteUser(user.id)}
                      className="px-4 py-2 border rounded hover:bg-destructive/10 text-destructive disabled:opacity-50"
                      disabled={metadataLocked || loading}
                    >
                      删除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 资产管理 */}
      {activeTab === "assets" && (
        <div>
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-2xl font-bold">资产列表</h2>
            <button
              onClick={() => setShowAssetDialog(true)}
              disabled={metadataLocked}
              className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              添加资产
            </button>
          </div>
          
          {/* 添加/编辑资产对话框 */}
          {showAssetDialog && (
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
              <div className="bg-background border rounded-lg p-6 w-full max-w-md max-h-[90vh] overflow-y-auto">
                <h3 className="text-xl font-bold mb-4">{editingAsset ? "编辑资产" : "添加资产"}</h3>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-2">用户</label>
                    <select
                      value={assetForm.user_id}
                      onChange={(e) => setAssetForm({ ...assetForm, user_id: e.target.value })}
                      className="w-full px-3 py-2 border rounded-md"
                    >
                      <option value="">请选择用户</option>
                      {users.map((user) => (
                        <option key={user.id} value={user.id}>
                          {user.name} (ID: {user.id})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">资产类型</label>
                    <select
                      value={assetForm.asset_type}
                      onChange={(e) => setAssetForm({ ...assetForm, asset_type: e.target.value })}
                      className="w-full px-3 py-2 border rounded-md"
                    >
                      <option value="stock">股票</option>
                      <option value="fund">基金</option>
                      <option value="futures">期货</option>
                      <option value="forex">外汇</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">市场</label>
                    <input
                      type="text"
                      value={assetForm.market}
                      onChange={(e) => setAssetForm({ ...assetForm, market: e.target.value })}
                      className="w-full px-3 py-2 border rounded-md"
                      placeholder="例如：上海、深圳"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">代码</label>
                    <input
                      type="text"
                      value={assetForm.code}
                      onChange={(e) => setAssetForm({ ...assetForm, code: e.target.value })}
                      className="w-full px-3 py-2 border rounded-md"
                      placeholder="例如：600580"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">名称</label>
                    <input
                      type="text"
                      value={assetForm.name}
                      onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })}
                      className="w-full px-3 py-2 border rounded-md"
                      placeholder="例如：卧龙电驱"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={assetForm.is_core}
                        onChange={(e) => setAssetForm({ ...assetForm, is_core: e.target.checked })}
                        className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
                      />
                      <span className="text-sm font-medium">设置为核心资产</span>
                    </label>
                    <p className="text-xs text-muted-foreground mt-1">
                      每个用户只能有一个核心资产。如果该用户已有核心资产，请先取消原有核心设置。
                    </p>
                  </div>
                  <div className="flex gap-2 justify-end">
                    <button
                      onClick={() => {
                        setShowAssetDialog(false)
                        setAssetForm({ user_id: "", asset_type: "stock", market: "", code: "", name: "", is_core: false })
                        setEditingAsset(null)
                        setError(null)
                      }}
                      className="px-4 py-2 border rounded hover:bg-secondary"
                      disabled={loading}
                    >
                      取消
                    </button>
                    <button
                      onClick={editingAsset ? handleUpdateAsset : handleCreateAsset}
                      className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50"
                      disabled={loading}
                    >
                      {loading ? (editingAsset ? "更新中..." : "创建中...") : (editingAsset ? "更新" : "创建")}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
          {loading ? (
            <div className="text-center py-12">
              <p className="text-muted-foreground">加载中...</p>
            </div>
          ) : (
            <div className="grid gap-4">
              {assets.map((asset) => (
                <div
                  key={asset.id}
                  className="border rounded-lg p-4"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <div className="font-semibold text-lg">{asset.name}</div>
                        {asset.is_core && (
                          <span className="text-xs px-2 py-0.5 bg-gradient-to-r from-yellow-400 to-orange-400 text-white font-semibold rounded">
                            核心
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {asset.code} | {asset.market} | {asset.asset_type}
                      </div>
                      <div className="text-sm text-muted-foreground mt-1">
                        关联用户: {asset.user?.name || `用户ID: ${asset.user_id}`} | 基准价: {asset.baseline_price || "未设置"}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleEditAsset(asset)}
                        className="px-4 py-2 border rounded hover:bg-secondary disabled:opacity-50"
                        disabled={metadataLocked || loading}
                      >
                        编辑
                      </button>
                      <button
                        onClick={() => handleDeleteAsset(asset.id)}
                        className="px-4 py-2 border rounded hover:bg-destructive/10 text-destructive disabled:opacity-50"
                        disabled={metadataLocked || loading}
                      >
                        删除
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 数据管理 */}
      {activeTab === "data" && (
        <div>
          <h2 className="text-2xl font-bold mb-4">数据管理</h2>
          <div className="space-y-4">
            <div className="border rounded-lg p-6">
              <h3 className="text-lg font-semibold mb-4">数据更新</h3>
              <p className="text-muted-foreground mb-4">
                {marketLocked ? "年度行情已封存，当前不取新价格。" : "从数据源获取最新数据并更新到数据库"}
              </p>
              <div className="space-y-3">
                <button
                  onClick={handleOpenCustomUpdateModal}
                  disabled={marketLocked}
                  className="px-6 py-3 bg-secondary text-secondary-foreground rounded hover:bg-secondary/90 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  单点数据校准
                </button>
                <button
                  onClick={handleUpdateData}
                  disabled={marketLocked || updating || loading}
                  className="px-6 py-3 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50 flex items-center gap-2"
                >
                  {updating && (
                    <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                  )}
                  {updating ? "更新中..." : "更新所有资产数据"}
                </button>
                {updating && updateProgress && (
                  <div className="text-sm text-muted-foreground">
                    <div className="flex items-center justify-between mb-1">
                      <span>进度: {updateProgress.completed} / {updateProgress.total}</span>
                      <span>{updateProgress.total > 0 ? Math.round((updateProgress.completed / updateProgress.total) * 100) : 0}%</span>
                    </div>
                    <div className="w-full bg-secondary rounded-full h-2">
                      <div
                        className="bg-primary h-2 rounded-full transition-all duration-300"
                        style={{ width: `${updateProgress.total > 0 ? (updateProgress.completed / updateProgress.total) * 100 : 0}%` }}
                      ></div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="border rounded-lg p-6">
              <h3 className="text-lg font-semibold mb-4">数据统计</h3>
              <div className="grid grid-cols-3 gap-4">
                <div className="p-4 bg-secondary rounded">
                  <div className="text-2xl font-bold">{users.length}</div>
                  <div className="text-sm text-muted-foreground">用户总数</div>
                </div>
                <div className="p-4 bg-secondary rounded">
                  <div className="text-2xl font-bold">{assets.length}</div>
                  <div className="text-sm text-muted-foreground">资产总数</div>
                </div>
                <div className="p-4 bg-secondary rounded">
                  <div className="text-2xl font-bold">-</div>
                  <div className="text-sm text-muted-foreground">数据记录</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      
      {/* 单点数据校准弹窗 */}
      <CustomUpdateModal
        isOpen={showCustomUpdateModal}
        onClose={() => setShowCustomUpdateModal(false)}
        assets={assets || []}
        onSuccess={() => {
          setToastMessage({ type: 'success', message: '数据校准成功！' })
          setTimeout(() => setToastMessage(null), 3000)
          loadAssets() // 刷新资产列表
        }}
        onError={(message) => {
          setToastMessage({ type: 'error', message: `校准失败: ${message}` })
          setTimeout(() => setToastMessage(null), 3000)
        }}
      />

      {/* Toast 提示 */}
      {toastMessage && (
        <div
          className={cn(
            "fixed bottom-4 right-4 px-6 py-4 rounded-lg shadow-lg z-50 max-w-md",
            toastMessage.type === 'success' ? "bg-green-500 text-white" :
              toastMessage.type === 'info' ? "bg-slate-700 text-white" : "bg-red-500 text-white"
          )}
        >
          <div className="flex items-center justify-between">
            <div className="flex-1 whitespace-pre-line">{toastMessage.message}</div>
            <button
              onClick={() => setToastMessage(null)}
              className="ml-4 text-white hover:text-gray-200"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
