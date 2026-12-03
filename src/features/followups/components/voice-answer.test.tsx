import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import i18n from '@/core/i18n/i18n';
import { FreeQuestion } from './FreeQuestion';
import { FakeSpeechRecognition, lastRecognition } from '@/test/fake-speech-recognition';

const QUESTION = 'Is there anything else you want your doctor to know?';

function renderQuestion(onChange = vi.fn()) {
  render(<FreeQuestion questionText={QUESTION} textValue="" inputMethod="text" onChange={onChange} />);
  return onChange;
}

describe('A spoken check-in answer', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    FakeSpeechRecognition.install();
  });
  afterEach(() => {
    FakeSpeechRecognition.remove();
  });

  it('turns what the patient says into text to check, with no made-up audio address', () => {
    const onChange = renderQuestion();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Voice Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }));

    const recognition = lastRecognition();
    expect(recognition.start).toHaveBeenCalled();
    expect(recognition.lang).toBe('en-US');
    expect(recognition.continuous).toBe(true);
    expect(screen.getByText(/Listening… \(00:00\)/)).toBeInTheDocument();

    recognition.hear('The pain is better but I still feel dizzy');
    expect(onChange).toHaveBeenLastCalledWith('The pain is better but I still feel dizzy', 'voice', null);
  });

  it('says so when nothing was heard, instead of sending a sample sentence', () => {
    const onChange = renderQuestion();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Voice Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }));
    lastRecognition().fail('no-speech');

    expect(screen.getByRole('alert')).toHaveTextContent("We didn't hear anything");
    expect(onChange).not.toHaveBeenCalledWith(expect.anything(), 'voice', expect.anything());
  });

  it('a blocked microphone gets a clear message', () => {
    renderQuestion();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Voice Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }));
    lastRecognition().fail('not-allowed');
    expect(screen.getByRole('alert')).toHaveTextContent('The microphone is blocked');
  });

  it('a browser without speech recognition (Firefox) offers typing only', () => {
    FakeSpeechRecognition.remove();
    renderQuestion();
    expect(screen.queryByRole('tab', { name: 'Voice Answer' })).not.toBeInTheDocument();
    expect(screen.getByText('Type your answer in your own words.')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });
});
