import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { attackList } from './derive.js';

const DataContext = createContext(null);
const UiContext = createContext(null);

async function fetchFirstJson(urls, validate, label) {
  let lastErr = '';
  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        lastErr = `HTTP ${res.status} for ${url}`;
        continue;
      }
      const parsed = await res.json();
      if (validate(parsed)) return { data: parsed, error: '' };
      lastErr = `Empty or invalid ${label} at ${url}`;
    } catch (err) {
      lastErr = err && err.message ? err.message : String(err);
    }
  }
  return { data: null, error: lastErr || `${label} could not be loaded` };
}

export function DataProvider({ children }) {
  const [state, setState] = useState({
    loading: true,
    loaded: false,
    data: null,
    errorDetail: '',
    registry: null,
    errors: [],
    errorsNote: '',
    errorsError: '',
  });
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setState((prev) => ({
      ...prev,
      loading: true,
      loaded: false,
      errorDetail: '',
      errorsError: '',
    }));
    const depUrls = ['../deployments.json', './deployments.json', '/deployments.json', '/scrub/deployments.json'];
    const dep = await fetchFirstJson(
      depUrls,
      (parsed) => parsed && typeof parsed === 'object',
      'deployments.json'
    );
    if (id !== requestId.current) return;
    if (!dep.data) {
      setState({
        loading: false,
        loaded: false,
        data: null,
        errorDetail: dep.error,
        registry: null,
        errors: [],
        errorsNote: '',
        errorsError: '',
      });
      return;
    }
    const errUrls = ['../errors.json', './errors.json', '/errors.json', '/scrub/errors.json'];
    const reg = await fetchFirstJson(
      errUrls,
      (parsed) => parsed && Array.isArray(parsed.errors),
      'errors.json'
    );
    if (id !== requestId.current) return;
    setState({
      loading: false,
      loaded: true,
      data: dep.data,
      errorDetail: '',
      registry: reg.data,
      errors: reg.data ? reg.data.errors : [],
      errorsNote: reg.data && reg.data.note ? reg.data.note : '',
      errorsError: reg.data ? '' : reg.error || 'errors.json could not be loaded',
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const value = useMemo(() => {
    const data = state.data;
    const attacks = data ? attackList(data) : [];
    const evidence = Array.isArray(data?.evidenceMatrix?.rows) ? data.evidenceMatrix.rows : [];
    return {
      ...state,
      data,
      attacks,
      evidence,
      retry: load,
    };
  }, [state, load]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData() {
  const value = useContext(DataContext);
  if (!value) throw new Error('useData must be used inside DataProvider');
  return value;
}

export function UiProvider({ children }) {
  const [toast, setToast] = useState({ message: '', visible: false });
  const timer = useRef(null);

  const showToast = useCallback((message) => {
    setToast({ message, visible: true });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setToast((t) => ({ ...t, visible: false }));
    }, 1800);
  }, []);

  const copyText = useCallback(
    async (text) => {
      let ok = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          ok = true;
        }
      } catch (_) {
        /* fall through */
      }
      if (!ok) {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          ok = document.execCommand('copy');
          ta.remove();
        } catch (_) {
          ok = false;
        }
      }
      showToast(ok ? 'Copied to clipboard' : 'Copy failed. Select and copy manually');
      return ok;
    },
    [showToast]
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <UiContext.Provider value={{ toast, showToast, copyText }}>
      {children}
    </UiContext.Provider>
  );
}

export function useUi() {
  const value = useContext(UiContext);
  if (!value) throw new Error('useUi must be used inside UiProvider');
  return value;
}
