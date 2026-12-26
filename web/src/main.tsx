import brand from '../../config/brand.json';
import React from 'react'; import ReactDOM from 'react-dom/client';
import '@fontsource/inter/cyrillic-400.css'; import '@fontsource/inter/cyrillic-600.css'; import '@fontsource/inter/latin-400.css'; import '@fontsource/inter/latin-600.css';
import '@mantine/core/styles.css'; import './styles/global.css';
import {Drawer,MantineProvider,Modal,createTheme} from '@mantine/core'; import {QueryClient,QueryClientProvider} from '@tanstack/react-query'; import {BrowserRouter} from 'react-router-dom'; import App from './App';
for(const [name,value] of Object.entries(brand.colors)) document.documentElement.style.setProperty(`--${name === 'terracotta' ? 'terra' : name}`, value);
const closeButtonProps = { 'aria-label': 'Закрыть' };
const theme=createTheme({
  components: {
    Drawer: Drawer.extend({ defaultProps: { closeButtonProps } }),
    Modal: Modal.extend({ defaultProps: { closeButtonProps } }),
  },
  fontFamily:'Inter, sans-serif',headings:{fontFamily:'Inter, sans-serif',fontWeight:'600'},primaryColor:'forest',primaryShade:7,colors:{forest:['#eef3ff','#e2eaff','#c4d5ff','#9ab7ff','#759bff','#527ff2','#3868e6',brand.colors.green,'#1e49b5','#183a91']},defaultRadius:'md',cursorType:'pointer'});
const queryClient=new QueryClient({defaultOptions:{queries:{staleTime:5000,refetchInterval:15000,refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:(n,e)=>((e as {code?:string}).code==='offline'?n<2:n<1)},mutations:{retry:false,networkMode:'always'}}});
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><MantineProvider theme={theme} forceColorScheme="light"><QueryClientProvider client={queryClient}><BrowserRouter><App queryClient={queryClient}/></BrowserRouter></QueryClientProvider></MantineProvider></React.StrictMode>);
