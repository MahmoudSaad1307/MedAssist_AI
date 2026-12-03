import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Textarea } from '@/shared/ui/Textarea';
import { VoiceRecorder } from './VoiceRecorder';
import { TranscriptEditor } from './TranscriptEditor';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/Tabs';
import { Keyboard, Mic } from 'lucide-react';
import { getSpeechRecognition } from '@/shared/utils/speech-to-text';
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
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const [activeTab, setActiveTab] = useState<'type' | 'voice'>(
    inputMethod === 'voice' ? 'voice' : 'type'
  );
  const [hasRecorded, setHasRecorded] = useState(inputMethod === 'voice' && Boolean(textValue));
  // Speaking needs the browser's speech recognition (Chrome, Edge, Safari): elsewhere only typing is offered.
  const canSpeak = getSpeechRecognition() !== null;

  const handleTabChange = (val: string) => {
    const tab = val as 'type' | 'voice';
    setActiveTab(tab);
    if (tab === 'type') {
      onChange(textValue, 'text', null);
    }
  };

  // A voice answer is the transcript the patient checked (M12); no audio file is kept, so its audio_url is null.
  const handleVoiceTranscribed = (transcript: string) => {
    setHasRecorded(true);
    onChange(transcript, 'voice', null);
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
          {canSpeak
            ? isAr
              ? 'يمكنك كتابة إجابتك أو قولها بصوتك.'
              : 'You can type your answer or say it.'
            : isAr
              ? 'اكتب إجابتك بكلماتك.'
              : 'Type your answer in your own words.'}
        </p>
      </div>

      {canSpeak && (
      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList className="grid w-full grid-cols-2 max-w-xs">
          <TabsTrigger value="type" className="flex items-center gap-2">
            <Keyboard className="h-3.5 w-3.5" />
            <span>{isAr ? 'كتابة الإجابة' : 'Type Answer'}</span>
          </TabsTrigger>
          <TabsTrigger value="voice" className="flex items-center gap-2">
            <Mic className="h-3.5 w-3.5" />
            <span>{isAr ? 'إجابة صوتية' : 'Voice Answer'}</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>
      )}

      <div className="pt-2">
        {activeTab === 'type' || !canSpeak ? (
          <Textarea
            label={isAr ? 'أعراضك أو ملاحظات تعافيك' : 'Your symptoms or recovery notes'}
            placeholder={
              isAr
                ? 'مثال: الجرح يلتئم جيدًا، لكني ما زلت أشعر بألم خفيف في الليل...'
                : 'e.g. The incision is healing nicely, but I still feel mild dull pain at night...'
            }
            value={textValue}
            onChange={(e) => onChange(e.target.value, 'text', null)}
            rows={4}
            maxChars={500}
            helperText={
              isAr ? 'اكتب بكلماتك. سيراجع طبيبك هذه الإجابة.' : 'Write in your own words. Your doctor will review this update.'
            }
          />
        ) : hasRecorded ? (
          <TranscriptEditor
            transcript={textValue}
            onChange={(newText) => onChange(newText, 'voice', null)}
            onReset={handleResetVoice}
          />
        ) : (
          <VoiceRecorder onTranscriptionComplete={handleVoiceTranscribed} />
        )}
      </div>
    </div>
  );
};

