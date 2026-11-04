import React, { useState } from 'react';
import { Textarea } from '@/shared/ui/Textarea';
import { VoiceRecorder } from './VoiceRecorder';
import { TranscriptEditor } from './TranscriptEditor';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/Tabs';
import { Keyboard, Mic } from 'lucide-react';
import type { InputMethod } from '../models/followup';

interface FreeQuestionProps {
  questionText: string;
  textValue: string;
  inputMethod: InputMethod;
  onChange: (text: string, method: InputMethod, audioUrl: string | null) => void;
}

export const FreeQuestion: React.FC<FreeQuestionProps> = ({
  questionText,
  textValue,
  inputMethod,
  onChange,
}) => {
  const [activeTab, setActiveTab] = useState<'type' | 'voice'>(
    inputMethod === 'voice' ? 'voice' : 'type'
  );
  const [hasRecorded, setHasRecorded] = useState(inputMethod === 'voice' && Boolean(textValue));
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const handleTabChange = (val: string) => {
    const tab = val as 'type' | 'voice';
    setActiveTab(tab);
    if (tab === 'type') {
      onChange(textValue, 'text', null);
    }
  };

  const handleVoiceTranscribed = (transcript: string, url: string) => {
    setAudioUrl(url);
    setHasRecorded(true);
    onChange(transcript, 'voice', url);
  };

  const handleResetVoice = () => {
    setHasRecorded(false);
    onChange('', 'voice', null);
  };

  return (
    <div className="space-y-6 text-start">
      <div className="space-y-1">
        <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
          {questionText}
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          You can type your answer or record a brief voice message.
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList className="grid w-full grid-cols-2 max-w-xs">
          <TabsTrigger value="type" className="flex items-center gap-2">
            <Keyboard className="h-3.5 w-3.5" />
            <span>Type Answer</span>
          </TabsTrigger>
          <TabsTrigger value="voice" className="flex items-center gap-2">
            <Mic className="h-3.5 w-3.5" />
            <span>Voice Record</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="pt-2">
        {activeTab === 'type' ? (
          <Textarea
            label="Your symptoms or recovery notes"
            placeholder="e.g. The incision is healing nicely, but I still feel mild dull pain at night..."
            value={textValue}
            onChange={(e) => onChange(e.target.value, 'text', null)}
            rows={4}
            maxChars={500}
            helperText="Write in your own words. Your doctor will review this update."
          />
        ) : hasRecorded ? (
          <TranscriptEditor
            transcript={textValue}
            onChange={(newText) => onChange(newText, 'voice', audioUrl)}
            onReset={handleResetVoice}
          />
        ) : (
          <VoiceRecorder onTranscriptionComplete={handleVoiceTranscribed} />
        )}
      </div>
    </div>
  );
};

