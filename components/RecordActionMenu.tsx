'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MoreVertical, Pencil, Trash2 } from 'lucide-react'
import { recordMenuPlacement } from '@/lib/record-menu-placement'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit: () => void
  onDelete: () => void
  ariaLabel?: string
  deleteDisabled?: boolean
}

export default function RecordActionMenu({
  open,
  onOpenChange,
  onEdit,
  onDelete,
  ariaLabel = '记录操作',
  deleteDisabled = false,
}: Props) {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const [placement, setPlacement] = useState<ReturnType<typeof recordMenuPlacement> | null>(null)

  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !menuRef.current) return

    const updatePlacement = () => {
      if (!buttonRef.current || !menuRef.current) return
      const triggerRect = buttonRef.current.getBoundingClientRect()
      const menuRect = menuRef.current.getBoundingClientRect()
      const visualViewport = window.visualViewport
      const viewportTop = visualViewport?.offsetTop || 0
      const viewportLeft = visualViewport?.offsetLeft || 0
      const viewportBottom = viewportTop + (visualViewport?.height || window.innerHeight)
      const navigationRect = document.querySelector<HTMLElement>('[data-mobile-bottom-navigation]')?.getBoundingClientRect()
      const unobstructedBottom = navigationRect && navigationRect.height > 0
        ? Math.min(viewportBottom, navigationRect.top)
        : viewportBottom
      setPlacement(recordMenuPlacement(triggerRect, menuRect, {
        top: viewportTop,
        bottom: unobstructedBottom,
        left: viewportLeft,
        right: viewportLeft + (visualViewport?.width || window.innerWidth),
      }))
    }

    updatePlacement()
    window.addEventListener('resize', updatePlacement)
    window.visualViewport?.addEventListener('resize', updatePlacement)
    return () => {
      window.removeEventListener('resize', updatePlacement)
      window.visualViewport?.removeEventListener('resize', updatePlacement)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus({preventScroll:true})
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (target && !buttonRef.current?.contains(target) && !menuRef.current?.contains(target)) onOpenChange(false)
    }
    const closeOnScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return
      onOpenChange(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onOpenChange(false)
        buttonRef.current?.focus({preventScroll:true})
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('scroll', closeOnScroll, true)
    window.visualViewport?.addEventListener('scroll', closeOnScroll)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', closeOnScroll, true)
      window.visualViewport?.removeEventListener('scroll', closeOnScroll)
    }
  }, [open, onOpenChange])

  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => onOpenChange(!open)}
        className="mobile-touch-target inline-flex items-center justify-center rounded-element p-2 text-foreground-subtle transition hover:bg-surface-sunken hover:text-foreground-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
      >
        <MoreVertical size={16} aria-hidden="true" />
      </button>

      {open && typeof document !== 'undefined' ? createPortal(
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-label={ariaLabel}
          data-record-action-menu=""
          data-menu-placement={placement?.direction || 'bottom'}
          style={{left:placement?.left || 0,top:placement?.top || 0,maxWidth:placement?.maxWidth,maxHeight:placement?.maxHeight,visibility:placement?'visible':'hidden'}}
          className="fixed z-[60] w-28 overflow-y-auto rounded-element border border-border-soft bg-surface py-1 shadow-elevated"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onOpenChange(false)
              onEdit()
            }}
            className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-sm text-foreground-soft transition hover:bg-surface-muted focus-visible:outline-none focus-visible:bg-surface-muted"
          >
            <Pencil size={14} aria-hidden="true" />
            编辑
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={deleteDisabled}
            onClick={() => {
              if (deleteDisabled) return
              onOpenChange(false)
              onDelete()
            }}
            className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-sm text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 size={14} aria-hidden="true" />
            删除
          </button>
        </div>,
        document.body,
      ) : null}
    </div>
  )
}
