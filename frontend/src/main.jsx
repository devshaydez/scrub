import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.jsx';
import { DataProvider, UiProvider } from './lib/context.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <UiProvider>
      <DataProvider>
        <App />
      </DataProvider>
    </UiProvider>
  </StrictMode>
);
