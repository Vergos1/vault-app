import { useEffect, useRef, useState, type DragEvent, type RefObject } from 'react'
import type { FileSource } from '@shared/domain/designs'
import { toFileSources } from '@/lib/platform/files'
import { isEditableTarget } from '@/lib/platform/dom'

/**
 * Drag & drop of files onto an element. Returns props to spread and an `isOver` flag.
 * `onFiles` receives API-ready sources (absolute path for disk files, bytes for browser drags).
 */
export function useFileDrop(
  onFiles: (sources: FileSource[]) => void,
  opts: { accept?: (f: File) => boolean } = {}
): ReturnType<typeof useDroppedFiles> {
  return useDroppedFiles(async (files) => onFiles(await toFileSources(files)), opts)
}

/**
 * Same as useFileDrop, but hands over the browser File objects (to read them in the renderer, e.g. a
 * JSON import). The highlight counts enter/leave depth, so it doesn't flicker over nested elements.
 */
export function useDroppedFiles(
  onFiles: (files: File[]) => void,
  opts: { accept?: (f: File) => boolean } = {}
): {
  isOver: boolean
  props: Record<'onDragEnter' | 'onDragOver' | 'onDragLeave' | 'onDrop', (e: DragEvent) => void>
} {
  const [isOver, setOver] = useState(false)
  const depth = useRef(0)
  const props = {
    onDragEnter: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      depth.current++
      setOver(true)
    },
    onDragOver: (e: DragEvent) => {
      if (e.dataTransfer.types.includes('Files')) e.preventDefault()
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1)
      if (!depth.current) setOver(false)
    },
    onDrop: (e: DragEvent) => {
      if (!e.dataTransfer.files.length) return
      e.preventDefault()
      depth.current = 0
      setOver(false)
      const files = Array.from(e.dataTransfer.files).filter((f) => !opts.accept || opts.accept(f))
      if (files.length) onFiles(files)
    }
  }
  return { isOver, props }
}

/**
 * Ctrl+V of images/files anywhere on the page (ignored while typing in inputs).
 * Screenshots copied from the OS arrive as File objects without a path → sent as bytes.
 */
export function usePasteFiles(onFiles: (sources: FileSource[]) => void, enabled = true): void {
  usePastedFiles(async (files) => onFiles(await toFileSources(files)), enabled)
}

/** Same as usePasteFiles, but hands over the File objects (to preview them before importing). */
export function usePastedFiles(onFiles: (files: File[]) => void, enabled = true): void {
  const ref = useRef(onFiles)
  useEffect(() => {
    ref.current = onFiles
  })
  useEffect(() => {
    if (!enabled) return
    const onPaste = (e: ClipboardEvent): void => {
      if (isEditableTarget(e.target)) return
      const files = Array.from(e.clipboardData?.files ?? [])
      if (!files.length) return
      e.preventDefault()
      ref.current(files)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [enabled])
}

/**
 * Ctrl+V of a screenshot or copied files into the record that owns `ref`: in any of its fields (the Markdown
 * editor included) or with nothing focused. A paste that also carries text stays a text paste. Outside a field
 * a page's own paste zone (a cover, a gallery) wins.
 */
export function useRecordPaste(
  ref: RefObject<HTMLElement | null>,
  onFiles: (files: File[]) => void
): void {
  const latest = useRef(onFiles)
  useEffect(() => {
    latest.current = onFiles
  })
  useEffect(() => {
    const onPaste = (e: ClipboardEvent): void => {
      const target = e.target
      const scope = ref.current?.closest('[role="dialog"], main')
      if (!(target instanceof Node) || !scope) return
      if (target !== document.body && !scope.contains(target)) return
      // The clipboard is readable only while the event is dispatched.
      const files = Array.from(e.clipboardData?.files ?? [])
      if (!files.length || e.clipboardData?.getData('text/plain')) return
      if (isEditableTarget(target)) latest.current(files)
      // The other listeners of this event have not all run yet: ask after them whether one took it.
      else setTimeout(() => !e.defaultPrevented && latest.current(files))
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [ref])
}
