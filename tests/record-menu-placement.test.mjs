import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { recordMenuPlacement } from '../lib/record-menu-placement.ts'

const viewport={top:0,bottom:760,left:0,right:393},menu={width:112,height:98}

test('record menu aligns below the trigger when the viewport has space',()=>{
  const result=recordMenuPlacement({top:300,bottom:344,right:380},menu,viewport)
  assert.equal(result.direction,'bottom');assert.equal(result.top,348);assert.equal(result.left,268)
})

test('record menu opens above the trigger to avoid the mobile navigation',()=>{
  const result=recordMenuPlacement({top:690,bottom:734,right:380},menu,viewport)
  assert.equal(result.direction,'top');assert.equal(result.top,588);assert.ok(result.top+menu.height<viewport.bottom)
})

test('record menu fits viewport sides and visual viewport offsets',()=>{
  for(const trigger of [{top:-20,bottom:24,right:30},{top:720,bottom:764,right:500}]){
    const result=recordMenuPlacement(trigger,menu,viewport)
    assert.ok(result.left>=8 && result.left+menu.width<=385)
    assert.ok(result.top>=8 && result.top+menu.height<=752)
  }
  const result=recordMenuPlacement({top:160,bottom:204,right:270},menu,{top:120,bottom:510,left:100,right:320})
  assert.ok(result.left>=108&&result.left+menu.width<=312);assert.ok(result.top>=128&&result.top+menu.height<=502)
})

test('record menu caps dimensions in short and narrow viewports',()=>{
  const result=recordMenuPlacement({top:22,bottom:66,right:80},{width:200,height:300},{top:0,bottom:100,left:0,right:100})
  assert.equal(result.maxWidth,84);assert.equal(result.maxHeight,84);assert.equal(result.left,8);assert.equal(result.top,8)
})

test('record actions are rendered at body level with viewport placement and dismissal',()=>{
  const source=readFileSync(new URL('../components/RecordActionMenu.tsx',import.meta.url),'utf8')
  assert.match(source,/createPortal\(/);assert.match(source,/document.body,/)
  assert.match(source,/className="fixed z-\[60\]/)
  assert.match(source,/data-record-action-menu/)
  assert.match(source,/navigationRect.top/)
  assert.match(source,/document.addEventListener\('pointerdown', closeOutside\)/)
  assert.match(source,/event.key === 'Escape'/)
  assert.match(source,/window.addEventListener\('scroll', closeOnScroll, true\)/)
})
