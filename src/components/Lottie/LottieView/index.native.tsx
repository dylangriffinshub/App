import LottieView from 'lottie-react-native';

// Native Lottie views wait for the boot splash to finish hiding to avoid splash glitches on launch.
// See https://github.com/Expensify/App/issues/34696.
const shouldWaitForSplashScreen = true;

export {shouldWaitForSplashScreen};
export default LottieView;
