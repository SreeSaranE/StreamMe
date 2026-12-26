import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { applyPreferencesToDom, loadPreferences } from './preferences.ts';
import { applyTypographyToDom } from './typography.ts';
import './styles.css';

applyTypographyToDom();
applyPreferencesToDom(loadPreferences());

createRoot(document.getElementById('root')!).render(<App />);
