import { useLayoutEffect, useRef, type ComponentPropsWithoutRef, type RefObject } from 'react'

type Props = ComponentPropsWithoutRef<'dialog'> & {
  ref?: RefObject<HTMLDialogElement | null>
  manual?: boolean
}

function outside(el: HTMLDialogElement, x: number, y: number) {
  const r = el.getBoundingClientRect()
  return x < r.left || x > r.right || y < r.top || y > r.bottom
}

function requestClose(el: HTMLDialogElement) {
  if (typeof el.requestClose === 'function') el.requestClose()
  else if (el.dispatchEvent(new Event('cancel', { cancelable: true }))) el.close()
}

export default function Modal({ ref: external, manual, ...props }: Props) {
  const internal = useRef<HTMLDialogElement>(null)
  const ref = external ?? internal
  const start = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    if (!manual) el.showModal()
    // DOM에서 제거되기 전에 닫아 원래 버튼으로 초점을 돌린다.
    return () => el.close()
  }, [ref, manual])

  return (
    <dialog
      {...props}
      ref={ref}
      onCancel={(e) => {
        e.stopPropagation()
        props.onCancel?.(e)
      }}
      onClose={(e) => {
        e.stopPropagation()
        props.onClose?.(e)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return
        // 연속된 Esc도 취소 가능한 요청으로 처리해 저장 중 잠금을 유지한다.
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) requestClose(e.currentTarget)
      }}
      onPointerDownCapture={(e) => {
        start.current =
          e.isPrimary &&
          e.button === 0 &&
          e.target === e.currentTarget &&
          outside(e.currentTarget, e.clientX, e.clientY)
            ? e.pointerId
            : null
      }}
      onPointerCancel={() => {
        start.current = null
      }}
      onPointerUp={(e) => {
        const el = e.currentTarget
        const match = start.current === e.pointerId
        start.current = null
        if (!match || e.target !== el || !outside(el, e.clientX, e.clientY)) return
        requestClose(el)
      }}
    />
  )
}
