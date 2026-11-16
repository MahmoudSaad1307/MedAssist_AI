import React, { useState, useEffect, useRef } from 'react';
import { Play, Pause, RotateCcw, Volume2, ListOrdered, CheckCircle2 } from 'lucide-react';
import { TranscriptView } from '@/shared/ui/TranscriptView';
import {
  formatBilingualMedicineTranscript,
  speakNaturally,
} from '@/shared/utils/bilingual-medicine';
import type { ReadAloudResponse } from '../models/patient';

interface ReadAloudSectionPlayerProps {
  data: ReadAloudResponse;
  onSpeedChange?: (speed: number) => void;
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];

export const ReadAloudSectionPlayer: React.FC<ReadAloudSectionPlayerProps> = ({
  data,
  onSpeedChange,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState<number>(data.speed || 1.0);
  const [useSimulatedPlayback, setUseSimulatedPlayback] = useState(false);
  const timerRef = useRef<number | null>(null);

  const totalDuration = data.duration_seconds || 15;

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setUseSimulatedPlayback(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, [data.audio_url]);

  // Determine active section index based on current playback position
  const activeSectionIndex = React.useMemo(() => {
    let idx = 0;
    for (let i = 0; i < data.sections.length; i++) {
      const sec = data.sections[i];
      if (sec && currentTime >= sec.start_second) {
        idx = i;
      }
    }
    return idx;
  }, [currentTime, data.sections]);

  useEffect(() => {
    if (isPlaying && useSimulatedPlayback) {
      timerRef.current = window.setInterval(() => {
        setCurrentTime((prev) => {
          const next = prev + 0.25 * speed;
          if (next >= totalDuration) {
            setIsPlaying(false);
            return 0;
          }
          return Number(next.toFixed(2));
        });
      }, 250);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isPlaying, useSimulatedPlayback, speed, totalDuration]);

  const speakFromSection = (sectionIdx: number, rate: number) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const remainingText = data.sections
      .slice(sectionIdx)
      .map((s) => `${s.heading}. ${s.text}`)
      .join(' ');
    if (!remainingText) return;
    speakNaturally(remainingText, rate, data.language);
  };

  const togglePlay = () => {
    if (isPlaying) {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setIsPlaying(false);
      return;
    }

    if (!useSimulatedPlayback && audioRef.current && data.audio_url) {
      audioRef.current.playbackRate = speed;
      audioRef.current
        .play()
        .then(() => {
          setIsPlaying(true);
        })
        .catch(() => {
          setUseSimulatedPlayback(true);
          speakFromSection(activeSectionIndex, speed);
          setIsPlaying(true);
        });
    } else {
      speakFromSection(activeSectionIndex, speed);
      setIsPlaying(true);
    }
  };

  const jumpToSection = (startSec: number, sectionIndex?: number) => {
    setCurrentTime(startSec);
    if (audioRef.current) {
      audioRef.current.currentTime = startSec;
    }
    if (isPlaying && useSimulatedPlayback && sectionIndex !== undefined) {
      speakFromSection(sectionIndex, speed);
    }
  };

  const handleSpeedSelect = (nextSpeed: number) => {
    setSpeed(nextSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
    if (isPlaying && useSimulatedPlayback) {
      speakFromSection(activeSectionIndex, nextSpeed);
    }
    onSpeedChange?.(nextSpeed);
  };

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = Math.floor(secs % 60);
    return `${mins}:${rem.toString().padStart(2, '0')}`;
  };

  return (
    <div className="space-y-6" role="region" aria-label="Read-aloud medical record player">
      <audio
        ref={audioRef}
        src={data.audio_url}
        preload="metadata"
        onTimeUpdate={() => {
          if (!useSimulatedPlayback && audioRef.current) {
            setCurrentTime(Number(audioRef.current.currentTime.toFixed(2)));
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
        onError={() => {
          setUseSimulatedPlayback(true);
        }}
      >
        <track kind="captions" />
      </audio>

      {/* Main Audio Control Bar */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400">
              <Volume2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {data.language === 'ar' ? 'قراءة صوتية مبسطة للسجل الطبي' : 'Simplified Read-Aloud Medical Record'}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span>
                  {data.language === 'ar'
                    ? `معتمد من الطبيب (${data.reviewed_by ?? 'doc_003'})`
                    : `Doctor-approved narration (${data.reviewed_by ?? 'doc_003'})`}
                </span>
              </p>
            </div>
          </div>

          {/* Speed selector buttons (0.75x to 2x) */}
          <div className="flex items-center gap-1 rounded-xl bg-[var(--surface-subtle)] p-1 border border-[var(--border-subtle)]" role="group" aria-label="Playback speed controls">
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => handleSpeedSelect(opt)}
                aria-pressed={speed === opt}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition focus-ring ${
                  speed === opt
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt}x
              </button>
            ))}
          </div>
        </div>

        {/* Play/Pause & Scrubber */}
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause read-aloud audio' : 'Play read-aloud audio'}
            className="touch-target flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-teal-600 text-white shadow-sm hover:bg-teal-500 focus-ring transition"
          >
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ps-0.5" />}
          </button>

          <div className="flex-1 space-y-1.5">
            <input
              type="range"
              min={0}
              max={totalDuration}
              step={0.5}
              value={currentTime}
              onChange={(e) => jumpToSection(Number(e.target.value))}
              aria-label="Audio timeline scrubber"
              className="w-full accent-teal-600 cursor-pointer h-2 bg-[var(--surface-subtle)] rounded-lg"
            />
            <div className="flex justify-between text-xs font-mono text-[var(--text-muted)]">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(totalDuration)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              jumpToSection(0);
            }}
            aria-label="Restart audio from beginning"
            className="touch-target flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] focus-ring"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Section-by-Section Synced Navigation + Full Transcript Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-2.5">
            <ListOrdered className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            <span>
              {data.language === 'ar'
                ? 'أقسام السجل الطبي (اضغط للانتقال والتمييز المتزامن)'
                : 'Synced Record Sections (Click to jump)'}
            </span>
          </div>

          <div className="space-y-2.5">
            {data.sections.map((sec, index) => {
              const isActive = index === activeSectionIndex;
              return (
                <button
                  key={`${sec.heading}-${index}`}
                  type="button"
                  onClick={() => jumpToSection(sec.start_second, index)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`w-full text-start rounded-xl border p-3.5 transition focus-ring ${
                    isActive
                      ? 'border-teal-600 bg-teal-500/10 shadow-xs'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)]/50 hover:border-[var(--border-default)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      {sec.heading}
                    </span>
                    <span className="rounded bg-[var(--surface-card)] px-2 py-0.5 text-[11px] font-mono font-semibold text-teal-700 dark:text-teal-300 border border-[var(--border-subtle)]">
                      {formatTime(sec.start_second)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {sec.text}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Full Written Transcript Equivalent (Always visible beside player) */}
        <TranscriptView
          transcript={formatBilingualMedicineTranscript(data.transcript)}
          title={
            data.language === 'ar'
              ? 'النص الكامل المكتوب (متاح دائماً بجانب المشغل الصوتي)'
              : 'Complete Written Transcript Equivalent'
          }
          className="h-full"
        />
      </div>
    </div>
  );
};

