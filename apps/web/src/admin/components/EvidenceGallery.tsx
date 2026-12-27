import React, { useEffect, useState } from 'react'
import { fetchAdminEvidenceImage } from 'src/admin/api'
import { ImagePreviewModal } from './ImagePreviewModal'

export const EvidenceGallery = ({
  endpoint,
  count,
  onPreview,
}: {
  endpoint: string
  count: number
  onPreview: (image: { src: string; alt: string }) => void
}) => {
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [imageUrls, setImageUrls] = useState<string[]>([])

  useEffect(() => {
    if (count === 0) {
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
  }, [count, endpoint])

  if (count === 0) return null

  return (
    <section className="mt-5">
      <h3 className="text-sm font-bold text-slate-900">증빙 자료</h3>
      {isLoading && <p className="mt-2 text-sm text-slate-500">증빙 자료를 불러오는 중…</p>}
      {error && <p className="mt-2 text-sm font-medium text-rose-600">{error}</p>}
      {imageUrls.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {imageUrls.map((url, index) => (
            <button
              key={url}
              type="button"
              onClick={() => onPreview({ src: url, alt: `증빙 자료 ${index + 1}` })}
              className="block overflow-hidden rounded-md border border-slate-200 bg-slate-50"
            >
              <img
                src={url}
                alt={`증빙 자료 ${index + 1}`}
                className="aspect-[4/3] w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
