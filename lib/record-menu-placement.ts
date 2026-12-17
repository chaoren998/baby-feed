interface MenuTrigger {
  top: number
  bottom: number
  right: number
}

interface MenuViewport {
  top: number
  bottom: number
  left: number
  right: number
}

/** Position a record menu inside the usable viewport, above the bottom navigation. */
export function recordMenuPlacement(trigger: MenuTrigger, menu: {width:number; height:number}, viewport: MenuViewport) {
  const margin=8,gap=4
  const availableWidth=Math.max(0,viewport.right-viewport.left-margin*2)
  const availableHeight=Math.max(0,viewport.bottom-viewport.top-margin*2)
  const width=Math.min(menu.width,availableWidth),height=Math.min(menu.height,availableHeight)
  const spaceBelow=viewport.bottom-margin-trigger.bottom-gap
  const spaceAbove=trigger.top-gap-viewport.top-margin
  const upward=spaceBelow<height && spaceAbove>spaceBelow
  const preferredTop=upward?trigger.top-gap-height:trigger.bottom+gap
  return {
    left:Math.max(viewport.left+margin,Math.min(trigger.right-width,viewport.right-margin-width)),
    top:Math.max(viewport.top+margin,Math.min(preferredTop,viewport.bottom-margin-height)),
    maxWidth:availableWidth,
    maxHeight:availableHeight,
    direction:upward?'top' as const:'bottom' as const,
  }
}
