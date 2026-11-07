// Фирменная палитра FILLY — цвета сняты из стайлгайда (Figma).

export const palette = {
  blue100: '#98D1F8',
  blue200: '#79C2F6',
  blue300: '#5FB4F4',
  blue400: '#4B8FC3',
  blue500: '#386B92',

  ochre100: '#F6C78A',
  ochre200: '#F4B566',
  ochre300: '#F2A348',
  ochre400: '#C18239',
  ochre500: '#91622A',

  grey50: '#F4F4F4',
  grey200: '#D1D1D2',
  grey500: '#757577',
  grey700: '#47474A',
  grey900: '#19191C',

  white: '#FFFFFF',
  error: '#BD281C',
};

// Семантические цвета: экраны и компоненты используют их, а не палитру напрямую.
export const colors = {
  background: palette.white,
  text: palette.grey900,
  textMuted: palette.grey500,

  inputBg: palette.white,
  inputBgDisabled: palette.grey50,
  inputBorder: palette.grey200,
  inputBorderActive: palette.blue500,
  inputBorderError: palette.error,
  placeholder: '#9B9B9B',

  buttonActive: palette.blue500,
  buttonPressed: palette.blue400,
  buttonDisabled: palette.grey200,
  buttonText: palette.grey50,
  buttonTextDisabled: palette.grey500,

  logoWordmark: palette.grey700,
  error: palette.error,
};
