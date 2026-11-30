## PATCHES

This directory contains patches for the following libraries:

- `react-native-dropdown-picker`: use Gesture Handler scrollables so dropdown lists handle
  touch and scrolling correctly on Android.
- `react-native-splash-screen`: display the iOS launch storyboard inside the scene window
  without waiting on the main run loop. The existing JS `hide()` call removes it.

Remove the dropdown picker patch after verifying that the school and major dropdowns scroll correctly on a
physical Android device without it.
