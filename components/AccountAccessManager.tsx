'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, Loader2, MailPlus } from 'lucide-react'
import ConfirmDialog from './ConfirmDialog'

interface Entry { email:string; name:string; registered:boolean; enabled:boolean; main:boolean }

export default function AccountAccessManager() {
  const [entries,setEntries]=useState<Entry[]>([])
  const [email,setEmail]=useState('')
  const [loading,setLoading]=useState(true)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [success,setSuccess]=useState('')
  const [pending,setPending]=useState<Entry|null>(null)
  const load=useCallback(async()=>{
    const response=await fetch('/api/account-access',{cache:'no-store'})
    const data=await response.json()
    if(!response.ok)throw new Error(data.error || '账号列表加载失败')
    setEntries(data)
  },[])
  useEffect(()=>{void load().catch(error=>setError(error.message)).finally(()=>setLoading(false))},[load])
  async function add(event:React.FormEvent) {
    event.preventDefault()
    if(busy)return
    setBusy(true);setError('');setSuccess('')
    try {
      const response=await fetch('/api/account-access',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})})
      const data=await response.json()
      if(!response.ok)throw new Error(data.error || '添加失败')
      await load();setEmail('');setSuccess('邮箱已授权，可以注册并使用应用')
    }catch(error){setError(error instanceof Error?error.message:'添加失败')}finally{setBusy(false)}
  }
  async function change(entry:Entry) {
    if(busy)return
    setBusy(true);setError('');setSuccess('')
    try {
      const response=await fetch('/api/account-access',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:entry.email,enabled:!entry.enabled})})
      const data=await response.json()
      if(!response.ok)throw new Error(data.error || '修改失败')
      await load();setPending(null);setSuccess(entry.enabled?'使用权限已关闭':'使用权限已开启')
    }catch(error){setError(error instanceof Error?error.message:'修改失败')}finally{setBusy(false)}
  }
  return <div className="mx-auto max-w-2xl space-y-4 px-3 py-4 sm:px-4">
    <header className="flex items-center gap-2"><Link href="/settings" aria-label="返回设置" className="flex h-11 w-11 items-center justify-center rounded-lg text-foreground-muted"><ChevronLeft size={22}/></Link><h1 className="text-xl font-semibold">账号管理</h1></header>
    <section className="rounded-card border border-border-soft bg-surface p-4">
      <h2 className="font-semibold">添加授权邮箱</h2>
      <p className="mt-1 text-sm leading-6 text-foreground-muted">只有已授权的邮箱可以注册。关闭已注册账号的权限后，该账号将无法登录或继续使用应用，原有数据保留。</p>
      <form onSubmit={add} className="mt-3 flex flex-col gap-2 sm:flex-row"><label className="sr-only" htmlFor="account-access-email">邮箱地址</label><input id="account-access-email" type="email" autoComplete="off" maxLength={254} required value={email} onChange={event=>setEmail(event.target.value)} placeholder="输入对方的邮箱地址" className="min-h-11 min-w-0 flex-1 rounded-lg border border-border-strong bg-surface px-3 text-base"/><button type="submit" disabled={busy} className="flex min-h-11 items-center justify-center gap-1.5 rounded-button gradient-primary px-4 text-sm font-semibold text-white disabled:opacity-60"><MailPlus size={16}/>{busy?'处理中…':'添加邮箱'}</button></form>
    </section>
    {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    {success && <p role="status" className="text-sm text-brand-600">{success}</p>}
    <section className="overflow-hidden rounded-card border border-border-soft bg-surface"><div className="flex items-center justify-between p-4"><h2 className="font-semibold">授权账号</h2><span className="text-xs text-foreground-muted">{entries.length}个邮箱</span></div>
      {loading?<p className="flex items-center justify-center gap-2 p-6 text-sm text-foreground-muted"><Loader2 size={16} className="animate-spin"/>加载中…</p>:entries.map(entry=><div key={entry.email} data-access-email={entry.email} className="flex items-center justify-between gap-3 border-t border-border-soft p-4"><div className="min-w-0 flex-1"><p className="break-all text-sm font-semibold">{entry.email}</p><p className="mt-1 text-xs text-foreground-muted">{entry.main?'主账号':entry.registered?`${entry.name} · 已注册`:'待注册'} · {entry.enabled?'允许使用':'已关闭权限'}</p></div>{entry.main?<span className="shrink-0 rounded bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700">主账号</span>:<button type="button" aria-label={`${entry.enabled?'关闭':'开启'}${entry.email}使用权限`} disabled={busy} onClick={()=>entry.enabled?(setError(''),setPending(entry)):void change(entry)} className={`min-h-11 shrink-0 rounded-lg border px-3 text-xs font-medium disabled:opacity-60 ${entry.enabled?'border-border-strong bg-surface text-foreground-muted':'border-brand-200 bg-brand-50 text-brand-700'}`}>{entry.enabled?'关闭权限':'允许使用'}</button>}</div>)}
    </section>
    {pending && <ConfirmDialog title="关闭使用权限？" message={`${pending.email} 将无法注册、登录或继续使用应用。已保存的数据不会删除。`} confirmLabel="关闭权限" cancelLabel="保留权限" variant="danger" loading={busy} errorMessage={error} onConfirm={()=>void change(pending)} onCancel={()=>{if(!busy){setPending(null);setError('')}}}/>}
  </div>
}
