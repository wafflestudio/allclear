import React, { useEffect, useState } from 'react'
import { fetchAdminEvidenceImage } from 'src/admin/api'

export const EvidenceGallery = ({ endpoint, count }: { endpoint: string; count: number }) => {
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [imageUrls, setImageUrls] = useState<string[]>([])

  useEffect(() => {
    if (!isOpen || count === 0) {
      setImageUrls([])
      setError(null)
      return
    }

    let cancelled = false
    let objectUrls: string[] = []
    setIsLoading(true)
    setError(null)
    setImageUrls([])

    Promise.all(
      Array.from({ length: count }, (_, index) => fetchAdminEvidenceImage(`${endpoint}/${index}`)),
    )
      .then((images) => {
        if (cancelled) return
        objectUrls = images.map((image) => URL.createObjectURL(image))
        setImageUrls(objectUrls)
      })
      .catch((cause: unknown) => {
        if (cancelled) return
        setError(cause instanceof Error ? cause.message : '증빙자료를 불러오지 못했습니다.')
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
      objectUrls.forEach(URL.revokeObjectURL)
    }
  }, [count, endpoint, isOpen])

  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        disabled={count === 0}
        className="min-h-[36px] rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-400"
      >
        {count === 0 ? '등록된 증빙자료 없음' : `증빙자료 ${count}장 ${isOpen ? '숨기기' : '보기'}`}
      </button>

      {isOpen && (
        <div className="mt-3">
          {isLoading && <p className="text-sm text-slate-500">증빙자료를 불러오는 중…</p>}
          {error && <p className="text-sm font-medium text-rose-600">{error}</p>}
          {imageUrls.length > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {imageUrls.map((url, index) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="overflow-hidden rounded-md border border-slate-200 bg-white"
                >
                  <img
                    src={url}
                    alt={`증빙자료 ${index + 1}`}
                    className="aspect-square w-full object-contain"
                  />
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
