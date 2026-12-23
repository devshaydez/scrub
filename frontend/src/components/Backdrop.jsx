import { useEffect, useRef, useState } from 'react';

const BASE = import.meta.env.BASE_URL || '/scrub/dashboard/';

export function Backdrop({ showToggle = false }) {
  const videoRef = useRef(null);
  const [paused, setPaused] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection || {};

    if (reduced.matches || conn.saveData) {
      video.pause();
      setPaused(true);
      return undefined;
    }

    if (paused) {
      video.pause();
    } else {
      const promise = video.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {
          // Browsers without H.264 codec or blocked autoplay fall back cleanly to the misty-lake gradient.
        });
      }
    }

    const onChange = (e) => {
      if (e.matches) {
        video.pause();
        setPaused(true);
      }
    };
    if (typeof reduced.addEventListener === 'function') {
      reduced.addEventListener('change', onChange);
      return () => reduced.removeEventListener('change', onChange);
    }
    return undefined;
  }, [paused]);

  const toggleMotion = () => {
    setPaused((prev) => {
      const next = !prev;
      const video = videoRef.current;
      if (video) {
        if (next) video.pause();
        else video.play().catch(() => {});
      }
      return next;
    });
  };

  return (
    <>
      <div className="hero-media" aria-hidden="true">
        <div className="hero-media__fallback"></div>
        <video
          ref={videoRef}
          className="hero-media__video"
          src={`${BASE}assets/cover-video.mp4#t=0.001`}
          autoPlay={!paused}
          loop
          muted
          playsInline
          preload="auto"
          tabIndex={-1}
        />
        <div className="hero-media__scrim"></div>
      </div>
      {showToggle ? (
        <button
          type="button"
          className="motion-toggle"
          onClick={toggleMotion}
          aria-pressed={paused}
          aria-label={paused ? 'Play background video' : 'Pause background video'}
        >
          {paused ? (
            <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.5 3.2 12.5 8l-8 4.8V3.2Z" /></svg>
          ) : (
            <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="3" width="2.8" height="10" rx="0.6" /><rect x="9.2" y="3" width="2.8" height="10" rx="0.6" /></svg>
          )}
          <span>{paused ? 'Play motion' : 'Pause motion'}</span>
        </button>
      ) : null}
    </>
  );
}
