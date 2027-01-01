import React, { useEffect, useState } from "react";
import Toast from "react-native-toast-message";
import type { User } from "@/entities/user";
import { RegisterClubConfirmModal } from "@/features/register-club/components/RegisterClubConfirmModal";
import { RegisterClubEditConfirmModal } from "@/features/register-club/components/RegisterClubEditConfirmModal";
import { useRegisterClub } from "@/features/register-club/hooks/useRegisterClub";
import { ApplicationReviewScreen } from "@/features/register-club/screens/ApplicationReviewScreen";
import { ApplicationSubmittedScreen } from "@/features/register-club/screens/ApplicationSubmittedScreen";
import { CategorySelectionScreen } from "@/features/register-club/screens/CategorySelectionScreen";
import { ClubAffiliationScreen } from "@/features/register-club/screens/ClubAffiliationScreen";
import { ClubBasicInfoScreen } from "@/features/register-club/screens/ClubBasicInfoScreen";
import { ClubDetailsScreen } from "@/features/register-club/screens/ClubDetailsScreen";
import { EvidenceInfoScreen } from "@/features/register-club/screens/EvidenceInfoScreen";
import { ManagerInfoScreen } from "@/features/register-club/screens/ManagerInfoScreen";
import {
	initialFormData,
	type RegisterClubFormData,
} from "@/features/register-club/types";
import type { RegisterClubFocusTarget } from "@/features/register-club/types/focus";
import { getSnsRequestFields } from "@/features/register-club/validation";
import type { RegisterClubRequest } from "@/repositories/club";
import { useLoginBottomSheet } from "@/shared/contexts/loginBottomSheetContext";
import { useProfile } from "@/shared/contexts/profileContext";
import type { EditableImage, ImageFile } from "@/shared/types/image";
import {
	getPhoneNumberPrefill,
	getStudentIdPrefill,
} from "@/shared/utils/managerInfo";
import { navigation } from "@/shared/utils/navigation";

const getInitialFormData = (user: User | null): RegisterClubFormData => ({
	...initialFormData,
	managerName: user?.name ?? "",
	managerPhone: getPhoneNumberPrefill(user?.phone ?? ""),
	studentId: getStudentIdPrefill(user?.admissionClass ?? null),
});

const mapFormDataToRequest = (
	formData: RegisterClubFormData,
): RegisterClubRequest => {
	const clubData: RegisterClubRequest["club_data"] = {
		name: formData.clubName,
		type: formData.clubType,
		category: formData.selectedCategories[0] || "",
		affiliation: formData.department,
		short_description: formData.shortIntro,
		recruit_type: formData.recruitType,
		min_activity_period: parseInt(formData.minActivityPeriodInput, 10) || 0,
		has_dongbang: formData.hasDongbang,
		...getSnsRequestFields(formData.clubSNSUrls),
		introduction: formData.clubDescription,
		activity_image_urls: [],
	};

	// Send dongbang_location (API key) only when the club has a dongbang
	if (formData.hasDongbang && formData.dongbangLocation) {
		clubData.dongbang_location = formData.dongbangLocation;
	}

	return {
		evidence_image_keys: [],
		club_data: clubData,
		manager_data: {
			name: formData.managerName,
			phone: formData.managerPhone,
			student_id: formData.studentId,
		},
	};
};

