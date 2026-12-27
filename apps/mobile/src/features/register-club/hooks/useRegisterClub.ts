import { useMutation } from "@tanstack/react-query";
import { useContext } from "react";
import type { RegisterClubImageFile } from "@/features/register-club/types";
import type {
	RegisterClubRequest,
	RegisterClubResponse,
} from "@/repositories/club";
import { serviceContext } from "@/shared/contexts/serviceContext";

const DEFAULT_ERROR_MESSAGE = "동아리 등록 중 오류가 발생했습니다";
const IMAGE_UPLOAD_ERROR_MESSAGE =
	"동아리 등록은 완료됐지만 대표 이미지를 업로드하지 못했어요. 관리 화면에서 다시 등록해주세요";
const ACTIVITY_IMAGE_UPLOAD_ERROR_MESSAGE =
	"동아리 등록은 완료됐지만 활동 사진을 업로드하지 못했어요. 관리 화면에서 다시 등록해주세요";
const SUBMISSION_STATUS_UNCONFIRMED_MESSAGE =
	"신청 상태를 확인하지 못했어요. 마이페이지에서 신청 여부를 확인해주세요";

const getHttpStatus = (error: unknown): number | undefined => {
	if (typeof error !== "object" || error === null || !("response" in error)) {
		return undefined;
	}
	const response = (error as { response?: { status?: unknown } }).response;
	return typeof response?.status === "number" ? response.status : undefined;
};

const extractErrorMessage = (error: unknown): string => {
	if (error instanceof Error) {
		const axiosError = error as {
			response?: { status?: number; data?: { message?: string } };
		};
		if (axiosError.response?.data?.message) {
			return axiosError.response.data.message;
		}
		if (axiosError.response?.status) {
			return `Error ${axiosError.response.status}: ${error.message}`;
		}
		return error.message || DEFAULT_ERROR_MESSAGE;
	}
	return DEFAULT_ERROR_MESSAGE;
};

type Callbacks = {
	onSuccess: (message: string) => void;
	onFailure: (message: string) => void;
};

type RegisterClubMutationRequest = {
	request: RegisterClubRequest;
	imageFile?: RegisterClubImageFile | null;
	activityImageFiles?: RegisterClubImageFile[];
	evidenceImageFiles: RegisterClubImageFile[];
};

export const useRegisterClub = ({ onSuccess, onFailure }: Callbacks) => {
	const { clubService } = useContext(serviceContext);

	return useMutation(
		async ({
			request,
			imageFile,
			activityImageFiles = [],
			evidenceImageFiles,
		}: RegisterClubMutationRequest) => {
			let previousClubIds: Set<string> | null = null;
			try {
				const { clubs } = await clubService.listManageClubs();
				previousClubIds = new Set(clubs.map((club) => club.uuid));
			} catch {
				// Submission still works when the optional preflight read is unavailable.
			}
			const evidenceKeys: string[] = [];
			try {
				for (const file of evidenceImageFiles) {
					const uploaded = await clubService.uploadEvidenceImage({
						...file,
					});
					evidenceKeys.push(uploaded.key);
				}
			} catch (error) {
				if (evidenceKeys.length > 0) {
					await clubService
						.deleteEvidenceImages(evidenceKeys)
						.catch(() => undefined);
				}
				throw error;
			}
			const findSubmittedClub = async () => {
				try {
					const { clubs } = await clubService.listManageClubs();
					const matchingClubs = clubs.filter(
						(item) =>
							item.name === request.club_data.name &&
							(item.managementStatus === "PENDING" ||
								item.managementStatus === "APPROVED"),
					);
					if (previousClubIds === null && matchingClubs.length > 0) {
						return { checked: false, club: undefined };
					}
					const club = matchingClubs.find(
						(item) =>
							previousClubIds !== null && !previousClubIds.has(item.uuid),
					);
					return { checked: true, club };
				} catch {
					return { checked: false, club: undefined };
				}
			};
			const deleteUnsubmittedEvidence = async () => {
				if (evidenceKeys.length === 0) return;
				await clubService
					.deleteEvidenceImages(evidenceKeys)
					.catch(() => undefined);
			};

			let response: RegisterClubResponse;
			try {
				response = await clubService.registerClub({
					...request,
					evidence_image_keys: evidenceKeys,
				});
			} catch (error) {
				const status = getHttpStatus(error);
				if (status !== undefined && status >= 400 && status < 500) {
					await deleteUnsubmittedEvidence();
					throw error;
				}
				const result = await findSubmittedClub();
				if (result.club) {
					response = {
						success: true,
						message: "동아리 등록이 완료되었습니다!",
						data: {
							club: {
								uuid: result.club.uuid,
								name: result.club.name,
								imageUri: result.club.imageUri,
								status: result.club.status ?? "PENDING",
							},
						},
					};
				} else {
					if (result.checked) await deleteUnsubmittedEvidence();
					throw new Error(
						result.checked
							? extractErrorMessage(error)
							: SUBMISSION_STATUS_UNCONFIRMED_MESSAGE,
					);
				}
			}

			if (response?.success === false) {
				await deleteUnsubmittedEvidence();
				return response;
			}
			if (response?.success === true && !response.data?.club?.uuid) {
				const result = await findSubmittedClub();
				if (result.club) {
					response = {
						...response,
						data: {
							club: {
								uuid: result.club.uuid,
								name: result.club.name,
								imageUri: result.club.imageUri,
								status: result.club.status ?? "PENDING",
							},
						},
					};
				} else {
					if (result.checked) await deleteUnsubmittedEvidence();
					throw new Error(SUBMISSION_STATUS_UNCONFIRMED_MESSAGE);
				}
			}
			if (response?.success !== true) return response;
			const clubId = response.data?.club?.uuid;
			if (!clubId) return response;

			if (imageFile) {
				try {
					await clubService.uploadManagedClubImage({ clubId, ...imageFile });
				} catch {
					throw new Error(IMAGE_UPLOAD_ERROR_MESSAGE);
				}
			}

			if (activityImageFiles.length > 0) {
				try {
					const uploadedImages = await Promise.all(
						activityImageFiles.map((file) =>
							clubService.uploadClubActivityImage({ clubId, ...file }),
						),
					);
					await clubService.updateManagedClub({
						uuid: clubId,
						activity_image_urls: uploadedImages.map((image) => image.url),
					});
				} catch {
					throw new Error(ACTIVITY_IMAGE_UPLOAD_ERROR_MESSAGE);
				}
			}

			return response;
		},
		{
			onSuccess: (response: RegisterClubResponse) => {
				if (response?.success === true) {
					onSuccess(response.message || "동아리 등록이 완료되었습니다!");
				} else {
					onFailure(response?.message || DEFAULT_ERROR_MESSAGE);
				}
			},
			onError: (error: unknown) => {
				onFailure(extractErrorMessage(error));
			},
		},
	);
};
