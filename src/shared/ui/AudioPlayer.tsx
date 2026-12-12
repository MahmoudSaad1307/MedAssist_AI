import React, { useRef, useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Play, Pause, Volume2, RotateCcw, AlertCircle } from 'lucide-react';
import { cn } from '@/shared/utils/cn';
import { useAuthenticatedAudioSrc } from '@/shared/utils/authenticated-audio';

interface AudioPlayerProps {
  src: string;
  title?: string;
  transcript?: string;
  className?: string;
}

export const AudioPlayer: React.FC<AudioPlayerProps> = ({
  src,
  title,
  className,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const { resolvedSrc, loading, error: fetchError, retry } = useAuthenticatedAudioSrc(src);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [playError, setPlayError] = useState(false);

  const hasError = !src || fetchError || playError;

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const mins = Math.floor(secs / 60);
    const remainingSecs = Math.floor(secs % 60);
    return `${mins}:${remainingSecs.toString().padStart(2, '0')}`;
  };

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setPlayError(false);
  }, [src]);

  const togglePlay = () => {
    if (!audioRef.current || !resolvedSrc) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      setPlayError(false);
      audioRef.current.play().catch(() => {
        setIsPlaying(false);
        setPlayError(true);
      });
    }
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current && audioRef.current.duration && isFinite(audioRef.current.duration)) {
      setDuration(audioRef.current.duration);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const targetTime = Number(e.target.value);
    setCurrentTime(targetTime);
    if (audioRef.current) {
      audioRef.current.currentTime = targetTime;
    }
  };

  const cycleSpeed = () => {
    const speeds = [0.75, 1.0, 1.25, 1.5, 2.0];
    const currentIndex = speeds.indexOf(playbackRate);
    const nextSpeed = speeds[(currentIndex + 1) % speeds.length] || 1.0;
    setPlaybackRate(nextSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
  };

  return (
    <div
      role="region"
      aria-label={
        isAr
          ? title ? `مشغل الصوت: ${title}` : 'مشغل الصوت'
          : title ? `Audio player: ${title}` : 'Audio narration player'
      }
      className={cn(
        'rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 shadow-xs space-y-3',
        className
      )}
    >
      {/* Hidden native audio tag (never autoplay) */}
      <audio
        ref={audioRef}
        src={resolvedSrc || undefined}
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onError={() => {
          if (resolvedSrc) setPlayError(true);
        }}
      >
        <track kind="captions" />
      </audio>

      {title && (
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
          <Volume2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <span className="truncate">{title}</span>
        </div>
      )}

      {hasError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              {isAr
                ? 'تعذر تحميل أو تشغيل الملف الصوتي. يرجى المحاولة مرة أخرى.'
                : 'Unable to load or play this audio file. Please try again.'}
            </span>
          </div>
          {src && (
            <button
              type="button"
              onClick={() => {
                setPlayError(false);
                retry();
              }}
              className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold hover:bg-rose-500/20 focus-ring"
            >
              {isAr ? 'إعادة المحاولة' : 'Retry'}
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-3">
          {/* Play/Pause Button */}
          <button
            type="button"
            disabled={loading || !resolvedSrc}
            onClick={togglePlay}
            className="touch-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal-600 text-white shadow-xs hover:bg-teal-500 focus-ring transition disabled:opacity-50"
            aria-label={
              isPlaying ? (isAr ? 'إيقاف مؤقت' : 'Pause narration') : isAr ? 'تشغيل' : 'Play narration'
            }
          >
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ps-0.5" />}
          </button>

          {/* Progress & timestamps */}
          <div className="flex-1 space-y-1">
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.1}
              value={currentTime}
              onChange={handleSeek}
              aria-label={isAr ? 'تقدم الصوت' : 'Audio progress slider'}
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(currentTime)}
              aria-valuetext={`${formatTime(currentTime)} ${isAr ? 'من' : 'of'} ${formatTime(duration)}`}
              className="w-full accent-teal-600 cursor-pointer h-2 bg-[var(--surface-subtle)] rounded-lg"
            />
            <div className="flex justify-between text-[11px] font-mono text-[var(--text-muted)]">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          {/* Speed toggle button (0.75x to 2x) */}
          <button
            type="button"
            onClick={cycleSpeed}
            className="touch-target flex h-9 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 text-xs font-mono font-semibold text-[var(--text-primary)] hover:bg-[var(--border-default)] focus-ring"
            aria-label={
              isAr
                ? `سرعة التشغيل: ${playbackRate}x. اضغط للتغيير.`
                : `Playback speed: ${playbackRate}x. Click to change.`
            }
            title={isAr ? 'سرعة التشغيل (من 0.75x إلى 2.0x)' : 'Playback speed (0.75x to 2.0x)'}
          >
            {playbackRate}x
          </button>

          {/* Reset button */}
          <button
            type="button"
            onClick={() => {
              if (audioRef.current) {
                audioRef.current.currentTime = 0;
                setCurrentTime(0);
              }
            }}
            disabled={currentTime === 0}
            className="touch-target flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] focus-ring disabled:opacity-30"
            aria-label={isAr ? 'إعادة الصوت إلى البداية' : 'Restart audio to beginning'}
            title={isAr ? 'إعادة من البداية' : 'Restart audio'}
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};
