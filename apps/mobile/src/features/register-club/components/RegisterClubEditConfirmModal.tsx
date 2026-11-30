import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Colors } from "@/shared/constants/colors";
import { typography } from "@/shared/constants/typography";
import { s, vs } from "@/shared/utils/scale";

type Props = {
	visible: boolean;
	onCancel: () => void;
	onSave: () => void;
};

export const RegisterClubEditConfirmModal = ({
	visible,
	onCancel,
	onSave,
}: Props) => (
	<Modal
		visible={visible}
		transparent
		animationType="fade"
		onRequestClose={onCancel}
	>
		<View style={styles.backdrop}>
			<View style={styles.card}>
				<Text style={styles.title}>수정사항을 저장할까요?</Text>
				<Text style={styles.message}>
					수정하신 동아리의 세부정보를 저장할게요.{"\n"}
					신청내용확인 페이지로 돌아가{"\n"}
					다시 한번 확인해주세요.
				</Text>

				<View style={styles.buttonRow}>
					<Pressable
						style={[styles.button, styles.cancelButton]}
						onPress={onCancel}
					>
						<Text style={styles.cancelText}>취소</Text>
					</Pressable>
					<Pressable
						style={({ pressed }) => [
							styles.button,
							styles.saveButton,
							pressed && styles.saveButtonPressed,
						]}
						onPress={onSave}
					>
						<Text style={styles.saveText}>저장</Text>
					</Pressable>
				</View>
			</View>
		</View>
	</Modal>
);

const styles = StyleSheet.create({
	backdrop: {
		flex: 1,
		backgroundColor: Colors.BACKGROUND_DIM,
		justifyContent: "center",
		alignItems: "center",
		paddingHorizontal: s(20),
	},
	card: {
		width: "100%",
		backgroundColor: Colors.WHITE,
		borderRadius: s(20),
		paddingHorizontal: s(20),
		paddingVertical: vs(28),
		alignItems: "center",
	},
	title: {
		...typography.headerL,
		color: Colors.BODYTEXT_MAIN,
		textAlign: "center",
	},
	message: {
		...typography.bodyMRegular,
		color: Colors.BODYTEXT_MAIN,
		textAlign: "center",
		marginTop: vs(16),
		lineHeight: vs(28),
	},
	buttonRow: {
		flexDirection: "row",
		gap: s(12),
		marginTop: vs(28),
		width: "100%",
	},
	button: {
		flex: 1,
		paddingVertical: vs(14),
		borderRadius: 12,
		alignItems: "center",
		justifyContent: "center",
	},
	cancelButton: {
		borderWidth: 1,
		borderColor: Colors.BUTTON_SELECTED,
		backgroundColor: Colors.WHITE,
	},
	cancelText: {
		...typography.headerL,
		color: Colors.BUTTON_SELECTED,
	},
	saveButton: {
		backgroundColor: Colors.BUTTON_SELECTED,
	},
	saveButtonPressed: {
		backgroundColor: Colors.BUTTON_PUSH,
	},
	saveText: {
		...typography.headerL,
		color: Colors.TEXT_BUTTON_SELECTED,
	},
});
