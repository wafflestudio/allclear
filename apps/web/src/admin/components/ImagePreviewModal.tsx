import React, { useEffect } from 'react'

export const ImagePreviewModal = ({
  src,
  alt,
  onClose,
}: {
  src: string
  alt: string
  onClose: () => void
}) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      role="presentation"
      onClick={onClose}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/80 p-4"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={alt}
        onClick={(event) => event.stopPropagation()}
        className="relative flex max-h-full max-w-full items-center justify-center"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="이미지 닫기"
          className="absolute -right-3 -top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white text-xl font-bold text-slate-900 shadow"
        >
          ×
        </button>
        <img src={src} alt={alt} className="max-h-[90vh] max-w-[min(92vw,1200px)] object-contain" />
      </section>
    </div>
  )
}
