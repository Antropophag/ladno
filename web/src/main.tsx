import brand from '../../config/brand.json';
import React from 'react'; import ReactDOM from 'react-dom/client';
import '@fontsource/inter/cyrillic-400.css'; import '@fontsource/inter/cyrillic-600.css'; import '@fontsource/inter/latin-400.css'; import '@fontsource/inter/latin-600.css';
import '@mantine/core/styles.css'; import './styles/global.css';
import { MantineProvider, createTheme } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import App from './App';

const { colors } = brand;
for(const [name,value] of Object.entries(colors)) document.documentElement.style.setProperty(`--${name === 'terracotta' ? 'terra' : name}`, value);
const closeButtonProps = { 'aria-label': 'Закрыть' };
const theme=createTheme({
  components: {
    Drawer: { defaultProps: { closeButtonProps } },
    Modal: { defaultProps: { closeButtonProps } },
  },
  fontFamily:'Inter, sans-serif',headings:{fontFamily:'Inter, sans-serif',fontWeight:'600'},primaryColor:'forest',primaryShade:7,colors:{forest:[
    colors['action-0'], colors['action-1'], colors['action-2'], colors['action-3'], colors['action-4'],
    colors['action-5'], colors['action-6'], colors.green, colors['action-8'], colors['action-9'],
  ]},defaultRadius:'md',cursorType:'pointer'});
const queryClient=new QueryClient({defaultOptions:{queries:{staleTime:5000,refetchInterval:15000,refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:(n,e)=>((e as {code?:string}).code==='offline'?n<2:n<1)},mutations:{retry:false,networkMode:'always'}}});
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><MantineProvider theme={theme} forceColorScheme="light"><QueryClientProvider client={queryClient}><BrowserRouter><App queryClient={queryClient}/></BrowserRouter></QueryClientProvider></MantineProvider></React.StrictMode>);
