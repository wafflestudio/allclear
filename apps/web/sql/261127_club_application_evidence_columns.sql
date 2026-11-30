/*
 * 신청 단위 증빙 이미지 저장 필드
 *
 * 신규 동아리 등록 증빙은 club 행에,
 * 기존 동아리 운영진 권한 신청 증빙은 club_manager_request 행에 저장합니다.
 * 객체 키는 비공개 R2 객체를 가리키며 공개 URL을 저장하지 않습니다.
 */

ALTER TABLE public.club
  ADD COLUMN IF NOT EXISTS evidence_image_keys jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS evidence_delete_after timestamp with time zone;

ALTER TABLE public.club_manager_request
  ADD COLUMN IF NOT EXISTS evidence_image_keys jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS evidence_delete_after timestamp with time zone;

CREATE INDEX IF NOT EXISTS idx_club_evidence_delete_after
  ON public.club (evidence_delete_after)
  WHERE evidence_delete_after IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_club_manager_request_evidence_delete_after
  ON public.club_manager_request (evidence_delete_after)
  WHERE evidence_delete_after IS NOT NULL;