export const RegisterClubScreenContainer = () => {
	const { user } = useProfile();
	const [currentStep, setCurrentStep] = useState(0);
	const [formData, setFormData] = useState<RegisterClubFormData>(() =>
		getInitialFormData(user),
	);
	const [evidenceImages, setEvidenceImages] = useState<EditableImage[]>([]);
	const [focusTarget, setFocusTarget] = useState<RegisterClubFocusTarget>();
	const [showConfirm, setShowConfirm] = useState(false);
	const [showEditSaveConfirm, setShowEditSaveConfirm] = useState(false);
	const { openBottomSheet: openLoginSheet } = useLoginBottomSheet();

	useEffect(() => {
		if (!user) {
			return;
		}

		const managerPhone = getPhoneNumberPrefill(user.phone);
		const studentId = getStudentIdPrefill(user.admissionClass);
		setFormData((prev) => ({
			...prev,
			managerName: prev.managerName || user.name,
			managerPhone: prev.managerPhone || managerPhone,
			studentId: prev.studentId || studentId,
		}));
	}, [user]);

	// 완료 후 폼을 초기화하고 마이페이지 메인으로 돌아간다.
	const resetAndExit = () => {
		setShowConfirm(false);
		setFormData(getInitialFormData(user));
		setEvidenceImages([]);
		setCurrentStep(0);
		navigation.navigate("마이");
	};

	const { mutate: registerClub, isLoading } = useRegisterClub({
		onSuccess: () => {
			setShowConfirm(false);
			setCurrentStep(7);
		},
		onFailure: (message) => {
			Toast.show({
				type: "error",
				text1: "동아리 등록 요청 중 문제가 생겼어요",
				text2: message,
				position: "top",
				topOffset: 60,
				visibilityTime: 2000,
			});
			resetAndExit();
		},
	});

	const handleFormDataChange = (data: Partial<RegisterClubFormData>) => {
		setFormData((prev) => ({ ...prev, ...data }));
	};

	const handleNext = () => {
		if (focusTarget) {
			setShowEditSaveConfirm(true);
			return;
		}
		setFocusTarget(undefined);
		setCurrentStep((prev) => Math.min(prev + 1, 6));
	};

	const handleEditSave = () => {
		setShowEditSaveConfirm(false);
		setFocusTarget(undefined);
		setCurrentStep(6);
	};

	const handlePrevious = () => {
		setFocusTarget(undefined);
		setCurrentStep((prev) => Math.max(prev - 1, 0));
	};

	const handleEdit = (target: RegisterClubFocusTarget) => {
		const targetStep: Record<RegisterClubFocusTarget, number> = {
			clubName: 1,
			category: 2,
			department: 3,
			shortIntro: 3,
			recruitType: 4,
			minActivityPeriod: 4,
			hasDongbang: 4,
			clubSNSUrls: 4,
			clubDescription: 4,
			evidenceImages: 5,
		};
		setFocusTarget(target);
		setCurrentStep(targetStep[target]);
	};

	// 이전 on the first step exits the full-screen flow back to the MyPage tab.
	const handleExit = () => {
		setCurrentStep(0);
		navigation.navigate("마이");
	};

	const handleOpenConfirm = () => {
		// Check if user is logged in before showing the confirmation
		if (!user) {
			Toast.show({
				type: "error",
				text1: "로그인이 필요해요",
				text2: "동아리를 등록하려면 로그인해주세요",
				position: "top",
				topOffset: 60,
				visibilityTime: 2000,
			});
			openLoginSheet();
			return;
		}
		setShowConfirm(true);
	};

	const handleComplete = () => {
		registerClub({
			request: mapFormDataToRequest(formData),
			imageFile: formData.clubImageFile,
			activityImageFiles: formData.activityImages
				.filter(
					(image): image is EditableImage & { file: ImageFile } =>
						image.file !== undefined,
				)
				.map((image) => image.file),
			evidenceImageFiles: evidenceImages
				.filter(
					(image): image is EditableImage & { file: ImageFile } =>
						image.file !== undefined,
				)
				.map((image) => image.file),
		});
	};

	const screens = [
		<ManagerInfoScreen
			key="step0"
			formData={formData}
			onFormDataChange={handleFormDataChange}
			onNext={handleNext}
			onPrevious={handleExit}
		/>,
		<ClubBasicInfoScreen
			key="step1"
			formData={formData}
			focusTarget={focusTarget}
			nextLabel={focusTarget ? "수정완료" : undefined}
			onFormDataChange={handleFormDataChange}
			onNext={handleNext}
			onPrevious={handlePrevious}
		/>,
		<CategorySelectionScreen
			key="step2"
			formData={formData}
			nextLabel={focusTarget ? "수정완료" : undefined}
			onFormDataChange={handleFormDataChange}
			onNext={handleNext}
			onPrevious={handlePrevious}
		/>,
		<ClubAffiliationScreen
			key="step3"
			formData={formData}
			focusTarget={focusTarget}
			nextLabel={focusTarget ? "수정완료" : undefined}
			onFormDataChange={handleFormDataChange}
			onNext={handleNext}
			onPrevious={handlePrevious}
		/>,
		<ClubDetailsScreen
			key="step4"
			formData={formData}
			focusTarget={focusTarget}
			nextLabel={focusTarget ? "수정완료" : undefined}
			onFormDataChange={handleFormDataChange}
			onComplete={handleNext}
			onPrevious={handlePrevious}
			isLoading={isLoading}
		/>,
		<EvidenceInfoScreen
			key="step5"
			clubName={formData.clubName}
			focusTarget={focusTarget}
			nextLabel={focusTarget ? "수정완료" : undefined}
			evidenceImages={evidenceImages}
			onEvidenceImagesChange={setEvidenceImages}
			onNext={handleNext}
			onPrevious={handlePrevious}
		/>,
		<ApplicationReviewScreen
			key="step6"
			formData={formData}
			evidenceImages={evidenceImages}
			onEdit={handleEdit}
			onNext={handleOpenConfirm}
			onPrevious={handlePrevious}
		/>,
	];

	// 8 stages total: the 7 form steps plus the final confirmation popup,
	// so the bar is never fully filled while a form step is on screen.
	const progress = (currentStep + 1) / (screens.length + 1);
	if (currentStep === 7) {
		return (
			<ApplicationSubmittedScreen
				clubName={formData.clubName}
				clubImageUri={formData.clubImage}
				department={formData.department}
				shortIntro={formData.shortIntro}
				onComplete={resetAndExit}
			/>
		);
	}

	return (
		<>
			{React.cloneElement(screens[currentStep], { progress })}
			<RegisterClubConfirmModal
				visible={showConfirm}
				clubName={formData.clubName}
				isLoading={isLoading}
				onCancel={() => setShowConfirm(false)}
				onConfirm={handleComplete}
			/>
			<RegisterClubEditConfirmModal
				visible={showEditSaveConfirm}
				onCancel={() => setShowEditSaveConfirm(false)}
				onSave={handleEditSave}
			/>
		</>
	);
};
