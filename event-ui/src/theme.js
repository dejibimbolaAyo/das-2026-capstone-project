import { createTheme } from '@mui/material/styles';

// Design tokens live here once. Components read them; they never hard-code colours.
export const theme = createTheme({
  palette: {
    primary: { main: '#0B7A41', dark: '#075a30', light: '#e5f3e9', contrastText: '#ffffff' },
    secondary: { main: '#d66b50', dark: '#ad4d36', light: '#fff0e9' },
    background: { default: '#f4f6f3', paper: '#ffffff' },
    text: { primary: '#17251d', secondary: '#68766e' },
    divider: '#e3e9e4',
  },
  shape: { borderRadius: 14 },
  typography: {
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    h1: { fontWeight: 850, letterSpacing: '-.045em' },
    h2: { fontWeight: 850, letterSpacing: '-.04em' },
    h3: { fontWeight: 850, letterSpacing: '-.035em' },
    h4: { fontWeight: 800, letterSpacing: '-.03em' },
    h5: { fontWeight: 750, letterSpacing: '-.02em' },
    h6: { fontWeight: 720, letterSpacing: '-.015em' },
    button: { letterSpacing: '.005em' },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { minHeight: '100vh', backgroundImage: 'linear-gradient(180deg, #f8faf8 0%, #f1f5f1 100%)' },
        '::selection': { backgroundColor: '#b8e4c6', color: '#123d25' },
      },
    },
    MuiAppBar: {
      styleOverrides: {
        root: {
          background: 'linear-gradient(105deg, #075a30 0%, #0b7a41 65%, #12864d 100%)',
          boxShadow: '0 8px 26px rgba(13, 61, 35, .14)',
          borderBottom: '1px solid rgba(255,255,255,.14)',
        },
      },
    },
    MuiToolbar: {
      styleOverrides: { root: { minHeight: '68px !important' } },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          minHeight: 40,
          borderRadius: 11,
          paddingInline: 16,
          textTransform: 'none',
          fontWeight: 720,
          transition: 'transform .16s ease, box-shadow .16s ease, background-color .16s ease',
          '&:focus-visible': { outline: '3px solid #f4b740', outlineOffset: 2 },
          '&.Mui-disabled': { opacity: .58 },
        },
        contained: {
          boxShadow: '0 5px 13px rgba(11, 122, 65, .18)',
          '&:hover': { transform: 'translateY(-1px)', boxShadow: '0 8px 18px rgba(11, 122, 65, .24)' },
          '&:active': { transform: 'translateY(0)' },
        },
        outlined: {
          borderWidth: 1.5,
          '&:hover': { borderWidth: 1.5, backgroundColor: '#edf6ef', transform: 'translateY(-1px)' },
        },
        text: { '&:hover': { backgroundColor: 'rgba(11,122,65,.08)' } },
        sizeLarge: { minHeight: 48, borderRadius: 13, paddingInline: 22, fontSize: '1rem' },
      },
    },
    MuiTextField: {
      defaultProps: { size: 'medium' },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          backgroundColor: '#fff',
          '& .MuiOutlinedInput-notchedOutline': { borderColor: '#dce5de' },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#8bb99a' },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderWidth: 2, borderColor: '#0b7a41' },
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          overflow: 'hidden',
          borderRadius: 18,
          borderColor: '#e3e9e4',
          boxShadow: '0 3px 14px rgba(23, 55, 34, .045)',
          transition: 'transform .2s ease, box-shadow .2s ease, border-color .2s ease',
          '&:hover': {
            transform: 'translateY(-4px)',
            borderColor: '#b6d6c0',
            boxShadow: '0 14px 32px rgba(23, 55, 34, .12)',
          },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 9, fontWeight: 700 },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: { borderRadius: 18, boxShadow: '0 24px 70px rgba(12, 38, 22, .2)' },
      },
    },
  },
});
