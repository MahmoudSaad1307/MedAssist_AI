import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { VoiceInputButton } from './VoiceInputButton';
import { FakeSpeechRecognition, lastRecognition } from '@/test/fake-speech-recognition';

const SPEAK = 'Speak instead of typing';

describe('VoiceInputButton', () => {
  beforeEach(() => FakeSpeechRecognition.install());
  afterEach(() => FakeSpeechRecognition.remove());

  it('is hidden in browsers without speech recognition (Firefox)', () => {
    FakeSpeechRecognition.remove();
    const { container } = render(<VoiceInputButton language="en" onText={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('listens for one sentence in the page language and hands over what it heard', () => {
    const onText = vi.fn();
    render(<VoiceInputButton language="en" onText={onText} />);
    fireEvent.click(screen.getByRole('button', { name: SPEAK }));

    const recognition = lastRecognition();
    expect(recognition.start).toHaveBeenCalledOnce();
    expect(recognition).toMatchObject({ lang: 'en-US', continuous: false, interimResults: false });
    expect(screen.getByRole('status')).toHaveTextContent('Listening… speak now');

    recognition.hear('next week in the morning');
    expect(onText).toHaveBeenCalledExactlyOnceWith('next week in the morning');
    expect(screen.getByRole('button', { name: SPEAK })).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('listens in Egyptian Arabic on the Arabic page', () => {
    render(<VoiceInputButton language="ar" onText={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'تحدّث بدلًا من الكتابة' }));
    expect(lastRecognition().lang).toBe('ar-EG');
    expect(screen.getByRole('button', { name: 'إيقاف' })).toBeInTheDocument();
  });

  it('Stop really stops listening, keeping what was already said', () => {
    render(<VoiceInputButton language="en" onText={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: SPEAK }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(lastRecognition().stop).toHaveBeenCalledOnce();
    expect(lastRecognition().abort).not.toHaveBeenCalled();
  });

  it('explains the problem instead of failing silently (the Vivaldi case)', () => {
    const onText = vi.fn();
    render(<VoiceInputButton language="en" onText={onText} />);
    fireEvent.click(screen.getByRole('button', { name: SPEAK }));
    lastRecognition().fail('network');

    expect(screen.getByRole('status')).toHaveTextContent(
      'Voice input is not available here. Try Google Chrome'
    );
    expect(onText).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: SPEAK })).toBeEnabled();
  });

  it('tells the patient when the microphone is blocked, and clears the message on the next try', () => {
    render(<VoiceInputButton language="en" onText={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: SPEAK }));
    lastRecognition().fail('not-allowed');
    expect(screen.getByRole('status')).toHaveTextContent('The microphone is blocked');

    fireEvent.click(screen.getByRole('button', { name: SPEAK }));
    expect(screen.getByRole('status')).toHaveTextContent('Listening… speak now');
  });

  it('says nothing when listening was cancelled', () => {
    render(<VoiceInputButton language="en" onText={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: SPEAK }));
    lastRecognition().fail('aborted');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('turns the microphone off when the box goes away', () => {
    const { unmount } = render(<VoiceInputButton language="en" onText={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: SPEAK }));
    unmount();
    expect(lastRecognition().abort).toHaveBeenCalledOnce();
  });

  it('can be disabled while the form is being sent', () => {
    render(<VoiceInputButton language="en" onText={vi.fn()} disabled />);
    expect(screen.getByRole('button', { name: SPEAK })).toBeDisabled();
  });
});
