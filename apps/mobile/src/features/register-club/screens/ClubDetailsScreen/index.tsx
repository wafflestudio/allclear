import { useCallback, useEffect, useRef, useState } from "react";
import {
	Animated,
	Keyboard,
	KeyboardAvoidingView,
	type LayoutChangeEvent,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Toast from "react-native-toast-message";
import MaterialIcons from "react-native-vector-icons/MaterialIcons";
import { FormNavigationButtons } from "@/features/register-club/components/FormNavigationButtons";
import { useRegisterClubFieldFocus } from "@/features/register-club/hooks/useRegisterClubFieldFocus";
import type { RegisterClubFormData } from "@/features/register-club/types";
import type { RegisterClubFocusTarget } from "@/features/register-club/types/focus";
import { areValidSnsUrls } from "@/features/register-club/validation";
import ClubSnsInputList from "@/shared/components/ClubSnsInputList";
import ImageUploadField from "@/shared/components/ImageUploadField";
import { CLUB_RECRUIT_TYPES } from "@/shared/constants/club";
import { Colors } from "@/shared/constants/colors";
import { typography } from "@/shared/constants/typography";
import {
	isActivityImageFileSizeAllowed,
	MAX_CLUB_ACTIVITY_IMAGES,
} from "@/shared/utils/activityImage";
import {
	decrementMinActivityPeriodValue,
	incrementMinActivityPeriodValue,
	type MinActivityPeriodMode,
} from "@/shared/utils/minActivityPeriod";
import { s, vs } from "@/shared/utils/scale";

type Props = {
	formData: RegisterClubFormData;
	onFormDataChange: (data: Partial<RegisterClubFormData>) => void;
	onComplete: () => void;
	onPrevious: () => void;
	isLoading?: boolean;
	progress?: number;
	nextLabel?: string;
	focusTarget?: RegisterClubFocusTarget;
};

export const ClubDetailsScreen = ({
	formData,
	onFormDataChange,
	onComplete,
	onPrevious,
	isLoading = false,
	progress,
	nextLabel,
	focusTarget,
}: Props) => {
	const scrollViewRef = useRef<ScrollView>(null);
	const [formY, setFormY] = useState(0);
	const [fieldYs, setFieldYs] = useState<
		Partial<Record<RegisterClubFocusTarget, number>>
	>({});
	const onFieldLayout =
		(target: RegisterClubFocusTarget) => (event: LayoutChangeEvent) => {
			const y = event.nativeEvent.layout.y;
			setFieldYs((previous) => ({
				...previous,
				[target]: y,
			}));
		};
	const getFieldY = (target: RegisterClubFocusTarget) => {
		const fieldY = fieldYs[target];
		return fieldY === undefined ? null : formY + fieldY;
	};
	const highlightedRecruitType = useRegisterClubFieldFocus({
		focusTarget,
		target: "recruitType",
		y: getFieldY("recruitType"),
		scrollViewRef,
	});
	const highlightedActivityPeriod = useRegisterClubFieldFocus({
		focusTarget,
		target: "minActivityPeriod",
		y: getFieldY("minActivityPeriod"),
		scrollViewRef,
	});
	const highlightedDongbang = useRegisterClubFieldFocus({
		focusTarget,
		target: "hasDongbang",
		y: getFieldY("hasDongbang"),
		scrollViewRef,
	});
	const highlightedSns = useRegisterClubFieldFocus({
		focusTarget,
		target: "clubSNSUrls",
		y: getFieldY("clubSNSUrls"),
		scrollViewRef,
	});
	const highlightedDescription = useRegisterClubFieldFocus({
		focusTarget,
		target: "clubDescription",
		y: getFieldY("clubDescription"),
		scrollViewRef,
	});
	const isDescriptionFocusedRef = useRef(false);
	const [minActivityPeriodMode, setMinActivityPeriodMode] =
		useState<MinActivityPeriodMode>(
			formData.minActivityPeriodInput ? "number" : "none",
		);

	const minActivityPeriodSemesters =
		parseInt(formData.minActivityPeriodInput, 10) || 0;

	const setHasDongbang = (value: boolean) => {
		onFormDataChange(
			value
				? { hasDongbang: true }
				: { hasDongbang: false, dongbangLocation: "" },
		);
	};

	const handleMinActivityPeriodModeChange = (mode: MinActivityPeriodMode) => {
		setMinActivityPeriodMode(mode);
		onFormDataChange({
			minActivityPeriodInput: mode === "number" ? "1" : "",
		});
	};

	const incrementMinActivityPeriod = () => {
		const next = incrementMinActivityPeriodValue(minActivityPeriodSemesters);
		setMinActivityPeriodMode(next.mode);
		onFormDataChange({ minActivityPeriodInput: next.value });
	};

	const decrementMinActivityPeriod = () => {
		const next = decrementMinActivityPeriodValue(minActivityPeriodSemesters);
		setMinActivityPeriodMode(next.mode);
		onFormDataChange({ minActivityPeriodInput: next.value });
	};

	const scrollToDescription = useCallback(() => {
		requestAnimationFrame(() => {
			scrollViewRef.current?.scrollToEnd({ animated: true });
		});
	}, []);

	useEffect(() => {
		const keyboardEvent =
			Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
		const keyboardSubscription = Keyboard.addListener(
			keyboardEvent,
			(event) => {
				if (isDescriptionFocusedRef.current) {
					if (Platform.OS === "ios") {
						Keyboard.scheduleLayoutAnimation(event);
					}
					scrollToDescription();
				}
			},
		);

		return () => keyboardSubscription.remove();
	}, [scrollToDescription]);

	const isComplete =
		formData.recruitType.trim() &&
		areValidSnsUrls(formData.clubSNSUrls) &&
		formData.clubDescription.trim() &&
		(minActivityPeriodMode === "none" ||
			formData.minActivityPeriodInput.trim());

	return (
		<SafeAreaView edges={["top", "left", "right"]} style={styles.container}>
			<KeyboardAvoidingView
				style={styles.keyboardAvoidingView}
				behavior={Platform.OS === "ios" ? "padding" : "height"}
			>
				<ScrollView
					ref={scrollViewRef}
					style={styles.scrollView}
					contentContainerStyle={styles.content}
					keyboardShouldPersistTaps="handled"
					keyboardDismissMode={
						Platform.OS === "ios" ? "interactive" : "on-drag"
					}
				>
					<View style={styles.header}>
						<Text style={styles.title}>
							<Text style={styles.clubName}>{formData.clubName}</Text>
							<Text>의</Text>
							{"\n"}
							<Text>세부정보를 입력해주세요</Text>
						</Text>
						<Text style={styles.subtitle}>
							관리하기 탭에서 언제든 수정할 수 있어요
						</Text>
					</View>

					<View
						style={styles.form}
						onLayout={(event) => setFormY(event.nativeEvent.layout.y)}
					>
						{/* Recruitment Type */}
						<Animated.View
							style={[
								styles.fieldWrapper,
								styles.highlightedFieldLayout,
								{ backgroundColor: highlightedRecruitType },
							]}
							onLayout={onFieldLayout("recruitType")}
						>
							<Text style={styles.fieldLabel}>모집 형태</Text>
							<View style={styles.buttonGroup}>
								{CLUB_RECRUIT_TYPES.map((type) => (
									<Pressable
										key={type}
										style={[
											styles.typeButton,
											formData.recruitType === type &&
												styles.typeButtonSelected,
										]}
										onPress={() => onFormDataChange({ recruitType: type })}
									>
										<Text
											style={[
												styles.typeButtonText,
												formData.recruitType === type &&
													styles.typeButtonTextSelected,
											]}
										>
											{type}
										</Text>
									</Pressable>
								))}
							</View>
							<Text style={styles.validationText}>
								모집 형태를 선택해주세요
							</Text>
						</Animated.View>

						{/* Activity Period */}
						<Animated.View
							style={[
								styles.fieldWrapper,
								styles.highlightedFieldLayout,
								{ backgroundColor: highlightedActivityPeriod },
							]}
							onLayout={onFieldLayout("minActivityPeriod")}
						>
							<Text style={styles.fieldLabel}>(최소) 활동 기간</Text>
							<View style={styles.periodRow}>
								<View style={styles.modeButtons}>
									<Pressable
										style={[
											styles.typeButton,
											minActivityPeriodMode === "none" &&
												styles.typeButtonSelected,
										]}
										onPress={() => handleMinActivityPeriodModeChange("none")}
									>
										<Text
											style={[
												styles.typeButtonText,
												minActivityPeriodMode === "none" &&
													styles.typeButtonTextSelected,
											]}
										>
											없음
										</Text>
									</Pressable>
									<Pressable
										style={[
											styles.typeButton,
											minActivityPeriodMode === "number" &&
												styles.typeButtonSelected,
										]}
										onPress={() => handleMinActivityPeriodModeChange("number")}
									>
										<Text
											style={[
												styles.typeButtonText,
												minActivityPeriodMode === "number" &&
													styles.typeButtonTextSelected,
											]}
										>
											있음
										</Text>
									</Pressable>
								</View>

								<View style={styles.periodStepper}>
									<Text style={styles.semesterValue}>
										{minActivityPeriodSemesters}학기
									</Text>
									<View style={styles.stepperPill}>
										<Pressable
											style={styles.stepperButton}
											onPress={decrementMinActivityPeriod}
										>
											<MaterialIcons
												name="remove"
												size={18}
												color={Colors.BODYTEXT_SUB}
											/>
										</Pressable>
										<View style={styles.stepperDivider} />
										<Pressable
											style={styles.stepperButton}
											onPress={incrementMinActivityPeriod}
										>
											<MaterialIcons
												name="add"
												size={18}
												color={Colors.BODYTEXT_SUB}
											/>
										</Pressable>
									</View>
								</View>
							</View>
						</Animated.View>

						{/* Dongbang */}
						<Animated.View
							style={[
								styles.fieldWrapper,
								styles.highlightedFieldLayout,
								{ backgroundColor: highlightedDongbang },
							]}
							onLayout={onFieldLayout("hasDongbang")}
						>
							<Text style={styles.fieldLabel}>동방 보유 여부</Text>
							<View style={styles.buttonGroup}>
								<Pressable
									style={[
										styles.typeButton,
										formData.hasDongbang && styles.typeButtonSelected,
									]}
									onPress={() => setHasDongbang(true)}
								>
									<Text
										style={[
											styles.typeButtonText,
											formData.hasDongbang && styles.typeButtonTextSelected,
										]}
									>
										보유
									</Text>
								</Pressable>
								<Pressable
									style={[
										styles.typeButton,
										!formData.hasDongbang && styles.typeButtonSelected,
									]}
									onPress={() => setHasDongbang(false)}
								>
									<Text
										style={[
											styles.typeButtonText,
											!formData.hasDongbang && styles.typeButtonTextSelected,
										]}
									>
										미보유
									</Text>
								</Pressable>
							</View>

							{formData.hasDongbang && (
								<View style={styles.iconInputRow}>
									<MaterialIcons
										name="location-on"
										size={20}
										color={Colors.BODYTEXT_DISABLED}
									/>
									<TextInput
										style={styles.iconInput}
										placeholder="활동 장소를 입력하세요"
										placeholderTextColor={Colors.BODYTEXT_DISABLED}
										value={formData.dongbangLocation}
										onChangeText={(text) =>
											onFormDataChange({ dongbangLocation: text })
										}
										maxLength={100}
									/>
								</View>
							)}
							<Text style={styles.validationText}>
								동방 보유 여부를 알려주세요
							</Text>
						</Animated.View>

						<ClubSnsInputList
							urls={formData.clubSNSUrls}
							onChange={(clubSNSUrls) => onFormDataChange({ clubSNSUrls })}
							style={styles.highlightedFieldLayout}
							highlightColor={highlightedSns}
							onLayout={onFieldLayout("clubSNSUrls")}
						/>

						<ImageUploadField
							title="활동 사진 (선택)"
							description="동아리 활동 모습을 최대 5장까지 등록할 수 있어요"
							images={formData.activityImages}
							onChange={(activityImages) =>
								onFormDataChange({ activityImages })
							}
							maxCount={MAX_CLUB_ACTIVITY_IMAGES}
							errorTitle="활동 사진을 불러오지 못했어요"
							fileNamePrefix="club_activity"
							isFileSizeAllowed={isActivityImageFileSizeAllowed}
							onRejectedFiles={(count) =>
								Toast.show({
									type: "error",
									text1: "10MB 이하 사진만 등록할 수 있어요",
									text2: `${count}장의 활동 사진을 제외했어요`,
									position: "top",
								})
							}
						/>

						{/* Description */}
						<Animated.View
							style={[
								styles.fieldWrapper,
								styles.highlightedFieldLayout,
								{ backgroundColor: highlightedDescription },
							]}
							onLayout={onFieldLayout("clubDescription")}
						>
							<Text style={styles.fieldLabel}>동아리 추가 설명</Text>
							<TextInput
								style={styles.descriptionInput}
								placeholder="동아리에 대해 자세히 설명해주세요"
								placeholderTextColor={Colors.BODYTEXT_DISABLED}
								value={formData.clubDescription}
								onChangeText={(text) =>
									onFormDataChange({ clubDescription: text })
								}
								maxLength={500}
								multiline
								textAlignVertical="top"
								onFocus={() => {
									isDescriptionFocusedRef.current = true;
									if (Keyboard.isVisible()) {
										scrollToDescription();
									}
								}}
								onBlur={() => {
									isDescriptionFocusedRef.current = false;
								}}
							/>
							<Text style={styles.validationText}>
								동아리 추가 설명은 필수 입력 정보예요.
							</Text>
						</Animated.View>
					</View>
				</ScrollView>

				<FormNavigationButtons
					onPrevious={onPrevious}
					onNext={onComplete}
					isNextDisabled={!isComplete || isLoading}
					nextLabel={nextLabel}
					progress={progress}
				/>
			</KeyboardAvoidingView>
		</SafeAreaView>
	);
};

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: Colors.WHITE,
	},
	keyboardAvoidingView: {
		flex: 1,
	},
	scrollView: {
		flex: 1,
	},
	content: {
		padding: s(20),
		paddingBottom: vs(20),
	},
	header: {
		marginBottom: vs(32),
	},
	title: {
		...typography.headerXXL,
		color: Colors.BODYTEXT_MAIN,
		marginBottom: vs(8),
	},
	clubName: {
		color: Colors.BUTTON_SELECTED,
		fontWeight: "800",
	},
	subtitle: {
		...typography.bodyMRegular,
		color: Colors.BODYTEXT_SUB,
	},
	form: {
		gap: vs(24),
	},
	fieldWrapper: {
		gap: vs(8),
	},
	highlightedFieldLayout: {
		marginHorizontal: -s(20),
		paddingHorizontal: s(20),
		marginVertical: -vs(8),
		paddingVertical: vs(8),
	},
	fieldLabel: {
		...typography.headerXLSemibold,
		color: Colors.BODYTEXT_SUB,
	},
	buttonGroup: {
		flexDirection: "row",
		gap: s(8),
	},
	typeButton: {
		flex: 1,
		paddingVertical: vs(14),
		paddingHorizontal: s(12),
		borderRadius: 12,
		borderWidth: 1,
		borderColor: Colors.BODYTEXT_DISABLED,
		backgroundColor: Colors.WHITE,
		alignItems: "center",
	},
	typeButtonSelected: {
		backgroundColor: Colors.BUTTON_SELECTED,
		borderColor: Colors.BUTTON_SELECTED,
	},
	typeButtonText: {
		...typography.bodyMMedium,
		color: Colors.BODYTEXT_DISABLED,
	},
	typeButtonTextSelected: {
		color: Colors.WHITE,
		fontWeight: "600",
	},
	periodRow: {
		flexDirection: "row",
		alignItems: "flex-end",
		gap: s(16),
	},
	modeButtons: {
		flex: 1,
		flexDirection: "row",
		gap: s(8),
	},
	periodStepper: {
		alignItems: "center",
		gap: vs(6),
	},
	semesterValue: {
		...typography.headerL,
		color: Colors.BODYTEXT_MAIN,
	},
	stepperPill: {
		flexDirection: "row",
		alignItems: "center",
		borderRadius: 8,
		backgroundColor: Colors.BACKGROUND_SUB,
	},
	stepperButton: {
		paddingHorizontal: s(16),
		paddingVertical: vs(8),
		justifyContent: "center",
		alignItems: "center",
	},
	stepperDivider: {
		width: 1,
		height: vs(16),
		backgroundColor: Colors.BODYTEXT_DISABLED,
	},
	iconInputRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: s(8),
	},
	iconInput: {
		flex: 1,
		...typography.bodyMRegular,
		color: Colors.BODYTEXT_MAIN,
		paddingHorizontal: s(16),
		paddingVertical: vs(8),
		borderWidth: 1,
		borderColor: Colors.BODYTEXT_DISABLED,
		borderRadius: 8,
		backgroundColor: Colors.WHITE,
	},
	descriptionInput: {
		minHeight: vs(60),
		...typography.bodyMRegular,
		color: Colors.BODYTEXT_MAIN,
		paddingHorizontal: s(16),
		paddingVertical: vs(12),
		borderWidth: 1,
		borderColor: Colors.BODYTEXT_DISABLED,
		borderRadius: 8,
		backgroundColor: Colors.WHITE,
	},
	validationText: {
		...typography.bodyMRegular,
		color: Colors.POINTCOLOR,
	},
});
