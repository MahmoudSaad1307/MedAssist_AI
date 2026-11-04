import React, { useRef, useState, useEffect } from 'react';
import { Play, Pause, Volume2, RotateCcw, AlertCircle } from 'lucide-react';
import { cn } from '@/shared/utils/cn';

interface AudioPlayerProps {
  src: string;
  title?: string;
  className?: string;
}

export const AudioPlayer: React.FC<AudioPlayerProps> = ({
  src,
  title,
  className,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [hasError, setHasError] = useState(false);

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const mins = Math.floor(secs / 60);
    const remainingSecs = Math.floor(secs % 60);
    return `${mins}:${remainingSecs.toString().padStart(2, '0')}`;
  };

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play().catch(() => {
        setHasError(true);
      });
    }
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration || 0);
      setHasError(false);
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

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setHasError(false);
  }, [src]);

  return (
    <div
      role="region"
      aria-label={title ? `Audio player: ${title}` : 'Audio narration player'}
      className={cn(
        'rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 shadow-xs space-y-3',
        className
      )}
    >
      {/* Hidden native audio tag (never autoplay) */}
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onError={() => setHasError(true)}
      >
        <track kind="captions" />
      </audio>

      {title && (
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
          <Volume2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <span className="truncate">{title}</span>
        </div>
      )}

      {/* Controls row */}
      <div className="flex items-center gap-3">
        {/* Play/Pause Button */}
        <button
          type="button"
          onClick={togglePlay}
          disabled={hasError}
          className="touch-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal-600 text-white shadow-xs hover:bg-teal-500 focus-ring disabled:opacity-40 transition"
          aria-label={isPlaying ? 'Pause narration' : 'Play narration'}
        >
          {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ps-0.5" />}
        </button>

        {/* Progress & timestamps */}
        <div className="flex-1 space-y-1">
          <input
            type="range"
            min={0}
            max={duration || 100}
            value={currentTime}
            onChange={handleSeek}
            disabled={hasError || !duration}
            aria-label="Audio progress slider"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
            className="w-full accent-teal-600 cursor-pointer h-2 bg-[var(--surface-subtle)] rounded-lg disabled:cursor-not-allowed"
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
          disabled={hasError}
          className="touch-target flex h-9 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 text-xs font-mono font-semibold text-[var(--text-primary)] hover:bg-[var(--border-default)] focus-ring disabled:opacity-40"
          aria-label={`Playback speed: ${playbackRate}x. Click to change.`}
          title="Playback speed (0.75x to 2.0x)"
        >
          {playbackRate}x
        </button>

        {/* Reset button */}
        <button
          type="button"
          onClick={() => {
            if (audioRef.current) {
              audioRef.current.currentTime = 0;
            }
          }}
          disabled={hasError || currentTime === 0}
          className="touch-target flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] focus-ring disabled:opacity-30"
          aria-label="Restart audio to beginning"
          title="Restart audio"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      {hasError && (
        <div className="flex items-center gap-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Simulated audio stream unavailable. Refer to written transcript below.</span>
        </div>
      )}
    </div>
  );
};
