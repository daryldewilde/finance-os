import { createTheme } from '@mui/material/styles';

const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: {
      main: '#C9A24B',
    },
    secondary: {
      main: '#8B93A5',
    },
    background: {
      default: '#171C25',
      paper: '#2A3140',
    },
    text: {
      primary: '#EDEEF2',
      secondary: '#8B93A5',
    },
  },
  typography: {
    fontFamily: 'Inter, Arial, sans-serif',
  },
});

export default theme;