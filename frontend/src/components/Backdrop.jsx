import { useEffect, useRef } from 'react';

const BASE = import.meta.env.BASE_URL || '/scrub/dashboard/';

export function Backdrop({ fixed = false }) {
  const coverRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  useEffect(() => {
    const cover = coverRef.current;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!cover || !video || !canvas) return undefined;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection || {};
    if (reduced.matches || conn.saveData) return undefined;

    let ctx = null;
    try {
      ctx = canvas.getContext('2d');
    } catch (_) {
      ctx = null;
    }
    if (!ctx) return undefined;

    const MAX_W = 960;
    const MIN_W = 480;
    const FPS = 30;
    const STEP = 1000 / FPS;

    let frames = [];
    let pending = 0;
    let ended = false;
    let started = false;
    let stopped = false;
    let rafId = 0;
    let lastTick = 0;
    let acc = 0;
    let index = 0;
    let dir = 1;
    let visible = true;
    let lastCaptured = -1;
    let capW = 0;
    let capH = 0;
    let scratch = null;
    let scratchCtx = null;
    let startFallback = 0;
    let idleId = 0;
    let bootTimer = 0;
    let io = null;

    const revokeFrames = () => {
      frames.forEach((f) => {
        if (f && f.url) URL.revokeObjectURL(f.url);
      });
    };

    function fail() {
      if (started || stopped) return;
      stopped = true;
      cancelAnimationFrame(rafId);
      clearTimeout(startFallback);
      canvas.hidden = true;
      video.hidden = false;
      try {
        video.loop = true;
        video.currentTime = 0;
        video.play().catch(() => {});
      } catch (_) {
        /* poster remains visible via CSS */
      }
    }

    function drawFrame(i) {
      const frame = frames[i];
      if (frame && frame.img) ctx.drawImage(frame.img, 0, 0, canvas.width, canvas.height);
    }

    function tick(now) {
      if (stopped) return;
      rafId = requestAnimationFrame(tick);
      if (!visible || document.hidden) {
        lastTick = now;
        acc = 0;
        return;
      }
      let dt = now - lastTick;
      lastTick = now;
      if (dt > 250) dt = STEP;
      acc += dt;
      let moved = false;
      while (acc >= STEP) {
        acc -= STEP;
        index += dir;
        if (index >= frames.length) {
          index = frames.length - 2;
          dir = -1;
        } else if (index < 0) {
          index = 1;
          dir = 1;
        }
        moved = true;
      }
      if (moved) drawFrame(index);
    }

    function maybeStart() {
      if (ended && pending === 0 && !started && !stopped) parseEnded();
    }

    function parseEnded() {
      const framesLeft = frames.filter((f) => f.ok && f.img);
      if (framesLeft.length < 12 || !capW || !capH) {
        fail();
        return;
      }
      frames = framesLeft;
      canvas.width = capW;
      canvas.height = capH;
      try {
        video.pause();
      } catch (_) {
        /* no-op */
      }
      video.hidden = true;
      canvas.hidden = false;
      started = true;
      drawFrame(0);
      lastTick = performance.now();
      rafId = requestAnimationFrame(tick);
    }

    function captureFrame(mediaTime) {
      if (ended || stopped || !video.videoWidth) return;
      if (mediaTime === lastCaptured) return;
      lastCaptured = mediaTime;
      if (!scratch) return;
      const slot = { ok: false, img: null, url: '' };
      frames.push(slot);
      pending += 1;
      try {
        scratchCtx.drawImage(video, 0, 0, capW, capH);
      } catch (_) {
        pending -= 1;
        return;
      }
      scratch.toBlob(
        (blob) => {
          if (stopped) {
            pending -= 1;
            return;
          }
          if (!blob) {
            pending -= 1;
            maybeStart();
            return;
          }
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            slot.ok = true;
            slot.img = img;
            slot.url = url;
            pending -= 1;
            maybeStart();
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            pending -= 1;
            maybeStart();
          };
          img.src = url;
        },
        'image/jpeg',
        0.82
      );
    }

    function scheduleCapture() {
      if (ended || stopped) return;
      if (typeof video.requestVideoFrameCallback === 'function') {
        video.requestVideoFrameCallback((_now, meta) => {
          captureFrame(meta.mediaTime);
          scheduleCapture();
        });
      } else {
        const poll = () => {
          if (ended || stopped) return;
          if (video.currentTime !== lastCaptured) captureFrame(video.currentTime);
          requestAnimationFrame(poll);
        };
        requestAnimationFrame(poll);
      }
    }

    function prepareCapture() {
      if (!video.videoWidth || !video.videoHeight) return;
      const want = Math.min(MAX_W, Math.max(MIN_W, Math.round((window.innerWidth * 1.15) / 2) * 2));
      const ratio = video.videoHeight / video.videoWidth;
      capW = want;
      capH = Math.max(2, Math.round((want * ratio) / 2) * 2);
      scratch = document.createElement('canvas');
      scratch.width = capW;
      scratch.height = capH;
      scratchCtx = scratch.getContext('2d');
      if (!scratchCtx) {
        fail();
        return;
      }
      scheduleCapture();
    }

    const onLoaded = () => prepareCapture();
    const onEnded = () => {
      ended = true;
      maybeStart();
      startFallback = window.setTimeout(() => {
        if (!started && !stopped) parseEnded();
      }, 2500);
    };
    const onError = () => fail();
    const onVisibility = () => {
      lastTick = performance.now();
      acc = 0;
    };

    video.addEventListener('loadedmetadata', onLoaded, { once: true });
    video.addEventListener('ended', onEnded);
    video.addEventListener('error', onError, { once: true });

    if ('IntersectionObserver' in window && !fixed) {
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => { visible = entry.isIntersecting; });
        },
        { threshold: 0.05 }
      );
      io.observe(cover);
    }
    document.addEventListener('visibilitychange', onVisibility);

    const boot = () => {
      if (reduced.matches || conn.saveData || stopped) return;
      video.preload = 'auto';
      try {
        video.load();
      } catch (_) {
        /* no-op */
      }
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          video.hidden = true;
          canvas.hidden = true;
          stopped = true;
        });
      }
    };

    if ('requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(boot, { timeout: 1600 });
    } else {
      bootTimer = window.setTimeout(boot, 300);
    }

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      clearTimeout(startFallback);
      clearTimeout(bootTimer);
      if (idleId && 'cancelIdleCallback' in window) window.cancelIdleCallback(idleId);
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('error', onError);
      try {
        video.pause();
      } catch (_) {
        /* no-op */
      }
      revokeFrames();
    };
  }, [fixed]);

  return (
    <div className={`cover-bg${fixed ? ' page-bg' : ''}`} id={fixed ? 'page-bg' : 'cover-bg'} ref={coverRef} aria-hidden="true">
      <div className="cover-bg__stage">
        <video
          className="cover-bg__video"
          id="cover-video"
          ref={videoRef}
          src={`${BASE}assets/cover-video.mp4`}
          poster={`${BASE}assets/cover-poster.jpg`}
          muted
          playsInline
          preload="none"
          tabIndex="-1"
        ></video>
        <canvas className="cover-bg__canvas" id="cover-canvas" ref={canvasRef} hidden aria-hidden="true"></canvas>
      </div>
    </div>
  );
}
