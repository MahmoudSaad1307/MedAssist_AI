import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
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
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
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
          {isAr
            ? 'يمكنك كتابة إجابتك أو تسجيل رسالة صوتية قصيرة.'
            : 'You can type your answer or record a brief voice message.'}
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList className="grid w-full grid-cols-2 max-w-xs">
          <TabsTrigger value="type" className="flex items-center gap-2">
            <Keyboard className="h-3.5 w-3.5" />
            <span>{isAr ? 'كتابة الإجابة' : 'Type Answer'}</span>
          </TabsTrigger>
          <TabsTrigger value="voice" className="flex items-center gap-2">
            <Mic className="h-3.5 w-3.5" />
            <span>{isAr ? 'تسجيل صوتي' : 'Voice Record'}</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="pt-2">
        {activeTab === 'type' ? (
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

